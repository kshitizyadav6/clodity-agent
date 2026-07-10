import { homedir } from "node:os";
import { join } from "node:path";
import { fileExists, findExecutable, runCapture } from "../process-utils.js";

export function createProvider({
  id,
  displayName,
  binary,
  credentialFiles = [],
  envKeys = [],
  authCommand = null,
  interpretAuth = null,
  launchArgs = (initialPrompt) => initialPrompt ? [initialPrompt] : [],
}) {
  return {
    id,
    displayName,
    binary,

    async detectInstall({ timeoutMs = 50 } = {}) {
      const path = await findExecutable(binary);
      if (!path) return { installed: false, path: null, version: null };
      const result = await runCapture(path, ["--version"], { timeoutMs });
      const version = `${result.stdout || ""}${result.stderr || ""}`
        .trim()
        .split(/\r?\n/, 1)[0] || "unknown";
      return { installed: true, path, version };
    },

    async detectAuth({ timeoutMs = 50 } = {}) {
      if (envKeys.some((key) => Boolean(process.env[key]))) {
        return { status: "authenticated", source: "environment" };
      }
      for (const relative of credentialFiles) {
        const path = relative.startsWith("/") ? relative : join(homedir(), relative);
        if (await fileExists(path)) {
          return { status: "authenticated", source: "credential-file" };
        }
      }
      if (authCommand && interpretAuth) {
        const result = await runCapture(binary, authCommand, { timeoutMs });
        const status = interpretAuth(result);
        if (status) return { status, source: "offline-status" };
      }
      return { status: "unverified", source: null };
    },

    launchArgs(initialPrompt) {
      return launchArgs(initialPrompt);
    },
  };
}
