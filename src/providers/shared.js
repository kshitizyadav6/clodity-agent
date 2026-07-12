import { homedir } from "node:os";
import { join } from "node:path";
import { fileExists, findExecutable, runCapture } from "../process-utils.js";

// One timeout for every probe, cached path and doctor alike (#2). The cache
// keeps the resolved version so the cost is paid once per TTL.
export const VERSION_TIMEOUT_MS = 3000;

export function createProvider({
  id,
  displayName,
  binary,
  credentialFiles = [],
  envKeys = [],
  authCommand = null,
  interpretAuth = null,
  installHint = null,
  loginHint = null,
  authHint = null,
  sessionLog = null,
  instructionFile = null,
  hooks = null,
  // Adapters with non-standard install or auth semantics (OpenCode's
  // provider-agnostic auth store, Copilot's interactive-binary guard) may
  // replace the default detection wholesale.
  detectInstall = null,
  detectAuth = null,
  launchArgs = (initialPrompt) => initialPrompt ? [initialPrompt] : [],
}) {
  const defaults = {
    id,
    displayName,
    binary,
    installHint,
    loginHint,
    // Optional (status) => string for a doctor fix line more specific than
    // the generic "not logged in" one.
    authHint,
    // Optional capability (3.6): path to the provider's own live session
    // log. Pointer only — Clodity never copies or parses it.
    sessionLog,
    // Instruction file this CLI obeys, for the managed worklog block (3.4).
    instructionFile,
    // Optional hook machinery (3.5): { install(cwd), remove(cwd, meta) }.
    hooks,

    async detectInstall({ timeoutMs = VERSION_TIMEOUT_MS } = {}) {
      const path = await findExecutable(binary);
      if (!path) return { installed: false, path: null, version: null };
      const result = await runCapture(path, ["--version"], { timeoutMs });
      const version = `${result.stdout || ""}${result.stderr || ""}`
        .trim()
        .split(/\r?\n/, 1)[0] || "unknown";
      return { installed: true, path, version };
    },

    async detectAuth({ timeoutMs = VERSION_TIMEOUT_MS, path = null } = {}) {
      if (envKeys.some((key) => Boolean(process.env[key]))) {
        return { status: "authenticated", source: "environment" };
      }
      for (const relative of credentialFiles) {
        const credentialPath = relative.startsWith("/") ? relative : join(homedir(), relative);
        if (await fileExists(credentialPath)) {
          return { status: "authenticated", source: "credential-file" };
        }
      }
      if (authCommand && interpretAuth) {
        const result = await runCapture(path || binary, authCommand, { timeoutMs });
        const status = interpretAuth(result);
        if (status) return { status, source: "offline-status" };
      }
      return { status: "unverified", source: null };
    },

    launchArgs(initialPrompt) {
      return launchArgs(initialPrompt);
    },
  };
  if (detectInstall) defaults.detectInstall = detectInstall;
  if (detectAuth) defaults.detectAuth = detectAuth;
  return defaults;
}
