// Single teardown path. Every exit route — signals, fatal errors, normal quit —
// runs the same registered cleanups exactly once, then resets the terminal.

import { term } from "./style.js";

const cleanups = new Set();
let complete = false;

export function onTeardown(fn) {
  cleanups.add(fn);
  return () => cleanups.delete(fn);
}

export function resetTerminal() {
  if (process.stdin.isTTY && process.stdin.setRawMode) {
    try { process.stdin.setRawMode(false); } catch { /* stdin already gone */ }
  }
  if (process.stdout.isTTY) {
    // Harmless when not needed: show cursor, leave the alternate screen.
    process.stdout.write(term.RESET);
  }
}

export async function teardown(reason) {
  if (complete) return;
  complete = true;
  const pending = [...cleanups].reverse();
  cleanups.clear();
  for (const fn of pending) {
    try { await fn(reason); } catch { /* teardown never throws */ }
  }
  resetTerminal();
}

export function installProcessGuards() {
  const exitWith = (reason, code) => {
    teardown(reason).finally(() => process.exit(code));
  };
  process.once("SIGINT", () => exitWith("SIGINT", 130));
  process.once("SIGTERM", () => exitWith("SIGTERM", 143));
  process.once("SIGHUP", () => exitWith("SIGHUP", 129));
  process.on("unhandledRejection", (error) => {
    console.error(`clodity-agent: unhandled rejection: ${error?.message || error}`);
    exitWith("unhandledRejection", 1);
  });
  process.on("uncaughtException", (error) => {
    console.error(`clodity-agent: uncaught exception: ${error?.message || error}`);
    exitWith("uncaughtException", 1);
  });
}
