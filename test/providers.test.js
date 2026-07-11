import test from "node:test";
import assert from "node:assert/strict";
import { getProvider } from "../src/providers/index.js";
import { resolveProvider } from "../src/rollcall.js";

test("provider launch arguments preserve interactive mode", () => {
  assert.deepEqual(getProvider("claude").launchArgs("fix it"), ["fix it"]);
  assert.deepEqual(getProvider("codex").launchArgs("fix it"), ["fix it"]);
  assert.deepEqual(getProvider("cursor-agent").launchArgs("fix it"), ["fix it"]);
  assert.deepEqual(getProvider("agy").launchArgs("fix it"), ["--prompt-interactive", "fix it"]);
  // Grok Build's -p flag is headless mode; the interactive initial prompt
  // is positional and must never launch with no args mistaken for -p.
  assert.deepEqual(getProvider("grok").launchArgs("fix it"), ["fix it"]);
  assert.deepEqual(getProvider("grok").launchArgs(null), []);
  // OpenCode's positional is a project path; Copilot's -p is print mode.
  assert.deepEqual(getProvider("opencode").launchArgs("fix it"), ["--prompt", "fix it"]);
  assert.deepEqual(getProvider("copilot").launchArgs("fix it"), ["--interactive", "fix it"]);
});

test("a blocked default is skipped for a ready fallback, default unchanged", () => {
  const config = {
    defaultProvider: "claude",
    fallbackOrder: ["claude", "codex", "agy", "cursor-agent"],
  };
  const statuses = [
    { id: "claude", installed: true, authStatus: "not-authenticated" },
    { id: "codex", installed: true, authStatus: "authenticated" },
    { id: "agy", installed: true, authStatus: "unverified" },
  ];
  const result = resolveProvider(config, statuses);
  assert.equal(result.status.id, "codex");
  assert.equal(result.fellBackFrom, "claude");
  assert.equal(result.reason, "logged out");
  assert.equal(config.defaultProvider, "claude");
});

test("ready providers beat unverified ones across the whole chain", () => {
  const config = {
    defaultProvider: "claude",
    fallbackOrder: ["claude", "agy", "codex"],
  };
  const statuses = [
    { id: "claude", installed: false },
    { id: "agy", installed: true, authStatus: "unverified" },
    { id: "codex", installed: true, authStatus: "authenticated" },
  ];
  const result = resolveProvider(config, statuses);
  assert.equal(result.status.id, "codex", "ready later in the chain wins over earlier unverified");
  assert.equal(result.reason, "not installed");
});

test("an unverified default is trusted and never skipped", () => {
  const config = { defaultProvider: "claude", fallbackOrder: ["claude", "codex"] };
  const statuses = [
    { id: "claude", installed: true, authStatus: "unverified" },
    { id: "codex", installed: true, authStatus: "authenticated" },
  ];
  const result = resolveProvider(config, statuses);
  assert.equal(result.status.id, "claude");
  assert.equal(result.fellBackFrom, null);
});
