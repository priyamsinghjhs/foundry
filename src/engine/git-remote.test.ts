import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGitModules, parseGitHubTarget, parseGitManifest, testsFromSource } from "./git-remote.ts";
import { prepareLocal, SAMPLE_SOURCE } from "./local.ts";

const QUOTA = `function quota(used, limit) {
  if (limit <= 0) throw new Error("limit");
  return limit - used;
}
`;

function fakeGit(files: Record<string, string>, onAuth?: (value: string | undefined) => void): typeof fetch {
  return async (input, init) => {
    const headers = init?.headers as Record<string, string> | undefined;
    onAuth?.(headers?.Authorization);
    const url = String(input);
    if (/\/repos\/acme\/[^/]+$/.test(url)) {
      return new Response(JSON.stringify({ default_branch: "main", private: false }));
    }
    if (url.includes("/git/trees/")) {
      return new Response(
        JSON.stringify({
          tree: Object.keys(files).map((path) => ({ path, type: "blob", size: files[path].length })),
        }),
      );
    }
    const marker = "/contents/";
    const start = url.indexOf(marker);
    if (start < 0) return new Response("missing", { status: 404 });
    const path = decodeURIComponent(url.slice(start + marker.length).split("?")[0]);
    const body = files[path];
    if (!body) return new Response("missing", { status: 404 });
    return new Response(body);
  };
}

test("parse a GitHub repository address", () => {
  const root = parseGitHubTarget("https://github.com/priyamsinghjhs/foundry");
  assert.deepEqual(root, { owner: "priyamsinghjhs", repo: "foundry", ref: "HEAD" });
  const short = parseGitHubTarget("priyamsinghjhs/foundry");
  assert.deepEqual(short, { owner: "priyamsinghjhs", repo: "foundry", ref: "HEAD" });
  const other = parseGitHubTarget("https://gitlab.com/acme/widget");
  assert.ok("error" in other);
});

test("a repo link is enough when foundry.json is present", async () => {
  const loaded = await loadGitModules(
    { repo: "https://github.com/acme/quota", security: false },
    fakeGit({
      "foundry.json": JSON.stringify({
        name: "Quota",
        source: "examples/quota.js",
        tests: "examples/quota.tests.json",
      }),
      "examples/quota.js": QUOTA,
      "examples/quota.tests.json": JSON.stringify({
        tests: [{ id: "left", fn: "quota", args: [2, 10], expect: { kind: "value", value: 8 } }],
      }),
    }),
  );
  assert.ok(!("error" in loaded));
  if ("error" in loaded) return;
  assert.equal(loaded.modules[0]?.file, "examples/quota.js");
  assert.equal(loaded.modules[0]?.name, "Quota");
});

test("a repo with only a JavaScript file is locked from its behavior", async () => {
  const loaded = await loadGitModules(
    { repo: "acme/quota", security: false },
    fakeGit({ "src/quota.js": QUOTA }),
  );
  assert.ok(!("error" in loaded));
  if ("error" in loaded) return;
  const file = loaded.modules[0];
  assert.equal(file?.file, "src/quota.js");
  const prepared = prepareLocal({
    name: file.name,
    source: file.source,
    testsText: file.testsText,
    security: file.security,
    file: file.file,
    blurb: file.blurb,
  });
  assert.ok(!("error" in prepared), "error" in prepared ? prepared.error : "");
});

test("an application repo is cast from its library files, not its entrypoint", async () => {
  const loaded = await loadGitModules(
    { repo: "https://github.com/acme/revenue", security: false },
    fakeGit({
      "src/app.py": "import streamlit as st\n\ndef main():\n    return 1\n",
      "cloudflare/shared/money.ts":
        "export function inrExact(n: number): string {\n  if (n < 0) return \"neg\";\n  return \"pos\";\n}\n",
    }),
  );
  assert.ok(!("error" in loaded), "error" in loaded ? loaded.error : "");
  if ("error" in loaded) return;
  assert.ok(loaded.modules.some((file) => file.file.endsWith("money.ts")));
  assert.equal(
    loaded.modules.some((file) => file.file.endsWith("app.py")),
    false,
  );
});

test("a private repo asks for a token, and a token is sent to GitHub", async () => {
  const missing = await loadGitModules(
    { repo: "acme/quota", security: false },
    async () => new Response("nope", { status: 404 }),
  );
  assert.ok("error" in missing && missing.error.includes("private"));
  let auth = "";
  const loaded = await loadGitModules(
    { repo: "acme/quota", token: "ghp_test", security: false },
    fakeGit({ "src/quota.js": QUOTA }, (value) => {
      auth = value ?? "";
    }),
  );
  assert.equal(auth, "Bearer ghp_test");
  assert.ok(!("error" in loaded));
});

test("behavior tests come from the source itself", () => {
  const tests = testsFromSource(SAMPLE_SOURCE);
  assert.ok(tests.some((item) => item.fn === "quota" && item.expect.kind === "value"));
  assert.ok(tests.some((item) => item.fn === "label"));
});

test("foundry.json must name source and tests", () => {
  const missing = parseGitManifest("{}");
  assert.ok("error" in missing);
});
