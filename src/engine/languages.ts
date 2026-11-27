import { transform } from "sucrase";
import type { TestCase } from "./types.ts";

export const LANGUAGES = ["javascript", "typescript", "python", "ruby", "php", "lua", "perl"] as const;
export type Lang = (typeof LANGUAGES)[number];

const BY_EXT: Record<string, Lang> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  rb: "ruby",
  php: "php",
  lua: "lua",
  pl: "perl",
  pm: "perl",
};

export function languageOf(file: string): Lang | null {
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXT[ext] ?? null;
}

export function prepareTypeScript(source: string): string {
  const compiled = transform(source, { transforms: ["typescript"], disableESTransforms: true }).code;
  const body = compiled
    .replace(/export\s+default\s+function\s+/g, "function ")
    .replace(/export\s+function\s+/g, "function ")
    .replace(/export\s+(const|let|var)\s+/g, "$1 ");
  const names = [...body.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]);
  const unique = [...new Set(names)];
  if (unique.length === 0) return `${body}\n`;
  return `${body}\n${unique.map((name) => `exports.${name} = ${name};`).join("\n")}\n`;
}

export type CallResult = {
  threw: boolean;
  value: unknown;
  message: string;
  missing?: boolean;
  loadError?: string;
};

type Call = { id: string; fn: string; args: unknown[] };

