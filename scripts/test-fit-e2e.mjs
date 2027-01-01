/**
 * Browser check for 不重叠、不出框 (42.0, docs/v42-0-plan.md §2): the main
 * screens, at five window sizes, in the three languages. On each of them
 *   - no words and no control run past the window, or past the edge of the box
 *     that clips them (a list that scrolls is read where it scrolls to);
 *   - no two pieces of text are printed over each other;
 *   - every key can be pressed: at its middle and near its four corners the
 *     topmost thing is the key itself — after scrolling to it, where it scrolls;
 * and over all of them the app's keys are drawn in a handful of ways, not one
 * way per page.
 *
 * 41.0 had each of these somewhere: the result's keys over the engine's, an
 * English result 188px outside a 1024 window, 載入 FEN's own button outside
 * its dialog. They were found by looking at screenshots; this looks at all.
 *
 *   node scripts/test-fit-e2e.mjs [zh-CN|en|ja]      one language only
 */
import fs from "fs";
import { execFileSync } from "child_process";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { launchBrowser, ENGINE } from "./e2e-browser.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "src", "web");
// the lesson after a game is the real engine's: generated when it is missing or a stub, as in test-engine-e2e
{
  const src = path.join(ROOT, "js", "engine-src.js");
  if (!fs.existsSync(src) || fs.statSync(src).size <= 2000000) execFileSync(process.execPath, [path.join(HERE, "gen-engine-src.mjs")], { stdio: "inherit" });
}
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  try {
    const d = fs.readFileSync(path.join(ROOT, p));
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));

let failed = 0;
const assert = (cond, msg) => {
  if (cond) console.log("ok:", msg);
  else { failed++; console.error("FAIL:", msg); }
};

const SIZES = [[1440, 900], [1100, 700], [1024, 700], [760, 600], [600, 900]];
const LANGS = process.argv[2] ? [process.argv[2]] : ["zh-CN", "en", "ja"];
/** How many ways a key may be drawn, over every screen. */
const LOOKS_MAX = 8;
/** 字号: 标准 and 大, the same walk twice; FIT_TEXT=m|s|l walks one of them. */
const TEXTS = process.env.FIT_TEXT ? [process.env.FIT_TEXT] : ["m", "l"];
let TEXT = TEXTS[0];

const DAY = 864e5, NOW = Date.now(), WAVE = [0, 14, 6, 22, 31, 18, 40, 52, 44, 61, 70, 58, 77, 90];
const PGN = '[Event "?"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4 8. O-O Bxc3 1/2-1/2';
const theme = (r, solve, miss) => ({ solve, miss, rating: { r, rd: 80, vol: 0.06 } });
/** A profile with a month in it: games, puzzles, both ratings. */
const LIVED = {
  "chess.stats": { v: 2, rating: { r: 1180, rd: 70, vol: 0.06 }, games: WAVE.map((d, i) => ({ id: "s" + i, t: NOW - (WAVE.length - i) * DAY * 1.7,
    diff: ["casual", "beginner", "easy"][i % 3], color: i % 2 ? "b" : "w", result: ["win", "loss", "win", "draw"][i % 4], moves: 16, pgn: PGN, ending: "", acc: 78, acpl: 40, ra: 1090 + d })) },
  "chess.puzzles": { v: 1, solved: {}, tally: { tac: { miss: 12, solve: 49 } }, rhist: WAVE.map((d, i) => ({ t: NOW - (WAVE.length - i) * DAY * 2.3, r: 1360 + d * 1.6 })),
    rating: { r: 1504, rd: 70, vol: 0.06 }, themes: { fork: theme(1700, 6, 1), pin: theme(1350, 2, 4), skewer: theme(1550, 4, 2), backRank: theme(1420, 3, 3) } },
};
/** Two games of yours, a move from being given up: one with a rook left hanging, one with nothing wrong in it. */
const ERR = { v: 1, pgn: "1. e4 e5 2. Qh5 g6 3. Qxe5+ Be7 4. Nf3 Nc6 *\n", savedAt: NOW };
const CLEAN = { v: 1, pgn: "1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 *\n", savedAt: NOW };

