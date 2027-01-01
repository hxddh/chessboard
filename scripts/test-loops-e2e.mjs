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
import { press } from "./lib/press.mjs";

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
async function sq(page, s, side) {
  const p = await page.evaluate(([n, side]) => {
    const r = document.getElementById("board").getBoundingClientRect(), flip = side ? side === "b" : window.__chess.flipped();
    let f = n.charCodeAt(0) - 97, k = 8 - Number(n[1]);
    if (flip) { f = 7 - f; k = 7 - k; }
    return { x: r.left + (f + 0.5) * r.width / 8, y: r.top + (k + 0.5) * r.height / 8 };
  }, [s, side || null]);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(100);
}
/** `side`: the chair of a puzzle's solver, where the board is not the game's */
const move = async (page, m, side) => { await sq(page, m.slice(0, 2), side); await sq(page, m.slice(2, 4), side); };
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

// 40.0: the last page of a review → three puzzles of the kind → back to the same page
await scenario("复盘讲完接着练三道，练完回到那盘", async () => {
  const LOST = { id: "bk", t: NOW - 60000, diff: "easy", style: "off", color: "b", result: "loss", moves: 4, pgn: MATED, ending: "" };
  const { ctx, page, errs } = await open({ view: "me", humanColor: "b" }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: [LOST] } } });
  await page.evaluate(() => {
    const E = window.__chess.engine;
    E.isReady = () => true; E.init = async () => true; E.bestMove = async () => null;
    E.analyze = async (fen) => { const lost = fen.includes("/2n2n2/"), turn = fen.split(" ")[1];
      return lost ? { cp: null, mate: turn === "w" ? 1 : -1, turn, best: turn === "w" ? "h5f7" : null, pv: turn === "w" ? ["h5f7"] : [] } : { cp: 0, mate: null, turn, best: fen.includes("Q") && turn === "b" ? "g7g6" : null, pv: fen.includes("Q") && turn === "b" ? ["g7g6"] : [] }; };
  });
  await page.click("#lib-open");
  await page.click("#lib-list button.pick-item[data-loc]");
  await page.waitForTimeout(500);
  if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
  await page.waitForTimeout(400);
  // every moment a toast and the review's keys are both up: does the one lie on the other?
  await page.evaluate(() => { const w = window.__toast = { both: 0, over: 0 }, box = (n) => n && n.getBoundingClientRect();
    setInterval(() => { const n = document.getElementById("toast"), a = box(n), b = box(document.getElementById("ls-foot"));
      if (!a || !b || !a.height || !b.height || !n.textContent || getComputedStyle(n).opacity < 0.9) return;
      w.both++; if (a.bottom > b.top + 1 && a.top < b.bottom - 1 && a.right > b.left && a.left < b.right) w.over++; }, 50); });
  await page.evaluate(() => document.getElementById("an-run").click());
  assert(await until(() => page.$("#ls-show"), 15000), "这盘有一课");
  await page.waitForTimeout(1200);
  const tw = await page.evaluate(() => window.__toast);
  assert(tw.both > 0 && !tw.over, "提示条和复盘的按钮同时在时，不压着按钮", tw);
  await page.click("#ls-show");
  await until(() => page.$("#ls-go"));
  await page.click("#ls-go");
  const more = await until(() => page.$("#ls-more"));
  assert(!!more && /接着练 3 道/.test(await more.textContent()) && await more.evaluate((n) => n.classList.contains("primary")), "课的最后一页，主按钮是「接着练 3 道」", await text(page, "ls-foot"));
  if (!more) { await ctx.close(); return; }
  const before = await text(page, "ls"), cat = await page.evaluate(() => (JSON.parse(localStorage.getItem("chess.puzzles") || "{}")).cat);
  await more.click();
  const ready = () => until(async () => (await page.$("#pz-again-next")) && page.evaluate(() => window.__chess.puzzle()), 10000);
  const seen = [await ready()];
  assert(/第 1 道，共 3 道/.test(await text(page, "pz-again")) && /将死/.test(await text(page, "pz-again")) && !await page.isVisible("#puzzle-task") && !await page.isVisible("#pz-hero"), "练的是杀棋（丢的就是一步杀），别的都收起来", await text(page, "pz-again"));
  // the first one: solved; the other two: passed over
  const g = new nctx.Chess(seen[0]), m = g.moves({ verbose: true }).find((x) => { g.move(x); const y = g.in_checkmate(); g.undo(); return y; });
  assert(!!m, "第一道是一步杀", seen[0]);
  if (m) { await move(page, m.from + m.to, g.turn()); if (m.promotion) await page.click(`#promo-bg button[data-p="${m.promotion}"]`).catch(() => {}); }
  await until(async () => /下一道/.test(await text(page, "pz-again-foot")));
  assert(/下一道/.test(await text(page, "pz-again-foot")), "做对了，按钮变成「下一道」", await text(page, "pz-again-foot"));
  for (let i = 0; i < 2; i++) { const was = seen[seen.length - 1]; await page.keyboard.press("n"); seen.push(await until(async () => { const f = await page.evaluate(() => window.__chess.puzzle()); return f && f !== was && f !== g.fen() && !seen.includes(f) ? f : null; }, 8000)); await page.waitForTimeout(200); }
  assert(new Set(seen).size === 3 && !seen.includes(null), "三道各不相同", seen);
  await page.keyboard.press("n");
  await until(async () => /练完/.test(await text(page, "pz-again")));
  const end = await text(page, "pz-again");
  assert(/3 道练完了/.test(end) && /做对 1 道，错 0 道/.test(end) && /跳过了 2 道/.test(end) && /练过 1 道，对 1 道/.test(end), "练完说做对几道、这个月练过几道", end);
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
  assert(st.cat === cat || !/^theme:m1$/.test(st.cat), "谜题原来停在哪一类，练完还是那一类", st.cat);
  await page.click("#pz-again-back");
  await until(() => page.$("#ls-more"));
  assert(await text(page, "ls") !== "" && (await text(page, "ls")).slice(0, 8) === before.slice(0, 8), "「回到那盘」回到这课的最后一页", await text(page, "ls"));
  assert(!await page.evaluate(() => document.getElementById("ls-more").classList.contains("primary")), "练过了，就不再是主按钮");
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

