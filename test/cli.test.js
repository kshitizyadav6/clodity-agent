import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { usage } from "../src/app.js";

test("package exposes only the clodity-agent command", async () => {
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(packageJson.bin, { "clodity-agent": "src/cli.js" });
  assert.match(usage(), /clodity-agent doctor/);
  assert.doesNotMatch(usage(), /^\s*clodity\s/m);
});
