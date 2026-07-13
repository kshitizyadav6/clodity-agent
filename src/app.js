import {
  cachePath,
  clearDefaultSkips,
  loadConfig,
  readJson,
  recordDefaultSkip,
  setDefaultProvider,
  writeJsonAtomic,
} from "./config.js";
import { getProvider, providers } from "./providers/index.js";
import {
  CACHE_TTL_MS,
  classify,
  formatRollcall,
  resolveProvider,
  rollcall,
  rollcallHints,
} from "./rollcall.js";
import { renderHandoff, writeHandoff } from "./handoff.js";
import { installInstructionBlock, removeInstructionBlock } from "./instructions.js";
import { Journal, readJournal } from "./journal.js";
import { needsFirstRun, onboard } from "./onboard.js";
import { readProjectStatus } from "./project-state.js";
import { fileExists, newestFile } from "./process-utils.js";
import {
  archiveJournal,
  clearStaleSession,
  detectInterruptedSession,
  promptRecovery,
  timeAgo,
} from "./recovery.js";
import { runSession } from "./session.js";
import { style } from "./style.js";
import { rm } from "node:fs/promises";
import { onTeardown } from "./teardown.js";
import { startWatcher } from "./watcher.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCliArgs } from "./cli-parser.js";
import { select } from "./prompt.js";

const TAKEOVER_PROMPT = "You are taking over an in-progress task from another agent. Read .clodity/handoff.md first, then continue.";

function prettyKey(value) {
  return String(value).replace(/^ctrl\+/i, "Ctrl+");
}

function sessionMinutes(state) {
  return Math.max(1, Math.round((Date.now() - Date.parse(state.startedAt)) / 60000));
}

function sessionChanges(state) {
  return (state.edits || 0) + (state.worklogLines || 0);
}

export function usage() {
  return [
    "Usage:",
    "  clodity                         Start or resume",
    "  clodity \"multi-word task\"       Start with the default agent",
    "  clodity ask \"task\"              Send a one-word or quoted task",
    "  clodity open <agent>             Open a specific agent",
    "  clodity --agent <agent> \"task\"  Start a task with a specific agent",
    "  clodity --fresh         Start clean, skipping the recovery prompt",
    "  clodity use <provider>  Set the default provider",
    "  clodity config get default-agent",
    "  clodity config set default-agent <agent|ask> [--local]",
    "  clodity agents          Show available agents",
    "  clodity doctor          Show provider rollcall (--refresh bypasses the cache)",
    "  clodity status          Show current session and last handoff",
    "  clodity handoff         Render a handoff from the journal on demand",
    "  clodity logs            Tail the last session log",
    "  clodity onboard         Re-run the first-run setup",
    "  clodity --version       Print the Clodity version",
  ].join("\n");
}

async function showHandoff(cwd) {
  const journal = await readJournal(cwd);
  if (!journal.state) {
    console.log("No journal in this project yet; nothing to hand off.");
    return;
  }
  console.log(await renderHandoff({ cwd }));
}

async function doctor({ refresh = false } = {}) {
  const cache = await readJson(cachePath(), null);
  const ageMs = cache?.checkedAt ? Date.now() - cache.checkedAt : null;
  const statuses = await rollcall(providers, { force: refresh });
  const usedCache = !refresh && ageMs !== null && ageMs < CACHE_TTL_MS;
  console.log(style.line(usedCache
    ? `rollcall · cached ${Math.round(ageMs / 1000)}s ago · --refresh to bypass`
    : "rollcall · fresh check"));
  console.log(formatRollcall(statuses, { color: style.enabled }));
  const hints = rollcallHints(statuses, getProvider);
  if (hints.length) console.log(["", ...hints.map((hint) => style.dim(hint))].join("\n"));
}

async function pickProvider(statuses) {
  const choices = statuses.filter((status) => status.usable);
  if (choices.length === 0) return null;
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stdin.setRawMode);
  if (!interactive) throw new Error("Default agent is set to ask, but no interactive terminal is available.");
  const render = (selected, first) => {
    if (!first) process.stdout.write(`\x1b[${choices.length}A`);
    for (let index = 0; index < choices.length; index += 1) {
      const marker = index === selected ? style.accent("›") : " ";
      process.stdout.write(`${marker} ${choices[index].displayName}\x1b[K\r\n`);
    }
  };
  const index = await select({
    length: choices.length,
    before: () => process.stdout.write(`${style.line("Choose an agent")}\r\n\r\n`),
    render,
  });
  return choices[index];
}

