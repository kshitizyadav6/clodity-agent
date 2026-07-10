import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cachePath, writeJsonAtomic } from "../src/config.js";
import { rollcall } from "../src/rollcall.js";

test("fast refresh preserves a definitive cached auth result after a probe timeout", async () => {
  const directory = await mkdtemp(join(tmpdir(), "clodity-rollcall-"));
  const previousDirectory = process.env.CLODITY_CONFIG_DIR;
  process.env.CLODITY_CONFIG_DIR = directory;
  const previous = {
    id: "demo",
    displayName: "Demo",
    binary: "demo",
    installed: true,
    path: "/demo",
    version: "1.2.3",
    authStatus: "not-authenticated",
    authSource: "offline-status",
    usable: false,
  };
  try {
    await writeJsonAtomic(cachePath(), {
      checkedAt: Date.now() - 31_000,
      providers: [previous],
    });
    const [status] = await rollcall([{
      id: "demo",
      displayName: "Demo",
      binary: "demo",
      async detectInstall() {
        return { installed: true, path: "/demo", version: "unknown" };
      },
      async detectAuth() {
        return { status: "unverified", source: null };
      },
    }]);
    assert.equal(status.version, "1.2.3");
    assert.equal(status.authStatus, "not-authenticated");
    assert.equal(status.usable, false);
  } finally {
    if (previousDirectory === undefined) delete process.env.CLODITY_CONFIG_DIR;
    else process.env.CLODITY_CONFIG_DIR = previousDirectory;
    await rm(directory, { recursive: true, force: true });
  }
});
