import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { usage } from "../src/app.js";

test("package exposes clodity, clodity-agent, and the cly short alias", async () => {
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(packageJson.bin, {
    clodity: "src/cli.js",
    "clodity-agent": "src/cli.js",
    cly: "src/cli.js",
  });
  assert.match(usage(), /clodity doctor/);
});
