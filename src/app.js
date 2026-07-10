import { loadConfig, setDefaultProvider } from "./config.js";
import { getProvider, providers } from "./providers/index.js";
import { formatRollcall, resolveProvider, rollcall } from "./rollcall.js";
import { gitSnapshot, writeHandoff } from "./handoff.js";
import { readProjectStatus } from "./project-state.js";
import { runSession } from "./session.js";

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

async function doctor() {
  const statuses = await rollcall(providers, { force: true });
  console.log(formatRollcall(statuses));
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
  console.log(`Default provider: ${config.defaultProvider}`);
  console.log(project.session
    ? `Current session: ${project.session.provider} (PID ${project.session.providerPid})`
    : "Current session: none");
  console.log(project.handoff
    ? `Last handoff: ${project.handoff.path} (${project.handoff.modifiedAt})`
    : "Last handoff: none");
}

async function start(initialTask, cwd) {
  let config = await loadConfig();
  let statuses = await rollcall(providers);
  const resolution = resolveProvider(config, statuses);
  if (!resolution.status) {
    console.error(formatRollcall(statuses));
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
    const gitBefore = await gitSnapshot(cwd);
    const result = await runSession({
      provider,
      status: currentStatus,
      statuses,
      config,
      cwd,
      initialPrompt: prompt,
    });

    if (!originalTask && result.firstTypedLine) {
      originalTask = result.firstTypedLine;
      taskWasGuessed = true;
    }

    if (result.action.type === "quit") return;
    if (result.action.type === "restart") {
      console.log(`\r\nRestarting ${provider.displayName}\r\n${hotkeyLine}`);
      prompt = null;
      continue;
    }
    if (result.action.type === "switch") {
      const nextStatus = statuses.find((item) => item.id === result.action.providerId);
      const nextProvider = getProvider(result.action.providerId);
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
  if (command === "doctor") return doctor();
  if (command === "status") return showStatus(cwd);
  if (command === "use") {
    if (rest.length !== 1) throw new Error("Usage: clodity-agent use <provider>");
    return useProvider(rest[0]);
  }
  return start(argv.length ? argv.join(" ") : null, cwd);
}
