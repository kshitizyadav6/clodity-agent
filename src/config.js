import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

export const DEFAULT_CONFIG = Object.freeze({
  defaultProvider: "claude",
  fallbackOrder: ["claude", "codex", "agy", "cursor-agent", "grok"],
  escapeKey: "ctrl+]",
  logTranscripts: false,
});

export function configDir() {
  return process.env.CLODITY_CONFIG_DIR || join(homedir(), ".config", "clodity");
}

export function configPath() {
  return join(configDir(), "config.json");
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

export async function loadConfig() {
  const saved = await readJson(configPath(), {});
  return {
    ...DEFAULT_CONFIG,
    ...saved,
    fallbackOrder: Array.isArray(saved.fallbackOrder)
      ? saved.fallbackOrder
      : [...DEFAULT_CONFIG.fallbackOrder],
  };
}

export async function saveConfig(config) {
  await writeJsonAtomic(configPath(), config);
}

export async function setDefaultProvider(providerId) {
  const config = await loadConfig();
  config.defaultProvider = providerId;
  await saveConfig(config);
  return config;
}
