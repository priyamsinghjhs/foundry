import { useEffect, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  FileCode,
  FlaskConical,
  GitBranch,
  GitPullRequest,
  Lock,
  Shield,
  X,
} from "lucide-react";
import { castFactory, grade, measureReliability } from "../engine/factory.ts";
import { sheetZip } from "../engine/git-bundle.ts";
import { prepareLocal, SAMPLE_SOURCE, SAMPLE_TESTS } from "../engine/local.ts";
import { loadGitModules } from "../engine/git-remote.ts";
import { languageOf } from "../engine/languages.ts";
import type { Repo } from "../engine/corpus.ts";
import {
  FAMILIES,
  FAMILY_LABEL,
  STRATEGY_LABEL,
  type Bundle,
  type Family,
  type Outcome,
  type Report,
  type TestCase,
} from "../engine/types.ts";

type SheetMode = "builtin" | "local" | "git";
type Tab = "solver" | "proof" | "bench" | "reliability";

const TABS: { id: Tab; label: string }[] = [
  { id: "solver", label: "Solver" },
  { id: "proof", label: "Proof" },
  { id: "bench", label: "Bench" },
  { id: "reliability", label: "Reliability" },
];

const SHORT: Record<Family, string> = {
  "bug-fix": "Bug fix",
  feature: "Feature",
  "test-generation": "Tests",
  "api-migration": "Migration",
  security: "Security",
};

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function expectText(test: TestCase): string {
  if (test.expect.kind === "throw") return `throws “${test.expect.includes}”`;
  try {
    return JSON.stringify(test.expect.value);
  } catch {
    return "value";
  }
}

