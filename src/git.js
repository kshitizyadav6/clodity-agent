import { runCapture } from "./process-utils.js";

const NUL = String.fromCharCode(0);

// Tri-state snapshot (#4): clean, dirty, or unknown. An unknown state — a
// timeout or a missing repo — must never be rendered as a clean tree.
export async function gitSnapshot(cwd) {
  const probe = await runCapture("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd,
    timeoutMs: 1500,
  });
  if (probe.timedOut) return { state: "unknown", reason: "timeout", entries: [] };
  if (!probe.ok || probe.stdout.trim() !== "true") {
    return { state: "unknown", reason: "not-a-repo", entries: [] };
  }
  const result = await runCapture("git", ["status", "--porcelain", "-z"], {
    cwd,
    timeoutMs: 3000,
  });
  if (!result.ok) {
    return { state: "unknown", reason: result.timedOut ? "timeout" : "error", entries: [] };
  }
  const entries = parseStatusZ(result.stdout);
  return { state: entries.length ? "dirty" : "clean", reason: null, entries };
}

// `git status --porcelain -z` output is NUL-terminated (#5), so filenames
// containing newlines or quotes survive parsing. A rename or copy entry is
// followed by one extra NUL-terminated token holding the original path.
export function parseStatusZ(output) {
  const tokens = String(output).split(NUL);
  const entries = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const xy = token.slice(0, 2);
    const name = token.slice(3);
    let from = null;
    if (xy.includes("R") || xy.includes("C")) {
      index += 1;
      from = tokens[index] || null;
    }
    entries.push({ xy, name, from });
  }
  return entries;
}

export function renderGitState(snapshot) {
  if (!snapshot || snapshot.state === "unknown") {
    const reason = snapshot?.reason;
    if (reason === "timeout") return "git state unavailable (timed out)";
    if (reason === "not-a-repo") return "not a Git repository";
    return "git state unavailable";
  }
  if (snapshot.state === "clean") return "clean working tree";
  return snapshot.entries
    .map((entry) => `${entry.xy} ${entry.name}${entry.from ? ` (from ${entry.from})` : ""}`)
    .join("\n");
}
