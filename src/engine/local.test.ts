import assert from "node:assert/strict";
import { test } from "node:test";
import { castFactory } from "./factory.ts";
import { sheetFiles, zipStore } from "./git-bundle.ts";
import { prepareLocal, SAMPLE_SOURCE, SAMPLE_TESTS } from "./local.ts";
import { FAMILIES } from "./types.ts";

test("a local module casts on device and packs a git tree", async () => {
  const prepared = await prepareLocal({
    name: "Quota",
    source: SAMPLE_SOURCE,
    testsText: SAMPLE_TESTS,
    security: false,
  });
  assert.ok(!("error" in prepared), "error" in prepared ? prepared.error : "");
  if ("error" in prepared) return;
  const report = await castFactory(2, [prepared.repo]);
  assert.ok(report.bundles.length > 0);
  for (const family of FAMILIES) {
    if (family === "security") continue;
    assert.ok(
      report.bundles.some((bundle) => bundle.family === family),
      family,
    );
  }
  for (const bundle of report.bundles) {
    assert.ok(bundle.gates.every((gate) => gate.pass), bundle.id);
    assert.equal(bundle.prompt.includes(bundle.withheld), false);
  }
  const files = sheetFiles(report);
  assert.ok(files.some((file) => file.path === "README.md"));
  assert.ok(files.some((file) => file.path.endsWith("/solver/prompt.md")));
  assert.ok(files.some((file) => file.path.endsWith("/author/withheld.md")));
  const zip = zipStore(files);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
});
