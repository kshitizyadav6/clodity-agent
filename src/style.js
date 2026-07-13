// The only place ANSI bytes live (v0.2 §6.1). Identity applies to Clodity's
// own moments — first run, rollcall, doctor, menu, banners, status,
// recovery — and never to the child's stream while a session is live.

const ESC = String.fromCharCode(27);

export function createStyle(enabled) {
  const wrap = (open, close) => (text) => (enabled
    ? `${ESC}[${open}m${text}${ESC}[${close}m`
    : String(text));
  const accent = wrap("36", "39");
  return {
    enabled,
    accent,
    good: wrap("32", "39"),
    warn: wrap("33", "39"),
    bad: wrap("31", "39"),
    dim: wrap("2", "22"),
    // The wordmark in miniature. NO_COLOR and non-TTY degrade to plain
    // text with a plain glyph.
    mark: enabled ? accent("◆") : "*",
    line(text) {
      return `${this.mark} ${text}`;
    },
  };
}

// Terminal color support is checked once at startup.
export const style = createStyle(!process.env.NO_COLOR && Boolean(process.stdout.isTTY));

// Terminal control sequences and key codes. Not styling, but they are
// escape bytes, and escape bytes live here.
export const term = {
  ALT_ON: `${ESC}[?1049h${ESC}[2J${ESC}[H${ESC}[?25l`,
  ALT_OFF: `${ESC}[?25h${ESC}[?1049l`,
  CLEAR: `${ESC}[2J${ESC}[H`,
  HIDE_CURSOR: `${ESC}[?25l`,
  SHOW_CURSOR: `${ESC}[?25h`,
  RESET: [
    `${ESC}[0m`,
    `${ESC}[?25h`,
    `${ESC}[?1000l${ESC}[?1002l${ESC}[?1003l`,
    `${ESC}[?1006l${ESC}[?1015l`,
    `${ESC}[?2004l`,
    `${ESC}[?1l${ESC}>`,
    `${ESC}[?1049l`,
  ].join(""),
  UP: `${ESC}[A`,
  DOWN: `${ESC}[B`,
  up: (count) => `${ESC}[${count}A`,
  ERASE_DOWN: `${ESC}[J`,
  ESC_KEY: ESC,
  CTRL_C: String.fromCharCode(3),
  ALT_ENTER: new RegExp(`${ESC}\\[\\?(?:47|1047|1049)h`),
  ALT_LEAVE: new RegExp(`${ESC}\\[\\?(?:47|1047|1049)l`),
};
