import { term } from "./style.js";

// Single-key and picker prompts for Clodity's own foreground moments —
// first run and recovery, never while a child session is live. Each prompt
// owns the raw-mode window and restores it. Ctrl+C re-enters the normal
// SIGINT teardown path instead of dying with a raw terminal.

function rawWindow(onKey) {
  return new Promise((resolve) => {
    const wasRaw = process.stdin.isRaw;
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const cleanup = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(Boolean(wasRaw));
      process.stdin.pause();
    };
    const onData = (data) => {
      const key = data.toString("utf8");
      if (key === term.CTRL_C) {
        cleanup();
        process.kill(process.pid, "SIGINT");
        return;
      }
      onKey(key, (value) => {
        cleanup();
        resolve(value);
      });
    };
    process.stdin.on("data", onData);
  });
}

export function readKey() {
  return rawWindow((key, done) => done(key));
}

export function waitEnter() {
  return rawWindow((key, done) => {
    if (key === "\r" || key === "\n") done();
  });
}

// Arrow picker. `render(index, first)` draws the list; while the picker is
// live the terminal is raw, so render output must use \r\n line endings
// (they are harmless in cooked mode too).
export function select({ length, initial = 0, render }) {
  let index = initial;
  render(index, true);
  return rawWindow((key, done) => {
    if (key === "\r" || key === "\n") return done(index);
    if (key.includes(term.UP)) index = (index - 1 + length) % length;
    else if (key.includes(term.DOWN)) index = (index + 1) % length;
    else return;
    render(index, false);
  });
}
