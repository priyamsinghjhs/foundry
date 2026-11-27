import type { HistoricalPr, Rename, Repo } from "./corpus.ts";
import { grade } from "./factory.ts";
import { languageOf } from "./languages.ts";
import type { Expectation, TestCase } from "./types.ts";

export const SAMPLE_SOURCE = `function quota(used, limit) {
  if (limit <= 0) throw new Error("limit");
  const left = limit - used;
  if (left < 0) throw new Error("over");
  return left;
}

function label(left) {
  if (left === 0) return "empty";
  if (left < 0) return "over";
  return "open";
}
`;

export const SAMPLE_TESTS = `{
  "name": "Quota",
  "specs": {
    "quota": "Remaining quota is limit minus used. A limit of zero or less throws an Error whose message includes limit. A negative remainder throws an Error whose message includes over.",
    "label": "Zero remaining is empty, a negative remainder is over, and any positive remainder is open."
  },
  "tests": [
    { "id": "left", "fn": "quota", "args": [2, 10], "expect": { "kind": "value", "value": 8 } },
    { "id": "exact", "fn": "quota", "args": [10, 10], "expect": { "kind": "value", "value": 0 } },
    { "id": "zero-limit", "fn": "quota", "args": [0, 0], "expect": { "kind": "throw", "includes": "limit" } },
    { "id": "over", "fn": "quota", "args": [3, 2], "expect": { "kind": "throw", "includes": "over" } },
    { "id": "empty", "fn": "label", "args": [0], "expect": { "kind": "value", "value": "empty" } },
    { "id": "neg", "fn": "label", "args": [-1], "expect": { "kind": "value", "value": "over" } },
    { "id": "open", "fn": "label", "args": [4], "expect": { "kind": "value", "value": "open" } }
  ],
  "proposals": [
    { "id": "prop-exact", "fn": "quota", "args": [5, 5], "expect": { "kind": "value", "value": 0 } },
    { "id": "prop-dup", "fn": "quota", "args": [2, 10], "expect": { "kind": "value", "value": 8 } },
    { "id": "prop-wrong", "fn": "quota", "args": [2, 10], "expect": { "kind": "value", "value": 1 } }
  ]
}
`;

export function normalizeSource(source: string): string {
  const trimmed = source.replace(/^\uFEFF/, "").trim();
  if (/\bexports\s*\./.test(trimmed)) return `${trimmed}\n`;
  const body = trimmed
    .replace(/export\s+default\s+function\s+/g, "function ")
    .replace(/export\s+function\s+/g, "function ")
    .replace(/export\s+(const|let|var)\s+/g, "$1 ");
  const names = [...body.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]);
  const unique = [...new Set(names)];
  if (unique.length === 0) return `${body}\n`;
  return `${body}\n${unique.map((name) => `exports.${name} = ${name};`).join("\n")}\n`;
}

function slug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return cleaned || "local";
}

function parseExpect(value: unknown, id: string): Expectation {
  if (!value || typeof value !== "object") throw new Error(`Test ${id} is missing expect.`);
  const row = value as Record<string, unknown>;
  if (row.kind === "throw") {
    if (typeof row.includes !== "string" || !row.includes) {
      throw new Error(`Test ${id} throw expect needs a string includes.`);
    }
    return { kind: "throw", includes: row.includes };
  }
  if (row.kind === "value" && "value" in row) return { kind: "value", value: row.value };
  throw new Error(`Test ${id} expect.kind must be "value" or "throw".`);
}

function parseCase(value: unknown, index: number): TestCase {
  if (!value || typeof value !== "object") throw new Error(`Test ${index + 1} is not an object.`);
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" && row.id ? row.id : `t${index + 1}`;
  if (typeof row.fn !== "string" || !row.fn) throw new Error(`Test ${id} is missing fn.`);
  if (!Array.isArray(row.args)) throw new Error(`Test ${id} args must be an array.`);
  return { id, fn: row.fn, args: row.args, expect: parseExpect(row.expect, id) };
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((item) => typeof item === "string");
}

