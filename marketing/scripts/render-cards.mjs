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
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Source+Serif+4:opsz,wght@8..60,500;8..60,600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
${styleMatch[1]}
html, body { margin:0; padding:0; width:${card.width}px; height:${card.height}px; overflow:hidden; background:#efe9df; }
body { padding:0 !important; background:#efe9df !important; }
.card { box-shadow: none !important; }
</style></head><body>${cardHtml}</body></html>`;
  await writeFile(singleHtml, html);
  const out = join(outDir, card.file);
  // Give web fonts time to load before screenshot
  await run(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--default-background-color=efe9df",
    "--virtual-time-budget=4000",
    `--window-size=${card.width},${card.height}`,
    `--screenshot=${out}`,
    `file://${singleHtml}`,
  ]);
  await unlink(singleHtml).catch(() => {});
  console.log("wrote", card.file);
}

// Flat non-AI atmosphere plates (CSS, no generative art)
const flats = [
  {
    file: "clodity-hero-atmosphere.jpg",
    width: 1600,
    height: 900,
    html: atmosphereHtml(1600, 900, "hero"),
  },
  {
    file: "clodity-panels-atmosphere.jpg",
    width: 1600,
    height: 900,
    html: atmosphereHtml(1600, 900, "panels"),
  },
];

function atmosphereHtml(w, h, kind) {
  const body =
    kind === "hero"
      ? `<div class="wrap">
          <div class="yellow"></div>
          <div class="block">
            <div class="title">CLODITY</div>
            <div class="line"></div>
            <div class="sub">CLI UTILITY</div>
          </div>
        </div>`
      : `<div class="wrap panels">
          <div class="col a"><span>claude</span></div>
          <div class="col b"><span>codex</span></div>
          <div class="col c"><span>cursor</span></div>
        </div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=IBM+Plex+Mono:wght@500&display=swap" rel="stylesheet">
<style>
  html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#2a2824}
  .wrap{width:100%;height:100%;display:flex;align-items:center;justify-content:center;position:relative}
  .yellow{position:absolute;left:0;top:0;bottom:0;width:18%;background:#f0b429}
  .block{margin-left:8%;color:#faf8f4;font-family:"Barlow Condensed",sans-serif}
  .title{font-size:140px;font-weight:800;letter-spacing:0.04em;line-height:1}
  .line{height:6px;width:220px;background:#f0b429;margin:18px 0}
  .sub{font-family:"IBM Plex Mono",monospace;font-size:22px;letter-spacing:0.2em;color:#c9c0b0}
  .panels{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0;padding:80px}
  .col{border:3px solid #14120f;background:#efe9df;display:flex;align-items:flex-end;padding:36px;box-shadow:10px 10px 0 #14120f}
  .col.a{transform:translateY(40px)}
  .col.b{transform:translateY(-20px);background:#f0b429}
  .col.c{transform:translateY(60px)}
  .col span{font-family:"IBM Plex Mono",monospace;font-size:28px;color:#14120f}
</style></head><body>${body}</body></html>`;
}

for (const flat of flats) {
  const path = join(outDir, `_${flat.file}.html`);
  await writeFile(path, flat.html);
  const out = join(outDir, flat.file);
  await run(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--virtual-time-budget=3000",
    `--window-size=${flat.width},${flat.height}`,
    `--screenshot=${out}`,
    `file://${path}`,
  ]);
  await unlink(path).catch(() => {});
  console.log("wrote", flat.file);
}

console.log("done");
