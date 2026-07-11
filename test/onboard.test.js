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

test("first run walks the setup and lands in a live session exactly once", async (t) => {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-onboard-"));
  const bin = join(root, "bin");
  const home = join(root, "home");
  const project = join(root, "project");
  await Promise.all([mkdir(bin), mkdir(home), mkdir(project)]);
  await writeFile(join(bin, "claude"), STUB);
  await chmod(join(bin, "claude"), 0o755);

  const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
  const env = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    TERM: "xterm-256color",
    CLODITY_CONFIG_DIR: join(root, "config"),
  };
  const spawnClodity = () => {
    let output = "";
    const term = pty.spawn("bash", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(cliPath)}; echo CLODITY_EXITED`], {
      name: "xterm-256color", cols: 120, rows: 30, cwd: project, env,
    });
    term.onData((data) => { output += data; });
    return { term, out: () => output };
  };

  const first = spawnClodity();
  t.after(async () => {
    for (const session of [first, second]) {
      try { session?.term.kill("SIGKILL"); } catch { /* Already gone. */ }
    }
    await rm(root, { recursive: true, force: true });
  });

  // Wordmark, live rollcall, picker.
  let cursor = await waitForOutput(first.out, "switch mid-task, your work carries over");
  cursor = await waitForOutput(first.out, "not installed", cursor);
  cursor = await waitForOutput(first.out, "pick a default agent", cursor);
  first.term.write("\r");

  // Hotkey teach screen, then the session launches immediately.
  cursor = await waitForOutput(first.out, "opens the menu", cursor);
  first.term.write("\r");
  cursor = await waitForOutput(first.out, "default set to claude", cursor);
  assert.match(first.out(), /shortcut: cly/);
  await waitForOutput(first.out, "READY", cursor);

  const config = JSON.parse(await readFile(join(root, "config", "config.json"), "utf8"));
  assert.equal(config.defaultProvider, "claude");

  // Tear the first session down, then confirm a second run skips first-run.
  const session = JSON.parse(await readFile(join(project, ".clodity", "session.json"), "utf8"));
  process.kill(session.supervisorPid, "SIGTERM");
  await waitForOutput(first.out, "CLODITY_EXITED");

  var second = spawnClodity();
  await waitForOutput(second.out, "READY");
  assert.doesNotMatch(second.out(), /pick a default agent/, "no first-run on the second launch");
  try {
    const running = JSON.parse(await readFile(join(project, ".clodity", "session.json"), "utf8"));
    process.kill(running.supervisorPid, "SIGTERM");
  } catch { /* Already gone. */ }
  await new Promise((resolve) => setTimeout(resolve, 300));
});
