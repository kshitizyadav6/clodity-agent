import { createProvider } from "./shared.js";

export default createProvider({
  id: "cursor-agent",
  displayName: "Cursor Agent",
  binary: "cursor-agent",
  envKeys: ["CURSOR_API_KEY"],
  authCommand: ["status"],
  interpretAuth(result) {
    const output = `${result.stdout || ""}${result.stderr || ""}`.toLowerCase();
    if (result.ok && !output.includes("not authenticated")) return "authenticated";
    if (output.includes("not authenticated") || output.includes("logged out")) {
      return "not-authenticated";
    }
    return null;
  },
});
