import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import opencode from "../src/providers/opencode.js";

// Mirrors the real 1.17.18 `opencode auth list` shape: bullet lines for
// stored credentials, a footer counting usable environment variables.
const STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "1.17.18"; exit 0; fi
if [ "$1" = "auth" ] && [ "$2" = "list" ]; then
  if [ -n "$OPENCODE_STUB_BULLET" ]; then printf '\\342\\200\\242  anthropic\\n'; fi
  printf '\\342\\200\\224  %s environment variables\\n' "\${OPENCODE_STUB_ENVCOUNT:-0}"
  exit 0
fi
exit 0
`;

const ENV_KEYS = [
  "PATH", "XDG_DATA_HOME", "ANTHROPIC_API_KEY", "OPENAI_API_KEY",
  "OPENCODE_STUB_BULLET", "OPENCODE_STUB_ENVCOUNT",
];

test("opencode adapter: install, provider-agnostic auth cascade, --prompt launch", async () => {
  const root = await mkdtemp(join(tmpdir(), "clodity-opencode-"));
  const bin = join(root, "bin");
  const data = join(root, "data");
  await Promise.all([mkdir(bin), mkdir(data)]);
  await writeFile(join(bin, "opencode"), STUB);
  await chmod(join(bin, "opencode"), 0o755);

  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.PATH = `${bin}:${saved.PATH}`;
  process.env.XDG_DATA_HOME = data;
  for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENCODE_STUB_BULLET", "OPENCODE_STUB_ENVCOUNT"]) {
    delete process.env[key];
  }
  try {
    const install = await opencode.detectInstall();
    assert.equal(install.installed, true);
    assert.equal(install.version, "1.17.18");

    // Nothing configured anywhere: unverified, never blocked.
    assert.equal((await opencode.detectAuth({ path: install.path })).status, "unverified");

    // An empty auth store is not a configured provider.
    await mkdir(join(data, "opencode"), { recursive: true });
    await writeFile(join(data, "opencode", "auth.json"), "{}");
    assert.equal((await opencode.detectAuth({ path: install.path })).status, "unverified");

    // At least one provider entry in the auth store means ready.
    await writeFile(join(data, "opencode", "auth.json"), JSON.stringify({ anthropic: { type: "api" } }));
    const viaFile = await opencode.detectAuth({ path: install.path });
    assert.equal(viaFile.status, "authenticated");
    assert.equal(viaFile.source, "credential-file");
    await rm(join(data, "opencode", "auth.json"));

    // Common env keys work without any auth store.
    process.env.OPENAI_API_KEY = "sk-test";
    const viaEnv = await opencode.detectAuth({ path: install.path });
    assert.equal(viaEnv.status, "authenticated");
    assert.equal(viaEnv.source, "environment");
    delete process.env.OPENAI_API_KEY;

    // `opencode auth list` reporting usable env variables also counts.
    process.env.OPENCODE_STUB_ENVCOUNT = "4";
    const viaList = await opencode.detectAuth({ path: install.path });
    assert.equal(viaList.status, "authenticated");
    assert.equal(viaList.source, "offline-status");
    delete process.env.OPENCODE_STUB_ENVCOUNT;

    // The TUI positional is a project path; the prompt must use --prompt.
    assert.deepEqual(opencode.launchArgs("fix it"), ["--prompt", "fix it"]);
    assert.deepEqual(opencode.launchArgs(null), []);
    assert.equal(opencode.instructionFile, "AGENTS.md");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
