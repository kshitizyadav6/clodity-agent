import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { renderHandoff, writeHandoff } from "../src/handoff.js";
import { Journal, journalDir } from "../src/journal.js";

test("handoff is rendered purely from the journal", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-handoff-"));
  try {
    const journal = new Journal(cwd);
    await journal.open({
      provider: "claude",
      task: "Fix the parser",
      taskSource: "argument",
      nativeSessionLog: "/fake/native-session.jsonl",
    });
    await journal.event("edit · parser.js +3 -1", { activity: true });
    await appendFile(join(journalDir(cwd), "worklog.md"),
      "12:00 · patched tokenizer · parser.js · off-by-one · run tests · agent\n");
    await journal.close();

    const path = await writeHandoff({ cwd, toProvider: "Codex" });
    const content = await readFile(path, "utf8");
    assert.match(content, /Work came from claude\. The user requested a switch to Codex\./);
    assert.match(content, /## Original task/);
    assert.match(content, /Fix the parser/);
    assert.match(content, /patched tokenizer/);
    assert.match(content, /edit · parser\.js \+3 -1/);
    assert.match(content, /full transcript: .*transcript\.log/);
    assert.match(content, /native session log: \/fake\/native-session\.jsonl/);
    assert.match(content, /not a Git repository/);

    const onDemand = await renderHandoff({ cwd });
    assert.match(onDemand, /Rendered on demand/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a best-guess task is labelled as such", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-handoff-guess-"));
  try {
    const journal = new Journal(cwd);
    await journal.open({ provider: "codex", task: "add dark mode", taskSource: "first-line" });
    await journal.close();
    const content = await renderHandoff({ cwd });
    assert.match(content, /## Best-guess first typed line/);
    assert.match(content, /add dark mode/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
