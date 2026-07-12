#!/usr/bin/env node

// PostToolUse hook installed by Clodity for Claude Code sessions (3.5).
// Reads the hook payload on stdin and appends one hook-tagged line to the
// journal worklog. It must never block the agent's tool call: any failure
// is swallowed and the process exits 0.
import { appendFileSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { sanitize } from "./journal.js";

try {
  const payload = JSON.parse(readFileSync(0, "utf8"));
  const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const input = payload.tool_input || {};
  const file = input.file_path || input.notebook_path || null;
  if (file) {
    const name = relative(cwd, file) || file;
    const time = new Date().toTimeString().slice(0, 5);
    const line = sanitize(`${time} · edited ${name} · ${payload.tool_name || "tool"} · hook`);
    appendFileSync(join(cwd, ".clodity", "journal", "worklog.md"), `${line}\n`, { mode: 0o600 });
  }
} catch {
  // Journal not initialized or payload unreadable — stay silent.
}
