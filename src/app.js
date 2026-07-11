import { cachePath, loadConfig, readJson, setDefaultProvider } from "./config.js";
import { getProvider, providers } from "./providers/index.js";
import {
  CACHE_TTL_MS,
  formatRollcall,
  resolveProvider,
  rollcall,
  rollcallHints,
} from "./rollcall.js";
import { gitSnapshotWithMtimes, writeHandoff } from "./handoff.js";
import { installInstructionBlock, removeInstructionBlock } from "./instructions.js";
import { Journal } from "./journal.js";
import { readProjectStatus } from "./project-state.js";
import { fileExists } from "./process-utils.js";
import { runSession } from "./session.js";
import { onTeardown } from "./teardown.js";
import { startWatcher } from "./watcher.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const TAKEOVER_PROMPT = "You are taking over an in-progress task from another agent. Read .clodity/handoff.md first, then continue.";

function prettyKey(value) {
  return String(value).replace(/^ctrl\+/i, "Ctrl+");
}

export function usage() {
  return [
    "Usage:",
    "  clodity-agent                 Start the default provider",
    "  clodity-agent \"task\"          Start with an initial task",
    "  clodity-agent use <provider>  Set the default provider",
    "  clodity-agent doctor          Show provider rollcall",
    "  clodity-agent status          Show current session and last handoff",
  ].join("\n");
}

async function doctor({ refresh = false } = {}) {
  const cache = await readJson(cachePath(), null);
  const ageMs = cache?.checkedAt ? Date.now() - cache.checkedAt : null;
  const statuses = await rollcall(providers, { force: refresh });
  const usedCache = !refresh && ageMs !== null && ageMs < CACHE_TTL_MS;
  console.log(usedCache
    ? `Rollcall (cached ${Math.round(ageMs / 1000)}s ago · --refresh to bypass)`
    : "Rollcall (fresh check)");
  const color = !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
  console.log(formatRollcall(statuses, { color }));
  const hints = rollcallHints(statuses, getProvider);
  if (hints.length) console.log(["", ...hints].join("\n"));
}

async function useProvider(id) {
  const provider = getProvider(id);
  if (!provider) throw new Error(`Unknown provider: ${id}`);
  const statuses = await rollcall(providers, { force: true });
  const status = statuses.find((item) => item.id === id);
  if (!status?.usable) throw new Error(`${provider.displayName} is not available.`);
  await setDefaultProvider(id);
  console.log(`${provider.displayName} is now the default provider.`);
}

async function showStatus(cwd) {
  const config = await loadConfig();
  const project = await readProjectStatus(cwd);
  // Report both the stored default and what would actually launch (#12),
  // using the same resolution the launcher itself uses.
  const statuses = await rollcall(providers);
  const resolution = resolveProvider(config, statuses);
  const stored = statuses.find((item) => item.id === config.defaultProvider);
  const reason = !stored
    ? "unknown provider"
    : !stored.installed
      ? "not installed"
      : stored.authStatus === "not-authenticated"
        ? "not logged in"
        : null;
  console.log(`Default provider: ${config.defaultProvider}${reason ? ` (currently unusable: ${reason})` : ""}`);
  console.log(`Would launch: ${resolution.status ? resolution.status.id : "nothing (no usable provider)"}`);
  console.log(project.session
    ? `Current session: ${project.session.provider} (PID ${project.session.providerPid})`
    : "Current session: none");
  console.log(project.handoff
    ? `Last handoff: ${project.handoff.path} (${project.handoff.modifiedAt})`
    : "Last handoff: none");
  if (config.logTranscripts) {
    const inRepo = await fileExists(join(cwd, ".git"));
    const gitignore = await readFile(join(cwd, ".gitignore"), "utf8").catch(() => "");
    if (inRepo && !/^\.clodity\/?\s*$/m.test(gitignore)) {
      console.warn("Warning: logTranscripts is on and .clodity/ is not in this repo's .gitignore; transcripts may end up committed.");
    }
  }
}

async function start(initialTask, cwd) {
  let config = await loadConfig();
  let statuses = await rollcall(providers);
  const resolution = resolveProvider(config, statuses);
  if (!resolution.status) {
    console.error(formatRollcall(statuses));
    const hints = rollcallHints(statuses, getProvider);
    if (hints.length) console.error(["", ...hints].join("\n"));
    console.error("\nNo usable provider found. Install or log in to a supported CLI, then run `clodity-agent doctor`.");
    process.exitCode = 1;
    return;
  }
  const hotkeyLine = `clodity · ${prettyKey(config.escapeKey)} for menu`;
  if (resolution.fellBackFrom) {
    // Delay past the child's initial paint so the lines are not swallowed.
    const fallbackLine = `${resolution.fellBackFrom} not found or unavailable, starting ${resolution.status.id}`;
    setTimeout(() => {
      process.stderr.write(`\r\n${fallbackLine}\r\n${hotkeyLine}\r\n`);
    }, 300).unref();
  } else {
    console.log(hotkeyLine);
  }

  let currentStatus = resolution.status;
  let prompt = initialTask || null;
  let originalTask = initialTask || null;
  let taskWasGuessed = false;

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
    const watcher = startWatcher({ cwd, journal });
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

    const gitBefore = await gitSnapshotWithMtimes(cwd);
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
      return;
    }
    if (result.action.type === "restart") {
      journal.event("session · restart requested");
      await endScope();
      console.log(`\r\nRestarting ${provider.displayName}\r\n${hotkeyLine}`);
      prompt = null;
      continue;
    }
    if (result.action.type === "switch") {
      const nextStatus = statuses.find((item) => item.id === result.action.providerId);
      const nextProvider = getProvider(result.action.providerId);
      journal.event(`session · switch requested to ${nextProvider.id}`);
      await endScope();
      await writeHandoff({
        cwd,
        fromProvider: provider.displayName,
        toProvider: nextProvider.displayName,
        originalTask,
        taskWasGuessed,
        transcriptLines: result.transcriptLines,
        gitBefore,
      });
      config = await setDefaultProvider(nextProvider.id);
      console.log(`\r\nSwitched from ${provider.displayName} to ${nextProvider.displayName}; handoff written.\r\n${hotkeyLine}`);
      currentStatus = nextStatus;
      prompt = TAKEOVER_PROMPT;
    }
  }
}

export async function run(argv = process.argv.slice(2), cwd = process.cwd()) {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(usage());
    return;
  }
  if (command === "doctor") return doctor({ refresh: rest.includes("--refresh") });
  if (command === "status") return showStatus(cwd);
  if (command === "use") {
    if (rest.length !== 1) throw new Error("Usage: clodity-agent use <provider>");
    return useProvider(rest[0]);
  }
  return start(argv.length ? argv.join(" ") : null, cwd);
}
