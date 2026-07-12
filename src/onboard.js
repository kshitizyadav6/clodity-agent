import { cachePath, configPath, DEFAULT_CONFIG, loadConfig, saveConfig, writeJsonAtomic } from "./config.js";
import { fileExists } from "./process-utils.js";
import { getProvider, providers } from "./providers/index.js";
import { classify, rollcallHints } from "./rollcall.js";
import { select, waitEnter } from "./prompt.js";
import { style, term } from "./style.js";

// First run (v0.2 §3): the only time Clodity takes the foreground, and it
// should last under a minute. The tutorial is the product — it ends by
// launching the chosen provider.

export async function needsFirstRun() {
  return !(await fileExists(configPath()));
}

function tierTag(tier) {
  if (tier === "ready") return style.good("ready");
  if (tier === "unverified") return style.warn("unverified");
  if (tier === "blocked") return style.bad("logged out");
  return style.dim("not installed");
}

async function liveRollcall(print) {
  // Checks run in parallel; rows appear in order as each completes.
  const checks = providers.map(async (provider) => {
    const install = await provider.detectInstall();
    const auth = install.installed
      ? await provider.detectAuth({ path: install.path })
      : { status: "unverified", source: null };
    return {
      id: provider.id,
      displayName: provider.displayName,
      binary: provider.binary,
      ...install,
      authStatus: auth.status,
      authSource: auth.source,
      usable: install.installed && auth.status !== "not-authenticated",
    };
  });
  const statuses = [];
  for (const check of checks) {
    const status = await check;
    statuses.push(status);
    print(`  ${status.displayName.padEnd(14)} ${tierTag(classify(status))}`);
  }
  // The launch that follows reuses this work instead of re-probing.
  await writeJsonAtomic(cachePath(), { checkedAt: Date.now(), providers: statuses });
  return statuses;
}

export async function onboard({
  interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stdin.setRawMode),
} = {}) {
  const say = (text) => console.log(text);
  say("");
  say(style.line("clodity"));
  say(style.dim("  one terminal for every coding agent · switch mid-task, your work carries over"));
  say("");
  const statuses = await liveRollcall(say);
  say("");

  const launchable = statuses.filter((status) => ["ready", "unverified"].includes(classify(status)));
  if (!launchable.length) {
    const hints = rollcallHints(statuses, getProvider);
    for (const hint of hints) say(`  ${style.dim(hint)}`);
    say("");
    say(style.line("no usable provider yet · install one and run clodity-agent again"));
    return null;
  }

  let chosen;
  if (!interactive) {
    // In a pipe: sensible defaults, say what was chosen, move on.
    chosen = launchable.find((status) => classify(status) === "ready") || launchable[0];
    say(style.line(`first run · default set to ${chosen.id}`));
  } else {
    const preselect = Math.max(0, launchable.findIndex((status) => classify(status) === "ready"));
    const renderPicker = (index, first) => {
      const lines = launchable.map((status, at) =>
        `  ${at === index ? style.accent("›") : " "} ${status.displayName.padEnd(14)} ${tierTag(classify(status))}`);
      const body = `${lines.join("\r\n")}\r\n`;
      process.stdout.write(first ? body : `${term.up(launchable.length)}\r${term.ERASE_DOWN}${body}`);
    };
    // Heading and list render inside the raw window (prompt.js), so an
    // eager Enter is never lost to the cooked-mode line buffer.
    const picked = await select({
      length: launchable.length,
      initial: preselect,
      render: renderPicker,
      before: () => {
        process.stdout.write(`${style.line("pick a default agent · arrows move, enter confirms")}\r\n`);
      },
    });
    chosen = launchable[picked];
    await waitEnter(() => {
      process.stdout.write([
        "",
        style.line(`${prettyEscape()} opens the menu · switch agents mid-task, your work carries over`),
        style.dim("  enter to continue"),
        "",
      ].join("\r\n"));
    });
  }

  const config = { ...DEFAULT_CONFIG, defaultProvider: chosen.id };
  await saveConfig(config);
  say("");
  say(style.line(`default set to ${chosen.id} · shortcut: cly`));
  say("");
  return loadConfig();
}

function prettyEscape() {
  return String(DEFAULT_CONFIG.escapeKey).replace(/^ctrl\+/i, "Ctrl+");
}