/** Runs in the page: every fault on the screen, and how each key on it is drawn. */
function scan() {
  const faults = new Set(), looks = {};
  const W = innerWidth, H = innerHeight;
  const css = (e) => getComputedStyle(e);
  const up = function* (e) { for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) yield a; };
  const name = (e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + String(e.className.baseVal === undefined ? e.className : e.className.baseVal).split(" ")[0])
    + "「" + (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 28) + "」";
  const shown = (e) => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const s = css(e);
    if (s.clip !== "auto" || s.clipPath.includes("inset(50")) return false;
    if (e.hasAttribute("inert") || e.getAttribute("aria-hidden") === "true") return false;
    for (const a of up(e)) if (a.hasAttribute("inert") || a.getAttribute("aria-hidden") === "true" || Number(css(a).opacity) < 0.05) return false;
    return true;
  };
  const wordsOf = (e) => {
    const out = [];
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      out.push(...r.getClientRects());
    }
    return out.filter((r) => r.width > 2 && r.height > 2);
  };
  /** What a rectangle has left once everything that clips it has. */
  const clip = (e, r) => {
    let l = r.left, t = r.top, x = r.right, b = r.bottom, cut = null;
    if (css(e).overflowX !== "visible") { const q = e.getBoundingClientRect(); l = Math.max(l, q.left); x = Math.min(x, q.right); } // its own 「…」
    let free = css(e).position === "absolute"; // placed by an ancestor further out: what is between does not clip it
    for (const a of up(e)) {
      const s = css(a), q = a.getBoundingClientRect();
      if (free && s.position === "static" && s.containerType === "normal" && s.transform === "none") continue;
      free = s.position === "absolute";
      if (s.overflowX !== "visible") {
        if ((x > q.right + 2 && l < q.right - 1) || (l < q.left - 2 && x > q.left + 1)) {
          // an ellipsis is a cut that says so; a row that scrolls sideways is reached
          if (s.textOverflow !== "ellipsis" && !(/auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 2)) cut = Math.round(Math.max(x - q.right, q.left - l)) + "px 被 " + name(a).split("「")[0] + " 切掉";
        }
        l = Math.max(l, q.left); x = Math.min(x, q.right);
      }
      if (s.overflowY !== "visible") { t = Math.max(t, q.top); b = Math.min(b, q.bottom); }
      if (s.position === "fixed") break;
    }
    return { l, t, x, b, cut, some: x - l > 2 && b - t > 2 && b > 0 && t < H };
  };
  const inside = (a, b) => a && b && (a === b || a.contains(b) || b.contains(a));
  const topAt = (x, y) => document.elementFromPoint(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)));

  // what is under an open dialog, menu or drawer is not on the screen
  const covers = [...document.querySelectorAll(".modal-bg.show, #more-row:not([hidden]), details.an-more[open] > .an-more-menu")].filter((e) => e.getClientRects().length);
  const over = covers[covers.length - 1] || (document.body.classList.contains("drawer-open") ? document.querySelector(".side") : null);
  const all = [...(over || document.body).querySelectorAll("*")].filter((e) => !/^(script|style|option|svg|path|canvas)$/i.test(e.tagName) && shown(e));
  // the panel drawn over the board in a narrow window: the board's side is under it
  const drawer = W <= 820 && W > H ? document.querySelector("#app.panel-open .side") : null;
  const under = (e) => drawer && !drawer.contains(e) && !e.closest("#rail, .modal-bg, .toast");

  const texts = [];
  for (const e of all) {
    if (under(e) || e.closest(".toast")) continue; // a message is placed when it is said, not when the window is resized under it
    for (const r of wordsOf(e)) {
      const c = clip(e, r);
      if (!c.some) continue;
      const own = css(e);
      if (c.cut && own.textOverflow !== "ellipsis") faults.add("出框 " + name(e) + " " + c.cut);
      if (c.x > W + 2 && r.left < W) faults.add("出窗 " + name(e) + " " + Math.round(r.right - W) + "px");
      texts.push({ e, c });
    }
  }
  for (let i = 0; i < texts.length; i++) for (let k = i + 1; k < texts.length; k++) {
    const a = texts[i], b = texts[k];
    if (inside(a.e, b.e) && a.e !== b.e) continue;
    const l = Math.max(a.c.l, b.c.l), x = Math.min(a.c.x, b.c.x), t = Math.max(a.c.t, b.c.t), y = Math.min(a.c.b, b.c.b);
    if (x - l < 3 || y - t < 5 || a.e === b.e) continue;
    const top = topAt((l + x) / 2, (t + y) / 2);
    if (!top || (!inside(top, a.e) && !inside(top, b.e))) continue; // both are under something
    // one of them on a ground of its own hides the other: a row held at the foot, a toast
    const ground = (e, other) => { for (let n = e; n && !n.contains(other); n = n.parentElement) { const s = css(n); if (!/rgba?\(.*,\s*0\)$|transparent/.test(s.backgroundColor) || s.maskImage !== "none") return true; } return false; };
    if (ground(a.e, b.e) || ground(b.e, a.e)) continue;
    faults.add("压字 " + name(a.e) + " × " + name(b.e));
  }

  for (const e of all) {
    if (e.tagName !== "BUTTON" && e.tagName !== "SUMMARY") continue;
    if (under(e) || e.closest(".toast")) continue;
    const s = css(e), solid = !/rgba?\(.*,\s*0\)$|transparent/.test(s.backgroundColor), line = parseFloat(s.borderTopWidth) > 0 && !/rgba?\(.*,\s*0\)$|transparent/.test(s.borderTopColor);
    // a key: it has a ground or an outline of its own, all round (a row of a list, a word, an icon do not)
    if (e.tagName === "BUTTON" && (solid || line) && parseFloat(s.borderTopLeftRadius) > 0 && !e.disabled && (e.innerText || "").trim()) {
      const px = parseFloat(s.borderTopLeftRadius), h = Math.round(e.getBoundingClientRect().height);
      const key = [solid && e.matches(".primary") ? "实底" : line ? "描边" : "浅底", px * 2 >= h ? "胶囊" : px + "px 圆角", s.fontSize, s.fontWeight].join(" ");
      (looks[key] = looks[key] || []).push(name(e));
    }
    const at = () => {
      const r = e.getBoundingClientRect(), c = clip(e, r);
      if (!c.some) return "看不到";
      const w = c.x - c.l, h = c.b - c.t;
      if (w < r.width * 0.75 || h < r.height * 0.75) return "只露出一截";
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.2, 0.7], [0.8, 0.7]]) {
        const top = topAt(c.l + w * fx, c.t + h * fy);
        if (top && top.closest(".mlmenu") && e.closest(".mlrow")) continue; // a move's own ⋯, inside its chip
        if (top && !inside(top, e)) return "被 " + name(top) + " 盖住";
      }
      return "";
    };
    let bad = at();
    if (bad) {
      const scrolled = [...up(e)].filter((a) => a.scrollHeight > a.clientHeight).map((a) => [a, a.scrollTop]);
      const auto = scrolled.map(([a]) => { const v = a.style.scrollBehavior; a.style.scrollBehavior = "auto"; return v; });
      e.scrollIntoView({ block: "center" });
      bad = at();
      scrolled.forEach(([a, y], i) => { a.scrollTop = y; a.style.scrollBehavior = auto[i]; });
    }
    if (bad) faults.add("按不到 " + name(e) + " " + bad);
  }
  return { faults: [...faults], looks };
}