export function FoundryApp() {
  const [seed, setSeed] = useState(1);
  const [family, setFamily] = useState<Family | "all">("all");
  const [repoId, setRepoId] = useState<string | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("solver");
  const [showRejected, setShowRejected] = useState(false);
  const [mode, setMode] = useState<SheetMode>("builtin");
  const [localRepos, setLocalRepos] = useState<Repo[] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [casting, setCasting] = useState(true);
  useEffect(() => {
    let cancel = false;
    setCasting(true);
    const pending =
      mode !== "builtin" ? (localRepos?.length ? castFactory(seed, localRepos) : Promise.resolve(null)) : castFactory(seed);
    void pending.then((next) => {
      if (!cancel) setReport(next);
    }).finally(() => {
      if (!cancel) setCasting(false);
    });
    return () => {
      cancel = true;
    };
  }, [mode, seed, localRepos]);

  const filtered =
    report?.bundles.filter(
      (bundle) => (family === "all" || bundle.family === family) && (repoId === "all" || bundle.repoId === repoId),
    ) ?? [];
  const selected = filtered.find((bundle) => bundle.id === selectedId) ?? filtered[0] ?? null;

  return (
    <main className="min-h-screen bg-canvas text-ink">
      <div className="border-t-2 border-copper">
        <div className="sheet mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 md:px-6 md:py-8">
          <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="font-mono text-xs tracking-widest text-copper uppercase">Execution oracle</p>
              <h1 className="mt-2 text-4xl font-medium tracking-tight">Foundry</h1>
              <p className="mt-3 text-base leading-relaxed text-muted">
                A task factory that runs on this phone, laptop, or desktop. Modules stay on the device. Nothing is
                uploaded, and the cast does not call an account or a hosted model.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous seed"
                disabled={seed <= 1}
                onClick={() => setSeed((value) => Math.max(1, value - 1))}
                className="inline-flex size-11 items-center justify-center rounded-lg border border-line bg-surface text-ink transition-transform duration-150 ease-out active:scale-[0.96] disabled:opacity-40"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <div className="min-w-28 rounded-lg border border-line bg-surface px-3 py-2 text-center">
                <p className="font-mono text-xs text-faint">Seed</p>
                <p className="font-mono text-lg text-ink">{seed}</p>
              </div>
              <button
                type="button"
                aria-label="Next seed"
                onClick={() => setSeed((value) => value + 1)}
                className="inline-flex size-11 items-center justify-center rounded-lg border border-line bg-surface text-ink transition-transform duration-150 ease-out active:scale-[0.96]"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!report}
                onClick={() => report && downloadReport(report)}
                className="min-h-11 rounded-lg bg-copper px-3 py-2 text-sm text-copper-ink transition-transform duration-150 ease-out active:scale-[0.96] disabled:opacity-40"
              >
                Download git repo
              </button>
              <p className="max-w-48 font-mono text-xs leading-relaxed text-faint">
                {report
                  ? `Sheet ${report.runPin}. The same seed reprints the same order.`
                  : "Cast a local module to print a sheet."}
              </p>
            </div>
          </header>

          <DeviceBar
            mode={mode}
            error={localError}
            onMode={(next) => {
              setMode(next);
              setSelectedId(null);
            }}
            onReady={(repos) => {
              setLocalRepos(repos);
              setLocalError(null);
              setSelectedId(null);
              setFamily("all");
              setRepoId("all");
            }}
            onError={setLocalError}
          />

          {report && !casting ? (
            <>
          <Metrics report={report} />
          <Stages report={report} />

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              <Chip active={family === "all"} onClick={() => setFamily("all")}>
                All families
              </Chip>
              {FAMILIES.map((item) => (
                <Chip key={item} active={family === item} onClick={() => setFamily(item)}>
                  {FAMILY_LABEL[item]} {report.metrics.byFamily[item]}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip active={repoId === "all"} onClick={() => setRepoId("all")}>
                All modules
              </Chip>
              {report.repos.map((repo) => (
                <Chip key={repo.id} active={repoId === repo.id} onClick={() => setRepoId(repo.id)}>
                  {repo.name}
                </Chip>
              ))}
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-5">
            <div className="flex max-h-96 flex-col gap-2 overflow-auto lg:sticky lg:top-4 lg:col-span-2 lg:max-h-screen">
              <p className="font-mono text-xs text-faint">
                {filtered.length} of {report.bundles.length} tasks
              </p>
              {filtered.map((bundle) => (
                <button
                  key={bundle.id}
                  type="button"
                  onClick={() => setSelectedId(bundle.id)}
                  aria-pressed={selected?.id === bundle.id}
                  className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                    selected?.id === bundle.id
                      ? "border-copper bg-raised"
                      : "border-line bg-surface hover:border-faint"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-copper">{FAMILY_LABEL[bundle.family]}</span>
                    <span className="font-mono text-xs text-faint">{bundle.repoName}</span>
                  </div>
                  <p className="mt-1 truncate font-mono text-xs text-muted">{bundle.site}</p>
                  <p className="mt-2 text-xs text-faint">
                    {bundle.family === "test-generation"
                      ? `${bundle.kept?.length ?? 0} killing tests`
                      : `${bundle.ftp} fail to pass · ${bundle.ptp} stay green`}
                  </p>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="rounded-lg border border-line bg-surface px-3 py-6 text-sm text-muted">
                  Nothing in this cut. Open another family or module.
                </p>
              )}
            </div>

            <div className="lg:col-span-3">
              {selected ? (
                <Detail
                  key={selected.id}
                  bundle={selected}
                  repoSource={report.repos.find((repo) => repo.id === selected.repoId)?.source ?? ""}
                  tab={tab}
                  onTab={setTab}
                />
              ) : null}
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <Funnel report={report} showRejected={showRejected} onToggle={() => setShowRejected((value) => !value)} />
            <FamilyChart report={report} />
          </section>
            </>
          ) : (
            <p className="rounded-lg border border-line bg-surface px-4 py-6 text-sm leading-relaxed text-muted">
              {casting ? "Casting on this device." : "Choose a built-in sheet, a local module, or a git repository."}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

function downloadReport(report: Report) {
  const blob = sheetZip(report);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `foundry-${report.runPin}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function readGitToken(): string {
  try {
    return sessionStorage.getItem("foundry-github-token") ?? "";
  } catch {
    return "";
  }
}

function writeGitToken(token: string) {
  try {
    if (token.trim()) sessionStorage.setItem("foundry-github-token", token.trim());
    else sessionStorage.removeItem("foundry-github-token");
  } catch {
    /* private mode can block storage; the token still works for this cast */
  }
}

function DeviceBar({
  mode,
  error,
  onMode,
  onReady,
  onError,
}: {
  mode: SheetMode;
  error: string | null;
  onMode: (mode: SheetMode) => void;
  onReady: (repos: Repo[]) => void;
  onError: (message: string | null) => void;
}) {
  const [name, setName] = useState("Local");
  const [source, setSource] = useState("");
  const [testsText, setTestsText] = useState("");
  const [security, setSecurity] = useState(false);
  const [gitUrl, setGitUrl] = useState("");
  const [token, setToken] = useState(readGitToken);
  const [gitBusy, setGitBusy] = useState(false);

  function cast(nextSource: string, nextTests: string, nextName: string, nextSecurity: boolean) {
    void (async () => {
      const prepared = await prepareLocal({
        name: nextName,
        source: nextSource,
        testsText: nextTests,
        security: nextSecurity,
      });
      if ("error" in prepared) {
        onError(prepared.error);
        return;
      }
      onError(null);
      onReady([prepared.repo]);
    })();
  }

  async function castGit() {
    setGitBusy(true);
    onError(null);
    writeGitToken(token);
    const loaded = await loadGitModules({ repo: gitUrl, token, security });
    if ("error" in loaded) {
      onError(loaded.error);
      setGitBusy(false);
      return;
    }
    const repos: Repo[] = [];
    const failures: string[] = [];
    for (const file of loaded.modules) {
      const prepared = await prepareLocal({
        name: file.name,
        source: file.source,
        testsText: file.testsText,
        security: file.security,
        file: file.file,
        blurb: file.blurb,
      });
      if ("error" in prepared) failures.push(`${file.file}: ${prepared.error}`);
      else repos.push(prepared.repo);
    }
    setGitBusy(false);
    if (!repos.length) {
      onError(failures[0] ?? "Nothing in that repo could be locked.");
      return;
    }
    onError(null);
    onReady(repos);
  }

  async function readInto(file: File | undefined, setter: (value: string) => void) {
    if (!file) return;
    setter(await file.text());
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-medium">On this device</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Built-in modules ship with the tool. A local module is read from disk. A git repo is cast from the files in
            that repository. The cast still runs here.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip active={mode === "builtin"} onClick={() => onMode("builtin")}>
            Built-in sheet
          </Chip>
          <Chip active={mode === "local"} onClick={() => onMode("local")}>
            Local module
          </Chip>
          <Chip active={mode === "git"} onClick={() => onMode("git")}>
            <GitBranch className="mr-1.5 inline size-3.5" aria-hidden="true" />
            Git repo
          </Chip>
        </div>
      </div>
      {mode === "local" && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <label className="min-h-11 flex-1 rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted">
              <span className="mb-1 block text-xs text-faint">Module name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="w-full bg-transparent text-ink outline-none"
              />
            </label>
            <button
              type="button"
              aria-pressed={security}
              onClick={() => setSecurity((value) => !value)}
              className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${
                security ? "border-copper bg-copper text-copper-ink" : "border-line bg-raised text-muted"
              }`}
            >
              {security ? "Security family" : "General families"}
            </button>
          </div>
          <label className="text-xs text-faint">
            Source
            <textarea
              value={source}
              onChange={(event) => setSource(event.target.value)}
              spellCheck={false}
              className="mt-1 min-h-32 w-full rounded-lg border border-line bg-raised p-3 font-mono text-xs leading-relaxed text-ink"
              placeholder="function clamp(n, lo, hi) { ... }"
            />
          </label>
          <label className="text-xs text-faint">
            Tests JSON
            <textarea
              value={testsText}
              onChange={(event) => setTestsText(event.target.value)}
              spellCheck={false}
              className="mt-1 min-h-32 w-full rounded-lg border border-line bg-raised p-3 font-mono text-xs leading-relaxed text-ink"
              placeholder='[{ "id": "mid", "fn": "clamp", "args": [5, 0, 10], "expect": { "kind": "value", "value": 5 } }]'
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <label className="min-h-11 cursor-pointer rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted">
              Open source file
              <input
                type="file"
                accept=".js,.mjs,.cjs,.txt"
                className="sr-only"
                onChange={(event) => {
                  void readInto(event.target.files?.[0], setSource);
                  event.target.value = "";
                }}
              />
            </label>
            <label className="min-h-11 cursor-pointer rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted">
              Open tests file
              <input
                type="file"
                accept=".json,.txt"
                className="sr-only"
                onChange={(event) => {
                  void readInto(event.target.files?.[0], setTestsText);
                  event.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setName("Quota");
                setSource(SAMPLE_SOURCE);
                setTestsText(SAMPLE_TESTS);
                setSecurity(false);
                cast(SAMPLE_SOURCE, SAMPLE_TESTS, "Quota", false);
              }}
              className="min-h-11 rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted"
            >
              Load sample
            </button>
            <button
              type="button"
              onClick={() => cast(source, testsText, name, security)}
              className="min-h-11 rounded-lg bg-copper px-3 py-2 text-sm text-copper-ink transition-transform duration-150 ease-out active:scale-[0.96]"
            >
              Cast on this device
            </button>
          </div>
          {error && <p className="text-sm leading-relaxed text-fault">{error}</p>}
        </div>
      )}
      {mode === "git" && (
        <div className="flex flex-col gap-3">
          <label className="text-xs text-faint">
            Repository
            <input
              value={gitUrl}
              onChange={(event) => setGitUrl(event.target.value)}
              spellCheck={false}
              placeholder="https://github.com/owner/repo"
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-raised px-3 font-mono text-sm text-ink outline-none"
            />
          </label>
          <label className="text-xs text-faint">
            Token, only if the repo is private
            <input
              value={token}
              onChange={(event) => setToken(event.target.value)}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="github_pat_…"
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-raised px-3 font-mono text-sm text-ink outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={security}
              onClick={() => setSecurity((value) => !value)}
              className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${
                security ? "border-copper bg-copper text-copper-ink" : "border-line bg-raised text-muted"
              }`}
            >
              {security ? "Security family" : "General families"}
            </button>
            <button
              type="button"
              disabled={gitBusy || !gitUrl.trim()}
              onClick={() => void castGit()}
              className="min-h-11 rounded-lg bg-copper px-3 py-2 text-sm text-copper-ink transition-transform duration-150 ease-out active:scale-[0.96] disabled:opacity-40"
            >
              {gitBusy ? "Reading repo" : "Cast this repo"}
            </button>
            {token && (
              <button
                type="button"
                onClick={() => {
                  setToken("");
                  writeGitToken("");
                }}
                className="min-h-11 rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted"
              >
                Forget token
              </button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted">
            Paste the repository link. Foundry reads JavaScript, TypeScript, Python, Ruby, PHP, Lua, and Perl. Python
            runs in the page through Pyodide. The other interpreters run when they are installed on this device. A
            token stays in this browser and is sent only to GitHub.
          </p>
          {error && <p className="text-sm leading-relaxed text-fault">{error}</p>}
        </div>
      )}
    </section>
  );
}

function Metrics({ report }: { report: Report }) {
  const items = [
    { label: "Emitted", value: String(report.metrics.accepted) },
    { label: "Construction", value: percent(report.metrics.constructionRate) },
    { label: "Grounded", value: percent(report.metrics.groundedRate) },
    { label: "Flip rate", value: percent(report.metrics.flipRate) },
    { label: "Modules", value: String(report.metrics.repos) },
    { label: "Fail to pass", value: report.metrics.ftpMean.toFixed(1) },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
      {items.map((item) => (
        <div key={item.label} className="bg-surface px-3 py-3">
          <dt className="text-xs text-faint">{item.label}</dt>
          <dd className="mt-1 font-mono text-xl text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Stages({ report }: { report: Report }) {
  const mutation = report.bundles.filter((bundle) => bundle.strategy === "ast-mutation").length;
  const prs = report.bundles.filter((bundle) => bundle.strategy === "pr-reversal").length;
  const gated = report.bundles.filter((bundle) => bundle.strategy === "mutation-gated-tests").length;
  const stages = [
    { n: "01", title: "Ingest and lock", body: `${report.metrics.repos} modules, baseline green, content-pinned.` },
    { n: "02", title: "Choose scope", body: `${report.metrics.families} families: repair, feature, tests, migration, security.` },
    { n: "03", title: "Synthesize", body: `${mutation} AST edits, ${prs} reversed hunks, ${gated} kill-gated test sets.` },
    { n: "04", title: "Prove the oracle", body: "Hidden tests fail on the starter and pass after the reference patch." },
    { n: "05", title: "Hold the gates", body: `${report.metrics.rejected} candidates rejected. Emitted tasks do not flip on rerun.` },
  ];
  return (
    <ol className="flex w-full gap-2 overflow-x-auto pb-1">
      {stages.map((stage) => (
        <li key={stage.n} className="min-w-44 shrink-0 rounded-lg border border-line bg-surface p-3">
          <p className="font-mono text-xs text-copper">{stage.n}</p>
          <h2 className="mt-2 text-sm font-medium text-ink">{stage.title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">{stage.body}</p>
        </li>
      ))}
    </ol>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-3 py-2 text-sm transition-colors ${
        active ? "border-copper bg-copper text-copper-ink" : "border-line bg-surface text-muted"
      }`}
    >
      {children}
    </button>
  );
}

function Detail({
  bundle,
  repoSource,
  tab,
  onTab,
}: {
  bundle: Bundle;
  repoSource: string;
  tab: Tab;
  onTab: (tab: Tab) => void;
}) {
  return (
    <article className="rounded-lg border border-line bg-surface">
      <header className="flex flex-col gap-3 border-b border-line px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <FamilyMark family={bundle.family} />
          <h2 className="text-lg font-medium">{bundle.repoName}</h2>
          <span className="font-mono text-xs text-faint">{bundle.file}</span>
        </div>
        <p className="font-mono text-xs text-muted">
          {STRATEGY_LABEL[bundle.strategy]} · pin {bundle.pin} · {bundle.license}
        </p>
        <div role="tablist" aria-label="Task views" className="flex flex-wrap gap-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => onTab(item.id)}
              className={`min-h-11 rounded-md px-3 py-2 text-sm ${
                tab === item.id ? "bg-copper text-copper-ink" : "bg-raised text-muted"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>
      <div className="flex flex-col gap-4 p-4" role="tabpanel">
        {tab === "solver" && <Solver bundle={bundle} />}
        {tab === "proof" && <Proof bundle={bundle} repoSource={repoSource} />}
        {tab === "bench" && <Bench bundle={bundle} />}
        {tab === "reliability" && <Reliability bundle={bundle} />}
      </div>
    </article>
  );
}

function FamilyMark({ family }: { family: Family }) {
  const Icon =
    family === "security" ? Shield : family === "test-generation" ? FlaskConical : family === "api-migration" ? GitPullRequest : family === "feature" ? FileCode : Activity;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-raised px-2 py-1 text-xs text-copper">
      <Icon className="size-3.5" aria-hidden="true" />
      {FAMILY_LABEL[family]}
    </span>
  );
}

function Solver({ bundle }: { bundle: Bundle }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">A solver sees the symptom and the starter. Not the cause, not the hidden tests.</p>
      <Plate
        title="Prompt"
        action={
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(bundle.prompt).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
            className="font-mono text-xs text-copper"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        }
      >
        <p className="p-3 text-sm leading-relaxed whitespace-pre-wrap text-ink">{bundle.prompt}</p>
      </Plate>
      <Plate title="Starter">
        <Code>{bundle.starter}</Code>
      </Plate>
    </div>
  );
}

function Proof({ bundle, repoSource }: { bundle: Bundle; repoSource: string }) {
  const repair = bundle.family !== "test-generation";
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {repair
          ? "Author view. The cause stays out of the prompt. The reference patch is what flips the suite."
          : "Author view. Proposals stay only when they pass on the lock and kill a mutant."}
      </p>
      <Plate title="Withheld from the solver">
        <p className="p-3 text-sm leading-relaxed text-ink">{bundle.withheld}</p>
      </Plate>
      <Plate title={repair ? "Reference patch" : "Kept assertions"}>
        <Diff text={bundle.diff || "(no textual patch)"} />
      </Plate>
      {bundle.family === "test-generation" ? (
        <div className="flex flex-col gap-2">
          {(bundle.kept ?? []).map((item) => (
            <div key={item.test.id} className="rounded-lg border border-line bg-raised px-3 py-3">
              <p className="font-mono text-xs text-ink">
                {item.test.fn}({JSON.stringify(item.test.args).slice(1, -1)}) → {expectText(item.test)}
              </p>
              <p className="mt-1 text-xs text-muted">Kills {item.kills.length} mutant{item.kills.length === 1 ? "" : "s"}</p>
            </div>
          ))}
          {(bundle.rejectedProposals ?? []).map((item) => (
            <div key={item.id} className="rounded-lg border border-line px-3 py-3">
              <p className="font-mono text-xs text-faint">{item.id}</p>
              <p className="mt-1 text-sm text-muted">{item.reason}</p>
            </div>
          ))}
        </div>
      ) : (
        <Outcomes bundle={bundle} />
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {bundle.gates.map((gate) => (
          <li key={gate.id} className="flex items-start gap-2 rounded-lg border border-line px-3 py-2">
            {gate.pass ? (
              <Check className="mt-0.5 size-4 shrink-0 text-copper" aria-hidden="true" />
            ) : (
              <X className="mt-0.5 size-4 shrink-0 text-fault" aria-hidden="true" />
            )}
            <div>
              <p className="font-mono text-xs text-ink">{gate.id}</p>
              <p className="text-xs text-muted">{gate.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <details className="rounded-lg border border-line">
        <summary className="cursor-pointer px-3 py-3 text-sm text-muted">
          <Lock className="mr-2 inline size-3.5 text-copper" aria-hidden="true" />
          Locked baseline
        </summary>
        <Code>{repoSource}</Code>
      </details>
    </div>
  );
}

function Outcomes({ bundle }: { bundle: Bundle }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-full text-left text-xs">
        <thead className="bg-raised text-faint">
          <tr>
            <th className="px-3 py-2 font-medium">Hidden test</th>
            <th className="px-3 py-2 font-medium">Starter</th>
            <th className="px-3 py-2 font-medium">Reference</th>
          </tr>
        </thead>
        <tbody>
          {bundle.tests.map((test, index) => {
            const before = bundle.outcomesBefore[index];
            const after = bundle.outcomesAfter[index];
            return (
              <tr key={test.id} className="border-t border-line">
                <td className="px-3 py-2 align-top">
                  <p className="font-mono text-ink">{test.id}</p>
                  <p className="mt-1 text-muted">{expectText(test)}</p>
                </td>
                <td className="px-3 py-2 align-top">
                  <Mark pass={before?.pass ?? false} detail={before?.detail ?? ""} />
                </td>
                <td className="px-3 py-2 align-top">
                  <Mark pass={after?.pass ?? false} detail={after?.detail ?? ""} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Mark({ pass, detail }: { pass: boolean; detail: string }) {
  return (
    <span className={pass ? "text-copper" : "text-fault"}>
      {pass ? "Pass" : "Fail"}
      <span className="mt-1 block text-muted">{detail}</span>
    </span>
  );
}

function Bench({ bundle }: { bundle: Bundle }) {
  const [result, setResult] = useState<{ label: string; outcomes: Outcome[] } | null>(null);
  const patches = [
    { id: "reference", label: bundle.family === "test-generation" ? "Healthy lock" : "Reference patch", source: bundle.oracle },
    ...(bundle.family === "test-generation" && bundle.witness
      ? [{ id: "witness", label: "Witness mutant", source: bundle.witness }]
      : []),
    ...bundle.distractors.map((item, index) => ({
      id: item.id,
      label: `Distractor ${index + 1}`,
      source: item.source,
    })),
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Grade a real patch against the hidden suite. The reference restores it. Distractors are other edits from this
        module that do not.
      </p>
      <div className="flex flex-col gap-2">
        {patches.map((patch) => (
          <button
            key={patch.id}
            type="button"
            onClick={() => {
              void grade(patch.source, bundle.tests, languageOf(bundle.file) ?? "javascript").then((outcomes) =>
                setResult({ label: patch.label, outcomes }),
              );
            }}
            className="min-h-11 rounded-lg border border-line bg-raised px-3 py-3 text-left text-sm text-ink transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            Run {patch.label}
          </button>
        ))}
      </div>
      {result && <RunResult label={result.label} outcomes={result.outcomes} />}
    </div>
  );
}

function RunResult({ label, outcomes }: { label: string; outcomes: Outcome[] }) {
  const passed = outcomes.filter((outcome) => outcome.pass).length;
  const green = passed === outcomes.length && outcomes.length > 0;
  return (
    <div className="rounded-lg border border-line bg-raised p-3">
      <p className="text-sm text-ink">{label}</p>
      <p className={`mt-1 font-mono text-sm ${green ? "text-copper" : "text-fault"}`}>
        {passed}/{outcomes.length} hidden tests pass
      </p>
      <ul className="mt-3 flex flex-col gap-1">
        {outcomes.map((outcome) => (
          <li key={outcome.id} className="font-mono text-xs text-muted">
            <span className={outcome.pass ? "text-copper" : "text-fault"}>{outcome.pass ? "pass" : "fail"}</span>{" "}
            {outcome.id} — {outcome.detail}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Reliability({ bundle }: { bundle: Bundle }) {
  const [flaky, setFlaky] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof measureReliability> | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const stable = bundle.gates.find((gate) => gate.id === "stable-rerun");
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-muted">
        Casting already ran this task twice. {stable?.detail ?? "Rerun recorded."} A longer tape reports pass^k: the
        chance that k independent runs all succeed. Turn on the flaky harness to watch that number fall. The task
        itself is unchanged.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={flaky}
          onClick={() => {
            setFlaky((value) => !value);
            setResult(null);
          }}
          className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${
            flaky ? "border-fault bg-fault text-ink" : "border-line bg-raised text-muted"
          }`}
        >
          {flaky ? "Flaky harness on" : "Flaky harness off"}
        </button>
        <button
          type="button"
          onClick={() => {
            void measureReliability(bundle, 8, flaky).then(setResult);
          }}
          className="min-h-11 rounded-lg bg-copper px-3 py-2 text-sm text-copper-ink transition-transform duration-150 ease-out active:scale-[0.96]"
        >
          Measure 8 runs
        </button>
      </div>
      {result && (
        <div className="flex flex-col gap-4">
          <p className="font-mono text-sm text-ink">
            Flip rate {percent(result.flipRate)} · pass^1 {percent(result.passAtK[0] ?? 0)}
          </p>
          <div className="flex flex-wrap gap-1" aria-label="Run tape">
            {result.runs.map((pass, index) => (
              <span
                key={index}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md font-mono text-xs ${
                  pass ? "bg-copper text-copper-ink" : "bg-fault text-ink"
                }`}
              >
                {index + 1}
              </span>
            ))}
          </div>
          {mounted && (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={result.passAtK.map((value, index) => ({ k: `pass^${index + 1}`, value: Math.round(value * 100) }))}
                >
                  <XAxis dataKey="k" stroke="var(--color-faint)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis hide domain={[0, 100]} />
                  <Tooltip
                    cursor={{ fill: "var(--color-raised)" }}
                    contentStyle={{
                      background: "var(--color-surface)",
                      border: "1px solid var(--color-line)",
                      color: "var(--color-ink)",
                    }}
                  />
                  <Bar dataKey="value" fill="var(--color-copper)" radius={4} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Funnel({
  report,
  showRejected,
  onToggle,
}: {
  report: Report;
  showRejected: boolean;
  onToggle: () => void;
}) {
  const max = report.funnel[0]?.value || 1;
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <h2 className="text-sm font-medium">What survived</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {report.metrics.accepted} of {report.metrics.eligible} candidates became tasks. The rest were no-ops or edits
        that took the whole suite down.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        {report.funnel.map((step) => (
          <div key={step.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-muted">{step.label}</span>
              <span className="font-mono text-copper">{step.value}</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-raised">
              <div
                className="h-2 rounded-full bg-copper"
                style={{ width: `${Math.max(4, Math.round((step.value / max) * 100))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={onToggle} className="mt-4 min-h-11 text-sm text-copper">
        {showRejected ? "Hide rejections" : `Show ${report.rejections.length} rejections`}
      </button>
      {showRejected && (
        <ul className="mt-2 flex flex-col gap-2">
          {report.rejections.map((item) => (
            <li key={item.id} className="rounded-md border border-line px-3 py-2">
              <p className="font-mono text-xs text-faint">
                {item.repoId} · {FAMILY_LABEL[item.family]}
              </p>
              <p className="mt-1 text-sm text-muted">{item.reason}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FamilyChart({ report }: { report: Report }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const data = FAMILIES.map((family) => ({
    name: SHORT[family],
    count: report.metrics.byFamily[family],
  }));
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <h2 className="text-sm font-medium">Families on this sheet</h2>
      <p className="mt-1 text-xs text-muted">One language, five modules, five kinds of work.</p>
      <div className="mt-4 h-56">
        {mounted ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ left: 8, right: 8 }}>
              <XAxis type="number" hide />
              <YAxis
                type="category"
                dataKey="name"
                width={84}
                stroke="var(--color-faint)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: "var(--color-raised)" }}
                contentStyle={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-line)",
                  color: "var(--color-ink)",
                }}
              />
              <Bar dataKey="count" fill="var(--color-copper)" barSize={14} radius={4} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full rounded-md bg-raised" />
        )}
      </div>
    </section>
  );
}

function Plate({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-raised">
      <header className="flex items-center justify-between gap-3 border-b border-line px-3 py-2">
        <h3 className="font-mono text-xs text-faint">{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-relaxed text-ink">{children}</pre>;
}

function Diff({ text }: { text: string }) {
  return (
    <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed">
      {text.split("\n").map((line, index) => (
        <div
          key={index}
          className={
            line.startsWith("+") ? "bg-copper/15 text-ink" : line.startsWith("-") ? "bg-fault/15 text-ink" : "text-muted"
          }
        >
          {line || " "}
        </div>
      ))}
    </pre>
  );
}
