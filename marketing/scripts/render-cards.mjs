import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const htmlPath = join(__dirname, "cards.html");
const outDir = join(root, "images");
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const cards = [
  { id: "card-square", file: "clodity-square-1080.png", width: 1080, height: 1080 },
  { id: "card-og", file: "clodity-og-1600x900.png", width: 1600, height: 900 },
  { id: "card-story", file: "clodity-story-1080x1920.png", width: 1080, height: 1920 },
  { id: "card-banner", file: "clodity-banner-1500x500.png", width: 1500, height: 500 },
  { id: "card-agents", file: "clodity-agents-1080.png", width: 1080, height: 1080 },
];

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}\n${err}`));
    });
  });
}

function extractCard(source, id) {
  const start = source.indexOf(`id="${id}"`);
  if (start < 0) throw new Error(`missing ${id}`);
  const open = source.lastIndexOf("<div", start);
  let i = open;
  let depth = 0;
  while (i < source.length) {
    if (source.startsWith("<div", i)) {
      depth += 1;
      i = source.indexOf(">", i) + 1;
      continue;
    }
    if (source.startsWith("</div>", i)) {
      depth -= 1;
      i += 6;
      if (depth === 0) return source.slice(open, i);
      continue;
    }
    i += 1;
  }
  throw new Error(`unclosed ${id}`);
}

await mkdir(outDir, { recursive: true });
const source = await readFile(htmlPath, "utf8");
const styleMatch = source.match(/<style>([\s\S]*?)<\/style>/);
if (!styleMatch) throw new Error("no style");

for (const card of cards) {
  const cardHtml = extractCard(source, card.id);
  const singleHtml = join(outDir, `_${card.id}.html`);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Instrument+Sans:wght@500;600;700&display=swap" rel="stylesheet">
<style>
${styleMatch[1]}
html, body { margin:0; padding:0; width:${card.width}px; height:${card.height}px; overflow:hidden; background:#0a0c10; }
.card { border-radius: 0 !important; box-shadow: none !important; }
</style></head><body>${cardHtml}</body></html>`;
  await writeFile(singleHtml, html);
  const out = join(outDir, card.file);
  await run(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--default-background-color=0a0c10",
    `--window-size=${card.width},${card.height}`,
    `--screenshot=${out}`,
    `file://${singleHtml}`,
  ]);
  await unlink(singleHtml).catch(() => {});
  console.log("wrote", card.file);
}

console.log("done");
