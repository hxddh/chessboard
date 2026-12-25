/**
 * 37.0 的几条闭环，在浏览器里走一遍。
 *
 * 算术由 scripts/test-loops.mjs 在 Node 里核对；这里证明它们接到了应用上：
 * 库里你的棋被认出来、丢掉的残局能从那里重下、复盘 / 开局浏览器 / 谜题三处
 * 都能「选对手接着下」、再来一盘自动换边并记着连战比分、「我的」上的三个指标和
 * 四张终局棋盘、终局那句话说的是盘上的事、提示不盖棋手的名字、今天页的棋盘
 * 连续走到下棋页（减少动态效果时不动）。
 *
 * 引擎是桩。需要 playwright-core 与浏览器（scripts/e2e-browser.mjs）：
 *   node scripts/test-loops-e2e.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { launchBrowser, ENGINE } from "./e2e-browser.mjs";
import { compileModuleSync } from "./bundle.mjs";
import vm from "vm";
import { seedLibrary } from "./lib/library-view.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "src", "web");
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  if (p === "/js/engine-src.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end("// stub"); return; }
  try {
    const d = fs.readFileSync(path.join(ROOT, p));
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const PORT = server.address().port;
let failed = 0;
const assert = (cond, msg, extra) => {
  if (cond) console.log("ok  ", msg);
  else { failed++; console.error("FAIL", msg, extra != null ? " " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : ""); }
};
const browser = await launchBrowser();
console.log("引擎:", ENGINE);

const DAY = 864e5, NOW = Date.now();
/** Black's rook ending against yours: won for you until 3. Rh4. */
const ENDING = { id: "lib:end", t: NOW - DAY, white: "me", black: "rival", date: "2026.12.20", event: "", result: "0-1", plies: 6,
  sans: "Rh8+ Kd7 Rh7+ Ke6 Rh4 Rxh4", fen: "4k3/8/8/8/r7/4K3/4P3/7R w - - 0 1", side: "w", outcome: "loss", motifs: {},
  an: { acc: { w: 60, b: 95 }, acpl: { w: 200, b: 5 }, tags: [null, null, null, null, "??", null], scalars: [600, 600, 600, 600, 600, -600, -650],
    losses: [0, 0, 0, 0, 900, 0], bests: ["h1h8", null, "h8h7", null, "h7a7", null, null], budget: 200 } };
const MATED = '[Event "x"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const STATS = { v: 2, rating: { r: 1180, rd: 70, vol: 0.06 }, games: Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, t: NOW - (12 - i) * DAY,
  diff: ["easy", "steady", "solid", "improver"][i % 4], style: ["off", "off", "principled", "attacker"][i % 4], color: i % 2 ? "b" : "w", result: ["win", "loss", "win", "draw"][i % 4],
  moves: 7, pgn: MATED, ending: "", acc: 71 + i, acpl: 40, ra: 1100 + i, hi: i % 2 ? 600 : 300, lo: i % 3 ? -400 : -50, ck: [6, i % 3 ? 1 : 0, 20, 1] })) };

