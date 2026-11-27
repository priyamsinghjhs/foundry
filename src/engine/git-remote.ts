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

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);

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
    return { error: "Only a public github.com repository can be read from the browser." };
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
    return { error: "Use the repository address, or a blob link to the source file." };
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

async function readGitHubFile(
  target: GitHubTarget,
  path: string,
  fetchImpl: typeof fetch,
): Promise<string | { error: string }> {
  const url = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}?ref=${encodeURIComponent(target.ref)}`;
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { Accept: "application/vnd.github.raw" } });
  } catch {
    return { error: "The browser could not reach GitHub." };
  }
  if (response.status === 404) return { error: `GitHub has no file at ${path}.` };
  if (response.status === 403) {
    return { error: "GitHub refused the read. Public repositories only, and the hourly limit may be used up." };
  }
  if (!response.ok) return { error: `GitHub returned ${response.status} for ${path}.` };
  return response.text();
}

export async function loadGitModule(
  input: {
    repo: string;
    sourcePath?: string;
    testsPath?: string;
    security: boolean;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { name: string; source: string; testsText: string; security: boolean; file: string; blurb: string }
  | { error: string }
> {
  const target = parseGitHubTarget(input.repo);
  if ("error" in target) return target;
  let sourcePath = input.sourcePath?.trim() ?? "";
  let testsPath = input.testsPath?.trim() ?? "";
  let name = target.repo;
  let security = input.security;
  if (!sourcePath && target.path && /\.(mjs|cjs|js)$/i.test(target.path)) sourcePath = target.path;
  if (!sourcePath || !testsPath) {
    const manifestText = await readGitHubFile(target, "foundry.json", fetchImpl);
    if (typeof manifestText !== "string") {
      if (!sourcePath || !testsPath) {
        return {
          error: `${manifestText.error} Add a foundry.json, or fill both the source path and the tests path.`,
        };
      }
    } else {
      const manifest = parseGitManifest(manifestText);
      if ("error" in manifest) return manifest;
      if (!sourcePath) sourcePath = manifest.source;
      if (!testsPath) testsPath = manifest.tests;
      if (manifest.name) name = manifest.name;
      if (!input.security && manifest.security) security = true;
    }
  }
  const source = await readGitHubFile(target, sourcePath, fetchImpl);
  if (typeof source !== "string") return source;
  const testsText = await readGitHubFile(target, testsPath, fetchImpl);
  if (typeof testsText !== "string") return testsText;
  return {
    name,
    source,
    testsText,
    security,
    file: sourcePath,
    blurb: `Read from github.com/${target.owner}/${target.repo}. The cast ran in this browser.`,
  };
}
