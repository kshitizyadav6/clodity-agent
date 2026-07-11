import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const BEGIN = "<!-- clodity:begin -->";
const END = "<!-- clodity:end -->";

const ACTIVE_BODY = [
  "A Clodity session journal is active in this project.",
  "After each file edit or completed step, append exactly one line to",
  "`.clodity/journal/worklog.md` in the format `HH:MM · did · file(s) · why · next`,",
  "ending the line with `· agent`. One line only, always appended at the end;",
  "never rewrite existing lines.",
].join("\n");

const INACTIVE_BODY = "No Clodity session is active; the worklog instruction does not apply.";

function block(body) {
  return `${BEGIN}\n${body}\n${END}`;
}

function replaceBlock(content, body) {
  const start = content.indexOf(BEGIN);
  const end = content.indexOf(END);
  if (start === -1 || end === -1 || end < start) return null;
  return content.slice(0, start) + block(body) + content.slice(end + END.length);
}

// Maintain a fenced block in the instruction file the provider's CLI obeys
// (3.4). Create the file if absent; otherwise only ever rewrite inside the
// fence, or append the fence if the user's file has none.
export async function installInstructionBlock(cwd, provider) {
  const file = provider.instructionFile;
  if (!file) return null;
  const path = join(cwd, file);
  let existing = null;
  try {
    existing = await readFile(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (existing === null) {
    await writeFile(path, `${block(ACTIVE_BODY)}\n`);
    return { path, created: true };
  }
  const replaced = replaceBlock(existing, ACTIVE_BODY);
  const updated = replaced ?? `${existing.replace(/\n*$/, "\n\n")}${block(ACTIVE_BODY)}\n`;
  await writeFile(path, updated);
  return { path, created: false };
}

// On teardown: remove the file only if Clodity created it and it is still
// entirely ours; otherwise leave the user's file and mark the block inactive.
export async function removeInstructionBlock(meta) {
  if (!meta) return;
  let content;
  try {
    content = await readFile(meta.path, "utf8");
  } catch {
    return;
  }
  if (meta.created && content.trim() === block(ACTIVE_BODY)) {
    await rm(meta.path, { force: true });
    return;
  }
  const replaced = replaceBlock(content, INACTIVE_BODY);
  if (replaced !== null) await writeFile(meta.path, replaced);
}
