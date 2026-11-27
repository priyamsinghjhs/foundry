import { loadModule } from "./factory.ts";
import { languageOf, prepareTypeScript, probeModule } from "./languages.ts";
import { normalizeSource } from "./local.ts";
import type { TestCase } from "./types.ts";

export type GitHubTarget = {
  owner: string;
  repo: string;
  ref: string;
  path?: string;
};

export type GitManifest = {
  name?: string;
  source: string;
  tests: string;
  security?: boolean;
};

export type GitModule = {
  name: string;
  source: string;
  testsText: string;
  security: boolean;
  file: string;
  blurb: string;
};

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);
const SKIP_DIR = /(^|\/)(node_modules|dist|build|coverage|vendor|\.git)(\/|$)/;
const MAX_MODULES = 6;
const MAX_FILE = 80_000;

export function parseGitHubTarget(input: string): GitHubTarget | { error: string } {
  const trimmed = input.trim();
  if (!trimmed) return { error: "Paste a GitHub repository address." };
  if (!/^https?:\/\//i.test(trimmed) && !/github\.com/i.test(trimmed)) {
    const short = trimmed.split("/").filter(Boolean);
    if (short.length !== 2) return { error: "Use owner/repo, or a full github.com address." };
    return { owner: short[0], repo: short[1].replace(/\.git$/, ""), ref: "HEAD" };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { error: "That is not a GitHub repository address." };
  }
  if (!GITHUB_HOSTS.has(url.hostname)) {
    return { error: "Only a github.com repository can be read from the browser." };
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return { error: "The address needs an owner and a repository." };
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, "");
  if (!owner || !repo) return { error: "The address needs an owner and a repository." };
  let ref = "HEAD";
  let path: string | undefined;
  if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
    ref = decodeURIComponent(parts[3]);
    const rest = parts.slice(4).map(decodeURIComponent).join("/");
    if (rest) path = rest;
  } else if (parts.length > 2) {
    return { error: "Use the repository address." };
  }
  return path ? { owner, repo, ref, path } : { owner, repo, ref };
}

export function parseGitManifest(text: string): GitManifest | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "foundry.json is not valid JSON." };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { error: "foundry.json must be an object with source and tests paths." };
  }
  const row = data as Record<string, unknown>;
  if (typeof row.source !== "string" || !row.source.trim()) {
    return { error: "foundry.json is missing a source path." };
  }
  if (typeof row.tests !== "string" || !row.tests.trim()) {
    return { error: "foundry.json is missing a tests path." };
  }
  return {
    name: typeof row.name === "string" ? row.name : undefined,
    source: row.source.trim(),
    tests: row.tests.trim(),
    security: row.security === true,
  };
}

function canRunHere(source: string): boolean {
  if (/(^|\n)\s*import\s/.test(source) || /\bimport\s*\(/.test(source)) return false;
  if (/\brequire\s*\(/.test(source)) return false;
  if (/\b(process|window|document|fetch|localStorage)\b/.test(source)) return false;
  if (/while\s*\(\s*true\s*\)|for\s*\(\s*;\s*;\s*\)/.test(source)) return false;
  return /function\s+[A-Za-z_$]/.test(source) || /\bexports\s*\./.test(source);
}

function jsonValue(value: unknown): boolean {
  if (value === undefined || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
    return false;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return false;
  if (value !== null && typeof value === "object" && typeof (value as { then?: unknown }).then === "function") {
    return false;
  }
  try {
    const text = JSON.stringify(value);
    if (text === undefined) return false;
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function argumentSamples(arity: number): unknown[][] {
  if (arity <= 0) return [[]];
  if (arity === 1) return [0, 1, -1, 2, 10, 5, "", "a", true, false].map((value) => [value]);
  if (arity === 2) {
    const out: unknown[][] = [];
    for (const left of [0, 1, 2, -1, 10, 5]) {
      for (const right of [0, 1, 10, 2, 5]) out.push([left, right]);
    }
    return out;
  }
  const out: unknown[][] = [];
  for (const a of [0, 1, 2]) {
    for (const b of [0, 1, 10]) {
      for (const c of [false, true, 0]) out.push([a, b, c]);
    }
  }
  return out;
}

export function testsFromSource(source: string): TestCase[] {
  if (!canRunHere(source)) return [];
  let loaded: Record<string, unknown>;
  try {
    loaded = loadModule(normalizeSource(source));
  } catch {
    return [];
  }
  const tests: TestCase[] = [];
  for (const [name, fn] of Object.entries(loaded)) {
    if (typeof fn !== "function") continue;
    const arity = Math.min((fn as (...args: unknown[]) => unknown).length, 3);
    const values: TestCase[] = [];
    const thrown: TestCase[] = [];
    let n = 0;
    for (const args of argumentSamples(arity)) {
      n += 1;
      const id = `${name}-${n}`;
      try {
        const value = (fn as (...args: unknown[]) => unknown)(...args);
        if (!jsonValue(value)) continue;
        values.push({ id, fn: name, args, expect: { kind: "value", value } });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!message) continue;
        thrown.push({ id, fn: name, args, expect: { kind: "throw", includes: message.slice(0, 48) } });
      }
      if (values.length >= 4 && thrown.length >= 1) break;
    }
    tests.push(...values.slice(0, 4), ...thrown.slice(0, 2));
  }
  return tests.slice(0, 12);
}

type GitFile = { path: string; size: number };

function headers(token: string | undefined, raw: boolean): HeadersInit {
  const row: Record<string, string> = {
    Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) row.Authorization = `Bearer ${token}`;
  return row;
}

async function githubText(
  url: string,
  token: string | undefined,
  raw: boolean,
  fetchImpl: typeof fetch,
): Promise<string | { error: string; status: number }> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: headers(token, raw) });
  } catch {
    return { error: "The browser could not reach GitHub.", status: 0 };
  }
  if (response.status === 401) return { error: "GitHub rejected the token.", status: 401 };
  if (response.status === 404) {
    return {
      error: token
        ? "GitHub could not find that repository with this token."
        : "GitHub could not find that repository. If it is private, add a token.",
      status: 404,
    };
  }
  if (response.status === 403) {
    const detail = await response.text().catch(() => "");
    if (/rate limit/i.test(detail)) {
      return {
        error: "GitHub's hourly read limit is used up. Wait a while, or paste a token. The token stays in this browser.",
        status: 403,
      };
    }
    return { error: "GitHub refused the read. The token may lack access to this repository.", status: 403 };
  }
  if (!response.ok) return { error: `GitHub returned ${response.status}.`, status: response.status };
  return response.text();
}

