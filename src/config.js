import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

export const DEFAULT_CONFIG = Object.freeze({
  defaultProvider: "claude",
  fallbackOrder: ["claude", "codex", "agy", "cursor-agent", "grok", "opencode", "copilot"],
  escapeKey: "ctrl+]",
  logTranscripts: false,
});

export function configDir() {
  return process.env.CLODITY_CONFIG_DIR || join(homedir(), ".config", "clodity");
}

export function configPath() {
  return join(configDir(), "config.json");
}

export function projectConfigPath(cwd) {
  return join(cwd, ".clodity", "config.json");
}

export function cachePath() {
  return join(configDir(), "cache.json");
}

export async function readJson(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return fallback;
    throw error;
  }
}

export async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

export async function loadConfig(cwd = null) {
  const saved = await readJson(configPath(), {});
  const fallbackOrder = Array.isArray(saved.fallbackOrder)
    ? [...saved.fallbackOrder]
    : [...DEFAULT_CONFIG.fallbackOrder];
  // Providers ship over time: merge newly known ids into a stored order at
  // the end, never reordering what the user set.
  for (const id of DEFAULT_CONFIG.fallbackOrder) {
    if (!fallbackOrder.includes(id)) fallbackOrder.push(id);
  }
  const global = {
    ...DEFAULT_CONFIG,
    ...saved,
    fallbackOrder,
  };
  if (!cwd) return global;
  const local = await readJson(projectConfigPath(cwd), {});
  return { ...global, ...local, fallbackOrder };
}

export async function saveConfig(config) {
  await writeJsonAtomic(configPath(), config);
}

export async function setDefaultProvider(providerId, { cwd = null, local = false } = {}) {
  if (local) {
    if (!cwd) throw new Error("A project directory is required for --local config.");
    const config = await readJson(projectConfigPath(cwd), {});
    config.defaultProvider = providerId;
    await writeJsonAtomic(projectConfigPath(cwd), config);
    return loadConfig(cwd);
  }
  const config = await loadConfig();
  config.defaultProvider = providerId;
  delete config.skippedDefault;
  await saveConfig(config);
  return config;
}

// Consecutive skips of the same default (v0.2 §2.2). The counter resets when
// the default launches successfully or the default changes.
export async function recordDefaultSkip(chosenId) {
  const config = await loadConfig();
  const count = config.skippedDefault?.id === config.defaultProvider
    ? config.skippedDefault.count + 1
    : 1;
  config.skippedDefault = { id: config.defaultProvider, count, coveredBy: chosenId };
  await saveConfig(config);
  return config.skippedDefault;
}

export async function clearDefaultSkips() {
  const config = await loadConfig();
  if (!config.skippedDefault) return;
  delete config.skippedDefault;
  await saveConfig(config);
}
