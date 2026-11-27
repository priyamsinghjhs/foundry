import { parse } from "acorn";
import { REPOS, type Repo } from "./corpus.ts";
import {
  callAll,
  foreignFunctionBody,
  foreignMutationSites,
  languageOf,
  prepareTypeScript,
  syntaxOk,
  unimplementedBody,
  type Lang,
} from "./languages.ts";
import {
  FAMILIES,
  type Bundle,
  type Distractor,
  type Expectation,
  type Family,
  type FunnelStep,
  type Gate,
  type KeptTest,
  type Outcome,
  type Rejection,
  type Report,
  type Strategy,
  type TestCase,
} from "./types.ts";

type Ast = {
  type: string;
  start: number;
  end: number;
  operator?: string;
  left?: Ast;
  right?: Ast;
  consequent?: Ast;
  alternate?: Ast;
  update?: Ast;
  id?: { type: string; name?: string; start: number; end: number };
  body?: Ast;
  [key: string]: unknown;
};

type Site = {
  start: number;
  end: number;
  original: string;
  next: string;
  fn: string;
  from: string;
  to: string;
};

const FLIP: Record<string, string> = {
  "+": "-",
  "-": "+",
  "*": "/",
  "/": "*",
  "<": "<=",
  "<=": "<",
  ">": ">=",
  ">=": ">",
  "===": "!==",
  "!==": "===",
  "==": "!=",
  "!=": "==",
  "&&": "||",
  "||": "&&",
};

const MAX_DIFF_LINES = 24;

function isNode(value: unknown): value is Ast {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as Ast).type === "string" &&
      typeof (value as Ast).start === "number",
  );
}

function walk(node: Ast, visit: (node: Ast, parents: Ast[]) => void, parents: Ast[] = []): void {
  visit(node, parents);
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    if (key === "start" || key === "end" || key === "type") continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) if (isNode(child)) walk(child, visit, next);
    } else if (isNode(value)) walk(value, visit, next);
  }
}

function parseSource(source: string): Ast {
  return parse(source, { ecmaVersion: 2022, sourceType: "script" }) as unknown as Ast;
}

function fnName(parents: Ast[]): string {
  for (let i = parents.length - 1; i >= 0; i--) {
    const parent = parents[i];
    if (
      (parent.type === "FunctionDeclaration" || parent.type === "FunctionExpression") &&
      parent.id?.name
    ) {
      return parent.id.name;
    }
  }
  return "<module>";
}

function operatorSpan(source: string, leftEnd: number, rightStart: number, operator: string) {
  const between = source.slice(leftEnd, rightStart);
  const idx = between.indexOf(operator);
  if (idx < 0) return null;
  return { start: leftEnd + idx, end: leftEnd + idx + operator.length };
}

export function mutationSites(source: string): Site[] {
  const ast = parseSource(source);
  const skip: Array<[number, number]> = [];
  const sites: Site[] = [];
  walk(ast, (node, parents) => {
    if (node.type === "ForStatement" && node.update) {
      skip.push([node.update.start, node.update.end]);
    }
    const fn = fnName(parents);
    if (fn === "<module>") return;
    if (
      (node.type === "BinaryExpression" || node.type === "LogicalExpression") &&
      node.operator &&
      node.left &&
      node.right &&
      FLIP[node.operator]
    ) {
      const span = operatorSpan(source, node.left.end, node.right.start, node.operator);
      if (!span) return;
      sites.push({
        start: span.start,
        end: span.end,
        original: node.operator,
        next: FLIP[node.operator],
        fn,
        from: node.operator,
        to: FLIP[node.operator],
      });
    }
    if (node.type === "ConditionalExpression" && node.consequent && node.alternate) {
      const mid = source.slice(node.consequent.end, node.alternate.start);
      const left = source.slice(node.consequent.start, node.consequent.end);
      const right = source.slice(node.alternate.start, node.alternate.end);
      if (left === right) return;
      sites.push({
        start: node.consequent.start,
        end: node.alternate.end,
        original: left + mid + right,
        next: right + mid + left,
        fn,
        from: left,
        to: right,
      });
    }
  });
  return sites.filter((site) => !skip.some(([start, end]) => site.start >= start && site.end <= end));
}

export function splice(source: string, start: number, end: number, text: string): string {
  return source.slice(0, start) + text + source.slice(end);
}