function repoApi(target: GitHubTarget, suffix: string): string {
  return `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}${suffix}`;
}

function contentUrl(target: GitHubTarget, path: string, ref: string): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${repoApi(target, `/contents/${encoded}`)}?ref=${encodeURIComponent(ref)}`;
}

function sourceFile(path: string): boolean {
  if (SKIP_DIR.test(path)) return false;
  if (/\.d\.ts$/i.test(path)) return false;
  if (/\.(test|spec|config|min)\.(mjs|cjs|js|ts|tsx)$/i.test(path)) return false;
  return languageOf(path) !== null;
}

function testFile(path: string): boolean {
  if (SKIP_DIR.test(path)) return false;
  return /\.tests\.json$/i.test(path) || /\.test\.json$/i.test(path);
}

function inScope(path: string, scope?: string): boolean {
  if (!scope) return true;
  return path === scope || path.startsWith(`${scope}/`);
}

function rank(path: string, size: number): number {
  const lower = path.toLowerCase();
  let score = path.length / 10 + Math.min(size, 40_000) / 80;
  if (/\/(shared|lib)\//.test(lower) || /^(shared|lib)\//.test(lower)) score -= 4000;
  if (lower.endsWith(".tsx") || lower.endsWith(".jsx") || lower.endsWith(".d.ts")) score += 5000;
  if (/\/(pages|components|worker|agents|migrations|scripts|tools|tests)\//.test(lower)) score += 2000;
  if (/(^|\/)(app|main|index|server)\./.test(lower)) score += 3000;
  return score;
}

function importsForeign(source: string, lang: string): boolean {
  if (lang === "javascript" || lang === "typescript") {
    return /\bfrom\s+["'][^."']/.test(source) || /\brequire\s*\(\s*["'][^."']/.test(source) || /\bimport\s+["'][^."']/.test(source);
  }
  if (lang === "python") {
    const std = new Set([
      "json", "re", "math", "typing", "dataclasses", "collections", "itertools", "functools", "datetime", "pathlib",
      "hashlib", "hmac", "base64", "string", "textwrap", "enum", "abc", "copy", "decimal", "statistics", "random",
      "io", "csv", "html", "urllib", "numbers", "operator", "bisect", "heapq", "array", "struct", "calendar", "time",
      "uuid", "warnings", "contextlib", "__future__",
    ]);
    const mods = [...source.matchAll(/^(?:from|import)\s+([A-Za-z_][\w.]*)/gm)].map((match) => match[1].split(".")[0]);
    return mods.some((name) => !std.has(name));
  }
  return false;
}

function fileName(path: string): string {
  return path.replace(/\.(mjs|cjs|js|ts|tsx|py|rb|php|lua|pl|pm)$/i, "");
}

function pairFor(source: string, tests: Set<string>): string | undefined {
  const stem = source.replace(/\.(mjs|cjs|js)$/i, "");
  const base = stem.split("/").pop() ?? stem;
  const dir = stem.includes("/") ? stem.slice(0, stem.lastIndexOf("/")) : "";
  const candidates = [
    `${stem}.tests.json`,
    `${stem}.test.json`,
    dir ? `${dir}/tests/${base}.json` : `tests/${base}.json`,
    dir ? `${dir}/test/${base}.json` : `test/${base}.json`,
  ];
  return candidates.find((path) => tests.has(path));
}

export async function loadGitModules(
  input: { repo: string; token?: string; security: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<{ modules: GitModule[]; skipped: number } | { error: string }> {
  const target = parseGitHubTarget(input.repo);
  if ("error" in target) return target;
  const token = input.token?.trim() || undefined;
  const metaText = await githubText(repoApi(target, ""), token, false, fetchImpl);
  if (typeof metaText !== "string") return { error: metaText.error };
  let meta: { default_branch?: string; private?: boolean };
  try {
    meta = JSON.parse(metaText) as { default_branch?: string; private?: boolean };
  } catch {
    return { error: "GitHub did not return repository information." };
  }
  const ref = target.ref === "HEAD" ? meta.default_branch || "HEAD" : target.ref;
  const treeText = await githubText(repoApi(target, `/git/trees/${encodeURIComponent(ref)}?recursive=1`), token, false, fetchImpl);
  if (typeof treeText !== "string") return { error: treeText.error };
  let tree: { tree?: { path?: string; type?: string; size?: number }[]; truncated?: boolean };
  try {
    tree = JSON.parse(treeText) as typeof tree;
  } catch {
    return { error: "GitHub did not return the file list." };
  }
  const files: GitFile[] = (tree.tree ?? [])
    .filter((item) => item.type === "blob" && typeof item.path === "string" && inScope(item.path, target.path))
    .map((item) => ({ path: item.path as string, size: item.size ?? 0 }));
  if (files.length === 0) return { error: "That repository has no files to cast." };

  const used = new Set<string>();
  const modules: GitModule[] = [];
  let skipped = 0;
  let reads = 0;
  const read = async (path: string) => {
    if (reads >= 60) return { error: "Stopped after 60 files.", status: 0 };
    reads += 1;
    return githubText(contentUrl(target, path, ref), token, true, fetchImpl);
  };
  const blurb = (file: string, how: string) =>
    `Read ${file} from github.com/${target.owner}/${target.repo}. ${how} The cast ran in this browser.`;

  for (const file of files.filter((item) => item.path === "foundry.json" || item.path.endsWith("/foundry.json"))) {
    if (modules.length >= MAX_MODULES) break;
    const manifestText = await read(file.path);
    if (typeof manifestText !== "string") continue;
    const manifest = parseGitManifest(manifestText);
    if ("error" in manifest) continue;
    const source = await read(manifest.source);
    const testsText = await read(manifest.tests);
    if (typeof source !== "string" || typeof testsText !== "string") continue;
    used.add(manifest.source);
    used.add(manifest.tests);
    modules.push({
      name: manifest.name || fileName(manifest.source),
      source,
      testsText,
      security: input.security || manifest.security === true,
      file: manifest.source,
      blurb: blurb(manifest.source, `Tests came from ${manifest.tests}.`),
    });
  }

  const tests = new Set(files.filter((item) => testFile(item.path)).map((item) => item.path));
  const sources = files
    .filter((item) => sourceFile(item.path) && item.size <= MAX_FILE && !used.has(item.path))
    .sort((a, b) => rank(a.path, a.size) - rank(b.path, b.size));

  for (const file of sources) {
    if (modules.length >= MAX_MODULES || reads >= 60) break;
    const testsPath = pairFor(file.path, tests);
    if (!testsPath) continue;
    const source = await read(file.path);
    const testsText = await read(testsPath);
    if (typeof source !== "string" || typeof testsText !== "string") {
      skipped += 1;
      continue;
    }
    used.add(file.path);
    modules.push({
      name: fileName(file.path),
      source,
      testsText,
      security: input.security || /security|vault/i.test(file.path),
      file: file.path,
      blurb: blurb(file.path, `Tests came from ${testsPath}.`),
    });
  }

  for (const file of sources) {
    if (modules.length >= MAX_MODULES || reads >= 60) break;
    if (used.has(file.path)) continue;
    const lang = languageOf(file.path);
    if (!lang) {
      skipped += 1;
      continue;
    }
    const source = await read(file.path);
    if (typeof source !== "string") {
      skipped += 1;
      continue;
    }
    if (importsForeign(source, lang)) {
      skipped += 1;
      continue;
    }
    const generated =
      lang === "javascript"
        ? testsFromSource(source)
        : lang === "typescript"
          ? testsFromSource(prepareTypeScript(source))
          : await probeModule(lang, source);
    if (generated.length === 0) {
      skipped += 1;
      continue;
    }
    modules.push({
      name: fileName(file.path),
      source,
      testsText: JSON.stringify({ tests: generated }),
      security: input.security || /security|vault/i.test(file.path),
      file: file.path,
      blurb: blurb(file.path, "Tests were locked from the file's current behavior."),
    });
  }

  if (modules.length === 0) {
    return {
      error: skipped
        ? "No file in that repo can be cast. JavaScript, TypeScript, Python, Ruby, PHP, Lua, and Perl are supported. Other files are skipped."
        : "No JavaScript file in that repo can be cast.",
    };
  }
  return { modules, skipped };
}
