import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { matchProvider } from "../src/app.js";
import { clearSessionState, writeSessionState } from "../src/project-state.js";

test("use fuzzy-matches ids and display names (#13)", () => {
  assert.equal(matchProvider("codex").provider.id, "codex");
  assert.equal(matchProvider("cursor").provider.id, "cursor-agent");
  assert.equal(matchProvider("Cursor Agent").provider.id, "cursor-agent");
  assert.equal(matchProvider("antigravity").provider.id, "agy");
  assert.equal(matchProvider("grok").provider.id, "grok");
  assert.equal(matchProvider("Grok Build").provider.id, "grok");
  assert.equal(matchProvider("opencode").provider.id, "opencode");
  assert.equal(matchProvider("copilot").provider.id, "copilot");
  // "claude" is exact even though it is a substring of nothing else;
  // a needle matching several providers resolves to none.
  assert.equal(matchProvider("claude").provider.id, "claude");
  const ambiguous = matchProvider("c");
  assert.equal(ambiguous.provider, null);
  assert.ok(ambiguous.matches.length > 1);
  assert.equal(matchProvider("nope").provider, null);
});

test("session state is cleared only when PID and token both match (#14)", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "clodity-state-"));
  const path = join(cwd, ".clodity", "session.json");
  try {
    await writeSessionState(cwd, {
      provider: "claude",
      providerPid: 111,
      supervisorPid: process.pid,
      sessionToken: "token-a",
      startedAt: new Date().toISOString(),
    });

    // Right PID, wrong token: another session's state stays put.
    await clearSessionState(cwd, { token: "token-b" });
    await readFile(path, "utf8");

    // Wrong PID: stays put.
    await clearSessionState(cwd, { pid: process.pid + 1, token: "token-a" });
    await readFile(path, "utf8");

    // Both match: removed.
    await clearSessionState(cwd, { token: "token-a" });
    await assert.rejects(readFile(path, "utf8"), /ENOENT/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
