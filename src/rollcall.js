import { cachePath, readJson, writeJsonAtomic } from "./config.js";

const CACHE_TTL_MS = 30_000;

function cacheIsFresh(cache, now) {
  return cache?.checkedAt && now - cache.checkedAt < CACHE_TTL_MS;
}

export async function rollcall(providers, { force = false, now = Date.now() } = {}) {
  const cache = await readJson(cachePath(), null);
  if (!force && cacheIsFresh(cache, now)) return cache.providers;

  const previousById = new Map((cache?.providers || []).map((status) => [status.id, status]));
  const statuses = await Promise.all(providers.map(async (provider) => {
    const timeoutMs = force ? 3000 : 50;
    const [install, auth] = await Promise.all([
      provider.detectInstall({ timeoutMs }),
      provider.detectAuth({ timeoutMs }),
    ]);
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

export function formatRollcall(statuses) {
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
  return [headers, ...rows]
    .map((row) => row.map((value, index) => cell(value, widths[index])).join("  ").trimEnd())
    .join("\n");
}