async function open(set, { keys = {}, lib = null, vp = { width: 1440, height: 900 }, reduce = false } = {}) {
  const ctx = await browser.newContext({ viewport: vp, locale: (set && set.langId) || "zh-CN", reducedMotion: reduce ? "reduce" : "no-preference" });
  await ctx.addInitScript(([s, k]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify(s));
    localStorage.setItem("chess.panelOpen", "1");
    for (const [n, v] of Object.entries(k)) localStorage.setItem(n, JSON.stringify(v));
  }, [Object.assign({ mode: "ai", difficulty: "solid", personaId: "principled", humanColor: "w", langId: "zh-CN", soundOn: false, view: "play", autoReview: false }, set), keys]);
  if (lib) await ctx.addInitScript(seedLibrary, { games: lib, names: ["me"], once: true });
  const page = await ctx.newPage(), errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => !!window.__chess, null, { timeout: 10000 });
  await page.waitForTimeout(900);
  return { ctx, page, errs };
}
/** The engine answers `replies` in turn. */
const script = (page, replies) => page.evaluate((rs) => {
  let k = 0;
  window.__chess.engine.isReady = () => true;
  window.__chess.engine.analyze = async (fen) => ({ cp: 0, mate: null, turn: fen.split(" ")[1], best: null, pv: [] });
  window.__chess.engine.bestMove = async () => { const m = rs[k++]; return m ? { from: m.slice(0, 2), to: m.slice(2, 4) } : null; };
}, replies);
async function sq(page, s) {
  const p = await page.evaluate((n) => {
    const r = document.getElementById("board").getBoundingClientRect(), flip = window.__chess.flipped();
    let f = n.charCodeAt(0) - 97, k = 8 - Number(n[1]);
    if (flip) { f = 7 - f; k = 7 - k; }
    return { x: r.left + (f + 0.5) * r.width / 8, y: r.top + (k + 0.5) * r.height / 8 };
  }, s);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(100);
}
const move = async (page, m) => { await sq(page, m.slice(0, 2)); await sq(page, m.slice(2, 4)); };
const text = (page, id) => page.evaluate((i) => { const n = document.getElementById(i); return n && n.offsetParent ? n.textContent.trim() : ""; }, id);
const until = async (fn, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("chess.save") || "{}"));
/** The game on the board, from the save it writes on every move. */
const nctx = { console };
nctx.globalThis = nctx; nctx.window = nctx;
vm.createContext(nctx);
vm.runInContext(compileModuleSync(path.join(ROOT, "js", "chess.js")), nctx);
async function game(page) { await page.waitForTimeout(500); const g = new nctx.Chess(); g.load_pgn((await saved(page)).pgn || "", { sloppy: true }); return g; }
const fen = async (page) => (await game(page)).fen();
/** What the dialog says it will start from. */
const dialog = (page) => page.evaluate(() => { const b = document.getElementById("ng-from");
  return b.offsetParent ? { h: document.getElementById("ng-from-h").textContent, sub: document.getElementById("ng-from-sub").textContent,
    side: (document.querySelector('#ng-color [aria-checked="true"], #ng-color .active') || {}).textContent || "", board: !document.getElementById("ng-board").hidden } : null; });

const only = process.argv.slice(2).find((a) => !a.startsWith("-"));
async function scenario(name, fn) {
  if (only && !name.includes(only)) return;
  console.log("\n== " + name);
  try { await fn(); } catch (e) { assert(false, name + "：走完", e.message.split("\n").slice(0, 3).join(" | ")); }
}

await scenario("重犯：重看一盘旧棋不算今天又犯", async () => {
  const BOOK = { id: "bk", diff: "easy", style: "off", color: "b", result: "loss", moves: 4, pgn: MATED, ending: "" };
  // 3... Nf6 allows mate; everything before it is level
  const review = async (t, keys = {}) => {
    const { ctx, page, errs } = await open({ view: "me", humanColor: "b" }, { keys: Object.assign({ "chess.stats": { v: 2, rating: STATS.rating, games: [Object.assign({}, BOOK, { t })] } }, keys) });
    await page.evaluate(() => {
      window.__chess.engine.isReady = () => true;
      window.__chess.engine.init = async () => true;
      window.__chess.engine.bestMove = async () => null;
      window.__chess.engine.analyze = async (fen) => {
        const lost = fen.includes("/2n2n2/"), turn = fen.split(" ")[1];
        return { cp: lost ? (turn === "w" ? 1500 : -1500) : 0, mate: null, turn, best: fen.includes("Q") && turn === "b" && !lost ? "g7g6" : null, pv: [] };
      };
    });
    await page.click("#lib-open");
    await page.click("#lib-list button.pick-item[data-loc]");
    await page.waitForTimeout(500);
    if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
    await page.waitForTimeout(400);
    await page.evaluate(() => document.getElementById("an-run").click());
    const got = () => page.evaluate(() => ({ acc: (JSON.parse(localStorage.getItem("chess.stats")).games[0] || {}).acc,
      mines: (JSON.parse(localStorage.getItem("chess.mines") || "null") || { list: [] }), ps: JSON.parse(localStorage.getItem("chess.puzzles") || "null") }));
    await until(async () => (await got()).acc != null, 15000);
    await page.waitForTimeout(700);
    const r = await got();
    assert(!errs.length, "页面没有报错", errs.join(" / "));
    await ctx.close();
    return r;
  };
  const first = await review(NOW - 60000), m = first.mines.list.find((x) => x.played === "Nf6");
  assert(!!m, "3... Nf6 收进错题", JSON.stringify(first.mines.list.map((x) => x.played)));
  if (!m) return;
  // the same drill, made in another game and learned ten days ago
  const learned = { "chess.mines": Object.assign({}, first.mines, { list: [Object.assign({}, m, { t: NOW - 40 * DAY, from: { kind: "game", id: "other" } })] }),
    "chess.puzzles": Object.assign({}, first.ps, { missed: { [m.id]: { s: 3, n: 3, due: NOW + 4 * DAY, ivl: 14 } } }) };
  const old = await review(NOW - 60 * DAY, learned), now = await review(NOW - 60000, learned);
  assert(old.mines.list[0].seen && old.ps.missed[m.id].s === 3, "两个月前的棋重新分析：学会的错还是学会的", JSON.stringify(old.ps.missed));
  assert(now.ps.missed[m.id].s === 0 && now.ps.missed[m.id].due <= Date.now(), "刚下的棋里又犯：今天就再问", JSON.stringify(now.ps.missed));
});

