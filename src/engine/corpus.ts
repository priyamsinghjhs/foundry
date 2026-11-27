import type { TestCase } from "./types.ts";

export type Rename = {
  id: string;
  exportLine: string;
  nextExport: string;
  issue: string;
  withheld: string;
};

export type HistoricalPr = {
  id: string;
  issue: string;
  withheld: string;
  find: string;
  replace: string;
};

export type Repo = {
  id: string;
  name: string;
  file: string;
  blurb: string;
  license: "MIT";
  security: boolean;
  source: string;
  tests: TestCase[];
  specs: Record<string, string>;
  proposals: TestCase[];
  prs: HistoricalPr[];
  renames: Rename[];
};

function src(s: string): string {
  const lines = s.replace(/^\n/, "").replace(/\n$/, "").split("\n");
  const widths = lines.filter((l) => l.trim()).map((l) => l.match(/^ */)?.[0].length ?? 0);
  const n = Math.min(...widths);
  return lines.map((l) => l.slice(n)).join("\n");
}

const toll = src(`
  function fare(km, minutes, night) {
    if (km < 0 || minutes < 0) throw new Error("negative");
    const perKm = night ? 180 : 120;
    const raw = 250 + km * perKm + minutes * 40;
    return Math.round(raw);
  }

  function splitFare(total, riders) {
    if (riders <= 0) throw new Error("riders");
    const share = Math.floor(total / riders);
    const remainder = total - share * riders;
    return { share: share, remainder: remainder };
  }

  exports.fare = fare;
  exports.splitFare = splitFare;
`);

const span = src(`
  function overlaps(aStart, aEnd, bStart, bEnd) {
    if (aEnd <= aStart || bEnd <= bStart) throw new Error("empty");
    return aStart < bEnd && bStart < aEnd;
  }

  function clip(start, end, winStart, winEnd) {
    if (end <= start) throw new Error("empty");
    const s = start > winStart ? start : winStart;
    const e = end < winEnd ? end : winEnd;
    if (e <= s) return null;
    return { start: s, end: e };
  }

  exports.overlaps = overlaps;
  exports.clip = clip;
`);

const vault = src(`
  function safeJoin(root, userPath) {
    if (typeof userPath !== "string" || userPath.length === 0) throw new Error("path");
    if (userPath.indexOf("..") !== -1) throw new Error("traversal");
    if (userPath.charAt(0) === "/") throw new Error("abs");
    return root + "/" + userPath;
  }

  function tokenOk(token, now, issuedAt, ttl) {
    if (typeof token !== "string" || token.length < 8) return false;
    if (now < issuedAt) return false;
    if (now >= issuedAt + ttl) return false;
    return true;
  }

  exports.safeJoin = safeJoin;
  exports.tokenOk = tokenOk;
`);

const semver = src(`
  function cmp(a, b) {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i = i + 1) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da > db) return 1;
      if (da < db) return -1;
    }
    return 0;
  }

  function satisfies(version, floor) {
    return cmp(version, floor) >= 0;
  }

  exports.cmp = cmp;
  exports.satisfies = satisfies;
`);

const ledger = src(`
  function lineTotal(qty, unitCents) {
    if (qty < 0 || unitCents < 0) throw new Error("negative");
    return qty * unitCents;
  }

  function invoiceTotal(lines, taxBps) {
    let sub = 0;
    for (let i = 0; i < lines.length; i = i + 1) {
      sub = sub + lineTotal(lines[i].qty, lines[i].unitCents);
    }
    return sub + Math.round(sub * taxBps / 10000);
  }

  exports.lineTotal = lineTotal;
  exports.invoiceTotal = invoiceTotal;
`);

