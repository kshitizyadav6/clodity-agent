import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const STUB = `#!/bin/sh
case "$1" in
  --version) echo "stub 1.0.0"; exit 0 ;;
  auth|login|status) exit 0 ;;
esac
echo "ARGS:$@"
echo READY
exec sleep 60
`;

function waitForOutput(getOutput, marker, from = 0, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const tick = () => {
      const index = getOutput().indexOf(marker, from);
      if (index !== -1) return resolve(index + marker.length);
      if (Date.now() - startedAt > timeoutMs) {
        return reject(new Error(`timed out waiting for ${JSON.stringify(marker)}`));
      }
      setTimeout(tick, 40);
    };
    tick();
  });
}

async function launch(t) {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-switch-"));
  const bin = join(root, "bin");
  const home = join(root, "home");
  const project = join(root, "project");
  await Promise.all([mkdir(bin), mkdir(home), mkdir(project)]);
  for (const name of ["claude", "codex"]) {
    await writeFile(join(bin, name), STUB);
    await chmod(join(bin, name), 0o755);
  }
  await mkdir(join(root, "config"), { recursive: true });
  await writeFile(join(root, "config", "config.json"), JSON.stringify({ defaultProvider: "claude" }));
  const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
  let output = "";
  const term = pty.spawn("bash", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(cliPath)}; echo CLODITY_EXITED`], {
    name: "xterm-256color",
    cols: 120,
    rows: 30,
    cwd: project,
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      TERM: "xterm-256color",
      CLODITY_CONFIG_DIR: join(root, "config"),
    },
  });
  term.onData((data) => { output += data; });
  t.after(async () => {
    try {
      const session = JSON.parse(await readFile(join(project, ".clodity", "session.json"), "utf8"));
      process.kill(session.supervisorPid, "SIGTERM");
    } catch { /* Session already gone. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
    try { term.kill("SIGKILL"); } catch { /* Already gone. */ }
    await rm(root, { recursive: true, force: true });
  });
  return { term, project, out: () => output };
}

test("switching with no activity starts the next provider bare, no handoff", async (t) => {
  const { term, project, out } = await launch(t);
  let cursor = await waitForOutput(out, "READY");

  term.write("\u001d");
  cursor = await waitForOutput(out, "Switch to Codex and make it default", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "Enter to confirm", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "(fresh session)", cursor);

  await assert.rejects(readFile(join(project, ".clodity", "handoff.md"), "utf8"), /ENOENT/,
    "no handoff.md for a clean switch");
  const argsAt = await waitForOutput(out, "ARGS:", cursor);
  await waitForOutput(out, "READY", cursor);
  const argsLine = out().slice(argsAt - 5, out().indexOf("READY", argsAt));
  assert.doesNotMatch(argsLine, /taking over/, "next provider launched without a takeover prompt");
});

test("switching after real activity writes a handoff and a takeover prompt", async (t) => {
  const { term, project, out } = await launch(t);
  let cursor = await waitForOutput(out, "READY");

  // Do observable work: the watcher should record this edit as activity.
  await writeFile(join(project, "touched.txt"), "content");
  await new Promise((resolve) => setTimeout(resolve, 2600));

  term.write("\u001d");
  cursor = await waitForOutput(out, "Switch to Codex and make it default", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "Enter to confirm", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "carried over: 1 file changes", cursor);

  const handoff = await readFile(join(project, ".clodity", "handoff.md"), "utf8");
  assert.match(handoff, /edit · touched\.txt/);
  assert.match(handoff, /switch to Codex/i);
  await waitForOutput(out, "ARGS:You are taking over an in-progress task", cursor);
});
