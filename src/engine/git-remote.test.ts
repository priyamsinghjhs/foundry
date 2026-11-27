import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGitModule, parseGitHubTarget, parseGitManifest } from "./git-remote.ts";
import { prepareLocal } from "./local.ts";

test("parse a GitHub repository address", () => {
  const root = parseGitHubTarget("https://github.com/priyamsinghjhs/foundry");
  assert.deepEqual(root, { owner: "priyamsinghjhs", repo: "foundry", ref: "HEAD" });
  const blob = parseGitHubTarget("https://github.com/priyamsinghjhs/foundry.git/blob/main/examples/quota.js");
  assert.deepEqual(blob, {
    owner: "priyamsinghjhs",
    repo: "foundry",
    ref: "main",
    path: "examples/quota.js",
  });
  const short = parseGitHubTarget("priyamsinghjhs/foundry");
  assert.deepEqual(short, { owner: "priyamsinghjhs", repo: "foundry", ref: "HEAD" });
  const other = parseGitHubTarget("https://gitlab.com/acme/widget");
  assert.ok("error" in other);
});

test("a foundry.json points at the module and the cast stays local", async () => {
  const files: Record<string, string> = {
    "foundry.json": JSON.stringify({
      name: "Quota",
      source: "examples/quota.js",
      tests: "examples/quota.tests.json",
    }),
    "examples/quota.js": "function quota(used, limit) {\n  return limit - used;\n}\n",
    "examples/quota.tests.json": JSON.stringify({
      tests: [{ id: "left", fn: "quota", args: [2, 10], expect: { kind: "value", value: 8 } }],
    }),
  };
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const marker = "/contents/";
    const start = url.pathname.indexOf(marker);
    const path = decodeURIComponent(url.pathname.slice(start + marker.length));
    const body = files[path];
    if (!body) return new Response("missing", { status: 404 });
    return new Response(body, { status: 200 });
  };
  const loaded = await loadGitModule({ repo: "https://github.com/acme/quota", security: false }, fetchImpl);
  assert.ok(!("error" in loaded));
  if ("error" in loaded) return;
  assert.equal(loaded.name, "Quota");
  assert.equal(loaded.file, "examples/quota.js");
  const prepared = prepareLocal({
    name: loaded.name,
    source: loaded.source,
    testsText: loaded.testsText,
    security: loaded.security,
    file: loaded.file,
    blurb: loaded.blurb,
  });
  assert.ok(!("error" in prepared));
  if ("error" in prepared) return;
  assert.equal(prepared.repo.file, "examples/quota.js");
  assert.match(prepared.repo.blurb, /github.com\/acme\/quota/);
});

test("foundry.json must name source and tests", () => {
  const missing = parseGitManifest("{}");
  assert.ok("error" in missing);
});
