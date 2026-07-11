import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Journal, journalDir } from "../src/journal.js";
import { startWatcher } from "../src/watcher.js";

test("watcher records file edits as journal events with activity", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-watcher-"));
  try {
    const journal = new Journal(cwd);
    await journal.open({ provider: "claude" });
    const watcher = startWatcher({ cwd, journal });

    await new Promise((resolve) => setTimeout(resolve, 100));
    await writeFile(join(cwd, "touched.txt"), "content");
    // Debounce is 2s; wait past it, then close (close also flushes).
    await new Promise((resolve) => setTimeout(resolve, 2600));
    await watcher.close();
    await journal.close();

    const events = await readFile(join(journalDir(cwd), "events.log"), "utf8");
    assert.match(events, /edit · touched\.txt/);
    const state = JSON.parse(await readFile(join(journalDir(cwd), "state.json"), "utf8"));
    assert.ok(state.activity >= 1, "edit counted as activity");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
