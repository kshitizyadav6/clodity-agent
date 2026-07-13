import { cachePath, readJson, writeJsonAtomic } from "./config.js";
import { createStyle } from "./style.js";

export const CACHE_TTL_MS = 30_000;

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

// Login state is a first-class signal (v0.2 §2.1): ready is installed and
// authed, unverified is installed with unknown auth, blocked is a confirmed
// logout, missing is not installed.
export function classify(status) {
  if (!status?.installed) return "missing";
  if (status.authStatus === "authenticated") return "ready";
  if (status.authStatus === "not-authenticated") return "blocked";
  return "unverified";
}

// Pick order: the default if ready or unverified; else the first ready in
// fallbackOrder; else the first unverified. A blocked default is skipped
// even though it is installed — a logged-in second choice beats a
// logged-out default.
export function resolveProvider(config, statuses, { lastProviderId = null } = {}) {
  const byId = new Map(statuses.map((status) => [status.id, status]));
  const preferred = byId.get(config.defaultProvider);
  const preferredTier = classify(preferred);
  if (preferredTier === "ready" || preferredTier === "unverified") {
    return { status: preferred, fellBackFrom: null, reason: null, source: "default" };
  }
  const reason = preferredTier === "blocked" ? "logged out" : "not installed";
  const last = byId.get(lastProviderId);
  if (lastProviderId !== config.defaultProvider
    && (classify(last) === "ready" || classify(last) === "unverified")) {
    return {
      status: last,
      fellBackFrom: config.defaultProvider,
      reason,
      source: "last-healthy",
    };
  }
  for (const tier of ["ready", "unverified"]) {
    for (const id of config.fallbackOrder) {
      if (id === config.defaultProvider) continue; // Already checked above (#10).
      const candidate = byId.get(id);
      if (classify(candidate) === tier) {
        return { status: candidate, fellBackFrom: config.defaultProvider, reason, source: "fallback" };
      }
    }
  }
  return { status: null, fellBackFrom: null, reason: null, source: null };
}

function cell(value, width) {
  return String(value).padEnd(width);
}

function paintInstalled(text, paint) {
  return text.trimEnd() === "yes" ? paint.good(text) : paint.bad(text);
}

function paintAuth(text, paint) {
  const value = text.trimEnd();
  if (value === "authenticated") return paint.good(text);
  if (value === "not-authenticated") return paint.bad(text);
  if (value === "unverified") return paint.warn(text);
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
  const paint = createStyle(color);
  const renderRow = (row, isHeader) => row
    .map((value, index) => {
      const padded = cell(value, widths[index]);
      if (isHeader || !color) return padded;
      if (index === 1) return paintInstalled(padded, paint);
      if (index === 3) return paintAuth(padded, paint);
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
    } else if (status.installed && status.authStatus === "not-authenticated") {
      // An adapter may know something more specific than "not logged in"
      // (e.g. a login without a Copilot seat).
      const custom = provider.authHint?.(status);
      if (custom) hints.push(`${status.displayName}: ${custom}`);
      else if (provider.loginHint) hints.push(`${status.displayName}: not logged in → ${provider.loginHint}`);
    }
  }
  return hints;
}