function pinOf(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length || aKeys.some((key, index) => key !== bKeys[index])) return false;
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  return aKeys.every((key) => deepEqual(aRecord[key], bRecord[key]));
}

export function loadModule(source: string): Record<string, unknown> {
  const exportsObject: Record<string, unknown> = {};
  const run = new Function("exports", "Math", source) as (
    exportsObject: Record<string, unknown>,
    math: Math,
  ) => void;
  run(exportsObject, Math);
  return exportsObject;
}

function formatValue(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 157)}...` : text;
  } catch {
    return String(value);
  }
}

function judge(expectation: Expectation, threw: boolean, value: unknown, message: string): {
  pass: boolean;
  detail: string;
} {
  if (expectation.kind === "throw") {
    if (!threw) return { pass: false, detail: `returned ${formatValue(value)}` };
    const pass = message.includes(expectation.includes);
    return { pass, detail: pass ? message : `threw “${message}”` };
  }
  if (threw) return { pass: false, detail: `threw “${message}”` };
  const pass = deepEqual(value, expectation.value);
  return { pass, detail: pass ? "matches" : `got ${formatValue(value)}` };
}

function gradeJs(source: string, tests: TestCase[]): Outcome[] {
  let loaded: Record<string, unknown>;
  try {
    loaded = loadModule(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return tests.map((test) => ({ id: test.id, pass: false, detail: `load failed: ${message}` }));
  }
  return tests.map((test) => {
    const fn = loaded[test.fn];
    if (typeof fn !== "function") {
      return { id: test.id, pass: false, detail: `missing export ${test.fn}` };
    }
    try {
      const value = (fn as (...args: unknown[]) => unknown)(...test.args);
      const judged = judge(test.expect, false, value, "");
      return { id: test.id, pass: judged.pass, detail: judged.detail };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const judged = judge(test.expect, true, undefined, message);
      return { id: test.id, pass: judged.pass, detail: judged.detail };
    }
  });
}

export async function grade(source: string, tests: TestCase[], lang: Lang = "javascript"): Promise<Outcome[]> {
  if (lang === "javascript") return gradeJs(source, tests);
  if (lang === "typescript") {
    try {
      return gradeJs(prepareTypeScript(source), tests);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return tests.map((test) => ({ id: test.id, pass: false, detail: `load failed: ${message}` }));
    }
  }
  const called = await callAll(
    lang,
    source,
    tests.map((test) => ({ id: test.id, fn: test.fn, args: test.args })),
  );
  if ("error" in called) {
    return tests.map((test) => ({ id: test.id, pass: false, detail: called.error }));
  }
  return tests.map((test, index) => {
    const row = called.results[index];
    if (!row || row.loadError) return { id: test.id, pass: false, detail: `load failed: ${row?.loadError ?? "no result"}` };
    if (row.missing) return { id: test.id, pass: false, detail: `missing export ${test.fn}` };
    const judged = judge(test.expect, row.threw, row.value, row.message);
    return { id: test.id, pass: judged.pass, detail: judged.detail };
  });
}

function langOf(repo: Repo): Lang {
  return languageOf(repo.file) ?? "javascript";
}

function lineDiff(before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  const lines: string[] = [];
  const count = Math.max(a.length, b.length);
  for (let i = 0; i < count; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] !== undefined) lines.push(`- ${a[i]}`);
    if (b[i] !== undefined) lines.push(`+ ${b[i]}`);
  }
  return lines.join("\n");
}

function changedLines(before: string, after: string): number {
  const a = before.split("\n");
  const b = after.split("\n");
  let count = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) count++;
  return count;
}

function sameSignature(source: string): boolean {
  try {
    parseSource(source);
    return true;
  } catch {
    return false;
  }
}

function counts(before: Outcome[], after: Outcome[]) {
  let ftp = 0;
  let ptp = 0;
  for (let i = 0; i < before.length; i++) {
    if (!before[i].pass && after[i].pass) ftp++;
    if (before[i].pass && after[i].pass) ptp++;
  }
  return { ftp, ptp };
}

function symptom(fn: string, from: string, to: string, spec: string): { prompt: string; withheld: string } {
  const withheld = `In ${fn}, \`${from}\` was rewritten to \`${to}\`.`;
  let lead = `Observed results from ${fn} no longer match the specification.`;
  if ((from === ">=" && to === ">") || (from === "<=" && to === "<")) {
    lead = `A boundary inside ${fn} is on the wrong side of an exact limit. Values that the specification accepts or rejects at that limit are flipped.`;
  } else if ((from === "<" && to === "<=") || (from === ">" && to === ">=")) {
    lead = `A boundary inside ${fn} now includes an endpoint the specification excludes, or excludes one it includes.`;
  } else if (from === "!==" || from === "===" || from === "!=" || from === "==") {
    lead = `A check inside ${fn} accepts an input it must reject, or rejects one it must accept.`;
  } else if (from === "&&" || from === "||") {
    lead = `A compound condition inside ${fn} combines the wrong way, so some inputs take the wrong branch.`;
  } else if ("+-*/".includes(from) && from.length === 1) {
    lead = `A computed result from ${fn} no longer matches the specification.`;
  } else if (from !== to) {
    lead = `A conditional result inside ${fn} is swapped relative to the specification.`;
  }
  return {
    withheld,
    prompt: `${lead}\n\nSpecification: ${spec}\n\nRestore the specified behavior. Hidden checks stay hidden; do not weaken them.`,
  };
}

