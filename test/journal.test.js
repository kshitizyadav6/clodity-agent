import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Journal, journalDir, readJournal, sanitize } from "../src/journal.js";

async function withProject(fn) {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-journal-"));
  try {
    return await fn(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test("every append bumps seq once and concurrent appends lose nothing", async () => {
  await withProject(async (cwd) => {
    const journal = new Journal(cwd);
    await journal.open({ provider: "claude", task: "fix it", taskSource: "argument" });
    await Promise.all(Array.from({ length: 20 }, (_, index) =>
      journal.event(`edit · file-${index}.js`, { activity: true })));
    await journal.close();

    const events = (await readFile(join(journalDir(cwd), "events.log"), "utf8"))
      .split("\n").filter(Boolean);
    assert.equal(events.length, 20);
    const state = JSON.parse(await readFile(join(journalDir(cwd), "state.json"), "utf8"));
    assert.equal(state.seq, 20);
    assert.equal(state.activity, 20);
    assert.equal(state.edits, 20, "edit events feed the carried-over count");
    assert.equal(state.task, "fix it");
  });
});

test("lifecycle events bump seq but never activity", async () => {
  await withProject(async (cwd) => {
    const journal = new Journal(cwd);
    await journal.open({ provider: "claude" });
    await journal.event("session · started claude");
    await journal.event("session · child exited with code 0");
    await journal.close();
    const state = JSON.parse(await readFile(join(journalDir(cwd), "state.json"), "utf8"));
    assert.equal(state.seq, 2);
    assert.equal(state.activity, 0);
  });
});

test("transcript lines are flushed, sanitized, and counted as one append", async () => {
  await withProject(async (cwd) => {
    const journal = new Journal(cwd);
    await journal.open({ provider: "codex" });
    journal.transcript(["hello", "token sk-test123 leaked"]);
    await journal.close();
    const transcript = await readFile(join(journalDir(cwd), "transcript.log"), "utf8");
    assert.match(transcript, /hello/);
    assert.match(transcript, /sk-\*\*\*/);
    assert.doesNotMatch(transcript, /sk-test123/);
    const state = JSON.parse(await readFile(join(journalDir(cwd), "state.json"), "utf8"));
    assert.equal(state.seq, 1);
    assert.equal(state.activity, 0);
  });
});

test("readJournal returns state and tails", async () => {
  await withProject(async (cwd) => {
    const journal = new Journal(cwd);
    await journal.open({ provider: "claude", task: "t" });
    await journal.event("edit · a.js", { activity: true });
    await journal.close();
    const view = await readJournal(cwd);
    assert.equal(view.state.provider, "claude");
    assert.equal(view.events.length, 1);
    assert.match(view.events[0], /edit · a\.js/);
    assert.deepEqual(view.worklog, []);
  });
});

test("sanitizer masks the documented secret shapes", () => {
  assert.equal(sanitize("key sk-abc123XYZ done"), "key sk-*** done");
  assert.equal(sanitize("Authorization: Bearer eyJhbGciOi.something"), "Authorization: Bearer ***");
  assert.equal(sanitize("ghp_0123456789abcdef"), "ghp_***");
  assert.equal(sanitize("AWS_SECRET_ACCESS_KEY=abc/DEF+123"), "AWS_SECRET_ACCESS_KEY=***");
  const blob = "A".repeat(50);
  assert.equal(sanitize(`TOKEN=${blob}`), "TOKEN=***");
  assert.equal(sanitize("plain text = fine"), "plain text = fine");
});
