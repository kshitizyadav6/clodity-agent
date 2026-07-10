import { createProvider } from "./shared.js";

export default createProvider({
  id: "agy",
  displayName: "Antigravity",
  binary: "agy",
  envKeys: ["ANTIGRAVITY_API_KEY"],
  launchArgs(initialPrompt) {
    return initialPrompt ? ["--prompt-interactive", initialPrompt] : [];
  },
});
