import { findExecutable, runCapture } from "../process-utils.js";
import { createProvider, VERSION_TIMEOUT_MS } from "./shared.js";

// Verified against GitHub Copilot CLI 1.0.70 (npm package @github/copilot,
// binary `copilot`) — the GA agentic CLI, not the old `gh copilot` suggest
// extension (which only exists as a gh extension and never resolves as a
// standalone `copilot` binary; the --help guard below keeps any binary
// without an interactive session out regardless):
// - plain `copilot` opens an interactive session; the initial prompt goes
//   through `-i/--interactive <prompt>` ("start interactive mode and
//   automatically execute this prompt"). `-p/--prompt` is non-interactive
//   and exits after completion, so it is never used here.
// - auth: `copilot login` (OAuth device flow) stores a token in the system
//   credential store, falling back to a plain file under ~/.copilot/
//   (COPILOT_HOME overrides). COPILOT_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN
//   are honored in that order. ~/.copilot/config.json is created by ANY
//   run, even an unauthenticated one, so file presence is NOT an auth
//   signal and no credentialFiles entry exists here.
// - an unauthenticated run exits 1 with "No authentication information
//   found." 1.0.70 ships no offline status or seat subcommand, so a
//   keyring-stored login — and the Copilot seat itself — can only be
//   confirmed at launch; that state maps to unverified, which stays
//   launchable. When the gh CLI is installed, `gh auth status` serves as
//   the offline check: an explicit logout maps to blocked. A login without
//   a Copilot seat surfaces at launch; authHint below carries the doctor
//   fix line for adapters/probes that can set authSource to "no-seat".

const NO_SEAT_HINT = "logged in, but no Copilot subscription on this account";

async function detectInstall({ timeoutMs = VERSION_TIMEOUT_MS } = {}) {
  const path = await findExecutable("copilot");
  if (!path) return { installed: false, path: null, version: null };
  const result = await runCapture(path, ["--version"], { timeoutMs });
  const version = `${result.stdout || ""}${result.stderr || ""}`
    .trim()
    .split(/\r?\n/, 1)[0] || "unknown";
  // Guard: whatever resolved as `copilot` must actually be the agentic CLI
  // with an interactive session, per its own help output.
  const help = await runCapture(path, ["--help"], { timeoutMs });
  const helpText = `${help.stdout || ""}${help.stderr || ""}`;
  if (!/interactive/i.test(helpText)) {
    return { installed: false, path: null, version: null };
  }
  return { installed: true, path, version };
}

async function detectAuth({ timeoutMs } = {}) {
  // The CLI's own precedence order, verified from `copilot login --help`.
  for (const key of ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"]) {
    if (process.env[key]) return { status: "authenticated", source: "environment" };
  }
  const result = await runCapture("gh", ["auth", "status"], { timeoutMs });
  if (!result.error && !result.timedOut) {
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    if (/logged in to/i.test(output)) return { status: "authenticated", source: "offline-status" };
    if (/not logged in/i.test(output)) return { status: "not-authenticated", source: "offline-status" };
  }
  return { status: "unverified", source: null };
}

export default createProvider({
  id: "copilot",
  displayName: "Copilot CLI",
  binary: "copilot",
  detectInstall,
  detectAuth,
  authHint(status) {
    return status.authSource === "no-seat" ? NO_SEAT_HINT : null;
  },
  installHint: "npm install -g @github/copilot",
  loginHint: "copilot login",
  // The GA CLI loads custom instructions from AGENTS.md (see `copilot init`).
  instructionFile: "AGENTS.md",
  launchArgs(initialPrompt) {
    return initialPrompt ? ["--interactive", initialPrompt] : [];
  },
});
