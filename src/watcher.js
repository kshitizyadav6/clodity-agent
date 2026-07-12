import { watch } from "node:fs";
import { relative, sep } from "node:path";
import { runCapture } from "./process-utils.js";

const NUL = String.fromCharCode(0);
const IGNORE = /(^|\/)(\.git|node_modules|\.clodity)(\/|$)/;
const WORKLOG = ".clodity/journal/worklog.md";

// NUL-safe numstat: `added TAB deleted TAB name NUL`; a rename is
// `added TAB deleted TAB NUL src NUL dst NUL`.
async function diffNumstat(cwd) {
  const result = await runCapture("git", ["diff", "--numstat", "-z"], { cwd, timeoutMs: 3000 });
  if (!result.ok) return null;
  const stats = new Map();
  const tokens = String(result.stdout).split(NUL);
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const [added, deleted, name] = token.split("\t");
    if (!name) {
      const source = tokens[index + 1];
      const destination = tokens[index + 2];
      index += 2;
      if (destination) stats.set(destination, { added, deleted, from: source });
      continue;
    }
    stats.set(name, { added, deleted });
  }
  return stats;
}

// Records what actually changed on disk, independent of what any agent says
// (3.3): batches change events for 2s, then writes one edit line per file.
export function startWatcher({ cwd, journal, initialIgnorePaths = [] }) {
  const changed = new Set();
  const initialIgnoreUntil = Date.now() + 1000;
  const initialIgnores = new Set();
  for (const path of initialIgnorePaths) {
    const name = relative(cwd, path).split(sep).join("/");
    if (!name || name === ".." || name.startsWith("../")) continue;
    initialIgnores.add(name);
    const parent = name.split("/").slice(0, -1).join("/");
    if (parent) initialIgnores.add(parent);
  }
  let timer = null;
  let watcher = null;

  async function flush() {
    const batch = [...changed].sort();
    changed.clear();
    if (!batch.length) return;
    const stats = await diffNumstat(cwd).catch(() => null);
    for (const name of batch) {
      const stat = stats?.get(name);
      journal.event(`edit · ${name}${stat ? ` +${stat.added} -${stat.deleted}` : ""}`, { activity: true });
    }
  }

  function onChange(eventType, filename) {
    if (!filename) return;
    const normalized = String(filename).split(sep).join("/");
    // macOS may deliver delayed FSEvents for the instruction/hook files
    // written immediately before this watcher was created. Ignore those
    // exact paths, their atomic-write temporaries, and parent-directory
    // notifications during startup. The short window keeps later user edits
    // to CLAUDE.md or provider settings observable.
    if (Date.now() <= initialIgnoreUntil && [...initialIgnores].some((name) =>
      normalized === name || normalized.startsWith(`${name}.`))) return;
    if (normalized === WORKLOG) {
      journal.worklogChanged();
      return;
    }
    if (IGNORE.test(normalized)) return;
    changed.add(normalized);
    clearTimeout(timer);
    timer = setTimeout(flush, 2000);
    timer.unref?.();
  }

  try {
    watcher = watch(cwd, { recursive: true }, onChange);
    watcher.on?.("error", () => { /* a dying watcher must not kill the session */ });
  } catch {
    return { close: async () => {} };
  }

  return {
    async close() {
      clearTimeout(timer);
      timer = null;
      try { watcher.close(); } catch { /* Already closed. */ }
      await flush();
    },
  };
}