await scenario("库里的棋：认得你，残局能重下", async () => {
  const { ctx, page, errs } = await open({ view: "me" }, { lib: [ENDING], keys: { "chess.stats": STATS } });
  await page.waitForTimeout(600);
  await page.click("#lib-open");
  await page.click('#lib-list button.pick-item[data-lib]');
  await until(() => page.$("#ls-show"));
  assert(!!(await page.$("#ls-show")), "库里的一局打开就有这盘的课：认得哪一边是你");
  await page.click("#ls-show");
  await until(() => page.$("#ls-go"));
  await page.click("#ls-go");
  await until(() => page.$("#ls-redo"));
  assert(/第 3 回合/.test(await page.textContent("#ls")), "课的最后说出丢掉的残局在第几回合", await page.textContent("#ls"));
  await page.click("#ls-redo");
  await page.waitForSelector("#ng-start", { state: "visible" });
  const d = await dialog(page);
  assert(d && d.board && /第 3 回合/.test(d.h) && /不计等级分/.test(d.sub), "「从那里重下」打开新局对话框，带着那个局面", d);
  await page.click("#ng-start");
  await page.waitForTimeout(700);
  assert((await fen(page)).startsWith("8/7R/4k3/8/r7/4K3/4P3/8 w"), "开出来就是走错之前的局面", await fen(page));
  assert(/第 3 回合/.test(await text(page, "op-hello")), "开局前那句话说的是从哪里接着下，不是开局风格", await text(page, "op-hello"));
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

await scenario("复盘里选对手接着下，再来一盘换边，记连战", async () => {
  const { ctx, page, errs } = await open({ mode: "pvp" }, { keys: { "chess.stats": STATS } });
  for (const m of ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"]) await move(page, m);
  await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
  await until(() => page.isVisible("#play-from"));
  assert(await page.isVisible("#play-from"), "看着过去的一步时，有「选对手接着下」");
  await page.click("#play-from");
  await page.waitForSelector("#ng-start", { state: "visible" });
  const d = await dialog(page);
  assert(d && d.board && /第 3 回合/.test(d.h), "对话框写着从第 3 回合接着下", d);
  await page.click('#ng-mode button[data-m="ai"]').catch(() => {});
  await page.click("#ng-start");
  await page.waitForTimeout(600);
  const at = await fen(page);
  assert(/^r1bqkbnr\/pppp1ppp\/2n5\/4p3\/4P3\/5N2\/PPPP1PPP\/RNBQKB1R w/.test(at), "开出来的就是那个局面", at);
  await script(page, ["g8f6", "f8c5"]);
  await move(page, "f1c4");
  await until(async () => (await fen(page)).includes(" w "));
  await page.evaluate(() => document.getElementById("btn-resign").click());
  await page.waitForTimeout(300);
  await page.click("#confirm-ok");
  await until(() => page.isVisible("#go-card"));
  const over = await until(async () => { const s = await saved(page); return s.match ? s : null; });
  assert(over && over.match.n === 1 && over.match.them === 1 && over.match.you === 0, "连战记了一盘，0 ： 1", over && over.match);
  const say = await text(page, "go-say");
  assert(/认输的时候/.test(say) && !/本局开局/.test(say), "终局那句话说的是盘上的事", say);
  await page.evaluate(() => (document.getElementById("go-again").offsetParent ? document.getElementById("go-again") : document.getElementById("ls-again")).click());
  await page.waitForTimeout(700);
  const dlg = await page.isVisible("#ng-start");
  if (dlg) await page.click("#ng-start");
  await page.waitForTimeout(700);
  const s2 = await page.evaluate(() => ({ flip: window.__chess.flipped(), again: document.querySelectorAll("#go-again").length }));
  assert(s2.flip, "再来一盘：从同一个局面，换你执黑", s2);
  assert(errs.length === 0, "没有报错", errs);
  await ctx.close();
});

await scenario("开局浏览器里接着下", async () => {
  const { ctx, page, errs } = await open({ mode: "pvp" });
  for (const m of ["e2e4", "c7c5"]) await move(page, m);
  await page.evaluate(() => document.getElementById("explorer-open").click());
  await until(() => page.isVisible("#xp-play"));
  assert(await page.isVisible("#xp-play"), "开局浏览器里有「选对手接着下」");
  await page.click("#xp-play");
  await page.waitForSelector("#ng-start", { state: "visible" });
  const d = await dialog(page);
  assert(d && /第 2 回合/.test(d.h) && /不计等级分/.test(d.sub), "从第 2 回合接着下；任取的局面不计等级分，对话框里就写着", d);
  await page.click("#ng-from-x");
  assert(!(await dialog(page)), "「从头开始」丢开那个局面");
  await page.click("#ng-cancel");
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

await scenario("将杀那一步写进终局的话", async () => {
  const { ctx, page, errs } = await open({}, { keys: { "chess.stats": STATS, "chess.save": { v: 1, savedAt: NOW, pgn: '[Event "x"]\n[Result "*"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *' } } });
  await script(page, []);
  await move(page, "h5f7");
  await until(() => page.isVisible("#go-card"));
  await until(async () => (await text(page, "go-say")) !== "");
  assert((await text(page, "go-say")) === "雷米：你的后在 f7 吃掉了我的兵，这也是将杀。", "终局：雷米说出那一步", await text(page, "go-say"));
  assert(await page.evaluate(() => [...document.querySelectorAll("#go-again, #ls-again")].filter((b) => b.offsetParent).length) === 1, "「再来一盘」只有一个");
  // the toast stands in the column clear of both names
  const hit = await page.evaluate(async () => {
    for (let i = 0; i < 40 && ![...document.querySelectorAll(".toast")].some((n) => n.offsetParent && n.textContent); i++) await new Promise((r) => setTimeout(r, 50));
    const t = [...document.querySelectorAll(".toast")].find((n) => n.offsetParent && n.textContent);
    if (!t) return "none";
    const a = t.getBoundingClientRect();
    return [...document.querySelectorAll("#board-wrap .pstrip")].some((n) => { const b = n.getBoundingClientRect(); return b.height && a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left; }) ? "over" : "clear";
  });
  assert(hit === "clear", "提示不盖住棋手的名字（" + hit + "）");
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
  // in a narrow window's bar the badge gives way to the verdict, in every language
  for (const langId of ["zh-CN", "en", "ja"]) {
    const w = await open({ langId }, { keys: { "chess.stats": STATS, "chess.save": { v: 1, savedAt: NOW, pgn: '[Event "x"]\n[Result "*"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *' } }, vp: { width: 600, height: 900 } });
    await script(w.page, []);
    await move(w.page, "h5f7");
    await until(() => w.page.isVisible("#go-ach"));
    const cut = await w.page.evaluate(() => { const n = document.getElementById("go-result"); return { ach: !document.getElementById("go-ach").hidden, cut: n.scrollWidth > n.clientWidth, text: n.textContent }; });
    assert(cut.ach && !cut.cut, "600 像素宽（" + langId + "）：有徽章时，结果也写得完整", cut);
    await w.ctx.close();
  }
});

await scenario("「我的」：四张终局棋盘和三个指标", async () => {
  for (const [langId, vp] of [["zh-CN", { width: 1440, height: 900 }], ["en", { width: 600, height: 900 }], ["ja", { width: 600, height: 900 }]]) {
    const { ctx, page, errs } = await open({ view: "me", langId }, { keys: { "chess.stats": STATS }, vp });
    await until(() => page.evaluate(() => document.querySelectorAll("#hist-body .hc svg").length === 4));
    const r = await page.evaluate(() => {
      const c = [...document.querySelectorAll("#hist-body .hc")];
      const cut = c.flatMap((n) => [...n.querySelectorAll("b, .hc-sub")]).filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent);
      return { n: c.length, faces: c.filter((x) => x.querySelector(".portrait svg")).length, cols: new Set(c.map((x) => Math.round(x.getBoundingClientRect().left))).size,
        men: c.every((x) => x.querySelectorAll(".mini-board img, .mini-board svg, .mini-board [style*=url]").length > 10 || x.querySelector(".mini-board canvas")), cut,
        metrics: [...document.querySelectorAll("#me-habits .me-mt-i")].length, wide: document.documentElement.scrollWidth > innerWidth };
    });
    assert(r.n === 4 && r.faces === 4 && !r.cut.length && !r.wide && r.cols === (vp.width > 760 ? 4 : 2), "我的（" + langId + " " + vp.width + "）：四盘棋各有棋盘和对手头像，字没有截断", r);
    assert(r.metrics === 3, "我的（" + langId + "）：化优为胜、逆境求生、时间紧时的失误率", r.metrics);
    if (langId === "zh-CN") {
      await page.click("#hist-body .hc");
      await page.waitForTimeout(500);
      if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
      assert(await until(async () => (await game(page)).history().length === 7), "点一张棋盘就打开那一盘");
    }
    assert(!errs.length, "没有报错", errs);
    await ctx.close();
  }
});

await scenario("今天页的棋盘走到下棋页", async () => {
  /** what is being animated by script, right after the change */
  const moving = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() =>
    ok(document.getAnimations().filter((a) => !a.animationName && !a.transitionProperty && a.playState === "running").map((a) => a.effect.target.id || a.effect.target.className)), 0)))));
  for (const reduce of [false, true]) {
    const { ctx, page, errs } = await open({ view: "home", mode: "pvp" }, { keys: { "chess.stats": STATS }, reduce });
    await until(() => page.evaluate(() => { const b = document.getElementById("today-hero-board"); return b.offsetParent && b.getBoundingClientRect().width > 50; }));
    await page.evaluate(() => document.querySelector('[data-view="play"]').click());
    const go = await moving(page);
    await page.waitForTimeout(800);
    const rest = await page.evaluate(() => { const r = document.getElementById("board").getBoundingClientRect(), t = getComputedStyle(document.getElementById("board").parentElement).transform; return { w: r.width, t }; });
    await page.evaluate(() => document.querySelector('[data-view="home"]').click());
    const back = await moving(page);
    if (reduce) assert(!go.length && !back.length, "减少动态效果：棋盘不移动", { go, back });
    else assert(go.length === 2 && go.includes("side") && back.includes("today-hero-board"), "今天 ↔ 下棋：棋盘自己走过去，也走回来", { go, back });
    assert(rest.w > 300 && rest.t === "none", "走完停在原位，不留变形", rest);
    assert(!errs.length, "没有报错", errs);
    await ctx.close();
  }
});

await browser.close();
server.close();
console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
process.exit(failed ? 1 : 0);
