import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { writeJsonAtomic } from "../src/config.js";
import { journalDir } from "../src/journal.js";
import { archiveJournal, detectInterruptedSession, timeAgo } from "../src/recovery.js";

function deadPid() {
  // A real PID that is guaranteed dead: a child that already exited.
  const child = spawnSync("true");
  return child.pid;
}

async function seedProject(cwd, { activity, lastActivityAt }) {
  await mkdir(journalDir(cwd), { recursive: true });
  await writeJsonAtomic(join(cwd, ".clodity", "session.json"), {
    provider: "claude",
    providerPid: 1,
    supervisorPid: deadPid(),
    startedAt: new Date().toISOString(),
  });
  await writeJsonAtomic(join(journalDir(cwd), "state.json"), {
    seq: 5,
    activity,
    edits: activity,
    worklogLines: 0,
    lastActivityAt,
    provider: "claude",
    startedAt: lastActivityAt,
    task: "fix the parser",
    taskSource: "argument",
  });
}

test("detection distinguishes live, idle, interrupted, and expired sessions", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-recover-detect-"));
  try {
    assert.equal((await detectInterruptedSession(cwd)).kind, "none", "no session file");

    await seedProject(cwd, { activity: 3, lastActivityAt: new Date().toISOString() });
    assert.equal((await detectInterruptedSession(cwd)).kind, "interrupted");

    // A live supervisor is someone else's session, not a crash.
    await writeJsonAtomic(join(cwd, ".clodity", "session.json"), {
      provider: "claude", providerPid: 1, supervisorPid: process.pid,
      startedAt: new Date().toISOString(),
    });
    assert.equal((await detectInterruptedSession(cwd)).kind, "none");

    // Crashed but idle: cleanup only, never a prompt.
    await seedProject(cwd, { activity: 0, lastActivityAt: new Date().toISOString() });
    assert.equal((await detectInterruptedSession(cwd)).kind, "idle");

    // Older than the window: archive path.
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await seedProject(cwd, { activity: 3, lastActivityAt: old });
    assert.equal((await detectInterruptedSession(cwd)).kind, "expired");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("archiveJournal moves the journal aside without deleting it", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-recover-archive-"));
  try {
    await mkdir(journalDir(cwd), { recursive: true });
    await writeFile(join(journalDir(cwd), "state.json"), "{}");
    await writeFile(join(journalDir(cwd), "worklog.md"), "12:00 · did · x · y · z · agent\n");
    const destination = await archiveJournal(cwd);
    assert.match(destination, /journal\/archive\//);
    assert.match(await readFile(join(destination, "worklog.md"), "utf8"), /did · x/);
    await assert.rejects(readFile(join(journalDir(cwd), "worklog.md"), "utf8"), /ENOENT/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("timeAgo renders human ages", () => {
  assert.equal(timeAgo(10_000), "just now");
  assert.equal(timeAgo(23 * 60_000), "23 min ago");
  assert.equal(timeAgo(2 * 60 * 60_000), "2h ago");
  assert.equal(timeAgo(3 * 24 * 60 * 60_000), "3d ago");
});

// --- end-to-end: kill -9 the supervisor mid-task, relaunch, recover ---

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
        return reject(new Error(`timed out waiting for ${JSON.stringify(marker)}\nOutput:\n${getOutput()}`));
      }
      setTimeout(tick, 40);
    };
    tick();
  });
}

// A live session keeps a file watcher on the project, and deleting the
// tree makes it write new journal entries mid-rm — so cleanup must stop
// the supervisor first, and rm retries the ENOTEMPTY races out.
async function rmWithRetry(path) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await rm(path, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== "ENOTEMPTY" && error.code !== "EBUSY") throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return rm(path, { recursive: true, force: true });
}