export const REPOS: Repo[] = [
  {
    id: "toll",
    name: "Toll",
    file: "src/toll.js",
    blurb: "Distance tariffs and even splits for a night-rate cab ledger.",
    license: "MIT",
    security: false,
    source: toll,
    specs: {
      fare: "Fare is 250 plus 120 cents per km, or 180 at night, plus 40 cents per minute, rounded to the nearest integer. Negative distance or minutes throw an Error whose message includes negative.",
      splitFare:
        "Split an integer total across riders. Share is the floor of total divided by riders. Remainder is what is left over so share times riders plus remainder equals total. Zero or fewer riders throw an Error whose message includes riders.",
    },
    tests: [
      { id: "fare-base", fn: "fare", args: [0, 0, false], expect: { kind: "value", value: 250 } },
      { id: "fare-day", fn: "fare", args: [10, 5, false], expect: { kind: "value", value: 1650 } },
      { id: "fare-night", fn: "fare", args: [10, 5, true], expect: { kind: "value", value: 2250 } },
      { id: "fare-short", fn: "fare", args: [1, 1, false], expect: { kind: "value", value: 410 } },
      { id: "fare-neg-km", fn: "fare", args: [-1, 0, false], expect: { kind: "throw", includes: "negative" } },
      { id: "fare-neg-min", fn: "fare", args: [0, -2, true], expect: { kind: "throw", includes: "negative" } },
      {
        id: "split-3",
        fn: "splitFare",
        args: [100, 3],
        expect: { kind: "value", value: { share: 33, remainder: 1 } },
      },
      {
        id: "split-even",
        fn: "splitFare",
        args: [10, 2],
        expect: { kind: "value", value: { share: 5, remainder: 0 } },
      },
      { id: "split-zero", fn: "splitFare", args: [10, 0], expect: { kind: "throw", includes: "riders" } },
      {
        id: "split-none",
        fn: "splitFare",
        args: [0, 4],
        expect: { kind: "value", value: { share: 0, remainder: 0 } },
      },
    ],
    proposals: [
      { id: "prop-fare-night-2", fn: "fare", args: [2, 0, true], expect: { kind: "value", value: 610 } },
      { id: "prop-fare-dup", fn: "fare", args: [0, 0, false], expect: { kind: "value", value: 250 } },
      { id: "prop-fare-wrong", fn: "fare", args: [0, 0, false], expect: { kind: "value", value: 999 } },
    ],
    prs: [
      {
        id: "toll-pr-88",
        issue:
          "Night trips are billed at the day per-kilometre rate, and daytime trips are billed at the night rate. Riders are disputing both directions.",
        withheld: "The conditional arms on perKm were swapped: night took 120 and day took 180.",
        find: "const perKm = night ? 180 : 120;",
        replace: "const perKm = night ? 120 : 180;",
      },
    ],
    renames: [
      {
        id: "toll-rename-fare",
        exportLine: "exports.fare = fare;",
        nextExport: "exports.quote = fare;",
        issue:
          "The nightly billing job throws because fare is no longer exported after the rate-card rename. Existing callers have to keep working.",
        withheld: "Re-export the original fare binding next to the renamed quote export.",
      },
    ],
  },
  {
    id: "span",
    name: "Span",
    file: "src/span.js",
    blurb: "Interval overlap and window clipping for a booking calendar.",
    license: "MIT",
    security: false,
    source: span,
    specs: {
      overlaps:
        "Two half-open ranges overlap when each starts before the other ends. Ranges that only touch at an endpoint do not overlap. An empty range, where the end is not after the start, throws an Error whose message includes empty.",
      clip: "Clip a range to a window. Touching the window without interior overlap returns null. An empty input range throws an Error whose message includes empty. The result keeps the overlapping start and end.",
    },
    tests: [
      { id: "touch", fn: "overlaps", args: [0, 10, 10, 20], expect: { kind: "value", value: false } },
      { id: "cross", fn: "overlaps", args: [0, 10, 9, 12], expect: { kind: "value", value: true } },
      { id: "before", fn: "overlaps", args: [5, 8, 0, 5], expect: { kind: "value", value: false } },
      { id: "same", fn: "overlaps", args: [0, 10, 0, 10], expect: { kind: "value", value: true } },
      { id: "empty-a", fn: "overlaps", args: [10, 10, 0, 20], expect: { kind: "throw", includes: "empty" } },
      { id: "empty-b", fn: "overlaps", args: [0, 5, 8, 8], expect: { kind: "throw", includes: "empty" } },
      {
        id: "clip-in",
        fn: "clip",
        args: [0, 10, 2, 8],
        expect: { kind: "value", value: { start: 2, end: 8 } },
      },
      { id: "clip-out", fn: "clip", args: [0, 10, 10, 12], expect: { kind: "value", value: null } },
      {
        id: "clip-inside",
        fn: "clip",
        args: [3, 4, 0, 10],
        expect: { kind: "value", value: { start: 3, end: 4 } },
      },
      { id: "clip-empty", fn: "clip", args: [5, 5, 0, 10], expect: { kind: "throw", includes: "empty" } },
    ],
    proposals: [
      { id: "prop-touch-2", fn: "overlaps", args: [1, 2, 2, 3], expect: { kind: "value", value: false } },
      { id: "prop-dup", fn: "overlaps", args: [0, 10, 10, 20], expect: { kind: "value", value: false } },
      { id: "prop-wrong", fn: "overlaps", args: [0, 10, 9, 12], expect: { kind: "value", value: false } },
    ],
    prs: [
      {
        id: "span-pr-41",
        issue:
          "Back-to-back bookings that only touch at an endpoint are flagged as conflicts, so adjacent meetings look double-booked.",
        withheld: "The overlap predicate used <= on both endpoints, so a shared boundary counted as a conflict.",
        find: "return aStart < bEnd && bStart < aEnd;",
        replace: "return aStart <= bEnd && bStart <= aEnd;",
      },
    ],
    renames: [
      {
        id: "span-rename-overlaps",
        exportLine: "exports.overlaps = overlaps;",
        nextExport: "exports.conflicts = overlaps;",
        issue:
          "Calendar sync fails because overlaps is no longer exported. The new conflicts name can stay, but existing callers still need the old one.",
        withheld: "Alias the renamed conflicts export back to overlaps.",
      },
    ],
  },
  {
    id: "vault",
    name: "Vault",
    file: "src/vault.js",
    blurb: "Path join and session-token expiry for an object store.",
    license: "MIT",
    security: true,
    source: vault,
    specs: {
      safeJoin:
        "Join a relative path onto a root. Reject an empty path, any path that contains a parent-segment .., and any absolute path that starts with a slash. Rejections throw an Error whose message includes path, traversal, or abs respectively.",
      tokenOk:
        "A token is a string of at least 8 characters. It is valid only when now is at or after issuedAt and strictly before issuedAt plus ttl. The exact expiry instant is not valid. Anything else returns false.",
    },
    tests: [
      { id: "join-ok", fn: "safeJoin", args: ["/data", "a/b"], expect: { kind: "value", value: "/data/a/b" } },
      { id: "join-dot", fn: "safeJoin", args: ["/data", "../x"], expect: { kind: "throw", includes: "traversal" } },
      { id: "join-nested", fn: "safeJoin", args: ["/data", "a/../b"], expect: { kind: "throw", includes: "traversal" } },
      { id: "join-abs", fn: "safeJoin", args: ["/data", "/etc"], expect: { kind: "throw", includes: "abs" } },
      { id: "join-empty", fn: "safeJoin", args: ["/data", ""], expect: { kind: "throw", includes: "path" } },
      { id: "tok-ok", fn: "tokenOk", args: ["abcdefgh", 100, 90, 20], expect: { kind: "value", value: true } },
      { id: "tok-exact", fn: "tokenOk", args: ["abcdefgh", 110, 90, 20], expect: { kind: "value", value: false } },
      { id: "tok-before-end", fn: "tokenOk", args: ["abcdefgh", 109, 90, 20], expect: { kind: "value", value: true } },
      { id: "tok-short", fn: "tokenOk", args: ["abcdefg", 100, 90, 20], expect: { kind: "value", value: false } },
      { id: "tok-early", fn: "tokenOk", args: ["abcdefgh", 89, 90, 20], expect: { kind: "value", value: false } },
    ],
    proposals: [
      { id: "prop-ttl-zero", fn: "tokenOk", args: ["abcdefgh", 50, 50, 0], expect: { kind: "value", value: false } },
      { id: "prop-dup", fn: "tokenOk", args: ["abcdefgh", 110, 90, 20], expect: { kind: "value", value: false } },
      { id: "prop-wrong", fn: "safeJoin", args: ["/data", "../x"], expect: { kind: "value", value: "/data/../x" } },
    ],
    prs: [
      {
        id: "vault-pr-17",
        issue:
          "A session token presented at the exact expiry timestamp is honored. The audit log shows the instant issuedAt plus ttl being accepted.",
        withheld: "The expiry comparison was loosened from >= to >, so the exact boundary returned true.",
        find: "if (now >= issuedAt + ttl) return false;",
        replace: "if (now > issuedAt + ttl) return false;",
      },
    ],
    renames: [
      {
        id: "vault-rename-token",
        exportLine: "exports.tokenOk = tokenOk;",
        nextExport: "exports.sessionLive = tokenOk;",
        issue:
          "Gateways still import tokenOk, which is no longer exported after the session rename. Callers fail closed only by accident. Keep them working.",
        withheld: "Re-export tokenOk alongside the renamed sessionLive binding.",
      },
    ],
  },
  {
    id: "semver",
    name: "Semver",
    file: "src/semver.js",
    blurb: "Numeric version compare and a minimum-version check.",
    license: "MIT",
    security: false,
    source: semver,
    specs: {
      cmp: "Compare dotted numeric versions. Missing parts count as zero. Return 1 when the first is greater, -1 when it is smaller, and 0 when they are equal. Compare numbers, not digit strings, so 1.10 is after 1.9.",
      satisfies: "A version satisfies a floor when it is greater than or exactly equal to that floor.",
    },
    tests: [
      { id: "eq", fn: "cmp", args: ["1.2.3", "1.2.3"], expect: { kind: "value", value: 0 } },
      { id: "gt", fn: "cmp", args: ["1.2.4", "1.2.3"], expect: { kind: "value", value: 1 } },
      { id: "lt", fn: "cmp", args: ["1.2.3", "1.2.4"], expect: { kind: "value", value: -1 } },
      { id: "numeric", fn: "cmp", args: ["1.10.0", "1.9.0"], expect: { kind: "value", value: 1 } },
      { id: "major", fn: "cmp", args: ["2.0.0", "1.9.9"], expect: { kind: "value", value: 1 } },
      { id: "sat-eq", fn: "satisfies", args: ["1.0.0", "1.0.0"], expect: { kind: "value", value: true } },
      { id: "sat-under", fn: "satisfies", args: ["1.0.0", "1.0.1"], expect: { kind: "value", value: false } },
      { id: "sat-over", fn: "satisfies", args: ["2.0.0", "1.9.0"], expect: { kind: "value", value: true } },
    ],
    proposals: [
      { id: "prop-sat-eq", fn: "satisfies", args: ["3.1.4", "3.1.4"], expect: { kind: "value", value: true } },
      { id: "prop-dup", fn: "cmp", args: ["1.2.3", "1.2.3"], expect: { kind: "value", value: 0 } },
      { id: "prop-wrong", fn: "cmp", args: ["1.10.0", "1.9.0"], expect: { kind: "value", value: -1 } },
    ],
    prs: [
      {
        id: "semver-pr-7",
        issue:
          "A package whose version is exactly the minimum is treated as out of range and refused by the installer.",
        withheld: "satisfies used a strict > against the floor, so equality returned false.",
        find: "return cmp(version, floor) >= 0;",
        replace: "return cmp(version, floor) > 0;",
      },
    ],
    renames: [
      {
        id: "semver-rename-cmp",
        exportLine: "exports.cmp = cmp;",
        nextExport: "exports.compare = cmp;",
        issue:
          "Dependency resolution fails because cmp is no longer exported. The compare name can stay, but existing callers still pass two version strings into cmp.",
        withheld: "Alias compare back onto the cmp export.",
      },
    ],
  },
  {
    id: "ledger",
    name: "Ledger",
    file: "src/ledger.js",
    blurb: "Invoice lines and basis-point tax for a billing core.",
    license: "MIT",
    security: false,
    source: ledger,
    specs: {
      lineTotal:
        "A line total is quantity times unit price in cents. A negative quantity or unit price throws an Error whose message includes negative. Zero quantity totals zero.",
      invoiceTotal:
        "Sum the line totals, then add tax. Tax is the subtotal times tax basis points divided by 10000, rounded to the nearest integer. Zero basis points adds no tax.",
    },
    tests: [
      { id: "line", fn: "lineTotal", args: [2, 50], expect: { kind: "value", value: 100 } },
      { id: "line-zero", fn: "lineTotal", args: [0, 50], expect: { kind: "value", value: 0 } },
      { id: "line-neg", fn: "lineTotal", args: [-1, 50], expect: { kind: "throw", includes: "negative" } },
      {
        id: "inv-tax",
        fn: "invoiceTotal",
        args: [[{ qty: 2, unitCents: 50 }], 1000],
        expect: { kind: "value", value: 110 },
      },
      {
        id: "inv-round",
        fn: "invoiceTotal",
        args: [[{ qty: 1, unitCents: 333 }], 500],
        expect: { kind: "value", value: 350 },
      },
      {
        id: "inv-notax",
        fn: "invoiceTotal",
        args: [
          [
            { qty: 1, unitCents: 10 },
            { qty: 2, unitCents: 5 },
          ],
          0,
        ],
        expect: { kind: "value", value: 20 },
      },
    ],
    proposals: [
      {
        id: "prop-full-tax",
        fn: "invoiceTotal",
        args: [[{ qty: 1, unitCents: 100 }], 10000],
        expect: { kind: "value", value: 200 },
      },
      { id: "prop-dup", fn: "lineTotal", args: [2, 50], expect: { kind: "value", value: 100 } },
      { id: "prop-wrong", fn: "lineTotal", args: [2, 50], expect: { kind: "value", value: 50 } },
    ],
    prs: [
      {
        id: "ledger-pr-203",
        issue:
          "Tax on invoices is far too high relative to the published basis-point schedule. A 10% rate is coming out like a much larger surcharge.",
        withheld: "The basis-point divisor was changed from 10000 to 1000, scaling tax by ten.",
        find: "return sub + Math.round(sub * taxBps / 10000);",
        replace: "return sub + Math.round(sub * taxBps / 1000);",
      },
    ],
    renames: [
      {
        id: "ledger-rename-invoice",
        exportLine: "exports.invoiceTotal = invoiceTotal;",
        nextExport: "exports.totalWithTax = invoiceTotal;",
        issue:
          "Checkout still calls invoiceTotal, which is no longer exported after the tax rename. The new totalWithTax name can stay, but the old entry has to work.",
        withheld: "Re-export invoiceTotal next to totalWithTax.",
      },
    ],
  },
];
