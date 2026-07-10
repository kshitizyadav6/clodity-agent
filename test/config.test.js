import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig, setDefaultProvider } from "../src/config.js";

test("config defaults and sticky provider are persisted", async () => {
  const directory = await mkdtemp(join(tmpdir(), "clodity-config-"));
  const previous = process.env.CLODITY_CONFIG_DIR;
  process.env.CLODITY_CONFIG_DIR = directory;
  try {
    assert.equal((await loadConfig()).defaultProvider, "claude");
    await setDefaultProvider("codex");
    assert.equal((await loadConfig()).defaultProvider, "codex");
    const saved = JSON.parse(await readFile(join(directory, "config.json"), "utf8"));
    assert.equal(saved.defaultProvider, "codex");
  } finally {
    if (previous === undefined) delete process.env.CLODITY_CONFIG_DIR;
    else process.env.CLODITY_CONFIG_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