export function parseLocalTests(text: string): {
  name?: string;
  security?: boolean;
  specs?: Record<string, string>;
  tests: TestCase[];
  proposals?: TestCase[];
  prs?: HistoricalPr[];
} {
  const data: unknown = JSON.parse(text);
  if (Array.isArray(data)) return { tests: data.map(parseCase) };
  if (!data || typeof data !== "object" || !Array.isArray((data as { tests?: unknown }).tests)) {
    throw new Error("Tests must be a JSON array, or an object with a tests array.");
  }
  const row = data as Record<string, unknown>;
  const tests = row.tests as unknown[];
  return {
    name: typeof row.name === "string" ? row.name : undefined,
    security: row.security === true,
    specs: isStringRecord(row.specs) ? row.specs : undefined,
    tests: tests.map(parseCase),
    proposals: Array.isArray(row.proposals) ? row.proposals.map(parseCase) : undefined,
    prs: Array.isArray(row.prs) ? (row.prs as HistoricalPr[]) : undefined,
  };
}

function noiseProposals(tests: TestCase[]): TestCase[] {
  const first = tests[0];
  if (!first) return [];
  const duplicate: TestCase = { ...first, id: `${first.id}-dup` };
  const wrong: TestCase =
    first.expect.kind === "value"
      ? {
          ...first,
          id: `${first.id}-wrong`,
          expect: { kind: "value", value: first.expect.value === 0 ? 1 : 0 },
        }
      : { ...first, id: `${first.id}-wrong`, expect: { kind: "value", value: null } };
  return [duplicate, wrong];
}

function renamesFrom(source: string, id: string): Rename[] {
  const renames: Rename[] = [];
  for (const match of source.matchAll(/^exports\.(\w+) = \1;/gm)) {
    const name = match[1];
    renames.push({
      id: `${id}-rename-${name}`,
      exportLine: `exports.${name} = ${name};`,
      nextExport: `exports.${name}Next = ${name};`,
      issue: `Callers still import ${name}, which is no longer exported after the rename. Existing callers have to keep working.`,
      withheld: `Re-export ${name} next to the renamed ${name}Next binding.`,
    });
  }
  return renames.slice(0, 4);
}

export async function prepareLocal(input: {
  name: string;
  source: string;
  testsText: string;
  security: boolean;
  file?: string;
  blurb?: string;
}): Promise<{ repo: Repo } | { error: string }> {
  let draft: ReturnType<typeof parseLocalTests>;
  try {
    draft = parseLocalTests(input.testsText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: message.includes("JSON") ? message : `Could not read tests. ${message}` };
  }
  if (draft.tests.length === 0) return { error: "Add at least one hidden test before casting." };
  const lang = languageOf(input.file ?? "") ?? "javascript";
  const source =
    lang === "javascript" ? normalizeSource(input.source) : input.source.trim() ? `${input.source.replace(/^\uFEFF/, "").trim()}\n` : "";
  if (!source.trim()) return { error: "Add the module source first." };
  const outcomes = await grade(source, draft.tests, lang);
  const failed = outcomes.filter((outcome) => !outcome.pass);
  if (failed.length) {
    return {
      error: `Baseline is not green, so this module cannot be locked. ${failed
        .slice(0, 4)
        .map((outcome) => `${outcome.id}: ${outcome.detail}`)
        .join(" · ")}`,
    };
  }
  const name = (input.name || draft.name || "Local").trim() || "Local";
  const id = slug(name);
  const specs = { ...(draft.specs ?? {}) };
  for (const test of draft.tests) {
    if (!specs[test.fn]) specs[test.fn] = `Behavior of ${test.fn} is locked by the tests on this device.`;
  }
  const repo: Repo = {
    id,
    name,
    file: input.file?.trim() || `src/${id}.js`,
    blurb: input.blurb?.trim() || "Loaded from this device. Casting did not leave the browser.",
    license: "MIT",
    security: input.security || draft.security === true,
    source,
    tests: draft.tests,
    specs,
    proposals: draft.proposals ?? noiseProposals(draft.tests),
    prs: draft.prs ?? [],
    renames: renamesFrom(source, id),
  };
  return { repo };
}
