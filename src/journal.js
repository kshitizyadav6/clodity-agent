import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "./config.js";

const TRANSCRIPT_LIMIT = 5000;
const TRANSCRIPT_SLACK = 1000;
const FLUSH_INTERVAL_MS = 250;

// One scrub applied to every line the journal puts on disk (#6). Also used
// for the rendered handoff.
const MASKS = [
  [/sk-\S+/g, "sk-***"],
  [/Bearer \S+/g, "Bearer ***"],
  [/ghp_\S+/g, "ghp_***"],
  [/(AWS_[A-Z_]+=)\S+/g, "$1***"],
  [/(=\s*)[A-Za-z0-9+/]{40,}/g, "$1***"],
];

export function sanitize(text) {
  let out = String(text);
  for (const [pattern, replacement] of MASKS) out = out.replace(pattern, replacement);
  return out;
}

export function journalDir(cwd) {
  return join(cwd, ".clodity", "journal");
}

function clock(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

async function countLines(path) {
  try {
    const content = await readFile(path, "utf8");
    return content.split("\n").length - 1;
  } catch {
    return 0;
  }
}

async function writeTextAtomic(path, text) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, path);
}

async function readTail(path, count) {
  try {
    const content = await readFile(path, "utf8");
    return content.split("\n").filter(Boolean).slice(-count);
  } catch {
    return [];
  }
}

// Read-only view of a project's journal for status and handoff rendering.
export async function readJournal(cwd, { worklogTail = 30, eventsTail = 50 } = {}) {
  const dir = journalDir(cwd);
  return {
    dir,
    state: await readJson(join(dir, "state.json"), null),
    worklog: await readTail(join(dir, "worklog.md"), worklogTail),
    events: await readTail(join(dir, "events.log"), eventsTail),
    transcriptPath: join(dir, "transcript.log"),
  };
}

// The journal is the single writer for .clodity/journal/ (3.1). Every append
// goes through one serialized chain and bumps seq (and lastActivityAt) in
// state.json atomically. `activity` counts only meaningful work in THIS
// session — worklog lines and observed file edits — and is what "has
// anything happened" checks read; a child's startup banner in the
// transcript does not count as work.
export class Journal {
  constructor(cwd) {
    this.cwd = cwd;
    this.dir = journalDir(cwd);
    this.statePath = join(this.dir, "state.json");
    this.state = null;
    this.chain = Promise.resolve();
    this.pendingTranscript = [];
    this.flushTimer = null;
    this.transcriptLines = 0;
    this.closed = false;
  }

  run(fn) {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(() => undefined, () => undefined);
    return next;
  }

  async open({ provider, task = null, taskSource = null, nativeSessionLog = null }) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const previous = await readJson(this.statePath, null);
    const now = new Date().toISOString();
    this.state = {
      seq: previous?.seq || 0,
      activity: 0,
      edits: 0,
      worklogLines: 0,
      lastActivityAt: now,
      provider,
      startedAt: now,
      task,
      taskSource,
      nativeSessionLog,
    };
    await appendFile(join(this.dir, "worklog.md"), "", { mode: 0o600 });
    this.transcriptLines = await countLines(join(this.dir, "transcript.log"));
    await writeJsonAtomic(this.statePath, this.state);
  }

  setTask(task, taskSource) {
    return this.run(async () => {
      this.state.task = task;
      this.state.taskSource = taskSource;
      await writeJsonAtomic(this.statePath, this.state);
    });
  }

  async bump({ activity = false, edit = false, worklog = false } = {}) {
    this.state.seq += 1;
    if (activity) this.state.activity += 1;
    if (edit) this.state.edits += 1;
    if (worklog) this.state.worklogLines += 1;
    this.state.lastActivityAt = new Date().toISOString();
    await writeJsonAtomic(this.statePath, this.state);
  }

  event(text, { activity = false } = {}) {
    const line = `${clock()} · ${sanitize(text)}`;
    // Observed file edits feed the carried-over counts (v0.2 §4).
    const edit = activity && text.startsWith("edit ·");
    return this.run(async () => {
      await appendFile(join(this.dir, "events.log"), `${line}\n`, { mode: 0o600 });
      await this.bump({ activity, edit });
    });
  }

  // The agent (or a provider hook) writes worklog.md itself; the watcher
  // reports the change here so it still counts as journal activity.
  worklogChanged() {
    return this.run(() => this.bump({ activity: true, worklog: true }));
  }

  transcript(lines) {
    if (!lines.length || this.closed) return;
    this.pendingTranscript.push(...lines);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flushTranscript();
      }, FLUSH_INTERVAL_MS);
      this.flushTimer.unref?.();
    }
  }

  flushTranscript() {
    if (!this.pendingTranscript.length) return Promise.resolve();
    const lines = this.pendingTranscript.splice(0);
    return this.run(async () => {
      const path = join(this.dir, "transcript.log");
      await appendFile(path, `${lines.map(sanitize).join("\n")}\n`, { mode: 0o600 });
      this.transcriptLines += lines.length;
      if (this.transcriptLines > TRANSCRIPT_LIMIT + TRANSCRIPT_SLACK) {
        const content = await readFile(path, "utf8");
        const kept = content.split("\n").slice(-(TRANSCRIPT_LIMIT + 1));
        await writeTextAtomic(path, kept.join("\n"));
        this.transcriptLines = kept.length - 1;
      }
      await this.bump();
    });
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    await this.flushTranscript();
    await this.chain;
  }
}
