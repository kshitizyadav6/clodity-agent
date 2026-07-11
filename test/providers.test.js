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
});

test("default resolution uses configured fallback without changing the default", () => {
  const config = {
    defaultProvider: "claude",
    fallbackOrder: ["claude", "codex", "agy", "cursor-agent"],
  };
  const statuses = [
    { id: "claude", usable: false },
    { id: "codex", usable: true },
    { id: "agy", usable: true },
  ];
  const result = resolveProvider(config, statuses);
  assert.equal(result.status.id, "codex");
  assert.equal(result.fellBackFrom, "claude");
  assert.equal(config.defaultProvider, "claude");
});
