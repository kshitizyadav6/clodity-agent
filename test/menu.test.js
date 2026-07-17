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

function waitForOutput(getOutput, marker, from = 0, timeoutMs = 15000) {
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

test("menu confirms switches and Esc/Ctrl+C never kill the child", async (t) => {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-menu-"));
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
  const out = () => output;
  const term = pty.spawn("bash", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(cliPath)}; echo CLODITY_EXITED`], {
    name: "xterm-256color",
    cols: 100,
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

  let cursor = await waitForOutput(out, "READY");
  assert.match(output, /Ctrl\+\] for menu/, "hotkey banner shown at start");

  term.write("\u001d");
  cursor = await waitForOutput(out, "Switch to Codex and make it default", cursor);
  assert.match(output, /Claude Code ─────◇───── Codex/, "relay motif identifies the switch target");
  assert.match(output, /j\/k also move · \? help · q exit/, "keyboard shortcuts stay visible");

  term.write("?");
  cursor = await waitForOutput(out, "CLODITY · shortcuts", cursor);
  term.write("x");
  cursor = await waitForOutput(out, "↑/↓ move · Enter select", cursor);

  // Preview is two items below the first switch target: restart, then handoff.
  term.write("j");
  await new Promise((resolve) => setTimeout(resolve, 50));
  term.write("j");
  cursor = await waitForOutput(out, "Preview handoff", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "Clodity handoff · preview", cursor);
  term.write("x");
  cursor = await waitForOutput(out, "↑/↓ move · Enter select", cursor);
  term.write("k");
  await new Promise((resolve) => setTimeout(resolve, 50));
  term.write("k");

  // Ctrl+C inside the menu closes it and kills nothing.
  term.write("\u0003");
  await new Promise((resolve) => setTimeout(resolve, 300));
  await readFile(join(project, ".clodity", "session.json"), "utf8");
  assert.doesNotMatch(output, /CLODITY_EXITED/, "supervisor still running after Ctrl+C in menu");

  // Reopen, Enter on the switch item shows a confirm step instead of switching.
  term.write("\u001d");
  cursor = await waitForOutput(out, "Switch to Codex and make it default", cursor);
  term.write("\r");
  cursor = await waitForOutput(out, "Enter to confirm · Esc to cancel", cursor);

  // Esc cancels the confirm, Esc again returns to the session.
  term.write("\u001b");
  cursor = await waitForOutput(out, "↑/↓ move · Enter select", cursor);
  term.write("\u001b");
  await new Promise((resolve) => setTimeout(resolve, 300));
  await readFile(join(project, ".clodity", "session.json"), "utf8");
  assert.doesNotMatch(output, /switched/, "no switch happened without confirmation");
  assert.doesNotMatch(output, /CLODITY_EXITED/, "child survived the whole menu round trip");
});
