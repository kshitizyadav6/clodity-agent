import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gitSnapshot, renderGitState } from "./git.js";
import { readJournal, sanitize } from "./journal.js";

function indented(lines, emptyText = "(none)") {
  const value = Array.isArray(lines) ? lines.join("\n") : lines;
  return (value || emptyText).split("\n").map((line) => `    ${line}`).join("\n");
}

// The handoff is a view over the journal (4.1): worklog tail first (intent),
// then observed events, the final git tri-state, and pointers to the full
// transcript and the provider's own session log. Nothing else is gathered
// live at switch time.
export async function renderHandoff({ cwd, toProvider = null, resumed = false }) {
  const journal = await readJournal(cwd);
  const git = await gitSnapshot(cwd);
  const state = journal.state || {};
  const taskLabel = state.taskSource === "first-line"
    ? "Best-guess first typed line"
    : "Original task";
  const pointers = [
    `full transcript: ${journal.transcriptPath}`,
    state.nativeSessionLog ? `native session log: ${state.nativeSessionLog}` : null,
  ].filter(Boolean);
  const content = [
    "# Clodity handoff",
    "",
    resumed
      ? `Work came from ${state.provider || "an unknown provider"}. The session was interrupted; ${toProvider || "the next agent"} resumes it.`
      : toProvider
        ? `Work came from ${state.provider || "an unknown provider"}. The user requested a switch to ${toProvider}.`
        : `Work came from ${state.provider || "an unknown provider"}. Rendered on demand.`,
    "",
    `## ${taskLabel}`,
    "",
    indented(state.task, "(not captured)"),
    "",
    "## Worklog (agent intent, last 30 lines)",
    "",
    indented(journal.worklog),
    "",
    "## Events (observed changes)",
    "",
    indented(journal.events),
    "",
    "## Git state",
    "",
    indented(renderGitState(git)),
    "",
    "## Pointers",
    "",
    indented(pointers),
    "",
  ].join("\n");
  return sanitize(content);
}

export async function writeHandoff({ cwd, toProvider = null, resumed = false }) {
  const content = await renderHandoff({ cwd, toProvider, resumed });
  const directory = join(cwd, ".clodity");
  const path = join(directory, "handoff.md");
  await mkdir(directory, { recursive: true });
  await writeFile(path, content, { mode: 0o600 });
  return path;
}
