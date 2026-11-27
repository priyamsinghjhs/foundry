import assert from "node:assert/strict";
import { test } from "node:test";
import { callAll } from "./languages.ts";

const CASES = [
  ["ruby", "def quota(used, limit)\n  raise 'limit' if limit <= 0\n  limit - used\nend\n"],
  ["php", "<?php function quota($used, $limit) { if ($limit <= 0) throw new Exception('limit'); return $limit - $used; }\n"],
  ["lua", "function quota(used, limit)\n  if limit <= 0 then error('limit') end\n  return limit - used\nend\n"],
  ["perl", "sub quota {\n  my ($used, $limit) = @_;\n  die \"limit\\n\" if $limit <= 0;\n  return $limit - $used;\n}\n"],
  ["python", "def quota(used, limit):\n    if limit <= 0:\n        raise RuntimeError('limit')\n    return limit - used\n"],
] as const;

for (const [lang, source] of CASES) {
  test(`${lang} runs without a host install`, { timeout: 120_000 }, async () => {
    const ran = await callAll(lang, source, [{ id: "left", fn: "quota", args: [2, 10] }]);
    assert.ok(!("error" in ran), "error" in ran ? ran.error : "");
    if ("error" in ran) return;
    assert.equal(ran.results[0]?.threw, false);
    assert.equal(ran.results[0]?.value, 8);
  });
}
