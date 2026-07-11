import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import grok from "../src/providers/grok.js";

const STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "grok 0.1.0"; exit 0; fi
exit 0
`;

test("grok adapter resolves install and walks the auth cascade", async () => {
  const root = await mkdtemp(join(tmpdir(), "clodity-grok-"));
  const bin = join(root, "bin");
  const home = join(root, "home");
  await Promise.all([mkdir(bin), mkdir(home)]);
  await writeFile(join(bin, "grok"), STUB);
  await chmod(join(bin, "grok"), 0o755);

  const saved = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    XAI_API_KEY: process.env.XAI_API_KEY,
    GROK_CODE_XAI_API_KEY: process.env.GROK_CODE_XAI_API_KEY,
  };
  process.env.PATH = `${bin}:${saved.PATH}`;
  process.env.HOME = home;
  delete process.env.XAI_API_KEY;
  delete process.env.GROK_CODE_XAI_API_KEY;
  try {
    const install = await grok.detectInstall();
    assert.equal(install.installed, true);
    assert.match(install.version, /grok 0\.1\.0/);

    // No credentials anywhere: unverified, which stays launchable.
    assert.equal((await grok.detectAuth({ path: install.path })).status, "unverified");

    // grok login caches an OAuth token in ~/.grok/auth.json.
    await mkdir(join(home, ".grok"), { recursive: true });
    await writeFile(join(home, ".grok", "auth.json"), "{}");
    const viaFile = await grok.detectAuth({ path: install.path });
    assert.equal(viaFile.status, "authenticated");
    assert.equal(viaFile.source, "credential-file");

    // API-key environments count too.
    await rm(join(home, ".grok"), { recursive: true, force: true });
    process.env.GROK_CODE_XAI_API_KEY = "xai-test";
    const viaEnv = await grok.detectAuth({ path: install.path });
    assert.equal(viaEnv.status, "authenticated");
    assert.equal(viaEnv.source, "environment");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
