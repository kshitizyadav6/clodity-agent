import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeHandoff } from "../src/handoff.js";

test("handoff contains task, transcript, and provider transition", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-handoff-"));
  try {
    const path = await writeHandoff({
      cwd,
      fromProvider: "Claude Code",
      toProvider: "Codex",
      originalTask: "Fix the parser",
      taskWasGuessed: false,
      transcriptLines: ["investigating", "changed parser.js"],
      gitBefore: null,
    });
    const content = await readFile(path, "utf8");
    assert.match(content, /requested a switch to Codex/);
    assert.match(content, /Fix the parser/);
    assert.match(content, /changed parser\.js/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