const browser = await launchBrowser();
console.log("引擎:", ENGINE);
const LOOKS = new Map();

/**
 * The page has followed the window: it is that wide, the board's area is
 * measured (play-layout.js writes --pv-w a frame later), and nothing has moved
 * for four frames. On a busy WebKit runner 220 ms was sometimes before that,
 * and the whole panel was read where the last window had it. Not a judgement:
 * a page that never settles is scanned as it stands after five seconds.
 */
const still = (page, w) => page.evaluate(async (w) => {
  const app = document.getElementById("app"), view = document.querySelector(".stage");
  const at = () => ["board", "side", "rail", "sec-moves"].map((id) => { const e = document.getElementById(id), r = e && e.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].map(Math.round).join() : ""; }).join("|");
  let last = "", same = 0;
  for (const end = performance.now() + 5000; same < 4 && performance.now() < end;) {
    await new Promise((r) => requestAnimationFrame(r));
    const ok = innerWidth === w && (!view.clientWidth || parseInt(app.style.getPropertyValue("--pv-w"), 10) === view.clientWidth), now = at();
    same = ok && now === last ? same + 1 : 0; last = now;
  }
}, w);

async function open(lang, seed, settings, { engine = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang, reducedMotion: "reduce" });
  await ctx.addInitScript(({ lang, seed, settings, text }) => {
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "ai", langId: lang, soundOn: false, humanColor: "w", diff: "beginner", autoReview: true, appearance: "dark", ...(text ? { textSize: text } : {}), ...settings }));
    localStorage.setItem("chess.panelOpen", "1");
    for (const k of Object.keys(seed)) localStorage.setItem(k, JSON.stringify(seed[k]));
  }, { lang, seed, settings, text: TEXT });
  if (!engine) await ctx.route(/engine-src\.js/, (r) => r.fulfill({ status: 404, body: "" }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => assert(false, `[${lang}] 页面报错：${e.message}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.__chess);
  await page.waitForTimeout(900);
  await page.click("#pick-cancel", { timeout: 300 }).catch(() => {});
  /** One screen at every size: one line of the report. */
  const at = async (what, sizes = SIZES) => {
    const bad = [];
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(220);
      await still(page, w);
      const r = await page.evaluate(scan);
      for (const f of r.faults) bad.push(`${w}×${h} ${f}`);
      for (const k of Object.keys(r.looks)) LOOKS.set(k, [...new Set([...(LOOKS.get(k) || []), ...r.looks[k].map((n) => n.split("「")[0])])]);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(120);
    assert(!bad.length, `[${lang}] ${what}：不重叠、不出框、都按得到` + (bad.length ? "\n      " + bad.slice(0, 12).join("\n      ") : ""));
  };
  const press = (sel) => page.evaluate((s) => {
    const b = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length) || document.querySelector(s);
    for (let d = b.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    b.click();
  }, sel);
  return { ctx, page, at, press };
}

/** The pages: 今天, 我的, 训练's five, the lists, 设置, the dialogs. */
async function pages(lang) {
  const { ctx, page, at, press } = await open(lang, LIVED, { view: "home" });
  const go = (v) => page.click(`#rail [data-view="${v}"]`), esc = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(150); };
  await at("今天");
  await press("#today-more > summary"); await at("今天 · ⋯"); await esc();
  await go("me"); await page.waitForTimeout(500); await at("我的");
  await press("#lib-open"); await page.waitForTimeout(300); await at("棋谱库");
  await page.evaluate(() => { document.getElementById("lib-filters").open = true; }); await at("棋谱库 · 筛选"); await esc();
  await go("settings"); await page.waitForTimeout(200);
  for (const cat of await page.$$eval(".set-cats [data-cat]", (bs) => bs.map((b) => b.dataset.cat))) { await press(`.set-cats [data-cat="${cat}"]`); await at("设置 · " + cat); }
  await go("train"); await page.waitForTimeout(300);
  for (const seg of ["course", "puzzle", "opening", "endgame", "classic"]) { await press(`[data-seg="${seg}"]`); await page.waitForTimeout(700); await at("训练 · " + seg); }
  await press('[data-cmode="guess"]'); await page.waitForTimeout(500); await at("训练 · 猜着");
  await press('[data-seg="puzzle"]'); await page.waitForTimeout(400);
  await press("#pz-themes-open"); await page.waitForTimeout(400); await at("谜题主题"); await esc();
  await go("play"); await page.waitForTimeout(200); await at("下棋 · 还没开始");
  await page.keyboard.press("n"); await page.waitForTimeout(300); await at("新对局"); await esc();
  await page.keyboard.press("?"); await page.waitForTimeout(200); await at("快捷键"); await esc();
  await page.keyboard.press("Control+k"); await page.waitForTimeout(200); await at("命令"); await esc();
  await press("#explorer-open"); await page.waitForTimeout(600); await at("开局浏览器"); await esc();
  await press("#fen-load-open"); await page.waitForTimeout(200); await at("载入 FEN"); await esc();
  await press("#about-open"); await page.waitForTimeout(200); await at("关于"); await esc();
  await press("#editor-open"); await page.waitForTimeout(400); await at("编辑局面");
  await ctx.close();
}

/** A game of yours, to its end: what follows it, a step at a time. */
async function endings(lang) {
  const { ctx, page, at, press } = await open(lang, { "chess.save": ERR }, { view: "play", appearance: "light" });
  const step = (s) => page.waitForFunction((s) => document.getElementById("sec-moves").dataset.lesson === s, s, { timeout: 30000 });
  await at("对局中");
  await press("#btn-resign"); await page.waitForTimeout(200); await at("认输 · 确认");
  await page.click("#confirm-ok"); await page.waitForTimeout(300); await at("刚结束");
  await page.waitForFunction(() => document.getElementById("sec-moves").dataset.lesson, null, { timeout: 40000 }); await page.waitForTimeout(300);
  await at("短课 · 问");
  await press("#ls-go"); await page.waitForTimeout(300); await at("短课 · 自己找");
  await press("#ls-show"); await step("told"); await page.waitForTimeout(600); await at("短课 · 答案");
  await press("#ls-skip"); await step("end"); await page.waitForTimeout(300); await at("短课 · 学到什么");
  await press("#ls-report"); await step("report"); await page.waitForTimeout(500); await at("报告");
  await press("#an-more"); await page.waitForTimeout(200); await at("报告 · ⋯"); await page.keyboard.press("Escape");
  await page.evaluate(() => { document.getElementById("rv-full").open = true; }); await page.waitForTimeout(300); await at("报告 · 全部数据");
  await page.keyboard.press("p"); await page.waitForTimeout(400); await at("收起侧栏", SIZES.filter(([w, h]) => w > 820 && w > h));
  await ctx.close();
  const c = await open(lang, { "chess.save": CLEAN }, { view: "play" });
  await c.press("#btn-resign"); await c.page.click("#confirm-ok");
  await c.page.waitForFunction(() => document.getElementById("sec-moves").dataset.lesson === "clean", null, { timeout: 40000 }); await c.page.waitForTimeout(300);
  await c.at("没有大失误");
  await c.ctx.close();
}

/** The engine did not start: the notice that says so covers nothing that can be pressed. */
async function noEngine(lang) {
  const { ctx, page, at, press } = await open(lang, {}, { view: "train" }, { engine: false });
  await press("[data-seg=\"puzzle\"]");
  await page.waitForFunction(() => { const n = document.getElementById("engine-fault"); return n && !n.hidden; }, null, { timeout: 30000 });
  await at("引擎没能启动 · 训练", [...SIZES, [820, 600], [700, 600]]);
  await ctx.close();
}

/**
 * 42.1: where a scrollbar takes room — Windows, whose pictures showed it on the
 * column's words. Playwright hides them, so this one browser is told not to.
 * The column is as wide with the bar as without, and the bar is beside the words.
 */
async function bars() {
  if (ENGINE !== "chromium") return console.log("skip: 滚动条占宽度的窗口只在 Chromium 里量");
  const b = await launchBrowser({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  await Promise.all(LANGS.map(async (lang) => {
    const ctx = await b.newContext({ viewport: { width: 1009, height: 661 }, locale: "zh-CN" });
    await ctx.addInitScript((lang) => { localStorage.setItem("chess.settings", JSON.stringify({ langId: lang, view: "train", mode: "ai", soundOn: false })); localStorage.setItem("chess.panelOpen", "1"); }, lang);
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForTimeout(900);
    await page.click("#pick-cancel", { timeout: 800 }).catch(() => {});
    for (const seg of ["opening", "course"]) {
      await page.evaluate((s) => document.querySelector(`[data-seg="${s}"]`).click(), seg); await page.waitForTimeout(600);
      const m = await page.evaluate(() => {
        const p = [...document.querySelectorAll(".side-pane")].find((n) => n.checkVisibility()), r = p.getBoundingClientRect(), bar = p.offsetWidth - p.clientWidth;
        const words = [...p.querySelectorAll("*")].filter((n) => n.checkVisibility() && [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())).map((n) => n.getBoundingClientRect().right);
        return { bar, scrolls: p.scrollHeight > p.clientHeight, gap: r.right - bar - Math.max(...words), over: r.right - innerWidth, side: document.getElementById("side").getBoundingClientRect().right - Math.max(...words) };
      });
      assert(m.bar > 0 && m.scrolls && m.gap >= 3 && m.over <= 0 && m.side >= -0.5, `42.1 ${lang} 训练 · ${seg}：滚动条在侧栏外沿，不压字（${JSON.stringify(m)}）`);
    }
    // a game of neither side's: the opening's name whole, no toast over the curve
    await page.evaluate(() => document.querySelector('#rail .rail-btn[data-view="home"]').click()); await page.waitForTimeout(300);
    await page.evaluate(() => document.getElementById("today-analyse").click()); await page.waitForTimeout(500);
    await page.evaluate(() => { document.getElementById("an-text").value = '[White "a"]\n[Black "b"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'; document.getElementById("an-go").click(); });
    await page.waitForFunction(() => { const n = document.getElementById("ls-none"); return n && n.checkVisibility() && !n.disabled; }, null, { timeout: 40000 });
    await page.evaluate(() => document.getElementById("ls-none").click()); await page.waitForTimeout(900);
    const o = await page.evaluate(() => { const n = document.querySelector("#opening-line .ol-name"), t = document.getElementById("toast"); return { name: n.textContent, cut: n.scrollWidth - n.clientWidth, shown: n.checkVisibility(), moments: document.getElementById("rv-km").checkVisibility(), toast: t.classList.contains("show") ? t.textContent : "" }; });
    // the same game again (the Mac's picture of it had the import's own word over the curve)
    await page.evaluate(() => document.querySelector('#rail .rail-btn[data-view="home"]').click()); await page.waitForTimeout(300);
    await page.evaluate(() => document.getElementById("today-analyse").click()); await page.waitForTimeout(500);
    await page.evaluate(() => { document.getElementById("an-text").value = '[White "a"]\n[Black "b"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'; window.__said = []; new MutationObserver(() => window.__said.push(document.getElementById("board-live").textContent)).observe(document.getElementById("board-live"), { childList: true, characterData: true, subtree: true }); document.getElementById("an-go").click(); });
    await page.waitForFunction(() => { const n = document.getElementById("ls-none"); if (n && n.checkVisibility() && !n.disabled) n.click(); return document.getElementById("rv-km").checkVisibility(); }, null, { timeout: 40000 });
    const again = await page.evaluate(() => { const t = document.getElementById("toast"); return { toast: t.classList.contains("show") ? t.textContent : "", said: window.__said }; });
    assert(!again.toast && again.said.some((s) => /2/.test(s)), `42.1 ${lang} 同一盘再贴一次：没有提示条，读屏照念（${JSON.stringify(again)}）`);
    assert(o.shown && o.cut <= 0 && o.moments && !o.toast, `42.1 ${lang} 复盘：开局名写全，提示条不压在曲线上（${JSON.stringify(o)}）`);
    await ctx.close();
  }));
  await b.close();
}
/** 42.1: a wide window's open column must not become a sheet over your own men when the window is made small */
async function shrink() {
  for (const [view, stays] of [["play", false], ["home", false], ["train", true]]) {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 720 }, locale: "zh-CN" });
    await ctx.addInitScript((view) => { if (!localStorage.getItem("chess.settings")) { localStorage.setItem("chess.settings", JSON.stringify({ langId: "zh-CN", view, mode: "ai", soundOn: false })); localStorage.setItem("chess.panelOpen", "1"); } }, view);
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForTimeout(900);
    await page.click("#pick-cancel", { timeout: 800 }).catch(() => {});
    const look = () => page.evaluate(() => { const q = document.getElementById("board").getBoundingClientRect(), s = document.getElementById("side"), at = document.elementFromPoint(q.left + q.width / 2, q.bottom - q.height / 16);
      return { open: document.getElementById("app").classList.contains("panel-open"), clear: !!at && !s.contains(at), inert: s.hasAttribute("inert"), saved: localStorage.getItem("chess.panelOpen") }; });
    await page.evaluate((v) => document.querySelector(`#rail .rail-btn[data-view="${v}"]`).click(), view); await page.waitForTimeout(500); // a launch opens on 今天
    await page.setViewportSize({ width: 520, height: 530 }); await page.waitForTimeout(700);
    if (view === "home") { await page.evaluate(() => document.querySelector('#rail .rail-btn[data-view="play"]').click()); await page.waitForTimeout(500); }
    const small = await look();
    if (view === "home") { await page.evaluate(() => document.querySelector('#rail .rail-btn[data-view="home"]').click()); await page.waitForTimeout(300); }
    await page.setViewportSize({ width: 1024, height: 720 }); await page.waitForTimeout(700);
    const wide = await look();
    assert(small.open === stays && (stays || small.clear) && small.saved === "1" && wide.open && wide.saved === "1" && wide.inert === (view === "home"),
      `42.1 窗口缩小（${view}）：${stays ? "课文留着" : "抽屉收起，自己的子露着"}；放大又回来，选择没被改写（${JSON.stringify({ small, wide })}）`);
    await ctx.close();
  }
}
await shrink().catch((e) => assert(false, "走不下去：" + (e.stack || e)));
await bars().catch((e) => assert(false, "走不下去：" + (e.stack || e)));

for (TEXT of TEXTS) {
  LOOKS.clear();
  console.log("字号 " + TEXT);
  await Promise.all(LANGS.flatMap((l) => [pages(l), endings(l), noEngine(l)]).map((p) => p.catch((e) => assert(false, "走不下去：" + (e.stack || e)))));
  for (const [k, ids] of LOOKS) console.log("  键：" + k + "  ← " + ids.slice(0, 8).join(" ") + (ids.length > 8 ? " …" : ""));
  assert(LOOKS.size <= LOOKS_MAX, `全站的键一共 ${LOOKS.size} 种画法（≤${LOOKS_MAX}）`);
}

await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
