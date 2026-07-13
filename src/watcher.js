import { watch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileExists, runCapture } from "./process-utils.js";

const NUL = String.fromCharCode(0);
const IGNORE = /(^|\/)(\.git|node_modules|\.clodity)(\/|$)/;
const WORKLOG = ".clodity/journal/worklog.md";
const SNAPSHOT_INTERVAL_MS = 1500;

async function rootSnapshot(cwd) {
  const snapshot = new Map();
  let entries = [];
  try {
    entries = await readdir(cwd, { withFileTypes: true });
  } catch {
    return snapshot;
  }
  await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    try {
      const info = await stat(join(cwd, entry.name));
      snapshot.set(entry.name, `${info.mtimeMs}:${info.size}`);
    } catch {
      // The file changed again between readdir and stat.
    }
  }));
  return snapshot;
}

// NUL-safe numstat: `added TAB deleted TAB name NUL`; a rename is
// `added TAB deleted TAB NUL src NUL dst NUL`.
async function diffNumstat(cwd) {
  if (!await fileExists(join(cwd, ".git"))) return null;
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
  const watchers = [];
  let snapshot = null;
  let snapshotRunning = false;

  function queue(name, delayMs = 2000) {
    changed.add(name);
    clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
    timer.unref?.();
  }

  async function flush() {
    const batch = [...changed].sort();
    changed.clear();
    if (!batch.length) return;
    const stats = await diffNumstat(cwd).catch(() => null);
    for (const name of batch) {
      const stat = stats?.get(name);
      await journal.event(`edit · ${name}${stat ? ` +${stat.added} -${stat.deleted}` : ""}`, { activity: true });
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
    queue(normalized);
  }

  try {
    watchers.push(watch(cwd, { recursive: true }, onChange));
  } catch {
    // The root watcher below still provides useful coverage.
  }
  // Keep an explicit root watcher even when recursive watching appears to
  // initialize. Some platform/runtime combinations accept `{ recursive:
  // true }` but do not deliver events; the inexpensive root watcher keeps
  // top-level project edits crash-recoverable in that case.
  try {
    watchers.push(watch(cwd, onChange));
  } catch {
    // Recursive watcher may still be active.
  }
  for (const watcher of watchers) {
    watcher.on?.("error", () => { /* a dying watcher must not kill the session */ });
  }

  const ready = rootSnapshot(cwd).then((value) => { snapshot = value; });
  const snapshotTimer = setInterval(async () => {
    if (snapshotRunning) return;
    snapshotRunning = true;
    try {
      await ready;
      const next = await rootSnapshot(cwd);
      for (const name of new Set([...snapshot.keys(), ...next.keys()])) {
        if (snapshot.get(name) !== next.get(name)) queue(name, 100);
      }
      snapshot = next;
    } finally {
      snapshotRunning = false;
    }
  }, SNAPSHOT_INTERVAL_MS);
  snapshotTimer.unref?.();

  return {
    ready,
    async close() {
      clearInterval(snapshotTimer);
      clearTimeout(timer);
      timer = null;
      for (const watcher of watchers) {
        try { watcher.close(); } catch { /* Already closed. */ }
      }
      await ready;
      await flush();
    },
  };
}