async function crashALiveSession(t, pty, root, project) {
  const bin = join(root, "bin");
  const home = join(root, "home");
  await Promise.all([mkdir(bin, { recursive: true }), mkdir(home, { recursive: true }), mkdir(project, { recursive: true })]);
  await writeFile(join(bin, "claude"), STUB);
  await chmod(join(bin, "claude"), 0o755);
  await mkdir(join(root, "config"), { recursive: true });
  await writeFile(join(root, "config", "config.json"), JSON.stringify({ defaultProvider: "claude" }));

  const cliPath = fileURLToPath(new URL("../src/cli.js", import.meta.url));
  const env = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    TERM: "xterm-256color",
    CLODITY_CONFIG_DIR: join(root, "config"),
  };
  const terms = [];
  const spawnClodity = () => {
    let output = "";
    const term = pty.spawn("bash", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(cliPath)}; echo CLODITY_EXITED`], {
      name: "xterm-256color", cols: 120, rows: 30, cwd: project, env,
    });
    term.onData((data) => { output += data; });
    terms.push(term);
    return { term, out: () => output };
  };

  // One cleanup with explicit ordering: stop the live supervisor so its
  // watcher and journal close, then kill the PTY wrappers, then delete.
  t.after(async () => {
    try {
      const session = JSON.parse(await readFile(join(project, ".clodity", "session.json"), "utf8"));
      process.kill(session.supervisorPid, "SIGTERM");
      await new Promise((resolve) => setTimeout(resolve, 800));
    } catch { /* No live session left behind. */ }
    for (const term of terms) {
      try { term.kill("SIGKILL"); } catch { /* Already gone. */ }
    }
    await rmWithRetry(root);
  });

  const first = spawnClodity();
  await waitForOutput(first.out, "READY");
  await writeFile(join(project, "touched.txt"), "work in progress");
  await new Promise((resolve) => setTimeout(resolve, 2600));

  // kill -9: no teardown, session.json and the journal stay behind.
  const session = JSON.parse(await readFile(join(project, ".clodity", "session.json"), "utf8"));
  process.kill(session.supervisorPid, "SIGKILL");
  await waitForOutput(first.out, "CLODITY_EXITED");
  const state = JSON.parse(await readFile(join(journalDir(project), "state.json"), "utf8"));
  assert.ok(state.activity > 0, `expected watched activity before crash, received ${state.activity}\nOutput:\n${first.out()}`);
  return spawnClodity;
}

test("resume after kill -9 hands the journal to the relaunched agent", async (t) => {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-recover-resume-"));
  const project = join(root, "project");
  const spawnClodity = await crashALiveSession(t, pty, root, project);

  const second = spawnClodity();
  let cursor = await waitForOutput(second.out, "found an interrupted session · claude");
  second.term.write("r");
  cursor = await waitForOutput(second.out, "resuming with handoff", cursor);
  await waitForOutput(second.out, "ARGS:You are taking over an in-progress task", cursor);

  const handoff = await readFile(join(project, ".clodity", "handoff.md"), "utf8");
  assert.match(handoff, /session was interrupted/);
  assert.match(handoff, /edit · touched\.txt/);
});

test("fresh after kill -9 archives the journal and starts bare", async (t) => {
  const pty = await import("node-pty");
  const root = await mkdtemp(join(tmpdir(), "clodity-recover-fresh-"));
  const project = join(root, "project");
  const spawnClodity = await crashALiveSession(t, pty, root, project);

  const second = spawnClodity();
  let cursor = await waitForOutput(second.out, "found an interrupted session · claude");
  second.term.write("f");
  cursor = await waitForOutput(second.out, "READY", cursor);

  assert.doesNotMatch(second.out(), /taking over/, "fresh session launches bare");
  const archives = await readdir(join(journalDir(project), "archive"));
  assert.equal(archives.length, 1, "old journal archived");
  const archived = await readFile(join(journalDir(project), "archive", archives[0], "events.log"), "utf8");
  assert.match(archived, /edit · touched\.txt/);
});
