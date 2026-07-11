import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { readJson } from "./config.js";
import { renderHandoff } from "./handoff.js";
import { journalDir } from "./journal.js";
import { readKey } from "./prompt.js";
import { style } from "./style.js";

export const RECOVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function timeAgo(sinceMs) {
  const minutes = Math.round(sinceMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// §5.1: a session.json whose supervisor is dead plus journal activity means
// the previous session ended without teardown. Recovery never triggers at
// zero activity — a crashed-but-idle session just gets cleaned up.
export async function detectInterruptedSession(cwd, { now = Date.now() } = {}) {
  const sessionPath = join(cwd, ".clodity", "session.json");
  const session = await readJson(sessionPath, null);
  if (!session) return { kind: "none" };
  if (pidAlive(session.supervisorPid)) return { kind: "none" };
  const state = await readJson(join(journalDir(cwd), "state.json"), null);
  if (!state || !(state.activity > 0)) return { kind: "idle", sessionPath };
  const ageMs = now - Date.parse(state.lastActivityAt || session.startedAt);
  if (!(ageMs < RECOVERY_WINDOW_MS)) return { kind: "expired", sessionPath, state, ageMs };
  return { kind: "interrupted", sessionPath, state, ageMs };
}

// Fresh never deletes: the journal moves aside to
// .clodity/journal/archive/<ts>/ (§5.2).
export async function archiveJournal(cwd) {
  const dir = journalDir(cwd);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = join(dir, "archive", stamp);
  await mkdir(destination, { recursive: true, mode: 0o700 });
  for (const name of ["state.json", "worklog.md", "events.log", "transcript.log"]) {
    try {
      await rename(join(dir, name), join(destination, name));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return destination;
}

export function clearStaleSession(sessionPath) {
  return rm(sessionPath, { force: true });
}

// §5.2: one styled block, single-key answer. Plain Enter means resume.
export async function promptRecovery(cwd, detection) {
  const { state, ageMs } = detection;
  const changes = (state.edits || 0) + (state.worklogLines || 0);
  const ask = () => {
    console.log("");
    console.log(style.line(`found an interrupted session · ${state.provider} · ${timeAgo(ageMs)} · ${changes} changes`));
    console.log(style.dim("  [r] resume with handoff   [f] fresh session   [v] view handoff"));
  };
  ask();
  for (;;) {
    const key = (await readKey()).toLowerCase();
    if (key === "r" || key === "\r" || key === "\n") return "resume";
    if (key === "f") return "fresh";
    if (key === "v") {
      console.log("");
      console.log(await renderHandoff({ cwd }));
      ask();
    }
  }
}