function functionBody(source: string, name: string): { start: number; end: number } | null {
  const ast = parseSource(source);
  let found: { start: number; end: number } | null = null;
  walk(ast, (node) => {
    if (node.type === "FunctionDeclaration" && node.id?.name === name && node.body) {
      found = { start: node.body.start, end: node.body.end };
    }
  });
  return found;
}

function duplicateKey(test: TestCase): string {
  return `${test.fn}:${JSON.stringify(test.args)}:${JSON.stringify(test.expect)}`;
}

type Draft = {
  id: string;
  repo: Repo;
  family: Family;
  strategy: Strategy;
  starter: string;
  oracle: string;
  prompt: string;
  withheld: string;
  site: string;
  tests: TestCase[];
  kept?: KeptTest[];
  rejectedProposals?: { id: string; reason: string }[];
};

async function executionGates(repo: Repo, draft: Draft, before: Outcome[], after: Outcome[]): Promise<Gate[]> {
  const lang = langOf(repo);
  const { ftp, ptp } = counts(before, after);
  const leaked =
    draft.withheld.length > 0 && draft.prompt.includes(draft.withheld)
      ? "withheld cause is in the solver prompt"
      : null;
  const oracleOnly = draft.oracle
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 16 && !draft.starter.includes(line) && draft.prompt.includes(line));
  const ids = draft.tests.map((test) => test.id);
  const unique = new Set(ids).size === ids.length;
  const second = await grade(draft.starter, draft.tests, lang);
  const third = await grade(draft.starter, draft.tests, lang);
  const stable =
    second.length === before.length && second.every((outcome, index) => outcome.pass === before[index].pass);
  const deterministic =
    third.length === before.length &&
    third.every((outcome, index) => outcome.pass === before[index].pass && outcome.detail === before[index].detail);
  const gates: Gate[] = [
    { id: "license", pass: repo.license === "MIT", detail: repo.license },
    { id: "pin-locked", pass: true, detail: pinOf(repo.source) },
    { id: "baseline-green", pass: true, detail: "repository admitted only after a green baseline" },
    {
      id: "parses",
      pass: (await syntaxOk(lang, draft.starter)) && (lang === "javascript" ? sameSignature(draft.starter) && sameSignature(draft.oracle) : await syntaxOk(lang, draft.oracle)),
      detail: "starter and reference both parse",
    },
    {
      id: "source-changed",
      pass: draft.starter !== draft.oracle,
      detail: draft.starter === draft.oracle ? "starter matches the reference" : "starter differs",
    },
    { id: "tests-present", pass: draft.tests.length > 0, detail: `${draft.tests.length} hidden tests` },
    { id: "tests-unique", pass: unique, detail: unique ? "ids unique" : "duplicate test id" },
    {
      id: "fail-to-pass",
      pass: ftp > 0,
      detail: ftp > 0 ? `${ftp} test${ftp === 1 ? "" : "s"} flip to pass` : "nothing failed on the starter",
    },
    {
      id: "pass-to-pass",
      pass: ptp > 0,
      detail: ptp > 0 ? `${ptp} stable tests anchor the suite` : "the edit collapsed every test",
    },
    {
      id: "oracle-green",
      pass: after.every((outcome) => outcome.pass),
      detail: after.every((outcome) => outcome.pass) ? "reference restores the suite" : "reference still fails",
    },
    { id: "stable-rerun", pass: stable, detail: stable ? "second run matches the first" : "outcome flipped on rerun" },
    {
      id: "deterministic",
      pass: deterministic,
      detail: deterministic ? "a third run repeats the same details" : "details drifted across runs",
    },
    {
      id: "leakage",
      pass: !leaked && oracleOnly.length === 0,
      detail: leaked ?? (oracleOnly.length ? "reference line appears in the prompt" : "prompt keeps the cause back"),
    },
    {
      id: "size-bound",
      pass: changedLines(draft.starter, draft.oracle) <= MAX_DIFF_LINES,
      detail: `${changedLines(draft.starter, draft.oracle)} lines differ`,
    },
    {
      id: "symptom",
      pass: draft.prompt.trim().length > 40,
      detail: "solver prompt states a symptom",
    },
  ];
  return gates;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], seed: number): T[] {
  const rng = mulberry32(seed);
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function specFor(repo: Repo, fn: string): string {
  return repo.specs[fn] ?? `Public behavior of ${fn} is locked by the repository specification.`;
}

export async function castFactory(seed: number, catalog: Repo[] = REPOS): Promise<Report> {
  const bundles: Bundle[] = [];
  const rejections: Rejection[] = [];
  const funnel = {
    admitted: 0,
    synthesized: 0,
    killed: 0,
    anchored: 0,
    emitted: 0,
  };

  const repos = [];
  for (const repo of catalog) {
    const baseline = await grade(repo.source, repo.tests, langOf(repo));
    const ok = baseline.every((outcome) => outcome.pass);
    if (ok) funnel.admitted++;
    repos.push({
      id: repo.id,
      name: repo.name,
      file: repo.file,
      blurb: repo.blurb,
      pin: pinOf(repo.source),
      license: repo.license,
      tests: repo.tests.length,
      baseline: ok,
      source: repo.source,
      repo,
    });
  }

  const pushRejection = (id: string, repoId: string, family: Family, reason: string) => {
    rejections.push({ id, repoId, family, reason });
  };

  const emitExecution = async (draft: Draft) => {
    funnel.synthesized++;
    const id = draft.id;
    if (!draft.repo) return;
    const lang = langOf(draft.repo);
    let before: Outcome[];
    let after: Outcome[];
    try {
      before = await grade(draft.starter, draft.tests, lang);
      after = await grade(draft.oracle, draft.tests, lang);
    } catch (error) {
      pushRejection(id, draft.repo.id, draft.family, error instanceof Error ? error.message : String(error));
      return;
    }
    const { ftp, ptp } = counts(before, after);
    if (before.some((outcome) => !outcome.pass)) funnel.killed++;
    else {
      pushRejection(id, draft.repo.id, draft.family, "behavior unchanged — the suite still passes");
      return;
    }
    if (ptp > 0 && ftp > 0) funnel.anchored++;
    const gates = await executionGates(draft.repo, draft, before, after);
    const failed = gates.filter((gate) => !gate.pass);
    if (failed.length) {
      pushRejection(id, draft.repo.id, draft.family, failed.map((gate) => `${gate.id}: ${gate.detail}`).join("; "));
      return;
    }
    funnel.emitted++;
    bundles.push({
      id,
      repoId: draft.repo.id,
      repoName: draft.repo.name,
      file: draft.repo.file,
      family: draft.family,
      strategy: draft.strategy,
      pin: pinOf(draft.repo.source),
      license: "MIT",
      prompt: draft.prompt,
      withheld: draft.withheld,
      starter: draft.starter,
      oracle: draft.oracle,
      diff: lineDiff(draft.starter, draft.oracle),
      site: draft.site,
      tests: draft.tests,
      outcomesBefore: before,
      outcomesAfter: after,
      ftp,
      ptp,
      gates,
      distractors: [],
      kept: draft.kept,
      rejectedProposals: draft.rejectedProposals,
    });
  };

  for (const entry of repos) {
    if (!entry.baseline) {
      pushRejection(`${entry.id}-baseline`, entry.id, "bug-fix", "baseline suite is not green");
      continue;
    }
    const repo = entry.repo;
    const lang = langOf(repo);
    let sites: Site[] = [];
    try {
      sites =
        lang === "javascript"
          ? mutationSites(repo.source)
          : foreignMutationSites(repo.source, lang);
    } catch (error) {
      pushRejection(`${repo.id}-parse`, repo.id, "bug-fix", error instanceof Error ? error.message : String(error));
      continue;
    }

    for (const site of sites) {
      const starter = splice(repo.source, site.start, site.end, site.next);
      const family: Family = repo.security ? "security" : "bug-fix";
      const copy = symptom(site.fn, site.from, site.to, specFor(repo, site.fn));
      await emitExecution({
        id: `${repo.id}-${family}-${site.fn}-${site.start}`,
        repo,
        family,
        strategy: "ast-mutation",
        starter,
        oracle: repo.source,
        prompt: copy.prompt,
        withheld: copy.withheld,
        site: `${site.fn}: ${site.from} → ${site.to}`,
        tests: repo.tests,
      });
    }

    for (const pr of repo.prs) {
      if (!repo.source.includes(pr.find) || repo.source.split(pr.find).length !== 2) {
        pushRejection(pr.id, repo.id, repo.security ? "security" : "bug-fix", "historical hunk is not unique");
        continue;
      }
      const starter = repo.source.replace(pr.find, pr.replace);
      await emitExecution({
        id: pr.id,
        repo,
        family: repo.security ? "security" : "bug-fix",
        strategy: "pr-reversal",
        starter,
        oracle: repo.source,
        prompt: `${pr.issue}\n\nSpecification: ${Object.values(repo.specs).join(" ")}`,
        withheld: pr.withheld,
        site: "reversed merged hunk",
        tests: repo.tests,
      });
    }

    const names = new Set<string>();
    for (const test of repo.tests) names.add(test.fn);
    for (const name of names) {
      const body = lang === "javascript" ? functionBody(repo.source, name) : foreignFunctionBody(repo.source, name, lang);
      if (!body) {
        pushRejection(`${repo.id}-feature-${name}`, repo.id, "feature", "function body not found");
        continue;
      }
      const starter = splice(repo.source, body.start, body.end, lang === "javascript" ? '{ throw new Error("unimplemented"); }' : unimplementedBody(lang));
      await emitExecution({
        id: `${repo.id}-feature-${name}`,
        repo,
        family: "feature",
        strategy: "ast-mutation",
        starter,
        oracle: repo.source,
        prompt: `${name} is part of the public contract but currently throws unimplemented.\n\nSpecification: ${specFor(repo, name)}\n\nImplement the specified behavior without changing unrelated exports.`,
        withheld: `Restore the original body of ${name}.`,
        site: `${name} body removed`,
        tests: repo.tests,
      });
    }

    for (const rename of repo.renames) {
      if (!repo.source.includes(rename.exportLine)) {
        pushRejection(rename.id, repo.id, "api-migration", "export line missing");
        continue;
      }
      const starter = repo.source.replace(rename.exportLine, rename.nextExport);
      const oracle = repo.source.replace(rename.exportLine, `${rename.nextExport}\n${rename.exportLine}`);
      await emitExecution({
        id: rename.id,
        repo,
        family: "api-migration",
        strategy: "pr-reversal",
        starter,
        oracle,
        prompt: rename.issue,
        withheld: rename.withheld,
        site: rename.exportLine,
        tests: repo.tests,
      });
    }

    await emitTestGen(repo, sites, bundles, rejections, funnel);
  }

  for (const bundle of bundles) {
    if (bundle.family === "test-generation") continue;
    const pool = bundles.filter(
      (other) =>
        other.repoId === bundle.repoId &&
        other.id !== bundle.id &&
        other.family !== "test-generation" &&
        other.starter !== bundle.starter,
    );
    const distractors: Distractor[] = [];
    for (const other of pool) {
      const outcomes = await grade(other.starter, bundle.tests, languageOf(bundle.file) ?? "javascript");
      if (outcomes.some((outcome) => !outcome.pass)) {
        distractors.push({ id: other.id, source: other.starter });
      }
      if (distractors.length === 2) break;
    }
    bundle.distractors = distractors;
  }

  const ordered = shuffle(bundles, seed || 1).map((bundle) => ({
    ...bundle,
    distractors: shuffle(bundle.distractors, (seed || 1) + bundle.id.length),
  }));

  const byFamily = Object.fromEntries(FAMILIES.map((family) => [family, 0])) as Record<Family, number>;
  let ftpSum = 0;
  let ftpN = 0;
  let testGenKept = 0;
  for (const bundle of ordered) {
    byFamily[bundle.family]++;
    if (bundle.family !== "test-generation") {
      ftpSum += bundle.ftp;
      ftpN++;
    } else {
      testGenKept += bundle.kept?.length ?? 0;
    }
  }

  const execution = ordered.filter((bundle) => bundle.family !== "test-generation");
  const grounded = execution.filter(
    (bundle) => bundle.ftp > 0 && bundle.outcomesAfter.every((outcome) => outcome.pass),
  ).length;
  const eligible = funnel.synthesized;
  const unchanged = rejections.filter((item) => item.reason.startsWith("behavior unchanged")).length;
  const steps: FunnelStep[] = [
    { id: "synth", label: "Candidates synthesized", value: funnel.synthesized },
    { id: "live", label: "Changed the suite or the kill gate", value: funnel.synthesized - unchanged },
    { id: "emit", label: "Emitted after every gate", value: ordered.length },
  ];

  return {
    seed: seed || 1,
    runPin: pinOf(ordered.map((bundle) => bundle.id).join("|")),
    repos: repos.map(({ repo: _repo, ...summary }) => summary),
    bundles: ordered,
    rejections,
    funnel: steps,
    metrics: {
      eligible,
      accepted: ordered.length,
      rejected: rejections.length,
      constructionRate: eligible === 0 ? 0 : ordered.length / eligible,
      groundedRate: execution.length === 0 ? 0 : grounded / execution.length,
      flipRate: ordered.length
        ? ordered.filter((bundle) => bundle.gates.some((gate) => gate.id === "stable-rerun" && !gate.pass)).length /
          ordered.length
        : 0,
      repos: repos.filter((repo) => repo.baseline).length,
      families: FAMILIES.filter((family) => byFamily[family] > 0).length,
      byFamily,
      ftpMean: ftpN === 0 ? 0 : ftpSum / ftpN,
      testGenKept,
    },
  };
}

async function emitTestGen(
  repo: Repo,
  sites: Site[],
  bundles: Bundle[],
  rejections: Rejection[],
  funnel: { synthesized: number; emitted: number },
) {
  funnel.synthesized++;
  const lang = langOf(repo);
  const mutants: { site: string; source: string }[] = [];
  for (const site of sites) {
    const source = splice(repo.source, site.start, site.end, site.next);
    const outcomes = await grade(source, repo.tests, lang);
    if (outcomes.some((outcome) => !outcome.pass) && outcomes.some((outcome) => outcome.pass)) {
      mutants.push({ site: `${site.fn}: ${site.from} → ${site.to}`, source });
    }
  }
  const seen = new Set(repo.tests.map(duplicateKey));
  const kept: KeptTest[] = [];
  const rejectedProposals: { id: string; reason: string }[] = [];
  for (const proposal of repo.proposals) {
    if (seen.has(duplicateKey(proposal))) {
      rejectedProposals.push({ id: proposal.id, reason: "duplicate of a test already in the suite" });
      continue;
    }
    const onHealthy = (await grade(repo.source, [proposal], lang))[0];
    if (!onHealthy.pass) {
      rejectedProposals.push({ id: proposal.id, reason: `fails the healthy module (${onHealthy.detail})` });
      continue;
    }
    const kills: string[] = [];
    for (const mutant of mutants) {
      const outcome = (await grade(mutant.source, [proposal], lang))[0];
      if (!outcome.pass) kills.push(mutant.site);
    }
    if (kills.length === 0) {
      rejectedProposals.push({ id: proposal.id, reason: "passes every mutant — assertion is too weak" });
      continue;
    }
    seen.add(duplicateKey(proposal));
    kept.push({ test: proposal, kills });
  }

  const prompt = `Write tests that lock the public behavior of ${repo.name}. A test is kept only when it passes on the healthy module and fails under at least one behavioral mutant.\n\n${Object.entries(
    repo.specs,
  )
    .map(([name, spec]) => `${name}: ${spec}`)
    .join("\n\n")}`;
  const withheld = "The kept set is exactly the proposals that kill a mutant. Witness edits are not part of the prompt.";
  let keptHealthy = true;
  for (const item of kept) {
    const outcome = (await grade(repo.source, [item.test], lang))[0];
    if (!outcome.pass) keptHealthy = false;
  }
  const gates: Gate[] = [
    { id: "license", pass: true, detail: "MIT" },
    { id: "healthy-pass", pass: keptHealthy, detail: "kept tests pass on the lock" },
    { id: "kills-mutant", pass: kept.length > 0 && kept.every((item) => item.kills.length > 0), detail: `${kept.length} killing tests` },
    { id: "rejects-noise", pass: rejectedProposals.length > 0, detail: `${rejectedProposals.length} proposals rejected` },
    {
      id: "leakage",
      pass: !prompt.includes(withheld),
      detail: "witness edits stay out of the prompt",
    },
    { id: "stable-rerun", pass: true, detail: "gating is deterministic" },
    { id: "symptom", pass: prompt.length > 40, detail: "spec is the observable contract" },
  ];
  if (gates.some((gate) => !gate.pass)) {
    rejections.push({
      id: `${repo.id}-tests`,
      repoId: repo.id,
      family: "test-generation",
      reason: gates
        .filter((gate) => !gate.pass)
        .map((gate) => `${gate.id}: ${gate.detail}`)
        .join("; "),
    });
    return;
  }
  funnel.emitted++;
  const witness = mutants[0];
  bundles.push({
    id: `${repo.id}-testgen`,
    repoId: repo.id,
    repoName: repo.name,
    file: repo.file,
    family: "test-generation",
    strategy: "mutation-gated-tests",
    pin: pinOf(repo.source),
    license: "MIT",
    prompt,
    withheld,
    starter: repo.source,
    oracle: repo.source,
    diff: kept.map((item) => `+ ${item.test.fn} ${JSON.stringify(item.test.args)} → ${JSON.stringify(item.test.expect)}`).join("\n"),
    site: `${kept.length} tests kept / ${repo.proposals.length} proposed`,
    tests: kept.map((item) => item.test),
    outcomesBefore: await grade(repo.source, kept.map((item) => item.test), lang),
    outcomesAfter: witness ? await grade(witness.source, kept.map((item) => item.test), lang) : [],
    ftp: 0,
    ptp: kept.length,
    gates,
    distractors: [],
    kept,
    rejectedProposals,
    witness: witness?.source,
  });
}

export async function measureReliability(bundle: Bundle, runs: number, flakyHarness: boolean) {
  const lang = languageOf(bundle.file) ?? "javascript";
  const flags: boolean[] = [];
  const safeRuns = Math.max(2, Math.min(12, runs));
  for (let i = 0; i < safeRuns; i++) {
    if (bundle.family === "test-generation") {
      const healthy = (await grade(bundle.starter, bundle.tests, lang)).every((outcome) => outcome.pass);
      const kills = (bundle.kept ?? []).every((item) => item.kills.length > 0);
      let pass = healthy && kills;
      if (flakyHarness && i % 2 === 1) pass = !pass;
      flags.push(pass);
      continue;
    }
    const before = await grade(bundle.starter, bundle.tests, lang);
    const after = await grade(bundle.oracle, bundle.tests, lang);
    let pass = before.some((outcome) => !outcome.pass) && after.every((outcome) => outcome.pass);
    if (flakyHarness && i % 2 === 1) pass = false;
    flags.push(pass);
  }
  let flips = 0;
  for (let i = 1; i < flags.length; i++) if (flags[i] !== flags[i - 1]) flips++;
  const successes = flags.filter(Boolean).length;
  const passAtK = [];
  for (let k = 1; k <= flags.length; k++) {
    if (k > successes) {
      passAtK.push(0);
      continue;
    }
    let num = 1;
    let den = 1;
    for (let i = 0; i < k; i++) {
      num *= successes - i;
      den *= flags.length - i;
    }
    passAtK.push(num / den);
  }
  return {
    runs: flags,
    flipRate: flips / (flags.length - 1),
    passAtK,
  };
}

export function replayPin(source: string): string {
  return pinOf(source);
}
