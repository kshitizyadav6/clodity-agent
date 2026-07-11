import { cachePath, readJson, writeJsonAtomic } from "./config.js";

export const CACHE_TTL_MS = 30_000;

const ESC = String.fromCharCode(27);
const PAINT = {
  good: (text) => `${ESC}[32m${text}${ESC}[39m`,
  bad: (text) => `${ESC}[31m${text}${ESC}[39m`,
  warn: (text) => `${ESC}[33m${text}${ESC}[39m`,
};

function cacheIsFresh(cache, now) {
  return cache?.checkedAt && now - cache.checkedAt < CACHE_TTL_MS;
}

export async function rollcall(providers, { force = false, now = Date.now() } = {}) {
  const cache = await readJson(cachePath(), null);
  if (!force && cacheIsFresh(cache, now)) return cache.providers;

  const previousById = new Map((cache?.providers || []).map((status) => [status.id, status]));
  const statuses = await Promise.all(providers.map(async (provider) => {
    const install = await provider.detectInstall();
    // The auth probe reuses the path detectInstall resolved and is skipped
    // entirely when the CLI is not installed (#3).
    const auth = install.installed
      ? await provider.detectAuth({ path: install.path })
      : { status: "unverified", source: null };
    const previous = previousById.get(provider.id);
    const authStatus = !force && auth.status === "unverified" && previous?.authStatus
      && previous.authStatus !== "unverified"
      ? previous.authStatus
      : auth.status;
    const authSource = authStatus === auth.status ? auth.source : previous.authSource;
    return {
      id: provider.id,
      displayName: provider.displayName,
      binary: provider.binary,
      ...install,
      version: install.version === "unknown" && previous?.version ? previous.version : install.version,
      authStatus,
      authSource,
      usable: install.installed && authStatus !== "not-authenticated",
    };
  }));

  await writeJsonAtomic(cachePath(), { checkedAt: now, providers: statuses });
  return statuses;
}

export function resolveProvider(config, statuses) {
  const byId = new Map(statuses.map((status) => [status.id, status]));
  const preferred = byId.get(config.defaultProvider);
  if (preferred?.usable) return { status: preferred, fellBackFrom: null };

  for (const id of config.fallbackOrder) {
    if (id === config.defaultProvider) continue; // Already checked above (#10).
    const candidate = byId.get(id);
    if (candidate?.usable) {
      return { status: candidate, fellBackFrom: config.defaultProvider };
    }
  }
  return { status: null, fellBackFrom: null };
}

function cell(value, width) {
  return String(value).padEnd(width);
}

function paintInstalled(text, color) {
  if (!color) return text;
  return text.trimEnd() === "yes" ? PAINT.good(text) : PAINT.bad(text);
}

function paintAuth(text, color) {
  if (!color) return text;
  const value = text.trimEnd();
  if (value === "authenticated") return PAINT.good(text);
  if (value === "not-authenticated") return PAINT.bad(text);
  if (value === "unverified") return PAINT.warn(text);
  return text;
}

export function formatRollcall(statuses, { color = false } = {}) {
  const rows = statuses.map((status) => [
    status.displayName,
    status.installed ? "yes" : "no",
    status.version || "—",
    status.installed ? status.authStatus : "—",
  ]);
  const headers = ["Provider", "Installed", "Version", "Auth"];
  const widths = headers.map((header, index) => Math.max(
    header.length,
    ...rows.map((row) => String(row[index]).length),
  ));
  const renderRow = (row, isHeader) => row
    .map((value, index) => {
      const padded = cell(value, widths[index]);
      if (isHeader || !color) return padded;
      if (index === 1) return paintInstalled(padded, color);
      if (index === 3) return paintAuth(padded, color);
      return padded;
    })
    .join("  ")
    .trimEnd();
  return [renderRow(headers, true), ...rows.map((row) => renderRow(row, false))].join("\n");
}

// One fix line per red or yellow row, sourced from the adapters.
export function rollcallHints(statuses, getProvider) {
  const hints = [];
  for (const status of statuses) {
    const provider = getProvider(status.id);
    if (!provider) continue;
    if (!status.installed && provider.installHint) {
      hints.push(`${status.displayName}: not installed → ${provider.installHint}`);
    } else if (status.installed && status.authStatus === "not-authenticated" && provider.loginHint) {
      hints.push(`${status.displayName}: not logged in → ${provider.loginHint}`);
    }
  }
  return hints;
}
