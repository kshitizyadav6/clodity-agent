import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { newestFile } from "../process-utils.js";
import { writeJsonAtomic } from "../config.js";
import { createProvider } from "./shared.js";

const HOOK_MATCHER = "Edit|Write|MultiEdit|NotebookEdit";
const HOOK_MARKER = "claude-hook.js";

function settingsPath(cwd) {
  return join(cwd, ".claude", "settings.local.json");
}

function entryIsOurs(entry) {
  return (entry?.hooks || []).some((hook) => String(hook?.command || "").includes(HOOK_MARKER));
}

// Hook-verified worklog (3.5): a PostToolUse hook scoped to the project's
// local settings appends hook-tagged edit lines while a session is live.
// The hook config format matches Claude Code's settings.json hooks schema;
// keep any change to it in this adapter.
async function installHooks(cwd) {
  const path = settingsPath(cwd);
  let existing = null;
  try {
    existing = JSON.parse(await readFile(path, "utf8"));
  } catch {
    existing = null;
  }
  const created = existing === null;
  const settings = existing && typeof existing === "object" ? existing : {};
  settings.hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  const postToolUse = Array.isArray(settings.hooks.PostToolUse) ? settings.hooks.PostToolUse : [];
  const hookScript = fileURLToPath(new URL("../claude-hook.js", import.meta.url));
  if (!postToolUse.some(entryIsOurs)) {
    postToolUse.push({
      matcher: HOOK_MATCHER,
      hooks: [{
        type: "command",
        command: `${JSON.stringify(process.execPath)} ${JSON.stringify(hookScript)}`,
      }],
    });
  }
  settings.hooks.PostToolUse = postToolUse;
  await mkdir(join(cwd, ".claude"), { recursive: true });
  await writeJsonAtomic(path, settings);
  return { path, created };
}

async function removeHooks(cwd, meta) {
  const path = settingsPath(cwd);
  let settings;
  try {
    settings = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return;
  }
  const postToolUse = settings?.hooks?.PostToolUse;
  if (Array.isArray(postToolUse)) {
    const kept = postToolUse.filter((entry) => !entryIsOurs(entry));
    if (kept.length) settings.hooks.PostToolUse = kept;
    else delete settings.hooks.PostToolUse;
    if (settings.hooks && Object.keys(settings.hooks).length === 0) delete settings.hooks;
  }
  if (meta?.created && Object.keys(settings).length === 0) {
    await rm(path, { force: true });
    return;
  }
  await writeJsonAtomic(path, settings);
}

export default createProvider({
  id: "claude",
  displayName: "Claude Code",
  binary: "claude",
  // Claude Code keeps per-project JSONL session logs under
  // ~/.claude/projects/<cwd with path separators and dots flattened to ->.
  async sessionLog(cwd) {
    const projectDir = cwd.replace(/[/.]/g, "-");
    const best = await newestFile(join(homedir(), ".claude", "projects", projectDir), ".jsonl");
    return best?.path || null;
  },
  instructionFile: "CLAUDE.md",
  hooks: { install: installHooks, remove: removeHooks },
  credentialFiles: [".claude/.credentials.json"],
  envKeys: ["ANTHROPIC_API_KEY"],
  installHint: "npm install -g @anthropic-ai/claude-code",
  loginHint: "run `claude` and complete /login",
  authCommand: ["auth", "status"],
  interpretAuth(result) {
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    if (/"loggedIn"\s*:\s*true/.test(output)) return "authenticated";
    if (/"loggedIn"\s*:\s*false/.test(output)) return "not-authenticated";
    return null;
  },
});
