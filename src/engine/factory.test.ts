import assert from "node:assert/strict";
import { test } from "node:test";
import { castFactory, grade } from "./factory.ts";
import { prepareLocal } from "./local.ts";
import { FAMILIES } from "./types.ts";

test("emitted tasks are execution-grounded, stable, and leakage-safe", async () => {
  const report = await castFactory(1);
  assert.ok(report.bundles.length >= 8, `only ${report.bundles.length} bundles`);
  for (const family of FAMILIES) {
    assert.ok(
      report.bundles.some((bundle) => bundle.family === family),
      `missing family ${family}`,
    );
  }
  for (const bundle of report.bundles) {
    const failed = bundle.gates.filter((gate) => !gate.pass);
    assert.deepEqual(
      failed,
      [],
      `${bundle.id} ${failed.map((gate) => gate.detail).join(" | ")}`,
    );
    assert.equal(bundle.prompt.includes(bundle.withheld), false, bundle.id);
    if (bundle.family === "test-generation") {
      assert.ok((bundle.kept?.length ?? 0) > 0);
      assert.ok((await grade(bundle.starter, bundle.tests)).every((outcome) => outcome.pass));
      continue;
    }
    assert.ok(bundle.outcomesBefore.some((outcome) => !outcome.pass), bundle.id);
    assert.ok(bundle.outcomesAfter.every((outcome) => outcome.pass), bundle.id);
    assert.ok(bundle.starter !== bundle.oracle, bundle.id);
    const again = await grade(bundle.oracle, bundle.tests);
    assert.ok(again.every((outcome) => outcome.pass), bundle.id);
    const before = await grade(bundle.starter, bundle.tests);
    assert.deepEqual(
      before.map((outcome) => outcome.pass),
      bundle.outcomesBefore.map((outcome) => outcome.pass),
    );
    for (const distractor of bundle.distractors) {
      assert.ok((await grade(distractor.source, bundle.tests)).some((outcome) => !outcome.pass));
    }
  }
  assert.ok(report.rejections.length > 0);
  assert.equal(report.metrics.groundedRate, 1);
  assert.equal(report.metrics.flipRate, 0);
  assert.ok(report.metrics.constructionRate > 0 && report.metrics.constructionRate < 1);

  const againReport = await castFactory(1);
  assert.deepEqual(
    againReport.bundles.map((bundle) => bundle.id),
    report.bundles.map((bundle) => bundle.id),
  );
  const other = await castFactory(9);
  assert.deepEqual(
    new Set(other.bundles.map((bundle) => bundle.id)),
    new Set(report.bundles.map((bundle) => bundle.id)),
  );
});

test("a python module is executed and cast", async () => {
  const source = `def quota(used, limit):
    if limit <= 0:
        raise ValueError("limit")
    return limit - used

def label(left):
    if left == 0:
        return "empty"
    return "open"
`;
  const prepared = await prepareLocal({
    name: "quota",
    source,
    testsText: JSON.stringify({
      tests: [
        { id: "left", fn: "quota", args: [2, 10], expect: { kind: "value", value: 8 } },
        { id: "empty", fn: "label", args: [0], expect: { kind: "value", value: "empty" } },
        { id: "open", fn: "label", args: [4], expect: { kind: "value", value: "open" } },
      ],
    }),
    security: false,
    file: "src/quota.py",
  });
  assert.ok(!("error" in prepared), "error" in prepared ? prepared.error : "");
  if ("error" in prepared) return;
  const report = await castFactory(1, [prepared.repo]);
  assert.ok(report.bundles.some((bundle) => bundle.family === "bug-fix"), report.rejections.map((item) => item.reason).join(" | "));
});

