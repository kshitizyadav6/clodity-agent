import { createProvider } from "./shared.js";

export default createProvider({
  id: "codex",
  displayName: "Codex",
  binary: "codex",
  credentialFiles: [".codex/auth.json"],
  envKeys: ["OPENAI_API_KEY"],
  authCommand: ["login", "status"],
  interpretAuth(result) {
    const output = `${result.stdout || ""}${result.stderr || ""}`.toLowerCase();
    if (output.includes("not logged in")) return "not-authenticated";
    if (output.includes("logged in")) return "authenticated";
    return null;
  },
});
