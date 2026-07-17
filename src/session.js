import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { TranscriptBuffer, FirstLineCapture } from "./transcript.js";
import { clearSessionState, writeSessionState } from "./project-state.js";
import { ensurePtyHelperExecutable } from "./pty-setup.js";
import { getProvider, providers } from "./providers/index.js";
import { classify, rollcall } from "./rollcall.js";
import { style, term } from "./style.js";
import { onTeardown } from "./teardown.js";
import { renderHandoff } from "./handoff.js";

export function escapeByte(value) {
  const normalized = String(value).toLowerCase();
  if (normalized === "ctrl+]") return 0x1d;
  const match = normalized.match(/^ctrl\+([a-z])$/);
  if (match) return match[1].charCodeAt(0) - 96;
  throw new Error(`Unsupported escape key: ${value}`);
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export async function runSession({
  provider,
  status,
  statuses,
  config,
  cwd,
  initialPrompt,
  journal = null,
}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
    throw new Error("Clodity sessions require an interactive terminal (TTY).");
  }

  // Validate config before a child exists (#1): a bad escape key must fail
  // while there is still nothing to clean up.
  const hotkey = escapeByte(config.escapeKey);

  await ensurePtyHelperExecutable();
  const pty = await import("node-pty");
  const cols = process.stdout.columns || 80;
  const rows = process.stdout.rows || 24;
  const child = pty.spawn(status.path || provider.binary, provider.launchArgs(initialPrompt), {
    name: process.env.TERM || "xterm-256color",
    cols,
    rows,
    cwd,
    env: process.env,
  });

  const transcript = new TranscriptBuffer(2000);
  const firstLine = new FirstLineCapture();
  const inputDecoder = new StringDecoder("utf8");
  const startedAt = new Date().toISOString();
  const sessionToken = randomUUID();
  let logStream = null;
  let menuOpen = false;
  let menuView = "list";
  let confirmItem = null;
  let selection = 0;
  let childAlive = true;
  let childExit = null;
  let pendingAction = null;
  let stopTimer = null;
  let settled = false;
  let childUsesAltScreen = false;
  let menuOwnsAltScreen = false;
  const stdinWasRaw = process.stdin.isRaw;

  function writeToChild(data) {
    if (!childAlive) return;
    try {
      child.write(data);
    } catch {
      // Child died between the liveness check and the write (#7).
    }
  }

  function killChildAndWait() {
    if (!childAlive) return Promise.resolve();
    return new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { child.kill("SIGKILL"); } catch { /* Already gone. */ }
      }, 5000);
      const cap = setTimeout(resolve, 6000);
      child.onExit(() => {
        clearTimeout(killTimer);
        clearTimeout(cap);
        resolve();
      });
      try {
        child.kill("SIGTERM");
      } catch {
        clearTimeout(killTimer);
        clearTimeout(cap);
        resolve();
      }
    });
  }

  // Ready providers first, unverified next, blocked last (§2.3). Blocked
  // ones stay selectable — the user may know better than a stale cache —
  // but carry a logged-out tag and a confirm warning.
  const TIER_RANK = { ready: 0, unverified: 1, blocked: 2 };
  const orderSwitchTargets = (list) => list
    .filter((item) => item.installed && item.id !== provider.id)
    .map((item) => ({ ...item, tier: classify(item) }))
    .sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier]);
  let switchStatuses = orderSwitchTargets(statuses);
  const menuItems = () => [
    ...switchStatuses.map((item) => ({
      type: "switch",
      providerId: item.id,
      tier: item.tier,
      label: `${getProvider(item.id)?.logo.glyph || "·"}  Switch to ${item.displayName} and make it default${item.tier === "blocked" ? " · logged out" : ""}`,
    })),
    // After a crash with real session activity, restarting can carry the
    // journal along (4.2); with nothing in the journal a plain restart is
    // the honest offer.
    ...(!childAlive && journal?.state?.activity > 0
      ? [{ type: "restart-with-handoff", label: `Restart ${provider.displayName} with handoff` }]
      : [{ type: "restart", label: `Restart ${provider.displayName}` }]),
    { type: "handoff", label: "Preview handoff" },
    { type: "status", label: "Show status" },
    ...(!childAlive ? [] : [{ type: "return", label: "Return to session" }]),
    { type: "quit", label: "Quit Clodity" },
  ];

  function elapsed() {
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
    return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, "0")}s`;
  }

  function drawMenu() {
    const items = menuItems();
    selection = Math.min(selection, items.length - 1);
    const selected = items[selection];
    const target = selected?.type === "switch" ? getProvider(selected.providerId) : null;
    const exitDescription = childExit?.signal
      ? `signal ${childExit.signal}`
      : `code ${childExit?.exitCode ?? "unknown"}`;
    const size = `${process.stdout.columns || cols}×${process.stdout.rows || rows}`;
    const stateLine = childAlive
      ? `Active · PID ${child.pid} · ${elapsed()} · ${size}`
      : `${childExit?.exitCode === 0 && !childExit?.signal ? "Exited normally" : "Exited"} · ${exitDescription} · ${size}`;
    const relay = target
      ? `${provider.displayName} ─────◇───── ${target.displayName}`
      : `${provider.logo.glyph || "◆"}  ${provider.displayName}`;
    const task = journal?.state?.task ? `Task  ${journal.state.task}` : null;
    const lines = [
      term.CLEAR,
      `${style.line("CLODITY")}\r\n`,
      `${style.accent(relay)}\r\n`,
      `${style.dim(stateLine)}\r\n`,
      ...(task ? [`\r\n${task}\r\n`] : []),
      "\r\n",
      ...items.map((item, index) => {
        const label = item.tier === "blocked" ? style.dim(item.label) : item.label;
        return `${index === selection ? style.accent("›") : " "} ${label}\r\n`;
      }),
      `\r\n${style.dim("  ↑/↓ move · Enter select · j/k also move · ? help · q exit")}`,
    ];
    process.stdout.write(lines.join(""));
  }

  function drawStatus() {
    menuView = "status";
    process.stdout.write([
      term.CLEAR,
      `${style.line("clodity status")}\r\n\r\n`,
      `Provider: ${provider.displayName}\r\n`,
      `Child PID: ${child.pid}\r\n`,
      `Started: ${startedAt}\r\n`,
      `State: ${childAlive ? "running" : "exited"}\r\n`,
      `\r\n${style.dim("press any key to return")}`,
    ].join(""));
  }

  function drawHelp() {
    menuView = "help";
    process.stdout.write([
      term.CLEAR,
      `${style.line("CLODITY · shortcuts")}\r\n\r\n`,
      "  ↑ ↓ / j k    Navigate\r\n",
      "  Enter        Select\r\n",
      "  Esc          Return to provider\r\n",
      "  Ctrl+]       Toggle Clodity\r\n",
      "  q            Finish and return to shell\r\n",
      `\r\n${style.dim("  Press any key to return")}`,
    ].join(""));
  }

  async function drawHandoffPreview() {
    menuView = "handoff";
    process.stdout.write(`${term.CLEAR}${style.line("Preparing handoff preview…")}`);
    const content = await renderHandoff({ cwd });
    if (!menuOpen || menuView !== "handoff") return;
    const width = Math.max(40, process.stdout.columns || cols);
    const limit = Math.max(8, (process.stdout.rows || rows) - 5);
    const lines = content.split("\n").slice(0, limit)
      .map((line) => line.length > width - 2 ? `${line.slice(0, width - 3)}…` : line);
    process.stdout.write([
      term.CLEAR,
      `${style.line("Clodity handoff · preview")}\r\n\r\n`,
      `${lines.join("\r\n")}\r\n`,
      `\r\n${style.dim("  Read-only preview · press any key to return")}`,
    ].join(""));
  }

  function drawConfirm() {
    const warning = confirmItem.tier === "blocked"
      ? `${style.warn("  this provider looks logged out · the cache may be stale")}\r\n`
      : "";
    process.stdout.write([
      term.CLEAR,
      `${style.line("clodity · confirm")}\r\n\r\n`,
      `  ${confirmItem.label}\r\n`,
      warning,
      `\r\n${style.dim("  Enter to confirm · Esc to cancel")}`,
    ].join(""));
  }

  function openMenu() {
    if (menuOpen) return;
    menuOpen = true;
    menuView = "list";
    confirmItem = null;
    // On an unexpected child exit the safe default is Restart, not the
    // first switch target.
    selection = childAlive ? 0 : switchStatuses.length;
    menuOwnsAltScreen = !childUsesAltScreen;
    process.stdout.write(menuOwnsAltScreen ? term.ALT_ON : `${term.CLEAR}${term.HIDE_CURSOR}`);
    drawMenu();
    // Refresh the switch targets from current rollcall data (#11); redraw if
    // the menu is still open when the result lands.
    rollcall(providers).then((fresh) => {
      if (!menuOpen) return;
      switchStatuses = orderSwitchTargets(fresh);
      if (menuView === "list") drawMenu();
    }).catch(() => { /* Menu keeps its snapshot on a failed refresh. */ });
  }

  function resizeWiggle() {
    if (!childAlive) return;
    const width = process.stdout.columns || cols;
    const height = process.stdout.rows || rows;
    child.resize(Math.max(1, width - 1), height);
    child.resize(width, height);
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menuView = "list";
    confirmItem = null;
    process.stdout.write(menuOwnsAltScreen ? term.ALT_OFF : `${term.SHOW_CURSOR}${term.CLEAR}`);
    menuOwnsAltScreen = false;
    resizeWiggle();
  }

  function requestStop(action) {
    pendingAction = action;
    closeMenu();
    if (!childAlive) return finish(action);
    try {
      child.kill("SIGTERM");
    } catch {
      return finish(action);
    }
    stopTimer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* Already gone. */ }
    }, 5000);
  }

  function handleMenuInput(data) {
    const input = data.toString("utf8");
    if (["status", "help", "handoff"].includes(menuView)) {
      menuView = "list";
      drawMenu();
      return;
    }
    if (menuView === "confirm") {
      // Only Enter fires the switch (#8); Esc and Ctrl+C cancel.
      if (input === "\r" || input === "\n") return requestStop(confirmItem);
      if (input === term.ESC_KEY || input === term.CTRL_C) {
        menuView = "list";
        confirmItem = null;
        drawMenu();
      }
      return;
    }
    // Esc and Ctrl+C close the menu and never kill anything (1.2). With a
    // dead child there is no session to return to, so they are ignored.
    if (input === term.ESC_KEY || input === term.CTRL_C) {
      if (childAlive) closeMenu();
      return;
    }
    const items = menuItems();
    if (input.includes(term.UP) || input === "k") selection = (selection - 1 + items.length) % items.length;
    else if (input.includes(term.DOWN) || input === "j") selection = (selection + 1) % items.length;
    else if (input === "?") return drawHelp();
    else if (input === "q") return requestStop({ type: "quit" });
    else if (input === "\r" || input === "\n") {
      const item = items[selection];
      if (item.type === "status") return drawStatus();
      if (item.type === "handoff") return drawHandoffPreview();
      if (item.type === "return") return closeMenu();
      if (item.type === "switch") {
        menuView = "confirm";
        confirmItem = item;
        return drawConfirm();
      }
      return requestStop(item);
    } else if (data.includes(hotkey) && childAlive) {
      return closeMenu();
    }
    drawMenu();
  }

  function onInput(data) {
    if (menuOpen) return handleMenuInput(data);
    const buffer = Buffer.from(data);
    let start = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      if (buffer[index] !== hotkey) continue;
      if (index > start) {
        const forwarded = buffer.subarray(start, index);
        firstLine.push(forwarded);
        writeToChild(inputDecoder.write(forwarded));
      }
      openMenu();
      if (index + 1 < buffer.length) handleMenuInput(buffer.subarray(index + 1));
      return;
    }
    firstLine.push(buffer);
    writeToChild(inputDecoder.write(buffer));
  }

  function onResize() {
    if (childAlive && !menuOpen) {
      child.resize(process.stdout.columns || 80, process.stdout.rows || 24);
    }
  }

  let resolveResult;
  const result = new Promise((resolve) => { resolveResult = resolve; });

  // The one cleanup path: normal finish, menu quit, and supervisor teardown
  // (signals, fatal errors) all run this exact sequence (#9, #16).
  async function cleanup() {
    if (settled) return;
    settled = true;
    clearTimeout(stopTimer);
    process.stdin.off("data", onInput);
    process.stdout.off("resize", onResize);
    closeMenu();
    await killChildAndWait();
    process.stdin.setRawMode(Boolean(stdinWasRaw));
    process.stdin.pause();
    logStream?.end();
    await clearSessionState(cwd, { token: sessionToken });
    unregisterTeardown();
  }

  const unregisterTeardown = onTeardown(() => cleanup());

  async function finish(action) {
    await cleanup();
    resolveResult({
      action,
      transcriptLines: transcript.tail(150),
      firstTypedLine: firstLine.value,
      exit: childExit,
    });
  }

  // Attach output and exit handlers in the same tick as the spawn: an await
  // before these would drop whatever the child prints in its first moments.
  child.onData((data) => {
    if (term.ALT_ENTER.test(data)) childUsesAltScreen = true;
    if (term.ALT_LEAVE.test(data)) childUsesAltScreen = false;
    const completedLines = transcript.push(data);
    if (journal && completedLines.length) journal.transcript(completedLines);
    logStream?.write(data);
    if (!menuOpen) process.stdout.write(data);
  });
  child.onExit((event) => {
    childAlive = false;
    childExit = event;
    clearTimeout(stopTimer);
    journal?.event(event.signal
      ? `session · child exited with signal ${event.signal}`
      : `session · child exited with code ${event.exitCode}`);
    if (pendingAction) finish(pendingAction);
    else if (!settled) openMenu();
  });
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("data", onInput);
  process.stdout.on("resize", onResize);

  if (config.logTranscripts) {
    const logDirectory = join(cwd, ".clodity", "logs");
    await mkdir(logDirectory, { recursive: true });
    logStream = createWriteStream(join(logDirectory, `${timestamp()}-${provider.id}.log`), {
      mode: 0o600,
    });
  }

  await writeSessionState(cwd, {
    provider: provider.id,
    providerPid: child.pid,
    supervisorPid: process.pid,
    sessionToken,
    startedAt,
  });
  if (settled) await clearSessionState(cwd, { token: sessionToken });

  return result;
}
