import { homedir } from "node:os";
import { join } from "node:path";
import { newestFile } from "../process-utils.js";
import { createProvider } from "./shared.js";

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
