import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { installInstructionBlock, removeInstructionBlock } from "../src/instructions.js";
import claude from "../src/providers/claude.js";

const run = promisify(execFile);

async function withProject(fn) {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-instr-"));
  try {
    return await fn(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test("instruction file is created for the session and removed after it", async () => {
  await withProject(async (cwd) => {
    const meta = await installInstructionBlock(cwd, claude);
    assert.equal(meta.created, true);
    const content = await readFile(join(cwd, "CLAUDE.md"), "utf8");
    assert.match(content, /<!-- clodity:begin -->/);
    assert.match(content, /worklog\.md/);

    await removeInstructionBlock(meta);
    await assert.rejects(readFile(join(cwd, "CLAUDE.md"), "utf8"), /ENOENT/);
  });
});

test("a pre-existing instruction file keeps user content and gets an inactive block", async () => {
  await withProject(async (cwd) => {
    await writeFile(join(cwd, "CLAUDE.md"), "# My rules\n\nBe nice.\n");
    const meta = await installInstructionBlock(cwd, claude);
    assert.equal(meta.created, false);
    let content = await readFile(join(cwd, "CLAUDE.md"), "utf8");
    assert.match(content, /# My rules/);
    assert.match(content, /worklog\.md/);

    await removeInstructionBlock(meta);
    content = await readFile(join(cwd, "CLAUDE.md"), "utf8");
    assert.match(content, /# My rules/);
    assert.match(content, /No Clodity session is active/);
    assert.doesNotMatch(content, /append exactly one line/);
  });
});

test("reinstalling rewrites only inside the fence", async () => {
  await withProject(async (cwd) => {
    await writeFile(join(cwd, "CLAUDE.md"), "top\n<!-- clodity:begin -->\nstale\n<!-- clodity:end -->\nbottom\n");
    await installInstructionBlock(cwd, claude);
    const content = await readFile(join(cwd, "CLAUDE.md"), "utf8");
    assert.match(content, /^top\n/);
    assert.match(content, /\nbottom\n$/);
    assert.doesNotMatch(content, /stale/);
    assert.equal(content.match(/clodity:begin/g).length, 1);
  });
});

test("claude hooks are merged into settings.local.json and removed cleanly", async () => {
  await withProject(async (cwd) => {
    await mkdir(join(cwd, ".claude"), { recursive: true });
    await writeFile(join(cwd, ".claude", "settings.local.json"), JSON.stringify({ model: "opus" }));
    const meta = await claude.hooks.install(cwd);
    const settings = JSON.parse(await readFile(meta.path, "utf8"));
    assert.equal(settings.model, "opus");
    assert.equal(settings.hooks.PostToolUse.length, 1);
    assert.match(settings.hooks.PostToolUse[0].hooks[0].command, /claude-hook\.js/);

    await claude.hooks.remove(cwd, meta);
    const restored = JSON.parse(await readFile(meta.path, "utf8"));
    assert.deepEqual(restored, { model: "opus" });
  });
});

test("hook script appends a sanitized hook-tagged worklog line", async () => {
  await withProject(async (cwd) => {
    await mkdir(join(cwd, ".clodity", "journal"), { recursive: true });
    const hookScript = fileURLToPath(new URL("../src/claude-hook.js", import.meta.url));
    const payload = JSON.stringify({
      tool_name: "Edit",
      tool_input: { file_path: join(cwd, "src", "secret.js") },
    });
    const child = run(process.execPath, [hookScript], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    });
    child.child.stdin.end(payload);
    await child;
    const worklog = await readFile(join(cwd, ".clodity", "journal", "worklog.md"), "utf8");
    assert.match(worklog, /edited src\/secret\.js · Edit · hook/);
  });
});
