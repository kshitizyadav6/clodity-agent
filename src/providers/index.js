import claude from "./claude.js";
import codex from "./codex.js";
import cursorAgent from "./cursor-agent.js";
import agy from "./agy.js";
import grok from "./grok.js";
import opencode from "./opencode.js";
import copilot from "./copilot.js";

export const providers = [claude, codex, agy, cursorAgent, grok, opencode, copilot];

export function getProvider(id) {
  return providers.find((provider) => provider.id === id) || null;
}