// Fuzzy provider matching for `use` (#13): exact id or display name first,
// then a unique substring of either.
export function matchProvider(input) {
  const needle = String(input).toLowerCase();
  const exact = providers.find((item) => item.id === needle
    || item.displayName.toLowerCase() === needle);
  if (exact) return { provider: exact, matches: [exact] };
  const matches = providers.filter((item) => item.id.includes(needle)
    || item.displayName.toLowerCase().includes(needle));
  return { provider: matches.length === 1 ? matches[0] : null, matches };
}

async function useProvider(input, { cwd = null, local = false } = {}) {
  if (input === "ask") {
    await setDefaultProvider(input, { cwd, local });
    console.log(`Default agent is now ask${local ? " for this project" : ""}.`);
    return;
  }
  const { provider, matches } = matchProvider(input);
  if (!provider) {
    const valid = providers.map((item) => item.id).join(", ");
    throw new Error(matches.length > 1
      ? `Ambiguous provider: ${input} (matches ${matches.map((item) => item.id).join(", ")}). Valid providers: ${valid}`
      : `Unknown provider: ${input}. Valid providers: ${valid}`);
  }
  await setDefaultProvider(provider.id, { cwd, local });
  console.log(`${provider.displayName} is now the default agent${local ? " for this project" : ""}.`);
}

async function showLogs(cwd) {
  const best = await newestFile(join(cwd, ".clodity", "logs"), ".log");
  if (!best) {
    console.log("No session logs found. Enable them with logTranscripts: true in the config.");
    return;
  }
  const lines = (await readFile(best.path, "utf8")).split("\n");
  const tail = lines.slice(-50);
  console.log(`${best.path} (last ${tail.length} lines)\n`);
  console.log(tail.join("\n"));
}

async function showStatus(cwd) {
  const config = await loadConfig(cwd);
  const project = await readProjectStatus(cwd);
  // Report both the stored default and what would actually launch (#12),
  // using the same resolution the launcher itself uses (§4.3: a glance,
  // one line each).
  const statuses = await rollcall(providers);
  const resolution = resolveProvider(config, statuses);
  const stored = statuses.find((item) => item.id === config.defaultProvider);
  const reason = !stored
    ? "unknown provider"
    : !stored.installed
      ? "not installed"
      : stored.authStatus === "not-authenticated"
        ? "logged out"
        : null;
  const journalView = await readJournal(cwd);
  console.log(style.line("clodity status"));
  console.log(`  default: ${config.defaultProvider}${reason ? ` (${style.bad(reason)})` : ""} · would launch: ${resolution.status ? resolution.status.id : style.bad("nothing")}`);
  if (project.session) {
    const state = journalView.state;
    const extras = state?.startedAt
      ? ` · ${sessionMinutes(state)} min · ${sessionChanges(state)} changes`
      : "";
    console.log(`  session: ${project.session.provider} · PID ${project.session.providerPid}${extras}`);
  } else {
    console.log(`  session: ${style.dim("none")}`);
  }
  console.log(project.handoff
    ? `  handoff: ${project.handoff.path} · ${timeAgo(Date.now() - Date.parse(project.handoff.modifiedAt))}`
    : `  handoff: ${style.dim("none")}`);
  // A silently archived journal is mentioned exactly once (§5.3).
  const noticePath = join(cwd, ".clodity", "archive-notice.json");
  const notice = await readJson(noticePath, null);
  if (notice) {
    console.log(style.dim(`  archived an interrupted journal · ${notice.path}`));
    await rm(noticePath, { force: true });
  }
  if (config.logTranscripts) {
    const inRepo = await fileExists(join(cwd, ".git"));
    const gitignore = await readFile(join(cwd, ".gitignore"), "utf8").catch(() => "");
    if (inRepo && !/^\.clodity\/?\s*$/m.test(gitignore)) {
      console.warn("Warning: logTranscripts is on and .clodity/ is not in this repo's .gitignore; transcripts may end up committed.");
    }
  }
}

