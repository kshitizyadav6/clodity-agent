import test from "node:test";
import assert from "node:assert/strict";
import { createStyle, style, term } from "../src/style.js";

const ESC = String.fromCharCode(27);

test("disabled style degrades to plain text with a plain glyph", () => {
  const plain = createStyle(false);
  assert.equal(plain.accent("x"), "x");
  assert.equal(plain.dim("x"), "x");
  assert.equal(plain.mark, "*");
  assert.equal(plain.line("hello"), "* hello");
});

test("enabled style wraps with ANSI and uses the wordmark glyph", () => {
  const colored = createStyle(true);
  assert.equal(colored.accent("x"), `${ESC}[36mx${ESC}[39m`);
  assert.equal(colored.good("x"), `${ESC}[32mx${ESC}[39m`);
  assert.equal(colored.dim("x"), `${ESC}[2mx${ESC}[22m`);
  assert.match(colored.mark, /◆/);
  assert.match(colored.line("hello"), /◆.*hello/);
});

test("the default instance respects non-TTY test environments", () => {
  // Tests run piped, so styling must be off regardless of the terminal.
  if (!process.stdout.isTTY || process.env.NO_COLOR) {
    assert.equal(style.enabled, false);
  }
});

test("terminal control constants match alt-screen traffic", () => {
  assert.match(`${ESC}[?1049h`, term.ALT_ENTER);
  assert.match(`${ESC}[?47l`, term.ALT_LEAVE);
  assert.equal(term.UP, `${ESC}[A`);
  assert.equal(term.CTRL_C, String.fromCharCode(3));
});

test("terminal reset clears interactive modes providers may leave behind", () => {
  assert.match(term.RESET, /\[0m/);
  assert.match(term.RESET, /\[\?25h/);
  assert.match(term.RESET, /\[\?1000l/);
  assert.match(term.RESET, /\[\?2004l/);
  assert.match(term.RESET, /\[\?1049l/);
});
