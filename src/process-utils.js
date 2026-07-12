import { access, readdir, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { spawn } from "node:child_process";

export async function fileExists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findExecutable(binary, env = process.env) {
  if (isAbsolute(binary)) {
    try {
      await access(binary, constants.X_OK);
      return binary;
    } catch {
      return null;
    }
  }

  const extensions = process.platform === "win32"
    ? (env.PATHEXT || ".EXE;.CMD;.BAT").split(";")
    : [""];

  for (const directory of (env.PATH || "").split(delimiter)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const path = join(directory, `${binary}${extension}`);
      try {
        await access(path, constants.X_OK);
        return path;
      } catch {
        // Keep looking.
      }
    }
  }
  return null;
}

// Most recently modified file with the given suffix, descending up to
// `depth` directory levels. Returns null when nothing matches.
export async function newestFile(directory, suffix, depth = 0) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return null;
  }
  let best = null;
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0) {
        const nested = await newestFile(path, suffix, depth - 1);
        if (nested && (!best || nested.mtimeMs > best.mtimeMs)) best = nested;
      }
      continue;
    }
    if (!entry.name.endsWith(suffix)) continue;
    try {
      const info = await stat(path);
      if (!best || info.mtimeMs > best.mtimeMs) best = { path, mtimeMs: info.mtimeMs };
    } catch {
      // File vanished between readdir and stat.
    }
  }
  return best;
}

export function runCapture(binary, args, { cwd, timeoutMs = 800 } = {}) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const child = spawn(binary, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish({ ok: false, stdout, stderr, error }));
    child.on("exit", (code, signal) => finish({
      ok: code === 0,
      code,
      signal,
      stdout,
      stderr,
    }));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, timedOut: true, stdout, stderr });
    }, timeoutMs);
  });
}
