import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import copilot from "../src/providers/copilot.js";
import { rollcallHints } from "../src/rollcall.js";

// Mirrors GitHub Copilot CLI 1.0.70: --version prints a sentence, --help
// advertises the interactive session.
const AGENTIC_STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "GitHub Copilot CLI 1.0.70."; exit 0; fi
if [ "$1" = "--help" ]; then echo "Start an interactive session to chat with Copilot"; exit 0; fi
exit 0
`;

// Something older that resolved as \`copilot\` but has no interactive session.
const LEGACY_STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "copilot-suggest 0.5"; exit 0; fi
if [ "$1" = "--help" ]; then echo "Usage: suggest shell commands"; exit 0; fi
exit 0
`;

const GH_LOGGED_IN = `#!/bin/sh
echo "github.com: Logged in to github.com account octocat (keyring)"
exit 0
`;

const GH_LOGGED_OUT = `#!/bin/sh
echo "You are not logged into any GitHub hosts. To log in, run: gh auth login" >&2
exit 1
`;

const ENV_KEYS = ["PATH", "COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

async function withStubs(files, fn) {
  const root = await mkdtemp(join(tmpdir(), "clodity-copilot-"));
  const bin = join(root, "bin");
  await mkdir(bin);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(bin, name), content);
    await chmod(join(bin, name), 0o755);
  }
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.PATH = `${bin}:/usr/bin:/bin`;
  for (const key of ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"]) delete process.env[key];
  try {
    return await fn(bin);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
}

test("copilot adapter resolves only the agentic CLI", async () => {
  await withStubs({ copilot: AGENTIC_STUB }, async () => {
    const install = await copilot.detectInstall();
    assert.equal(install.installed, true);
    assert.match(install.version, /GitHub Copilot CLI 1\.0\.70/);
  });
  await withStubs({ copilot: LEGACY_STUB }, async () => {
    const install = await copilot.detectInstall();
    assert.equal(install.installed, false, "a binary without an interactive session never classifies as usable");
  });
});

test("copilot auth rides the GitHub credential chain", async () => {
  // Env tokens in the CLI's own precedence order.
  await withStubs({ copilot: AGENTIC_STUB }, async () => {
    process.env.GH_TOKEN = "ghp_test";
    const viaEnv = await copilot.detectAuth({});
    assert.equal(viaEnv.status, "authenticated");
    assert.equal(viaEnv.source, "environment");
    delete process.env.GH_TOKEN;

    // No gh CLI, no tokens: the keyring can't be read offline → unverified,
    // which stays launchable.
    assert.equal((await copilot.detectAuth({})).status, "unverified");
  });

  // gh reports a login → ready.
  await withStubs({ copilot: AGENTIC_STUB, gh: GH_LOGGED_IN }, async () => {
    const status = await copilot.detectAuth({});
    assert.equal(status.status, "authenticated");
    assert.equal(status.source, "offline-status");
  });

  // gh explicitly reports a logout → blocked.
  await withStubs({ copilot: AGENTIC_STUB, gh: GH_LOGGED_OUT }, async () => {
    const status = await copilot.detectAuth({});
    assert.equal(status.status, "not-authenticated");
  });
});

test("the no-seat state gets its own doctor fix line", () => {
  const noSeat = {
    id: "copilot",
    displayName: "Copilot CLI",
    installed: true,
    authStatus: "not-authenticated",
    authSource: "no-seat",
  };
  const hints = rollcallHints([noSeat], () => copilot);
  assert.deepEqual(hints, ["Copilot CLI: logged in, but no Copilot subscription on this account"]);

  const plainLogout = { ...noSeat, authSource: "offline-status" };
  assert.deepEqual(rollcallHints([plainLogout], () => copilot),
    ["Copilot CLI: not logged in → copilot login"]);
});

test("copilot launches interactively, never in -p print mode", () => {
  assert.deepEqual(copilot.launchArgs("fix it"), ["--interactive", "fix it"]);
  assert.deepEqual(copilot.launchArgs(null), []);
  assert.equal(copilot.instructionFile, "AGENTS.md");
});
