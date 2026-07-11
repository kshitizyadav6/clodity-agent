import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gitSnapshot, renderGitState } from "./git.js";
import { sanitize } from "./journal.js";

export async function gitSnapshotWithMtimes(cwd) {
  const snapshot = await gitSnapshot(cwd);
  const mtimes = {};
  await Promise.all(snapshot.entries.map(async (entry) => {
    try {
      mtimes[entry.name] = (await stat(join(cwd, entry.name))).mtimeMs;
    } catch {
      mtimes[entry.name] = null;
    }
  }));
  return { ...snapshot, mtimes };
}

function modifiedDuringSession(before, after) {
  if (!after || after.state === "unknown") return [];
  const beforeKeys = new Set((before?.entries || []).map((entry) => `${entry.xy} ${entry.name}`));
  const changed = new Set();
  for (const entry of after.entries) {
    if (!beforeKeys.has(`${entry.xy} ${entry.name}`)
      || before?.mtimes?.[entry.name] !== after.mtimes[entry.name]) {
      changed.add(entry.name);
    }
  }
  return [...changed].sort();
}

function indented(lines, emptyText = "(none)") {
  const value = Array.isArray(lines) ? lines.join("\n") : lines;
  return (value || emptyText).split("\n").map((line) => `    ${line}`).join("\n");
}

export async function writeHandoff({
  cwd,
  fromProvider,
  toProvider,
  originalTask,
  taskWasGuessed,
  transcriptLines,
  gitBefore,
}) {
  const gitAfter = await gitSnapshotWithMtimes(cwd);
  const changedFiles = modifiedDuringSession(gitBefore, gitAfter);
  const taskLabel = taskWasGuessed ? "Best-guess first typed line" : "Original task";
  const content = [
    "# Clodity handoff",
    "",
    `Work came from ${fromProvider}. The user requested a switch to ${toProvider}.`,
    "",
    `## ${taskLabel}`,
    "",
    indented(originalTask, "(not captured)"),
    "",
    "## Last 150 transcript lines",
    "",
    indented(transcriptLines),
    "",
    "## Git state",
    "",
    indented(renderGitState(gitAfter)),
    "",
    "## Files modified during this session",
    "",
    indented(changedFiles),
    "",
  ].join("\n");

  const directory = join(cwd, ".clodity");
  const path = join(directory, "handoff.md");
  await mkdir(directory, { recursive: true });
  await writeFile(path, sanitize(content), { mode: 0o600 });
  return path;
}
