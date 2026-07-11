import { createProvider } from "./shared.js";

// xAI Grok Build CLI (https://docs.x.ai/build/overview). Interactive mode
// takes a positional initial prompt (`grok "do the thing"`); -p is headless
// mode and must not be used here. `grok login` caches an OAuth token in
// ~/.grok/auth.json; API-key environments set XAI_API_KEY (some releases
// document GROK_CODE_XAI_API_KEY), so both count as authenticated.
export default createProvider({
  id: "grok",
  displayName: "Grok Build",
  binary: "grok",
  credentialFiles: [".grok/auth.json"],
  envKeys: ["XAI_API_KEY", "GROK_CODE_XAI_API_KEY"],
  installHint: "curl -fsSL https://x.ai/cli/install.sh | bash",
  loginHint: "grok login",
  instructionFile: "AGENTS.md",
});
