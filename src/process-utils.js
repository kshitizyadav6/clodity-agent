import { access } from "node:fs/promises";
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
