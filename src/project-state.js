import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeJsonAtomic } from "./config.js";

function statePath(cwd) {
  return join(cwd, ".clodity", "session.json");
}

export async function writeSessionState(cwd, value) {
  await mkdir(join(cwd, ".clodity"), { recursive: true });
  await writeJsonAtomic(statePath(cwd), value);
}

// Clear only our own state: the PID must match AND the random session token
// must match (#14), so a second Clodity in the same cwd — or a PID reused by
// the OS — cannot have its state removed by us.
export async function clearSessionState(cwd, { pid = process.pid, token = null } = {}) {
  try {
    const current = JSON.parse(await readFile(statePath(cwd), "utf8"));
    const tokenMatches = !current.sessionToken || current.sessionToken === token;
    if (current.supervisorPid === pid && tokenMatches) await rm(statePath(cwd));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export async function readProjectStatus(cwd) {
  let session = null;
  try {
    session = JSON.parse(await readFile(statePath(cwd), "utf8"));
    try {
      process.kill(session.supervisorPid, 0);
    } catch (error) {
      if (error.code !== "EPERM") session = null;
    }
  } catch {
    session = null;
  }

  let handoff = null;
  try {
    const path = join(cwd, ".clodity", "handoff.md");
    const info = await stat(path);
    handoff = { path, modifiedAt: info.mtime.toISOString() };
  } catch {
    handoff = null;
  }
  return { session, handoff };
}
