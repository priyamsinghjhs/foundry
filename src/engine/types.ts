export type Family =
  | "bug-fix"
  | "feature"
  | "test-generation"
  | "api-migration"
  | "security";

export type Strategy = "ast-mutation" | "pr-reversal" | "mutation-gated-tests";

export type Expectation =
  | { kind: "value"; value: unknown }
  | { kind: "throw"; includes: string };

export type TestCase = {
  id: string;
  fn: string;
  args: unknown[];
  expect: Expectation;
};

export type Outcome = {
  id: string;
  pass: boolean;
  detail: string;
};

export type Gate = {
  id: string;
  pass: boolean;
  detail: string;
};

export type Distractor = {
  id: string;
  source: string;
};

export type KeptTest = {
  test: TestCase;
  kills: string[];
};

export type Bundle = {
  id: string;
  repoId: string;
  repoName: string;
  file: string;
  family: Family;
  strategy: Strategy;
  pin: string;
  license: "MIT";
  prompt: string;
  withheld: string;
  starter: string;
  oracle: string;
  diff: string;
  site: string;
  tests: TestCase[];
  outcomesBefore: Outcome[];
  outcomesAfter: Outcome[];
  ftp: number;
  ptp: number;
  gates: Gate[];
  distractors: Distractor[];
  kept?: KeptTest[];
  rejectedProposals?: { id: string; reason: string }[];
  witness?: string;
};

export type Rejection = {
  id: string;
  repoId: string;
  family: Family;
  reason: string;
};

export type RepoSummary = {
  id: string;
  name: string;
  file: string;
  blurb: string;
  pin: string;
  license: "MIT";
  tests: number;
  baseline: boolean;
  source: string;
};

export type FunnelStep = {
  id: string;
  label: string;
  value: number;
};

export type Report = {
  seed: number;
  runPin: string;
  repos: RepoSummary[];
  bundles: Bundle[];
  rejections: Rejection[];
  funnel: FunnelStep[];
  metrics: {
    eligible: number;
    accepted: number;
    rejected: number;
    constructionRate: number;
    groundedRate: number;
    flipRate: number;
    repos: number;
    families: number;
    byFamily: Record<Family, number>;
    ftpMean: number;
    testGenKept: number;
  };
};

export const FAMILIES: Family[] = [
  "bug-fix",
  "feature",
  "test-generation",
  "api-migration",
  "security",
];

export const FAMILY_LABEL: Record<Family, string> = {
  "bug-fix": "Bug fix",
  feature: "Feature",
  "test-generation": "Test generation",
  "api-migration": "API migration",
  security: "Security repair",
};

export const STRATEGY_LABEL: Record<Strategy, string> = {
  "ast-mutation": "AST mutation",
  "pr-reversal": "PR reversal",
  "mutation-gated-tests": "Mutation-gated tests",
};
