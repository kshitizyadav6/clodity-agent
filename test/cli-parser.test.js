import test from "node:test";
import assert from "node:assert/strict";
import { parseCliArgs } from "../src/cli-parser.js";

test("quoted multi-word prompts remain one exact argument", () => {
  const prompt = "review $(touch /tmp/nope); then explain \"why\"\nwithout changing files";
  assert.deepEqual(parseCliArgs([prompt]), {
    command: "start",
    prompt,
    providerId: null,
    fresh: false,
  });
});

test("ask accepts one-word, Unicode, and multiline prompts", () => {
  assert.equal(parseCliArgs(["ask", "review"]).prompt, "review");
  assert.equal(parseCliArgs(["ask", "नमस्ते\nreview"]).prompt, "नमस्ते\nreview");
});

test("explicit provider and fresh flags route a direct prompt", () => {
  assert.deepEqual(parseCliArgs(["--agent", "claude-code", "review this"]), {
    command: "start",
    prompt: "review this",
    providerId: "claude",
    fresh: false,
  });
  assert.equal(parseCliArgs(["--fresh", "--agent=codex", "review this"]).fresh, true);
});

test("open resolves canonical provider aliases", () => {
  assert.deepEqual(parseCliArgs(["open", "github-copilot"]), {
    command: "open",
    providerId: "copilot",
    fresh: false,
  });
});

test("unknown commands explain how to send a quoted prompt", () => {
  assert.throws(
    () => parseCliArgs(["describe", "this", "project"]),
    /Unknown command: describe[\s\S]*clodity "describe this project"/,
  );
  assert.throws(() => parseCliArgs(["review"]), /clodity ask "review"/);
});

test("unknown options and extra arguments fail", () => {
  assert.throws(() => parseCliArgs(["--wat"]), /Unknown option: --wat/);
  assert.throws(() => parseCliArgs(["open", "unknown-agent"]), /Unknown provider: unknown-agent/);
  assert.throws(() => parseCliArgs(["ask", "review", "now"]), /Usage: clodity ask/);
  assert.throws(() => parseCliArgs(["open", "codex", "extra"]), /Usage: clodity open/);
});

test("recognized utility and config commands are parsed strictly", () => {
  assert.deepEqual(parseCliArgs(["doctor", "--refresh"]), {
    command: "doctor",
    refresh: true,
  });
  assert.deepEqual(parseCliArgs(["config", "set", "default-agent", "codex", "--local"]), {
    command: "config-set",
    key: "default-agent",
    value: "codex",
    local: true,
  });
  assert.deepEqual(parseCliArgs(["config", "get", "default-agent"]), {
    command: "config-get",
    key: "default-agent",
    local: false,
  });
});
