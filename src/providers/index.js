import claude from "./claude.js";
import codex from "./codex.js";
import cursorAgent from "./cursor-agent.js";
import agy from "./agy.js";

export const providers = [claude, codex, agy, cursorAgent];

export function getProvider(id) {
  return providers.find((provider) => provider.id === id) || null;
}
