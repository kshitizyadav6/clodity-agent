import { chmod, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function ensurePtyHelperExecutable() {
  if (process.platform === "win32") return;
  const entry = fileURLToPath(import.meta.resolve("node-pty"));
  const packageRoot = resolve(dirname(entry), "..");
  const candidates = [
    join(packageRoot, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"),
    join(packageRoot, "build", "Release", "spawn-helper"),
  ];
  for (const path of candidates) {
    try {
      const info = await stat(path);
      if (!(info.mode & 0o100)) await chmod(path, info.mode | 0o755);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}
