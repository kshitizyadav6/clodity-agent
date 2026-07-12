import { createProvider } from "./shared.js";

export default createProvider({
  id: "agy",
  displayName: "Antigravity",
  binary: "agy",
  envKeys: ["ANTIGRAVITY_API_KEY"],
  installHint: "install the Antigravity CLI (agy)",
  loginHint: "run `agy` and sign in",
  instructionFile: "AGENTS.md",
  launchArgs(initialPrompt) {
    return initialPrompt ? ["--prompt-interactive", initialPrompt] : [];
  },
});
