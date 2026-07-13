import { resolveProviderId } from "./providers/index.js";

const SIMPLE_COMMANDS = new Set(["logs", "onboard", "status", "handoff", "agents", "resume"]);

function unknownCommand(command, args) {
  const example = args.length > 1 ? args.join(" ") : command;
  const oneWord = args.length === 1;
  return new Error([
    `Unknown command: ${command}`,
    "",
    oneWord
      ? "To send a one-word prompt, use:"
      : "To send a prompt to your default agent, use:",
    "",
    oneWord
      ? `  clodity ask ${JSON.stringify(command)}`
      : `  clodity ${JSON.stringify(example)}`,
  ].join("\n"));
}

function requireProvider(value, usage) {
  if (!value || value.startsWith("-")) throw new Error(usage);
  const providerId = resolveProviderId(value);
  if (!providerId) throw new Error(`Unknown provider: ${value}`);
  return providerId;
}

function parseConfig(args) {
  const [operation, key, value, ...rest] = args;
  if (operation === "get" && key === "default-agent" && value === undefined) {
    return { command: "config-get", key, local: false };
  }
  if (operation === "set" && key === "default-agent" && value && rest.every((item) => item === "--local")) {
    if (rest.filter((item) => item === "--local").length > 1) {
      throw new Error("Usage: clodity config set default-agent <provider|ask> [--local]");
    }
    const providerId = value === "ask" ? value : requireProvider(value, "Usage: clodity config set default-agent <provider|ask> [--local]");
    return { command: "config-set", key, value: providerId, local: rest.includes("--local") };
  }
  throw new Error("Usage: clodity config get default-agent\n       clodity config set default-agent <provider|ask> [--local]");
}

export function parseCliArgs(argv) {
  const args = [...argv];
  if (args.length === 0) return { command: "start", prompt: null, providerId: null, fresh: false };

  const command = args[0];
  if (["--help", "-h", "help"].includes(command)) {
    if (args.length !== 1) throw new Error("Usage: clodity --help");
    return { command: "help" };
  }
  if (["--version", "-v"].includes(command)) {
    if (args.length !== 1) throw new Error("Usage: clodity --version");
    return { command: "version" };
  }
  if (command === "doctor") {
    if (args.length > 2 || (args[1] && args[1] !== "--refresh")) {
      throw new Error("Usage: clodity doctor [--refresh]");
    }
    return { command: "doctor", refresh: args[1] === "--refresh" };
  }
  if (SIMPLE_COMMANDS.has(command)) {
    if (args.length !== 1) throw new Error(`Usage: clodity ${command}`);
    return { command };
  }
  if (command === "config") return parseConfig(args.slice(1));
  if (command === "use") {
    if (args.length !== 2) throw new Error("Usage: clodity use <provider>");
    return { command: "config-set", key: "default-agent", value: args[1], local: false };
  }
  if (command === "open") {
    if (args.length !== 2) throw new Error("Usage: clodity open <provider>");
    return { command: "open", providerId: requireProvider(args[1], "Usage: clodity open <provider>"), fresh: false };
  }
  if (command === "ask") {
    if (args.length !== 2 || !args[1]) throw new Error("Usage: clodity ask \"prompt\"");
    return { command: "start", prompt: args[1], providerId: null, fresh: false };
  }

  let providerId = null;
  let fresh = false;
  const positionals = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--fresh") {
      fresh = true;
    } else if (arg === "--agent") {
      providerId = requireProvider(args[index + 1], "Usage: clodity --agent <provider> \"prompt\"");
      index += 1;
    } else if (arg.startsWith("--agent=")) {
      providerId = requireProvider(arg.slice("--agent=".length), "Usage: clodity --agent <provider> \"prompt\"");
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length === 0) return { command: "start", prompt: null, providerId, fresh };
  if (positionals.length === 1 && /\s/u.test(positionals[0])) {
    return { command: "start", prompt: positionals[0], providerId, fresh };
  }
  throw unknownCommand(positionals[0], positionals);
}
