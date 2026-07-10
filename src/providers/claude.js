import { createProvider } from "./shared.js";

export default createProvider({
  id: "claude",
  displayName: "Claude Code",
  binary: "claude",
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
