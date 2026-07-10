import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runCapture } from "./process-utils.js";

function namesFromStatus(status) {
  return status
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).split(" -> ").at(-1).replace(/^"|"$/g, ""));
}

export async function gitSnapshot(cwd) {
  const probe = await runCapture("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd,
    timeoutMs: 500,
  });
  if (!probe.ok || probe.stdout.trim() !== "true") return null;

  const result = await runCapture("git", ["status", "--short"], { cwd, timeoutMs: 1000 });
  const status = result.ok ? result.stdout.trimEnd() : "";
  const mtimes = {};
  await Promise.all(namesFromStatus(status).map(async (name) => {
    try {
      mtimes[name] = (await stat(join(cwd, name))).mtimeMs;
    } catch {
      mtimes[name] = null;
    }
  }));
  return { status, mtimes };
}

function modifiedDuringSession(before, after) {
  if (!after) return [];
  const beforeLines = new Set((before?.status || "").split("\n").filter(Boolean));
  const changed = new Set();
  for (const line of after.status.split("\n").filter(Boolean)) {
    const name = namesFromStatus(line)[0];
    if (!beforeLines.has(line) || before?.mtimes?.[name] !== after.mtimes[name]) changed.add(name);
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
  const gitAfter = await gitSnapshot(cwd);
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
    "## Git status --short",
    "",
    indented(gitAfter?.status, "(not a Git repository or clean working tree)"),
    "",
    "## Files modified during this session",
    "",
    indented(changedFiles),
    "",
  ].join("\n");

  const directory = join(cwd, ".clodity");
  const path = join(directory, "handoff.md");
  await mkdir(directory, { recursive: true });
  await writeFile(path, content, { mode: 0o600 });
  return path;
}