function isNode(): boolean {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

const PY_DRIVER = `
import json
req = json.loads(payload_json)
ns = {}
out = []
try:
    exec(req["source"], ns)
except Exception as exc:
    err = str(exc)
    tests = req["tests"] or [{}]
    for _test in tests:
        out.append({"loadError": err})
    print(json.dumps(out))
    raise SystemExit
for test in req["tests"]:
    fn = ns.get(test["fn"])
    if not callable(fn):
        out.append({"missing": True})
        continue
    try:
        value = fn(*test["args"])
        json.dumps(value)
        out.append({"threw": False, "value": value, "message": ""})
    except Exception as exc:
        out.append({"threw": True, "value": None, "message": str(exc)})
print(json.dumps(out))
`;

let pyodidePromise: Promise<{ runPython: (code: string) => unknown; globals: { set: (key: string, value: string) => void } }> | null =
  null;

async function browserPython(source: string, calls: Call[]): Promise<CallResult[] | { error: string }> {
  try {
    if (!pyodidePromise) {
      pyodidePromise = import(
        /* @vite-ignore */ "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.mjs"
      ).then((mod: { loadPyodide: (opts: { indexURL: string }) => Promise<{ runPython: (code: string) => unknown; globals: { set: (key: string, value: string) => void } }> }) =>
        mod.loadPyodide({ indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/" }),
      );
    }
    const pyodide = await pyodidePromise;
    pyodide.globals.set("payload_json", JSON.stringify({ source, tests: calls }));
    const text = String(pyodide.runPython(PY_DRIVER));
    return JSON.parse(text) as CallResult[];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `Python could not start in this browser (${message}).` };
  }
}

async function hostCall(lang: Exclude<Lang, "javascript" | "typescript">, source: string, calls: Call[]): Promise<CallResult[] | { error: string }> {
  if (lang === "python" && isNode()) {
    const { spawnSync } = await import(/* @vite-ignore */ "node:child_process");
    const run = spawnSync("python3", ["-c", "import json,sys\npayload_json=sys.stdin.read()\n" + PY_DRIVER], {
      input: JSON.stringify({ source, tests: calls }),
      encoding: "utf8",
      timeout: 8000,
    });
    if (run.error) {
      const missing = (run.error as NodeJS.ErrnoException).code === "ENOENT";
      return { error: missing ? "Python needs the open-source python3 interpreter on this device." : run.error.message };
    }
    const text = (run.stdout || "").trim();
    if (!text) return { error: (run.stderr || "python3 produced no result.").trim() };
    try {
      return JSON.parse(text.split("\n").pop() ?? text) as CallResult[];
    } catch {
      return { error: "python3 returned an unreadable result." };
    }
  }
  const { runForeign } = await import("./foreign-run.ts");
  if (lang === "python") return browserPython(source, calls);
  return runForeign(lang, source, calls, isNode());
}

export async function callAll(lang: Lang, source: string, calls: Call[]): Promise<{ results: CallResult[] } | { error: string }> {
  if (lang === "javascript" || lang === "typescript") return { error: "JavaScript is executed directly." };
  const foreign = await hostCall(lang, source, calls);
  if (!Array.isArray(foreign)) return foreign;
  return { results: foreign };
}

export async function syntaxOk(lang: Lang, source: string): Promise<boolean> {
  if (lang === "javascript" || lang === "typescript") return true;
  const checked = await callAll(lang, source, []);
  if ("error" in checked) return false;
  return !checked.results.some((row) => row.loadError);
}

const WORD_FLIP: Record<string, string> = { and: "or", or: "and" };
const SYMBOL_FLIP: [string, string][] = [
  ["===", "!=="],
  ["!==", "==="],
  ["==", "!="],
  ["!=", "=="],
  ["<=", "<"],
  [">=", ">"],
  ["<", "<="],
  [">", ">="],
  ["&&", "||"],
  ["||", "&&"],
  ["+", "-"],
  ["-", "+"],
  ["*", "/"],
  ["/", "*"],
];

export type ForeignSite = {
  start: number;
  end: number;
  original: string;
  next: string;
  fn: string;
  from: string;
  to: string;
};

function ranges(source: string, lang: Lang): { name: string; start: number; end: number }[] {
  if (lang === "python") return indentRanges(source, /^def\s+([A-Za-z_]\w*)\s*\(/);
  if (lang === "ruby") return endRanges(source, /^def\s+([A-Za-z_]\w*)\b/);
  if (lang === "lua") return endRanges(source, /^function\s+([A-Za-z_]\w*)\s*\(/);
  if (lang === "php" || lang === "perl" || lang === "typescript") {
    const pattern =
      lang === "perl"
        ? /\bsub\s+([A-Za-z_]\w*)\s*\{/g
        : /\bfunction\s+([A-Za-z_]\w*)\s*\([^)]*\)\s*(?::[^{]+)?\{/g;
    return braceRanges(source, pattern);
  }
  return [];
}

function lineStarts(source: string): { line: string; start: number }[] {
  const lines = source.split("\n");
  let at = 0;
  return lines.map((line) => {
    const start = at;
    at += line.length + 1;
    return { line, start };
  });
}

function indentRanges(source: string, pattern: RegExp): { name: string; start: number; end: number }[] {
  const lines = lineStarts(source);
  const found: { name: string; start: number; end: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].line.match(pattern);
    if (!match) continue;
    let endLine = i + 1;
    while (endLine < lines.length && (lines[endLine].line.trim() === "" || /^\s/.test(lines[endLine].line))) endLine++;
    const end = endLine >= lines.length ? source.length : lines[endLine].start - 1;
    found.push({ name: match[1], start: lines[i].start + lines[i].line.length, end: Math.max(end, lines[i].start + lines[i].line.length) });
  }
  return found;
}

function endRanges(source: string, pattern: RegExp): { name: string; start: number; end: number }[] {
  const lines = lineStarts(source);
  const found: { name: string; start: number; end: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].line.match(pattern);
    if (!match) continue;
    let endLine = i + 1;
    while (endLine < lines.length && lines[endLine].line.trim() !== "end") endLine++;
    const end = endLine >= lines.length ? source.length : lines[endLine].start - 1;
    found.push({ name: match[1], start: lines[i].start + lines[i].line.length, end });
  }
  return found;
}

function braceRanges(source: string, pattern: RegExp): { name: string; start: number; end: number }[] {
  const found: { name: string; start: number; end: number }[] = [];
  for (const match of source.matchAll(pattern)) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let end = open;
    for (let i = open; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    found.push({ name: match[1], start: open, end });
  }
  return found;
}

function inString(source: string, index: number): boolean {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < index; i++) {
    const char = source[i];
    if (char === "\\") {
      i++;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
  }
  return quote !== null;
}

export function foreignMutationSites(source: string, lang: Lang): ForeignSite[] {
  const blocks = ranges(source, lang);
  const sites: ForeignSite[] = [];
  for (const block of blocks) {
    const slice = source.slice(block.start, block.end);
    for (let i = 0; i < slice.length && sites.length < 12; i++) {
      const at = block.start + i;
      if (inString(source, at)) continue;
      const word = slice.slice(i).match(/^(and|or)\b/);
      if (word && WORD_FLIP[word[1]] && (lang === "python" || lang === "lua" || lang === "perl" || lang === "ruby")) {
        const from = word[1];
        sites.push({
          start: at,
          end: at + from.length,
          original: from,
          next: WORD_FLIP[from],
          fn: block.name,
          from,
          to: WORD_FLIP[from],
        });
        continue;
      }
      for (const [from, to] of SYMBOL_FLIP) {
        if (!slice.startsWith(from, i)) continue;
        if (from === "-" && /[\w)\]]/.test(slice[i - 1] ?? "") === false) break;
        if ((from === "===" || from === "!==") && lang === "python") break;
        sites.push({ start: at, end: at + from.length, original: from, next: to, fn: block.name, from, to });
        break;
      }
    }
  }
  return sites;
}

export function foreignFunctionBody(source: string, name: string, lang: Lang): { start: number; end: number } | null {
  const block = ranges(source, lang).find((item) => item.name === name);
  if (!block) return null;
  return { start: block.start, end: block.end };
}

export function unimplementedBody(lang: Lang): string {
  if (lang === "python") return '\n    raise RuntimeError("unimplemented")\n';
  if (lang === "ruby") return '\n  raise "unimplemented"\n';
  if (lang === "lua") return '\n  error("unimplemented")\n';
  if (lang === "php") return '{ throw new Exception("unimplemented"); }';
  if (lang === "perl") return '{ die "unimplemented"; }';
  return '{ throw new Error("unimplemented"); }';
}

function signatures(source: string, lang: Lang): { name: string; arity: number }[] {
  const pattern =
    lang === "python"
      ? /^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm
      : lang === "ruby"
        ? /^def\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?/gm
        : lang === "perl"
          ? /\bsub\s+([A-Za-z_]\w*)\s*(?:\{|\(([^)]*)\))/g
          : /\bfunction\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g;
  const found: { name: string; arity: number }[] = [];
  for (const match of source.matchAll(pattern)) {
    const params = (match[2] ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item && !item.startsWith("*") && !item.startsWith("&") && !item.startsWith("..."));
    found.push({ name: match[1], arity: Math.min(3, params.length) });
  }
  return found;
}

function samples(arity: number): unknown[][] {
  if (arity <= 0) return [[]];
  if (arity === 1) return [0, 1, -1, 2, 10, "a", true].map((value) => [value]);
  if (arity === 2) {
    const out: unknown[][] = [];
    for (const left of [0, 1, 2, -1, 10, 5]) for (const right of [0, 1, 10, 2, 5]) out.push([left, right]);
    return out;
  }
  const out: unknown[][] = [];
  for (const a of [0, 1, 2]) for (const b of [0, 1, 10]) out.push([a, b, false]);
  return out;
}

export async function probeModule(lang: Lang, source: string): Promise<TestCase[]> {
  const fns = signatures(source, lang);
  if (fns.length === 0) return [];
  const calls: Call[] = [];
  for (const fn of fns) {
    let n = 0;
    for (const args of samples(fn.arity)) {
      n += 1;
      calls.push({ id: `${fn.name}-${n}`, fn: fn.name, args });
      if (n >= 8) break;
    }
  }
  const ran = await callAll(lang, source, calls);
  if ("error" in ran) return [];
  const tests: TestCase[] = [];
  ran.results.forEach((row, index) => {
    const call = calls[index];
    if (!call || row.missing || row.loadError) return;
    if (row.threw) {
      if (!row.message) return;
      tests.push({ id: call.id, fn: call.fn, args: call.args, expect: { kind: "throw", includes: row.message.slice(0, 48) } });
      return;
    }
    if (row.value === undefined || typeof row.value === "function") return;
    try {
      JSON.stringify(row.value);
    } catch {
      return;
    }
    tests.push({ id: call.id, fn: call.fn, args: call.args, expect: { kind: "value", value: row.value } });
  });
  const perFn = new Map<string, TestCase[]>();
  for (const test of tests) {
    const list = perFn.get(test.fn) ?? [];
    const values = list.filter((item) => item.expect.kind === "value").length;
    const thrown = list.length - values;
    if (test.expect.kind === "value" && values >= 4) continue;
    if (test.expect.kind === "throw" && thrown >= 2) continue;
    list.push(test);
    perFn.set(test.fn, list);
  }
  return [...perFn.values()].flat().slice(0, 12);
}
