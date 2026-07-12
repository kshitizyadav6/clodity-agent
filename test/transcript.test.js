import test from "node:test";
import assert from "node:assert/strict";
import { FirstLineCapture, TranscriptBuffer } from "../src/transcript.js";

test("transcript strips ANSI and keeps only the ring-buffer tail", () => {
  const transcript = new TranscriptBuffer(3);
  transcript.push("one\n\u001b[31mtwo\u001b[0m\nthree\nfour");
  assert.deepEqual(transcript.tail(3), ["two", "three", "four"]);
});

test("first line capture applies backspace and skips blank lines", () => {
  const capture = new FirstLineCapture();
  capture.push(Buffer.from("\rhellx\u007fo world\r"));
  assert.equal(capture.value, "hello world");
});

test("first line capture preserves split UTF-8 input", () => {
  const capture = new FirstLineCapture();
  const bytes = Buffer.from("नमस्ते\r");
  capture.push(bytes.subarray(0, 2));
  capture.push(bytes.subarray(2));
  assert.equal(capture.value, "नमस्ते");
});
