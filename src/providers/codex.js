import { homedir } from "node:os";
import { join } from "node:path";
import { newestFile } from "../process-utils.js";
import { createProvider } from "./shared.js";

export default createProvider({
  id: "codex",
  displayName: "Codex",
  binary: "codex",
  // Codex keeps rollout session files under ~/.codex/sessions/YYYY/MM/DD/.
  async sessionLog() {
    const best = await newestFile(join(homedir(), ".codex", "sessions"), ".jsonl", 4);
    return best?.path || null;
  },
  instructionFile: "AGENTS.md",
  credentialFiles: [".codex/auth.json"],
  envKeys: ["OPENAI_API_KEY"],
  installHint: "npm install -g @openai/codex",
  loginHint: "codex login",
  authCommand: ["login", "status"],
  interpretAuth(result) {
    const output = `${result.stdout || ""}${result.stderr || ""}`.toLowerCase();
    if (output.includes("not logged in")) return "not-authenticated";
    if (output.includes("logged in")) return "authenticated";
    return null;
  },
});