async function start(initialTask, cwd, { fresh = false, providerId = null } = {}) {
  let config;
  if (await needsFirstRun()) {
    // The only time Clodity takes the foreground (§3). A null return means
    // nothing is launchable yet; the next run re-enters first-run.
    config = await onboard();
    if (!config) {
      process.exitCode = 1;
      return;
    }
  } else {
    config = await loadConfig(cwd);
  }

  // §5: deal with an interrupted session before anything launches.
  let resumeRequested = false;
  let resumeState = null;
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stdin.setRawMode);
  const detection = await detectInterruptedSession(cwd);
  if (detection.kind === "idle") {
    // Crashed but idle: nothing worth recovering, just clean up.
    await clearStaleSession(detection.sessionPath);
  } else if (detection.kind === "expired") {
    // Older than the window: archive silently, mention it once in status.
    const archived = await archiveJournal(cwd);
    await clearStaleSession(detection.sessionPath);
    await writeJsonAtomic(join(cwd, ".clodity", "archive-notice.json"), {
      path: archived,
      at: new Date().toISOString(),
    });
  } else if (detection.kind === "interrupted") {
    const choice = fresh || !interactive
      ? "fresh"
      : await promptRecovery(cwd, detection);
    if (choice === "resume") {
      resumeRequested = true;
      resumeState = detection.state;
    } else {
      await archiveJournal(cwd);
    }
    await clearStaleSession(detection.sessionPath);
  }

  let statuses = await rollcall(providers);
  const previousJournal = await readJournal(cwd);
  let resolution;
  if (providerId) {
    const provider = getProvider(providerId);
    if (!provider) throw new Error(`Unknown provider: ${providerId}.`);
    const status = statuses.find((item) => item.id === provider.id);
    if (!status?.usable) throw new Error(`${provider.displayName} is not available; Clodity did not select a fallback.`);
    resolution = { status, fellBackFrom: null, reason: null, source: "explicit" };
  } else if (config.defaultProvider === "ask") {
    const status = await pickProvider(statuses);
    resolution = { status, fellBackFrom: null, reason: null, source: "picker" };
  } else {
    resolution = resolveProvider(config, statuses, {
      lastProviderId: previousJournal.state?.provider || null,
    });
  }
  if (!resolution.status) {
    console.error(formatRollcall(statuses));
    const hints = rollcallHints(statuses, getProvider);
    if (hints.length) console.error(["", ...hints].join("\n"));
    console.error(`\n${style.line("no usable provider · install or log in to a supported CLI, then run clodity-agent doctor")}`);
    process.exitCode = 1;
    return;
  }
  const hotkeyLine = style.line(`clodity · ${prettyKey(config.escapeKey)} for menu`);
  if (resolution.fellBackFrom) {
    // Tell the user, then offer to adapt (§2.2) — never change the default
    // silently. Delay past the child's initial paint so the lines are not
    // swallowed.
    const skip = await recordDefaultSkip(resolution.status.id);
    const chosenNote = classify(resolution.status) === "ready" ? "logged in" : "unverified";
    const lines = [
      style.line(`${resolution.fellBackFrom} is ${resolution.reason} · starting ${resolution.status.id} (${chosenNote})`),
    ];
    if (skip.count >= 3) {
      lines.push(`  ${resolution.status.id} has covered your last ${skip.count} sessions · make it default: clodity-agent use ${resolution.status.id}`);
    }
    lines.push(hotkeyLine);
    setTimeout(() => {
      process.stderr.write(`\r\n${lines.join("\r\n")}\r\n`);
    }, 300).unref();
  } else {
    await clearDefaultSkips();
    console.log(hotkeyLine);
  }

  let currentStatus = resolution.status;
  let prompt = initialTask || null;
  let originalTask = initialTask || null;
  let taskWasGuessed = false;

  if (resumeRequested) {
    // Render the handoff from the dead session's journal before the new
    // session's open() resets the state, and carry the old task forward.
    await writeHandoff({ cwd, toProvider: currentStatus.displayName, resumed: true });
    prompt = TAKEOVER_PROMPT;
    if (!originalTask && resumeState?.task) {
      originalTask = resumeState.task;
      taskWasGuessed = resumeState.taskSource === "first-line";
    }
    console.log(style.line(`resuming with handoff · ${currentStatus.id}`));
  }

  while (currentStatus) {
    const provider = getProvider(currentStatus.id);
    const journal = new Journal(cwd);
    const nativeSessionLog = provider.sessionLog
      ? await Promise.resolve(provider.sessionLog(cwd)).catch(() => null)
      : null;
    await journal.open({
      provider: provider.id,
      task: originalTask,
      taskSource: originalTask ? (taskWasGuessed ? "first-line" : "argument") : null,
      nativeSessionLog,
    });
    journal.event(`session · started ${provider.id}`);
    // Instruction block and hooks go in before the watcher starts so our own
    // writes are not recorded as session activity; both come out again when
    // the session scope ends, on the normal path or through teardown.
    const instructionMeta = await installInstructionBlock(cwd, provider).catch(() => null);
    const hooksMeta = provider.hooks ? await provider.hooks.install(cwd).catch(() => null) : null;
    const watcher = startWatcher({
      cwd,
      journal,
      initialIgnorePaths: [instructionMeta?.path, hooksMeta?.path].filter(Boolean),
    });
    await watcher.ready;
    let scopeEnded = false;
    const endScope = async () => {
      if (scopeEnded) return;
      scopeEnded = true;
      await watcher.close();
      await journal.close();
      await removeInstructionBlock(instructionMeta).catch(() => {});
      if (provider.hooks && hooksMeta) await provider.hooks.remove(cwd, hooksMeta).catch(() => {});
      unregisterScope();
    };
    const unregisterScope = onTeardown(endScope);

    const result = await runSession({
      provider,
      status: currentStatus,
      statuses,
      config,
      cwd,
      initialPrompt: prompt,
      journal,
    });

    if (!originalTask && result.firstTypedLine) {
      originalTask = result.firstTypedLine;
      taskWasGuessed = true;
      journal.setTask(originalTask, "first-line");
    }

    if (result.action.type === "quit") {
      await endScope();
      // Session summary (§4.2): the last thing before teardown restores the
      // terminal, suppressed when nothing happened.
      if (journal.state.activity > 0) {
        console.log(`\r\n${style.line(`clodity · ${sessionMinutes(journal.state)} min on ${provider.id} · ${sessionChanges(journal.state)} changes · journal saved`)}`);
      }
      return;
    }
    if (result.action.type === "restart" || result.action.type === "restart-with-handoff") {
      journal.event("session · restart requested");
      const withHandoff = result.action.type === "restart-with-handoff";
      await endScope();
      if (withHandoff) await writeHandoff({ cwd, toProvider: provider.displayName });
      console.log(`\r\n${style.line(`clodity · restarting ${provider.id}${withHandoff ? " with handoff" : ""}`)}\r\n${hotkeyLine}`);
      prompt = withHandoff ? TAKEOVER_PROMPT : null;
      continue;
    }
    if (result.action.type === "switch") {
      const nextStatus = statuses.find((item) => item.id === result.action.providerId);
      const nextProvider = getProvider(result.action.providerId);
      journal.event(`session · switch requested to ${nextProvider.id}`);
      // Clean switch is a no-op (4.2): with no session activity there is no
      // handoff, no takeover prompt — the next provider starts bare.
      const hadActivity = journal.state.activity > 0;
      await endScope();
      if (hadActivity) await writeHandoff({ cwd, toProvider: nextProvider.displayName });
      config = await setDefaultProvider(nextProvider.id);
      // The takeover banner shows its receipts (§4.1), all read from the
      // journal — no new bookkeeping.
      const banner = hadActivity
        ? [
          "",
          style.line(`clodity · switched ${provider.id} → ${nextProvider.id}`),
          `  carried over: ${journal.state.edits} file changes · ${journal.state.worklogLines} worklog entries · ${sessionMinutes(journal.state)} min of session`,
          style.dim("  handoff: .clodity/handoff.md"),
        ]
        : ["", style.line(`clodity · switched to ${nextProvider.id} (fresh session)`)];
      if (taskWasGuessed && originalTask) {
        banner.push(style.dim(`  task (best guess): ${JSON.stringify(originalTask)} · edit .clodity/journal/state.json to correct`));
      }
      banner.push(hotkeyLine);
      console.log(banner.join("\r\n"));
      currentStatus = nextStatus;
      prompt = hadActivity ? TAKEOVER_PROMPT : null;
    }
  }
}

export async function run(argv = process.argv.slice(2), cwd = process.cwd()) {
  const parsed = parseCliArgs(argv);
  if (parsed.command === "help") {
    console.log(usage());
    return;
  }
  if (parsed.command === "version") {
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    console.log(packageJson.version);
    return;
  }
  if (parsed.command === "logs") return showLogs(cwd);
  if (parsed.command === "onboard") {
    await onboard();
    return;
  }
  if (parsed.command === "doctor" || parsed.command === "agents") {
    return doctor({ refresh: parsed.refresh });
  }
  if (parsed.command === "status") return showStatus(cwd);
  if (parsed.command === "handoff") return showHandoff(cwd);
  if (parsed.command === "config-get") {
    const config = await loadConfig(cwd);
    console.log(config.defaultProvider);
    return;
  }
  if (parsed.command === "config-set") {
    return useProvider(parsed.value, { cwd, local: parsed.local });
  }
  if (parsed.command === "open") {
    return start(null, cwd, { fresh: parsed.fresh, providerId: parsed.providerId });
  }
  if (parsed.command === "resume") return start(null, cwd);
  return start(parsed.prompt, cwd, { fresh: parsed.fresh, providerId: parsed.providerId });
}
