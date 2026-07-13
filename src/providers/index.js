import claude from "./claude.js";
import codex from "./codex.js";
import cursorAgent from "./cursor-agent.js";
import agy from "./agy.js";
import grok from "./grok.js";
import opencode from "./opencode.js";
import copilot from "./copilot.js";

const adapterMetadata = {
  claude: { aliases: ["claude-code"], resume: "full", authDetection: "reliable", glyph: "◆" },
  codex: { aliases: ["openai-codex"], resume: "full", authDetection: "reliable", glyph: "◉" },
  agy: { aliases: ["antigravity"], resume: "partial", authDetection: "best-effort", glyph: "▲" },
  "cursor-agent": { aliases: ["cursor"], resume: "partial", authDetection: "reliable", glyph: "▰" },
  grok: { aliases: ["grok-build"], resume: "partial", authDetection: "best-effort", glyph: "✦" },
  opencode: { aliases: ["open-code"], resume: "partial", authDetection: "best-effort", glyph: "◇" },
  copilot: { aliases: ["github-copilot", "copilot-cli"], resume: "partial", authDetection: "best-effort", glyph: "●" },
};

function register(adapter) {
  const metadata = adapterMetadata[adapter.id];
  if (!metadata) throw new Error(`Missing registry metadata for provider: ${adapter.id}`);
  return Object.freeze({
    ...adapter,
    executableNames: Object.freeze([adapter.binary]),
    aliases: Object.freeze(metadata.aliases),
    supportStatus: "Supported",
    capabilities: Object.freeze({
      nativeTui: true,
      directPrompt: true,
      promptArgument: true,
      promptViaStdin: false,
      safePromptInjection: true,
      switchAway: true,
      handoffInput: true,
      resume: metadata.resume,
      authDetection: metadata.authDetection,
      rateLimitDetection: "none",
      exitDetection: true,
    }),
    promptDelivery: Object.freeze({ strategy: "argument", confirmation: "unknown" }),
    exitDetection: Object.freeze({ strategy: "child-process" }),
    logo: Object.freeze({ glyph: metadata.glyph, pixels: null }),
  });
}

export const providers = Object.freeze([
  claude,
  codex,
  agy,
  cursorAgent,
  grok,
  opencode,
  copilot,
].map(register));

const aliases = new Map(providers.flatMap((provider) => [
  [provider.id, provider.id],
  ...provider.aliases.map((alias) => [alias, provider.id]),
]));

export function getProvider(id) {
  return providers.find((provider) => provider.id === id) || null;
}

export function resolveProviderId(input) {
  const normalized = String(input).trim().toLowerCase();
  if (getProvider(normalized)) return normalized;
  return aliases.get(normalized) || null;
}
