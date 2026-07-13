import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  clearDefaultSkips,
  loadConfig,
  recordDefaultSkip,
  setDefaultProvider,
} from "../src/config.js";

test("new providers are merged into a stored fallbackOrder without reordering", async () => {
  const directory = await mkdtemp(join(tmpdir(), "clodity-config-merge-"));
  const previous = process.env.CLODITY_CONFIG_DIR;
  process.env.CLODITY_CONFIG_DIR = directory;
  try {
    // A config saved before grok shipped, with a user-chosen order.
    const { saveConfig } = await import("../src/config.js");
    await saveConfig({ defaultProvider: "codex", fallbackOrder: ["codex", "claude"] });
    const config = await loadConfig();
    assert.deepEqual(config.fallbackOrder,
      ["codex", "claude", "agy", "cursor-agent", "grok", "opencode", "copilot"]);
  } finally {
    if (previous === undefined) delete process.env.CLODITY_CONFIG_DIR;
    else process.env.CLODITY_CONFIG_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("default-skip counter accumulates, and use/reset clears it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "clodity-config-skips-"));
  const previous = process.env.CLODITY_CONFIG_DIR;
  process.env.CLODITY_CONFIG_DIR = directory;
  try {
    assert.equal((await recordDefaultSkip("codex")).count, 1);
    assert.equal((await recordDefaultSkip("codex")).count, 2);
    const third = await recordDefaultSkip("codex");
    assert.equal(third.count, 3);
    assert.equal(third.id, "claude");

    // A successful default launch resets the counter.
    await clearDefaultSkips();
    assert.equal((await loadConfig()).skippedDefault, undefined);

    // Changing the default also resets it.
    await recordDefaultSkip("codex");
    await setDefaultProvider("codex");
    assert.equal((await loadConfig()).skippedDefault, undefined);
  } finally {
    if (previous === undefined) delete process.env.CLODITY_CONFIG_DIR;
    else process.env.CLODITY_CONFIG_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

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

test("a project default overrides global config without rewriting it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "clodity-config-local-"));
  const project = await mkdtemp(join(tmpdir(), "clodity-project-local-"));
  const previous = process.env.CLODITY_CONFIG_DIR;
  process.env.CLODITY_CONFIG_DIR = directory;
  try {
    await setDefaultProvider("claude");
    await setDefaultProvider("codex", { cwd: project, local: true });

    assert.equal((await loadConfig()).defaultProvider, "claude");
    assert.equal((await loadConfig(project)).defaultProvider, "codex");
    const global = JSON.parse(await readFile(join(directory, "config.json"), "utf8"));
    const local = JSON.parse(await readFile(join(project, ".clodity", "config.json"), "utf8"));
    assert.equal(global.defaultProvider, "claude");
    assert.deepEqual(local, { defaultProvider: "codex" });
  } finally {
    if (previous === undefined) delete process.env.CLODITY_CONFIG_DIR;
    else process.env.CLODITY_CONFIG_DIR = previous;
    await rm(directory, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});
