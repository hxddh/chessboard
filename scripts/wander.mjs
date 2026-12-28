/**
 * 40.1：乱点。真引擎、真页面，随机走棋、按键、点看得见的按钮，不管点到哪里。
 *
 * 逐条写的浏览器测试只走想得到的路。40.0 有一个错从 37.0 起就在——对手还在想的
 * 时候换页，页面抛出异常——没有一条测试恰好在那一刻换页；这样乱走，几十秒就碰到。
 *
 * 出现这些算失败：页面异常、控制台报错、文字里露出 undefined / NaN / {0}、页面横向溢出。
 * 每一步由种子决定点什么；引擎的快慢会让同一个种子走得不完全一样，所以失败时打出
 * 前几步。不进 `npm run test:e2e`：它看运气，由 nightly 每晚跑。
 *
 *   node scripts/wander.mjs [--seed=1] [--secs=50] [--lang=zh-CN] [--size=1440x900]
 */
import fs from "fs";
import http from "http";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { launchBrowser } from "./e2e-browser.mjs";
import { compileModuleSync } from "./bundle.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "web");
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const seed = Number(arg("seed", 1)), secs = Number(arg("secs", 50)), langId = arg("lang", "zh-CN");
const [width, height] = arg("size", "1440x900").split("x").map(Number);
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  const p = req.url.split("?")[0];
  try {
    const d = fs.readFileSync(path.join(ROOT, p === "/" ? "index.html" : p));
    res.writeHead(200, { "content-type": MIME[path.extname(p === "/" ? "index.html" : p)] || "application/octet-stream" });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const box = { console };
box.globalThis = box; box.window = box;
vm.createContext(box);
vm.runInContext(compileModuleSync(path.join(ROOT, "js", "chess.js")), box);

let z = seed * 7919 + 1;
const rnd = () => (z = (z * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "n", "r", "h", "f", "u", "?", "Escape", "Escape", "Tab", "Enter", " ", "Control+k", "Control+z"];
const browser = await launchBrowser();
const found = new Map(), trail = [], seen = new Set();
const note = (what) => { const k = what.slice(0, 200); if (!found.has(k)) found.set(k, trail.slice(-8).join(" → ")); };
let ctx, page, steps = 0;

async function fresh() {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width, height }, locale: langId });
  const settings = { langId, soundOn: false, mode: "ai", view: pick(["home", "play", "train", "me"]), difficulty: pick(["beginner", "steady", "solid"]), appearance: pick(["light", "dark"]), autoReview: true };
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify(s));
    localStorage.setItem("chess.panelOpen", "1");
  }, settings);
  page = await ctx.newPage();
  page.on("pageerror", (e) => note("页面异常 " + e.message + " " + String(e.stack || "").split("\n").slice(1, 3).join(" ").trim()));
  // a file that is not there (the net's weights are fetched by the packaged app) is not this check's
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) note("控制台 " + m.text()); });
  trail.push(`[打开 ${settings.view} ${settings.difficulty}]`);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.__chess, null, { timeout: 10000 });
  await page.waitForTimeout(500);
}
/** A legal move on whichever board is up. */
async function play() {
  if (!(await page.isVisible("#board"))) return;
  const at = await page.evaluate(() => ({ fen: window.__chess.puzzle() || window.__chess.lesson() || null, pgn: (JSON.parse(localStorage.getItem("chess.save") || "{}")).pgn || "" }));
  const g = at.fen ? new box.Chess(at.fen) : new box.Chess();
  if (!at.fen) g.load_pgn(at.pgn, { sloppy: true });
  const all = g.moves({ verbose: true });
  if (!all.length) return;
  const m = pick(all);
  trail.push(m.san);
  for (const s of [m.from, m.to]) {
    const p = await page.evaluate((s) => {
      const r = document.getElementById("board").getBoundingClientRect(), flip = window.__chess.flipped();
      const f = s.charCodeAt(0) - 97, k = 8 - Number(s[1]);
      return { x: r.left + ((flip ? 7 - f : f) + 0.5) * r.width / 8, y: r.top + ((flip ? 7 - k : k) + 0.5) * r.height / 8 };
    }, s);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(90);
  }
}
/** Any control on the screen that a finger could land on. */
async function press() {
  const b = await page.evaluate((x) => {
    const all = [...document.querySelectorAll('button, summary, [role="radio"], [role="tab"], [role="menuitem"]')].filter((n) => {
      if (n.disabled || !n.offsetParent) return false;
      const r = n.getBoundingClientRect();
      if (r.width < 4 || r.top < 0 || r.left < 0 || r.bottom > innerHeight) return false;
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!t && n.contains(t);
    });
    const n = all[Math.floor(x * all.length)];
    if (!n) return null;
    const r = n.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: n.id || n.dataset.view || n.dataset.seg || n.className, say: (n.innerText || n.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 16) };
  }, rnd());
  if (!b) return;
  trail.push(`${b.id}「${b.say}」`);
  seen.add(b.id);
  await page.mouse.click(b.x, b.y);
}
const look = () => page.evaluate(() => {
  const out = [];
  for (const n of document.querySelectorAll("button, h1, h2, h3, p, span, li")) {
    if (n.offsetParent && !n.childElementCount && /undefined|NaN|\[object|\{\d\}/.test(n.textContent)) out.push("文字 " + (n.id || n.className) + "：" + n.textContent.slice(0, 80));
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("页面横向溢出");
  return out;
});

const until = Date.now() + secs * 1000;
await fresh();
while (Date.now() < until) {
  if (++steps % 150 === 0) await fresh();
  const r = rnd();
  try {
    if (r < 0.3) await play();
    else if (r < 0.4) { const k = pick(KEYS); trail.push("按 " + k); await page.keyboard.press(k); } else await press();
    await page.waitForTimeout(40 + rnd() * (rnd() < 0.15 ? 2500 : 250));
    for (const x of await look()) note(x);
  } catch (e) {
    // a reload the walk itself asked for (清除存档) takes the page from under a step
    if (!/Execution context was destroyed|navigat/i.test(e.message)) note("走不下去 " + e.message.split("\n")[0]);
    await fresh();
  }
}
await browser.close();
server.close();
for (const [k, h] of found) console.error("FAIL", k, "\n     前几步：" + h);
console.log(`${found.size ? "" : "ok   "}种子 ${seed} · ${langId} · ${width}×${height}：${steps} 步，点过 ${seen.size} 种控件，${found.size} 处异常`);
process.exit(found.size || steps < 20 ? 1 : 0);