// 40.0: a wrong answer is answered on the board, and 下一题 without answering walks on
await scenario("谜题答错看对方怎么应；下一题不在两道之间来回", async () => {
  const { ctx, page, errs } = await open({ mode: "puzzle", view: "train" }, { keys: { "chess.puzzles": { v: 1, solved: {}, missed: {}, cat: "m1", rating: { r: 1500, rd: 120, vol: 0.06 } } } });
  const at = () => page.evaluate(() => window.__chess.puzzle());
  await until(at, 10000);
  assert(await at() !== "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "1500 分的人，第一道不是入门的底线杀", await at());
  const seen = [await at()];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("n");
    await page.waitForTimeout(350);
    seen.push(await at());
  }
  assert(new Set(seen).size === seen.length, "连按六次下一题，七道各不相同", seen);
  await page.evaluate(() => {
    const E = window.__chess.engine, kid = (f) => window.__reply(f);
    E.isReady = () => true; E.init = async () => true;
    E.analyze = async (f) => { const b = kid(f), turn = f.split(" ")[1]; return { cp: turn === "w" ? 40 : -40, mate: null, turn, best: b, pv: b ? [b] : [], lines: [] }; };
  }).catch(() => {});
  // the reply: any quiet legal move, worked out here
  const table = {}, f0 = await at(), g = new nctx.Chess(f0), side = g.turn();
  const uci = (m) => m.from + m.to + (m.promotion || "");
  const wrong = g.moves({ verbose: true }).filter((m) => !/[x+#=]/.test(m.san) && m.piece !== "k").find((m) => { g.move(m); const r = g.moves({ verbose: true }).find((y) => !/[x+#=]/.test(y.san)); if (r) table[g.fen()] = [uci(r), r.san]; g.undo(); return !!r; });
  await page.evaluate((tb) => { window.__reply = (f) => (tb[f] || [null])[0]; }, table);
  await move(page, uci(wrong), side);
  const card = async () => (await page.evaluate(() => { const n = document.getElementById("puzzle-feedback"); return n.offsetParent ? n.innerText.replace(/\s+/g, " ") : ""; }));
  const said = await until(async () => { const c = await card(); return /走 /.test(c) && /就|反而|优势/.test(c) ? c : null; }, 9000);
  assert(said && said.startsWith(side === "w" ? "黑走" : "白走"), "卡片说对方怎么应", said || await card());
  assert(await at() === f0, "题目还是原来的局面", await at());
  await until(() => page.isVisible("#puzzle-fb-again"));
  assert(await page.isVisible("#puzzle-fb-again") && await page.isVisible("#puzzle-fb-hint"), "两个按钮：再看一遍、看提示");
  // a click on the board in the middle of the showing is the next try, not lost
  await page.click("#puzzle-fb-again");
  await page.waitForTimeout(150);
  await move(page, uci(wrong), side);
  await page.waitForTimeout(400);
  assert(!!(await until(async () => /走 /.test(await card()))), "演示到一半就走下一步，也算数", await card());
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

// 40.0: a name wider than the small window's column goes down a size; the box does not
await scenario("小窗口：长的开局名放得下，这一栏高度不变", async () => {
  const seen = {};
  for (const langId of ["zh-CN", "en", "ja"]) {
    const { ctx, page, errs } = await open({ mode: "pvp", langId }, { vp: { width: 1024, height: 612 } });
    for (const m of ["d2d4", "g8f6", "c2c4", "e7e6", "g1f3", "f8b4"]) await move(page, m);
    await until(async () => /E11/.test(await text(page, "opening-line")));
    await page.waitForTimeout(400);
    seen[langId] = await page.evaluate(() => { const e = document.getElementById("opening-line"), n = e.querySelector(".ol-name"); return { name: n.textContent, long: e.classList.contains("long"), cut: n.scrollWidth > n.clientWidth, h: n.offsetHeight, w: n.clientWidth }; });
    assert(!seen[langId].cut && seen[langId].name, langId + "：开局名没有被截断", seen[langId]);
    assert(!errs.length, "没有报错", errs);
    await ctx.close();
  }
  assert(seen.ja.long && !seen["zh-CN"].long && new Set(Object.values(seen).map((x) => x.h)).size === 1, "放不下的才缩小，高度都一样", seen);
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
  await press(page, "play-from");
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
  for (const [langId, vp] of [["zh-CN", { width: 1440, height: 900 }], ["en", { width: 1200, height: 900 }], ["en", { width: 600, height: 900 }], ["ja", { width: 600, height: 900 }]]) {
    const { ctx, page, errs } = await open({ view: "me", langId }, { keys: { "chess.stats": STATS }, vp });
    await until(() => page.evaluate(() => document.querySelectorAll("#hist-body .hc svg").length === 4));
    const r = await page.evaluate(() => {
      const c = [...document.querySelectorAll("#hist-body .hc")];
      const cut = c.flatMap((n) => [...n.querySelectorAll("b, .hc-sub")]).filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent);
      // 42.1: the widest day there is, and the accuracy beside it, whatever today's date
      for (const n of c) {
        const day = n.querySelector(".hc-txt .hc-sub"), acc = n.querySelector(".hc-res .hc-sub"), was = [day.textContent, acc.textContent];
        if (/^\d+\/\d+\/\d+$/.test(was[0])) day.textContent = "12/28/26";
        acc.textContent = "100%";
        const wide = (e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
        if (day.scrollWidth > day.clientWidth + 1 || wide(day).right > wide(acc).left) cut.push("最宽的日期 " + day.textContent);
        day.textContent = was[0]; acc.textContent = was[1];
      }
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

// --- 40.1 --------------------------------------------------------------------
const FOOL = { id: "bk", t: NOW - 60000, diff: "easy", style: "off", color: "b", result: "loss", moves: 4, pgn: MATED, ending: "" };
/** Black walks into Scholar's mate at 3…Nf6; each position takes the engine `ms`. */
const judge = (page, ms = 0, replies = null) => page.evaluate(([ms, rs]) => {
  const E = window.__chess.engine; let k = 0;
  E.isReady = () => true; E.init = async () => true;
  E.bestMove = async () => { const m = rs && rs[k++]; return m ? { from: m.slice(0, 2), to: m.slice(2, 4) } : null; };
  E.analyze = async (fen) => { if (ms) await new Promise((r) => setTimeout(r, ms)); const lost = fen.includes("/2n2n2/"), turn = fen.split(" ")[1];
    return lost ? { cp: null, mate: turn === "w" ? 1 : -1, turn, best: turn === "w" ? "h5f7" : null, pv: turn === "w" ? ["h5f7"] : [] } : { cp: 0, mate: null, turn, best: fen.includes("Q") && turn === "b" ? "g7g6" : null, pv: [] }; };
}, [ms, replies]);
const goTo = (page, v) => page.evaluate((v) => document.querySelector('[data-view="' + v + '"]').click(), v);
const openFool = async (page) => {
  await page.click("#lib-open");
  await page.click("#lib-list button.pick-item[data-loc]");
  await page.waitForTimeout(500);
  if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
  await page.waitForTimeout(400);
  await page.evaluate(() => document.getElementById("an-run").click());
};

await scenario("对手还在想的时候换页：不报错", async () => {
  const { ctx, page, errs } = await open({});
  await page.evaluate(() => { const E = window.__chess.engine; E.isReady = () => true; E.init = async () => true; E.bestMove = () => new Promise(() => {}); });
  await move(page, "e2e4");
  await page.waitForTimeout(400);
  const endless = await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().endTime === Infinity).length);
  assert(endless > 0, "「思考中」的动画正转着，它没有终点", endless);
  for (const v of ["home", "play", "train", "play", "me", "play", "home"]) { await goTo(page, v); await page.waitForTimeout(500); }
  assert(!errs.length, "来回换页没有报错", errs);
  await ctx.close();
});

await scenario("复盘中途换页：结果一样都不少", async () => {
  const kept = (page) => page.evaluate(() => { const g = JSON.parse(localStorage.getItem("chess.stats")).games[0] || {};
    return { acc: g.acc, mx: (g.mx || []).length, mines: (JSON.parse(localStorage.getItem("chess.mines") || "{}").list || []).length }; });
  for (const [how, to] of [["自动", "train"], ["自动", "home"], ["自己点", "train"], ["自己点", "me"]]) {
    const auto = how === "自动", say = how + "的复盘，中途去 " + to + "：";
    const { ctx, page, errs } = auto ? await open({ humanColor: "b", autoReview: true }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: [] } } })
      : await open({ view: "me", humanColor: "b" }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: [FOOL] } } });
    await judge(page, 150, ["e2e4", "f1c4", "d1h5", "h5f7"]);
    if (auto) {
      // the opponent has White and asked for the engine before the stub was in: 重试
      await page.evaluate(() => { const b = [...document.querySelectorAll("#engine-fault button")].find((x) => /重试/.test(x.textContent)); if (b) b.click(); });
      for (const [i, m] of ["e7e5", "b8c6", "g8f6"].entries()) {
        await until(async () => (await game(page)).history().length === 2 * i + 1, 1500);
        await move(page, m);
      }
      await page.waitForTimeout(600);
      await page.evaluate(() => document.getElementById("btn-resign").click()); // the opponent plays its own book, so the game ends by hand
      await page.waitForTimeout(400);
      if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
    } else await openFool(page);
    assert(await until(() => page.evaluate(() => /\d+\/\d+/.test(document.getElementById("an-run").textContent)), 6000), say + "复盘正在跑");
    await goTo(page, to);
    await until(async () => (await kept(page)).mines, 15000);
    const k = await kept(page);
    assert(k.acc != null && k.mx > 0 && k.mines === 1, say + "准确率、错在哪一类、错题都记下了", k);
    await goTo(page, "play");
    assert(await until(() => page.isVisible("#ls-show")), say + "回来有这盘的课");
    await page.waitForTimeout(300);
    const cur = await page.evaluate(() => { const c = document.querySelector("#move-list .current"); return c && c.textContent; });
    assert(/f6/.test(cur || ""), say + "棋盘停在讲的那一步", cur);
    assert(!errs.length, say + "没有报错", errs);
    await ctx.close();
  }
});

await scenario("主按钮总在屏幕上：三种语言、三档字号、大小窗口", async () => {
  const SIZES = [[520, 520], [520, 900], [800, 600], [1024, 612], [1100, 650], [1200, 860], [1440, 900]];
  const cut = async (page, ids, at, bad) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(180);
      for (const x of await page.evaluate((ids) => ids.map((id) => {
        const n = document.getElementById(id);
        if (!n || !n.offsetParent) return id + " 没有";
        const r = n.getBoundingClientRect(); let t = Math.max(0, r.top), b = Math.min(innerHeight, r.bottom), rt = innerWidth;
        for (let a = n.parentElement; a; a = a.parentElement) if (getComputedStyle(a).overflowY !== "visible") { const q = a.getBoundingClientRect(); t = Math.max(t, q.top); b = Math.min(b, q.bottom); rt = Math.min(rt, q.right); }
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return b - t >= r.height - 1 && r.right <= rt + 1 && n.scrollWidth <= n.clientWidth + 1 && top && n.contains(top) ? null : id + " " + Math.round(100 * Math.max(0, b - t) / r.height) + "%";
      }).filter(Boolean), ids)) bad.push(`${at} ${width}×${height}: ${x}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);
  };
  await Promise.all(["zh-CN", "en", "ja"].map(async (langId) => {
    for (const textSize of ["s", "m", "l"]) {
      const bad = [], { ctx, page, errs } = await open({ view: "me", humanColor: "b", langId, textSize }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: [FOOL] } } });
      await judge(page);
      await openFool(page);
      await until(() => page.isVisible("#ls-show"), 15000);
      await page.waitForTimeout(600);
      await cut(page, ["ls-go"], "第一页", bad);
      await page.click("#ls-show");
      await page.waitForTimeout(400);
      await cut(page, ["ls-go"], "第二页", bad);
      await page.click("#ls-go");
      await page.waitForTimeout(500);
      await cut(page, ["ls-more", "ls-again"], "最后一页", bad);
      await goTo(page, "home");
      await page.waitForTimeout(600);
      await cut(page, ["today-go"], "今天", bad);
      assert(!bad.length, `${langId} · ${textSize}：短课三页和「今天」的主按钮都完整`, bad);
      assert(!errs.length, `${langId} · ${textSize}：没有报错`, errs);
      await ctx.close();
    }
  }));
});

await scenario("存档里有坏的对局记录：跳过它，别的照常", async () => {
  const { ctx, page, errs } = await open({ view: "me" }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: [null, 5, "x", { id: "a" }, { pgn: "zzz", t: "b" }, FOOL] } } });
  for (const v of ["home", "play", "train", "me"]) { await goTo(page, v); await page.waitForTimeout(400); }
  assert(!errs.length, "各页都没有报错", errs);
  assert(/1/.test(await text(page, "lib-open")), "好的那一局还在", await text(page, "lib-open"));
  await ctx.close();
});

// --- 41.0：天天用、长期用，也不丢不乱（docs/v41-0-plan.md） -----------------

const counts = (page) => page.evaluate(() => ({ stats: JSON.parse(localStorage.getItem("chess.stats") || '{"games":[]}').games.length,
  ids: new Set(window.__chess.libDb() ? window.__chess.libDb().all().filter((e) => /^loc:/.test(e.id)).map((e) => e.id) : []).size }));
/** A finished game each, no two alike in the archive: the ids say which are there. */
const LONG = ["1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7", "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nd5 10. Bxe7 Qxe7"];
const archive = (n) => ({ v: 2, rating: STATS.rating, games: Array.from({ length: n }, (_, i) => ({ id: "h" + i, t: NOW - (n - i) * 36e5, diff: "steady", style: "off", color: i % 2 ? "w" : "b",
  result: i % 3 ? "win" : "loss", moves: 20, pgn: LONG[i % 2] + " *", ending: "resigned", tc: "-", acc: 60 + i % 30, acpl: 50, mx: [[8, "fork"]] })) });
const hidden = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const swap = async (page) => { const ms = [];
  for (const v of ["home", "me", "train", "play", "me", "home"]) {
    ms.push(await page.evaluate(async (v) => { const t = performance.now(); document.querySelector('[data-view="' + v + '"]').click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return Math.round(performance.now() - t); }, v));
    await page.waitForTimeout(400);
  }
  return ms; };
const TMP = path.join(HERE, "..", "node_modules", ".cache");
async function pull(page, id, name) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), hidden(page, id)]);
  const file = path.join(TMP, name); fs.mkdirSync(TMP, { recursive: true }); await dl.saveAs(file); return file;
}
async function push(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), hidden(page, "backup-import")]);
  await chooser.setFiles(file);
  await page.waitForSelector("#confirm-ok", { state: "visible", timeout: 20000 });
  await page.click("#confirm-ok");
}

await scenario("今天三件事：做完打勾，重开还在，都做完就是今天完成", async () => {
  const see = (page) => page.evaluate(() => ({ h: document.getElementById("today-hero-title").textContent, go: document.getElementById("today-go").textContent, tally: document.getElementById("today-streak").textContent,
    skip: !!document.getElementById("today-skip").offsetParent, rows: [...document.querySelectorAll("#daily-plan .daily-step")].map((x) => x.className.replace("daily-step", "").trim() + ":" + x.textContent) }));
  const { ctx, page, errs } = await open({ view: "home" }, { keys: { "chess.stats": { v: 2, rating: STATS.rating, games: archive(3).games.map((g, i) => Object.assign(g, { t: NOW - (4 - i) * DAY, mx: undefined })) }, "chess.learn": { v: 1, done: {}, last: 0 } } });
  const a = await see(page);
  assert(a.rows.length === 2 && /^current:1学一节新课/.test(a.rows[0]) && /^:2来一盘/.test(a.rows[1]) && /^0\/2/.test(a.tally) && a.skip, "开始前：课和一盘棋，0/2", a);
  await page.click("#today-skip");
  await page.waitForTimeout(200);
  await page.reload();
  await page.waitForTimeout(1200);
  const b = await see(page);
  assert(/^current:1来一盘/.test(b.rows[0]), "「换一件事」的顺序，重开还在", b);
  // both done, by the counters the plan reads: a lesson's date, a game filed
  const both = (lesson, game) => page.evaluate(([lesson, game]) => {
    if (lesson) { const l = JSON.parse(localStorage.getItem("chess.learn")); l.done.howtomove = Date.now(); localStorage.setItem("chess.learn", JSON.stringify(l)); }
    if (game) { const s = JSON.parse(localStorage.getItem("chess.stats")); s.games.push(Object.assign({}, s.games[0], { id: "new", t: Date.now() })); localStorage.setItem("chess.stats", JSON.stringify(s)); }
  }, [lesson, game]).then(() => page.reload()).then(() => page.waitForTimeout(1200));
  await both(false, true);
  const c = await see(page);
  assert(/^done:来一盘/.test(c.rows[0]) && !/没下过/.test(c.rows[0]) && /^current:2学一节新课/.test(c.rows[1]) && /^1\/2/.test(c.tally), "下了一盘：它打勾，写着对手，当前换成课", c);
  await both(true, false);
  const e = await see(page);
  assert(e.h === "今天做完了" && e.go === "再来一盘" && !e.skip && /^2\/2/.test(e.tally) && e.rows.every((r) => /^done/.test(r)), "都做完：「今天做完了」，按钮「再来一盘」", e);
  const days = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("chess.progress")).days || {}).length);
  assert(days === 1, "今天记进连续天数，只记一次", days);
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

await scenario("两千盘：一盘不少，换页不慢，备份能带走", async () => {
  const N = 2000, all = (c) => c.stats <= 520 && c.ids === N;
  const { ctx, page, errs } = await open({ view: "me" }, { keys: { "chess.stats": archive(N) } });
  assert(await until(async () => all(await counts(page)), 60000), "旧存档升级：最新的约 500 盘在战绩里，两千盘都在库里", await counts(page));
  assert(/2,?000/.test(await text(page, "lib-open")), "「我的」数的是两千盘", await text(page, "lib-open"));
  const ms = await swap(page);
  assert(Math.max(...ms) < 200, "换页都在 0.2 秒内", ms);
  await page.reload();
  assert(await until(async () => all(await counts(page)), 20000), "重开还是两千盘", await counts(page));
  const whole = await pull(page, "alldata-export", "loops-all.json"), learnt = await pull(page, "learning-export", "loops-learning.json");
  assert(JSON.parse(fs.readFileSync(learnt, "utf8")).data.stats.games.length === N, "学习档案里也是两千盘");
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
  for (const [file, say] of [[whole, "全部数据导进空档案"], [learnt, "学习档案合并进空档案"]]) {
    const o = await open({ view: "me" }, {});
    await push(o.page, file);
    await o.page.waitForTimeout(2500);
    assert(await until(async () => all(await counts(o.page).catch(() => ({}))), 60000), say + "：两千盘都回来", await counts(o.page));
    await o.page.reload();
    assert(await until(async () => all(await counts(o.page)), 20000), say + "：重开还在", await counts(o.page));
    assert(!o.errs.length, say + "：没有报错", o.errs);
    await o.ctx.close();
  }
});

await scenario("最老的一盘，复盘也还在；清除战绩一盘不留", async () => {
  const st = archive(700);
  Object.assign(st.games[0], { pgn: MATED, color: "b", moves: 4, acc: null, mx: undefined });
  const { ctx, page, errs } = await open({ view: "me", humanColor: "b" }, { keys: { "chess.stats": st } });
  await until(async () => (await counts(page)).stats <= 520, 60000);
  await judge(page, 5, ["e2e4", "f1c4", "d1h5", "h5f7"]);
  // the oldest is on the list's last page
  const oldest = async () => {
    await goTo(page, "me");
    await until(async () => (await counts(page)).ids === 700, 20000);
    await page.click("#lib-open");
    for (let i = 0; i < 8 && !(await page.$('#lib-list button.pick-item[data-loc="h0"]')); i++) { await page.click("#lib-more"); await page.waitForTimeout(150); }
    await page.click('#lib-list button.pick-item[data-loc="h0"]');
    await page.waitForTimeout(500);
    if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
    await page.waitForTimeout(500);
  };
  await oldest();
  await page.evaluate(() => document.getElementById("an-run").click());
  assert(await until(() => page.isVisible("#ls-show"), 15000), "最老的一盘照样能复盘");
  await page.waitForTimeout(800);
  // …twenty-five reviews later the short list has let it go
  await page.evaluate(() => { localStorage.removeItem("chess.analyses"); localStorage.removeItem("chess.save"); });
  await page.reload();
  await page.waitForTimeout(900);
  assert(!(await page.evaluate(() => localStorage.getItem("chess.analyses"))), "短名单里没有它了");
  await oldest();
  assert(await until(() => page.isVisible("#ls-show"), 5000), "复盘跟着那盘棋：不用再跑，打开就有短课");
  await goTo(page, "settings").catch(() => {});
  await hidden(page, "stats-clear");
  await page.waitForTimeout(500);
  if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForTimeout(2500);
  const c = await counts(page);
  assert(c.stats === 0 && c.ids === 0, "清除战绩：老的那些也一起清掉，重开不会回来", c);
  assert(!errs.length, "没有报错", errs);
  await ctx.close();
});

await scenario("复盘没跑完就关掉：下次打开接着跑完", async () => {
  const due = Object.assign({}, FOOL, { due: 1 });
  const owed = (page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("chess.stats")), g = s.games.find((x) => x.id === "bk") || {};
    return { acc: g.acc, due: g.due, mines: (JSON.parse(localStorage.getItem("chess.mines") || "{}").list || []).length, from: ((JSON.parse(localStorage.getItem("chess.mines") || "{}").list || [])[0] || {}).src }; });
  const start = (set, games) => open(Object.assign({ view: "home", humanColor: "b" }, set), { keys: { "chess.stats": { v: 2, rating: STATS.rating, games } } });
  {
    const { ctx, page, errs } = await start({ autoReview: true }, [due]);
    await judge(page, 20, ["e2e4", "f1c4", "d1h5", "h5f7"]);
    await page.evaluate(() => { const b = [...document.querySelectorAll("#engine-fault button")].find((x) => /重试/.test(x.textContent)); if (b) b.click(); });
    assert(await until(async () => (await owed(page)).acc != null, 30000), "停在「今天」不动，那盘自己补完", await owed(page));
    await page.waitForTimeout(600);
    const o = await owed(page);
    assert(!o.due && o.mines === 1, "欠的那次清了，错题也进了题库", o);
    assert(await page.evaluate(() => document.getElementById("app").getAttribute("data-view")) === "home", "人还在原来那一页");
    await goTo(page, "me");
    await page.waitForTimeout(400);
    await page.click("#lib-open");
    await page.click("#lib-list button.pick-item[data-loc]");
    await page.waitForTimeout(500);
    if (await page.isVisible("#confirm-ok")) await page.click("#confirm-ok");
    assert(await until(() => page.isVisible("#ls-show")), "打开那盘就有短课");
    assert(!errs.length, "没有报错", errs);
    await ctx.close();
  }
  for (const [say, set, games] of [["自动复盘关着", { autoReview: false }, [due]], ["不欠的旧棋", { autoReview: true }, [FOOL]]]) {
    const { ctx, page } = await start(set, games);
    await judge(page, 5, ["e2e4", "f1c4", "d1h5", "h5f7"]);
    await page.waitForTimeout(7000);
    assert((await owed(page)).acc == null, say + "：不去动它", await owed(page));
    await ctx.close();
  }
  { // it gives way: a game begun meanwhile has the engine
    const { ctx, page, errs } = await start({ autoReview: true }, [due]);
    await judge(page, 1500, ["e2e4", "f1c4", "d1h5", "h5f7"]);
    await goTo(page, "play");
    await move(page, "e7e5").catch(() => {});
    await page.waitForTimeout(5500);
    assert(!errs.length, "正在下棋时让路，没有报错", errs);
    await ctx.close();
  }
});

await scenario("没选过水平：谜题从你的对局水平起步", async () => {
  for (const [r, lo, hi] of [[700, 600, 1000], [1400, 1450, 1750]]) {
    const { ctx, page, errs } = await open({ view: "train", mode: "puzzle" }, { keys: { "chess.stats": Object.assign(archive(30), { rating: { r, rd: 60, vol: 0.06 } }) } });
    const said = async () => Number((/谜题等级分\D*(\d+)/.exec(await page.evaluate(() => document.body.innerText)) || [])[1]);
    assert(await until(async () => { const n = await said(); return n >= lo && n <= hi; }), `对局 ${r}：谜题等级分在 ${lo}–${hi}，不再是 1500`, await said());
    assert(!errs.length, "没有报错", errs);
    await ctx.close();
  }
  const own = { v: 1, idv: 2, solved: {}, rating: { r: 1320, rd: 120, vol: 0.06 }, ratedAt: NOW };
  const { ctx, page } = await open({ view: "train", mode: "puzzle" }, { keys: { "chess.stats": Object.assign(archive(30), { rating: { r: 700, rd: 60, vol: 0.06 } }), "chess.puzzles": own } });
  await page.waitForTimeout(800);
  assert(/谜题等级分\D*1320/.test(await page.evaluate(() => document.body.innerText)), "已经做过题的人，自己的分不动");
  await ctx.close();
});

await browser.close();
server.close();
console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
process.exit(failed ? 1 : 0);
