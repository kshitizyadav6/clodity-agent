import { homedir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { runCapture } from "../process-utils.js";
import { createProvider } from "./shared.js";

// Verified against opencode 1.17.18 (npm package opencode-ai; the project
// moved from the sst org to anomalyco):
// - `opencode [project]` starts the TUI and the positional argument is a
//   PROJECT PATH, so the initial prompt must go through `--prompt` and can
//   never be passed positionally.
// - `opencode auth login` stores credentials in
//   ~/.local/share/opencode/auth.json (XDG_DATA_HOME respected);
//   `opencode auth list` exits 0 and lists configured credentials as
//   bullet lines plus a "N environment variables" footer for usable env
//   keys.
// - OpenCode is provider-agnostic: "logged in" means at least one model
//   provider is usable, not one vendor credential. An absent auth store is
//   not a logout — env keys or a local endpoint may still work — so this
//   adapter never reports blocked.

function opencodeDataDir() {
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode");
}

async function detectAuth({ timeoutMs, path = null } = {}) {
  for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) {
    if (process.env[key]) return { status: "authenticated", source: "environment" };
  }
  try {
    const entries = JSON.parse(await readFile(join(opencodeDataDir(), "auth.json"), "utf8"));
    if (entries && typeof entries === "object" && Object.keys(entries).length > 0) {
      return { status: "authenticated", source: "credential-file" };
    }
  } catch {
    // Absent or unreadable auth store: keep walking the cascade.
  }
  const result = await runCapture(path || "opencode", ["auth", "list"], { timeoutMs });
  if (result.ok) {
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    const envCount = Number(output.match(/(\d+)\s+environment variable/)?.[1] || 0);
    if (output.includes("•") || envCount > 0) {
      return { status: "authenticated", source: "offline-status" };
    }
  }
  return { status: "unverified", source: null };
}

export default createProvider({
  id: "opencode",
  displayName: "OpenCode",
  binary: "opencode",
  detectAuth,
  installHint: "npm install -g opencode-ai",
  loginHint: "opencode auth login",
  // OpenCode reads (and can initialize) AGENTS.md in the project root.
  instructionFile: "AGENTS.md",
  launchArgs(initialPrompt) {
    return initialPrompt ? ["--prompt", initialPrompt] : [];
  },
});
