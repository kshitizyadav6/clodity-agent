import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { gitSnapshot, parseStatusZ, renderGitState } from "../src/git.js";

const NUL = String.fromCharCode(0);

test("parseStatusZ handles renames and filenames with newlines", () => {
  const output = ["R  new-name.js", "old-name.js", "?? weird\nname.txt", ""].join(NUL);
  assert.deepEqual(parseStatusZ(output), [
    { xy: "R ", name: "new-name.js", from: "old-name.js" },
    { xy: "??", name: "weird\nname.txt", from: null },
  ]);
});

test("gitSnapshot distinguishes non-repo, clean, and dirty", async () => {
  const root = await mkdtemp(join(tmpdir(), "clodity-git-"));
  try {
    const missing = await gitSnapshot(root);
    assert.equal(missing.state, "unknown");
    assert.equal(missing.reason, "not-a-repo");

    execFileSync("git", ["init", "-q"], { cwd: root });
    assert.equal((await gitSnapshot(root)).state, "clean");

    await writeFile(join(root, "with\nnewline.txt"), "x");
    const dirty = await gitSnapshot(root);
    assert.equal(dirty.state, "dirty");
    assert.deepEqual(dirty.entries.map((entry) => entry.name), ["with\nnewline.txt"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an unknown git state never renders as clean", () => {
  assert.equal(
    renderGitState({ state: "unknown", reason: "timeout", entries: [] }),
    "git state unavailable (timed out)",
  );
  assert.match(renderGitState(null), /unavailable/);
  assert.doesNotMatch(renderGitState({ state: "unknown", reason: "timeout", entries: [] }), /clean/);
});
