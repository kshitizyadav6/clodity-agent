import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const STUB = `#!/bin/sh
case "$1" in
  --version) echo "stub-claude 1.0.0"; exit 0 ;;
  auth) exit 0 ;;
esac
echo READY
exec sleep 30
`;

function waitFor(predicate, { timeoutMs = 15000, intervalMs = 50 } = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const tick = async () => {
      try {
        if (await predicate()) return resolve();
      } catch {
        // Keep polling.
      }
      if (Date.now() - startedAt > timeoutMs) return reject(new Error("timed out waiting"));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

test("teardown runs cleanups once and in reverse order", async () => {
  const { onTeardown, teardown } = await import("../src/teardown.js");
  const calls = [];
  onTeardown(() => calls.push("first"));
  onTeardown(() => calls.push("second"));
  await teardown("test");
  await teardown("test-again");
  assert.deepEqual(calls, ["second", "first"]);
});

test("SIGINT restores cooked terminal state and clears session state", async (t) => {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-teardown-"));
  const bin = join(root, "bin");
  const home = join(root, "home");
  const project = join(root, "project");
  await Promise.all([mkdir(bin), mkdir(home), mkdir(project)]);
  await writeFile(join(bin, "claude"), STUB);
  await chmod(join(bin, "claude"), 0o755);
  await mkdir(join(root, "config"), { recursive: true });
  await writeFile(join(root, "config", "config.json"), JSON.stringify({ defaultProvider: "claude" }));

  const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
  const sessionStatePath = join(project, ".clodity", "session.json");
  let output = "";
  const node = JSON.stringify(process.execPath);
  const term = pty.spawn("bash", ["-c", `${node} ${JSON.stringify(cliPath)}; stty -a; echo STTY_DONE`], {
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
  t.after(() => {
    try { term.kill("SIGKILL"); } catch { /* Already gone. */ }
    return rm(root, { recursive: true, force: true });
  });

  await waitFor(() => output.includes("READY"));
  const session = JSON.parse(await readFile(sessionStatePath, "utf8"));
  assert.equal(session.provider, "claude");

  process.kill(session.supervisorPid, "SIGINT");
  await waitFor(() => output.includes("STTY_DONE"));

  const sttyReport = output.slice(output.indexOf("READY"));
  assert.match(sttyReport, / icanon/, "canonical mode restored");
  assert.match(sttyReport, / echo /, "echo restored");
  await assert.rejects(readFile(sessionStatePath, "utf8"), /ENOENT/, "session.json cleared");
});
