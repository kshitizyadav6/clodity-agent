import stripAnsi from "strip-ansi";
import { StringDecoder } from "node:string_decoder";

export class TranscriptBuffer {
  constructor(limit = 2000) {
    this.limit = limit;
    this.lines = [];
    this.pending = "";
  }

  push(chunk) {
    const clean = stripAnsi(String(chunk)).replace(/\u0000/g, "");
    const parts = `${this.pending}${clean}`.split(/\r\n|\n|\r/);
    this.pending = parts.pop() || "";
    this.lines.push(...parts);
    if (this.lines.length > this.limit) {
      this.lines.splice(0, this.lines.length - this.limit);
    }
    return parts;
  }

  tail(count) {
    const lines = this.pending ? [...this.lines, this.pending] : this.lines;
    return lines.slice(-count);
  }
}

export class FirstLineCapture {
  constructor() {
    this.value = null;
    this.pending = "";
    this.decoder = new StringDecoder("utf8");
  }

  push(chunk) {
    if (this.value !== null) return;
    for (const character of this.decoder.write(Buffer.from(chunk))) {
      if (character === "\n" || character === "\r") {
        const line = stripAnsi(this.pending).replace(/[\u0000-\u001f\u007f]/g, "").trim();
        if (line) this.value = line;
        this.pending = "";
        if (this.value) return;
      } else if (character === "\u007f" || character === "\b") {
        this.pending = [...this.pending].slice(0, -1).join("");
      } else {
        this.pending += character;
      }
    }
  }
}
