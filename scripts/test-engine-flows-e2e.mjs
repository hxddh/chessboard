/**
 * The engine's flows, end to end, on the REAL Stockfish (v7-5-plan §2).
 *
 * Every other *-e2e.mjs except test-engine-e2e serves `js/engine-src.js` as a
 * one-line stub. That proves the wiring around the engine and nothing about
 * the engine's answers reaching the page: a change to the shape analyze()
 * returns, or a search slower than some timeout, leaves every stub test green.
 * test-engine-e2e only asks "does the engine start and reply to 1. e4". This
 * file asks the next question — once it has started, does each feature that
 * needs it get the right thing back:
 *
 *   1 人机      vs computer (beginner tier) replies within 20 s; H gives a legal move
 *   2 失着提醒  e4 … Qh5 … Qxf7+ hangs the queen: the mm.blunder toast appears
 *   3 分析/精析 a 13-ply game with a known blunder gets ? / ?? marks and an
 *               accuracy line; 精析 finishes too
 *   4 持续分析  switched on, a principal variation shows within 6 s
 *   5 棋谱库    three games imported and analysed, no null in any an.scalars,
 *               and opening one shows its marks without a new engine search
 *   6 教学对练  卢塞纳 Rc1–d1+ gets a reply from the engine
 *
 * v7-6-plan §1 and §6 added:
 *
 *   7  持续分析+棋谱库  live analysis on, a library pass, one step back mid-pass:
 *                      every game still finishes and the live line comes back
 *   8  分析中锁棋谱    during 精析, 存为变着 / 编辑注释 / a board move are refused
 *   9  分析存盘        an analysis survives a reload and a 对局历史 load, no search
 *   10 精析回写库      精析 of a library game writes budget/accuracy back, via reviseMines
 *   11 再深一遍        the 400 ms re-pass of one library game, reviseMines included
 *   12 人机高档棋钟    a short clock caps 不限档's movetime; expert sends UCI_Elo 2570 at its pick depth
 *   13 多主变          multipv=3 in 分析 and in 持续分析
 *   14 FEN黑先         a [SetUp] game with Black to move is numbered and marked right
 *
 * v7-8-plan §3 added:
 *
 *   15 为什么          9. a3's reason names 捉双 and 车; 再试一次 marks a3 wrong
 *                      and the engine's move right
 *
 * v8-0-plan B2 added:
 *
 *   16 复盘可复现      the same game analysed twice, the second engine dirtied
 *                      first: identical scalars and grades, `go nodes`, deepened
 *
 * v8-0-plan B4 added:
 *
 *   对手角色  the persona cards in the new-game dialog; a persona is a rung ×
 *             a style, on the strip and in its opening line, searched as its rung
 *   引擎认输  a lost engine resigns after sustained lost evaluations; the game
 *             is filed as a win and rated; the ending survives a restart
 *   引擎提和  a dead draw gets a non-modal offer; a move declines it, 接受 takes it
 *   棋钟节奏  on a 30-minute clock the reply is paced to the clock
 *
 * The #89 review added:
 *
 *   续下后结果卡  从这里续下 of a rated game: the card drops the old rating line
 *   中途换档      a game is rated against the opponent it was played against,
 *                through a restart; a rung changed mid-game leaves it unrated
 *   (and a position set up by hand is recorded unrated: 引擎认输, 你将死引擎)
 *
 * v8-1-plan F4 added:
 *
 *   后台分析中应着  a library pass going and a game against the normal rung:
 *                  the wait before the reply's search ≤ 1 s (p90), not more
 *                  than 150 ms over the same game with no pass; the pass's
 *                  preempted plies file what a quiet pass files, ply by ply
 *   第二个引擎      the default-off second worker, switched on: moves on one
 *                  worker, the pass on the other, the same results; what the
 *                  second wasm instance costs in memory (--record writes both
 *                  to docs/measured.json `engineScheduler`)
 *
 * Each scenario gets a fresh browser context, so one flow's engine state
 * cannot carry the next. Only key results are asserted: what the engine says
 * varies run to run, the fact that it reaches the page does not.
 *
 * Runs on whichever engine E2E_BROWSER names (see e2e-browser.mjs). Generates
 * engine-src.js first when it is missing or a stub.
 *
 *   node scripts/test-engine-flows-e2e.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { Chess } from "../src/web/js/chess.js";
import { libOf } from "./lib/library-view.mjs";
import { ChessMistakes } from "../src/web/js/mistakes.js";
import os from "os";
import { GAMES } from "./fixtures/corpus.mjs";
import { read as readMeasured, record, RECORDING } from "./measurements.mjs";
import { loadAppModules } from "./lib/app-module.mjs";
import { makeScenarioGate } from "./e2e-shard.mjs";
import { press } from "./lib/press.mjs";

// 9.0 M2: the mistakes list is in the review's second layer, 「完整报告」,
// which starts folded
const openFullReport = (page) => page.evaluate(() => { const d = document.getElementById("rv-full"); if (d) d.open = true; });

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "src", "web");

{
  const src = path.join(ROOT, "js", "engine-src.js");
  // sync-dist's own threshold for "carries the whole wasm"
  if (!fs.existsSync(src) || fs.statSync(src).size <= 2000000) {
    execFileSync(process.execPath, [path.join(HERE, "gen-engine-src.mjs")], { stdio: "inherit" });
  }
}

// 13.0 H / I: the Maia net, as the app loads it (37.0: one, js/maia-3.js)
if (!fs.existsSync(path.join(ROOT, "js", "maia-3.js"))) {
  execFileSync(process.execPath, [path.join(HERE, "gen-maia-src.mjs")], { stdio: "inherit" });
}

const { launchBrowser, ENGINE } = await import("./e2e-browser.mjs");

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
const PORT = server.address().port;

let failed = 0;
const assert = (cond, msg, extra) => {
  if (cond) console.log("ok:", msg);
  else { failed++; console.error("FAIL:", msg, extra != null ? " " + extra : ""); }
};

const browser = await launchBrowser();
console.log("引擎:", ENGINE, "· 页面:", ROOT);
const T0 = Date.now();

/**
 * The Blackburne Shilling trap, stopped one move short of mate: 4. Nxe5? and
 * 5. Nxf7?? are there for any budget to mark, and the last position is not
 * terminal, so a live search on it has a line to show (…Nf3#).
 */
const TRAP = '[Event "flows"]\n[Site "-"]\n[Date "2026.09.20"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n\n' +
  "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 *\n";
const LIB_PGN = [
  TRAP,
  '[Event "flows"]\n[Site "-"]\n[Date "2026.09.21"]\n[White "rival"]\n[Black "hxddh"]\n[Result "*"]\n\n' +
    "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O *\n",
  '[Event "flows"]\n[Site "-"]\n[Date "2026.09.22"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n\n' +
    "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 *\n",
].join("\n");

const tmpFile = (name, text) => {
  const f = path.join(HERE, "..", "node_modules", ".cache", name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  return f;
};

/** A fresh context and page in `mode`, with the side panel on screen. */
async function openPage(settings, seed, ctxOpts, before) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1400, height: 1000 }, locale: "zh-CN" }, ctxOpts));
  await ctx.addInitScript(([s, sd]) => {
    // 10.0 M0: a scenario may move the saved rung between loads (flows.diff)
    const diff = sessionStorage.getItem("flows.diff");
    localStorage.setItem("chess.settings", JSON.stringify(Object.assign(
      { langId: "zh-CN", soundOn: false }, s, diff ? { difficulty: diff } : {})));
    localStorage.setItem("chess.panelOpen", "1");
    // stored state the scenario starts from — written on the first load only,
    // so a reload sees what the page itself wrote since
    if (sd && !sessionStorage.getItem("flows.seeded")) {
      for (const [k, v] of Object.entries(sd)) localStorage.setItem(k, v);
      sessionStorage.setItem("flows.seeded", "1");
    }
    // every toast the page shows, in order — the next one replaces the text
    window.__toasts = [];
    window.__plyAt = [];
    window.__plyN = -1;
    let last = "";
    new MutationObserver(() => {
      const el = document.getElementById("toast");
      const s2 = el ? (el.textContent || "").trim() : "";
      if (s2 && s2 !== last) window.__toasts.push(s2);
      last = s2;
      // v8-1-plan F4: when the move list grew, for the reply-wait measurement
      const n = document.querySelectorAll(".move-list .mlmove:not(.mlgap)").length;
      if (n !== window.__plyN) { window.__plyN = n; window.__plyAt.push([performance.now(), n]); }
    }).observe(document, { subtree: true, childList: true, characterData: true });
    // every search the page asks the engine for
    const W = window.Worker;
    window.__go = 0;
    window.__uci = [];
    window.__scores = [];
    // v8-1-plan F4: [ms, command or reply, which worker] in order, how long
    // each game move queued for the engine, and how many background searches
    // were run again after a preemption (engine.js __engineProbe)
    window.__at = [];
    window.__queued = [];
    window.__reruns = 0;
    window.__engineProbe = (e) => {
      if (e.kind === "move") window.__queued.push(e.wait);
      if (e.kind === "batch" && e.runs > 1) window.__reruns++;
    };
    window.Worker = function (...a) {
      const w = new W(...a);
      const wi = (window.__workers = window.__workers || []).push(w) - 1;
      // what each search ended on: its last reported score (B4's resign and
      // draw rules read the same number)
      let lastScore = null;
      w.addEventListener("message", (ev) => {
        const d = typeof ev.data === "string" ? ev.data : "";
        const sc = / score (cp|mate) (-?\d+)/.exec(d);
        if (sc && !/ multipv [2-9]/.test(d)) lastScore = sc[1] + " " + sc[2];
        if (/^bestmove/.test(d)) { window.__scores.push(lastScore); window.__at.push([performance.now(), "bestmove", wi]); }
      });
      const pm = w.postMessage.bind(w);
      w.postMessage = (m, ...r) => {
        if (typeof m === "string" && /^go\b/.test(m)) window.__go++;
        if (typeof m === "string" && /^(go|stop)\b/.test(m)) window.__at.push([performance.now(), m, wi]);
        // what was asked, in order: the tier (UCI_Elo), the budget (movetime)
        if (typeof m === "string" && /^(go|setoption|uci|isready)\b/.test(m)) window.__uci.push(m);
        return pm(m, ...r);
      };
      return w;
    };
    window.Worker.prototype = W.prototype;
  }, [settings, seed || null]);
  const page = await ctx.newPage();
  if (before) await before(page);
  const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForTimeout(900);
  // the onboarding picker, when it shows at all
  if (await page.isVisible("#pick-cancel")) await page.click("#pick-cancel");
  await page.waitForTimeout(150);
  return { ctx, page, errs };
}

async function clickMove(page, from, to) {
  const xy = (sq) => page.evaluate((q) => {
    const r = document.getElementById("board").getBoundingClientRect();
    const sz = r.width / 8;
    return { x: r.left + (q.charCodeAt(0) - 97 + 0.5) * sz, y: r.top + (8 - Number(q[1]) + 0.5) * sz };
  }, sq);
  const a = await xy(from); await page.mouse.click(a.x, a.y); await page.waitForTimeout(150);
  const b = await xy(to); await page.mouse.click(b.x, b.y);
}

const plies = (page) => page.evaluate(() => document.querySelectorAll(".move-list .mlmove:not(.mlgap)").length);

/** Poll `fn` until it returns truthy or `ms` pass; the last value either way. */
async function until(fn, ms, step = 200) {
  const t0 = Date.now();
  let v;
  for (;;) {
    v = await fn();
    if (v || Date.now() - t0 > ms) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}

/** The live game's position, read from what the page saves. */
async function savedGame(page) {
  const pgn = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem("chess.save") || "null").pgn; } catch { return null; }
  });
  const g = new Chess();
  if (pgn) g.load_pgn(pgn, { sloppy: true });
  return g;
}

/** Wait until the saved game is `n` plies long (the page saves after each move). */
const savedAt = (page, n, ms) => until(async () => {
  const g = await savedGame(page);
  return g.history().length >= n ? g : null;
}, ms);

async function importVia(page, button, text, name) {
  const file = tmpFile(name, text);
  // 33.0: a profile with nothing in it has one import, on 我的's own first screen
  if (button === "#lib-import") await page.waitForSelector("#page-me .ach-item", { state: "attached", timeout: 15000 }).catch(() => {}); // the page is drawn by its chunk
  if (button === "#lib-import" && await page.isVisible("#me-first-import")) button = "#me-first-import";
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click(button)]);
  await chooser.setFiles(file);
  await page.waitForTimeout(700);
}

/** 打开 lives under 更多 in the 棋谱与局面 group. */
async function openPgn(page, text) {
  if (!(await page.isVisible("#pgn-open"))) await page.click("#more-tools");
  await importVia(page, "#pgn-open", text, "flows-trap.pgn");
}

/**
 * 9.0 S2: 持续分析 is the toggle #opt-live (saved as liveOn). 30.0 心智减法:
 * it is on the review's toolbar beside 分析, not in 设置 — pressed on the
 * board's page; the toggle's aria-pressed afterwards.
 */
async function setLive(page, on = true) {
  const from = await page.getAttribute("#app", "data-view");
  if (from !== "play") await page.click('#rail button[data-view="play"]');
  // during an engine game the review's group waits behind its 复盘 key (7.7 §3)
  if (!(await page.isVisible("#opt-live")) && (await page.isVisible("#review-open"))) await page.click("#review-open");
  if ((await page.getAttribute("#opt-live", "aria-pressed")) !== String(on)) await press(page, "opt-live");
  const pressed = await page.getAttribute("#opt-live", "aria-pressed");
  if (from !== "play") await page.click(`#rail button[data-view="${from}"]`);
  await page.waitForTimeout(200);
  return pressed;
}

/** 9.0 S2: 精析 is in 分析's ⋯ menu (details#an-more): open it first. */
async function showDeep(page) {
  if ((await page.isVisible("#an-more")) && !(await page.evaluate(() => document.getElementById("an-more").open))) await page.click("#an-more > summary");
}

/** 分析 is running: its button has become the stop control. */
const anBusy = (page) => page.evaluate(() => /停/.test(document.getElementById("an-run").textContent || ""));

/** Press 分析 or 精析 and wait for the pass to finish; its wall time in ms. */
async function runAn(page, sel, ms) {
  await neither(page);
  const t0 = Date.now();
  if (sel === "#an-deep") await showDeep(page);
  await page.click(sel);
  await until(() => anBusy(page), 3000, 50);
  await until(async () => !(await anBusy(page)), ms);
  const took = Date.now() - t0;
  await cardIn(page);
  return took;
}

/** 34.0: the report card is a chunk of its own, asked for as the pass starts: painted before it is read. */
async function cardIn(page) { await neither(page, 6000); return cardShown(page); }
/** 39.0: a game brought in is asked about first (「你是哪一方？」): neither, and the full report — these scenes read the report. */
async function neither(page, ms) {
  const there = () => page.evaluate(() => { const b = document.getElementById("ls-none"), d = document.getElementById("sec-moves").dataset; return b && b.offsetParent && !b.disabled ? "ask" : d.card || (d.lesson && d.lesson !== "who") ? "card" : null; });
  if ((ms ? await until(there, ms, 100) : await there()) === "ask") { await page.click("#ls-none"); await page.waitForTimeout(150); }
}
const cardShown = (page) => until(() => page.evaluate(() => { const e = document.getElementById("acc-line"); return !!e && !e.hidden && !!e.textContent.trim(); }), 5000, 50);

/** What the page shows of an analysis: the marks (with their ply), the accuracy line. */
const readAn = (page) => page.evaluate(() => {
  const acc = document.getElementById("acc-line");
  return {
    tags: [...document.querySelectorAll(".move-list .mlmove")].filter((b) => b.querySelector(".mvtag"))
      .map((b) => b.dataset.i + b.querySelector(".mvtag").textContent.trim()),
    acc: acc && !acc.hidden ? (acc.textContent || "").trim() : "",
    btn: (document.getElementById("an-run").textContent || "").trim(),
  };
});

const { shown } = loadAppModules(["src/web/js/scale.js"]); // 38.0: what a rating is said as
const minesOf = (page) => page.evaluate(() =>
  (JSON.parse(localStorage.getItem("chess.mines") || "null") || { list: [] }).list);

/** 38.0: 「你在棋谱里的名字」 is in 设置 → 数据: go there, type it, leave the field, and come back to 我的. */
async function nameMe(page, name) {
  await page.click('#rail button[data-view="settings"]');
  await page.click("#cat-data");
  await page.click("#lib-names");
  await page.keyboard.type(name);
  await page.keyboard.press("Tab");
  await page.click('#rail button[data-view="me"]');
}

/** Import LIB_PGN into the library, claim hxddh's games and run the pass to the end. */
async function libraryPass(page, file) {
  await page.click('#rail button[data-view="me"]');
  await importVia(page, "#lib-import", LIB_PGN, file);
  await nameMe(page, "hxddh");
  await page.click("#lib-analyse");
  return until(async () => {
    const x = await libOf(page);
    return x && x.games.length === 3 && x.games.every((g) => g.an) ? x : null;
  }, 120000, 500);
}

/**
 * A drill the library could have minted at 300 ms from hxddh's 1. e4 — a
 * move no pass calls ??. Deeper than a 200 ms pass, so only a 400 ms one may
 * judge it; that pass's reviseMines has to withdraw it. Its absence afterwards
 * is the proof the deeper pass went through reviseMines at all.
 */
const START_FEN = new Chess().fen();
const FAKE_DRILL = { id: ChessMistakes.mineId(START_FEN, "e4"), cat: "mine", fen: START_FEN,
  solution: ["d4"], played: "e4", loss: 300, ply: 0, rev: { budget: 300, src: "lib" } };
const FAKE_MINES = JSON.stringify({ v: 1, list: [FAKE_DRILL] });

// FLOWS_ONLY=人机,棋谱库 runs just those (a local convenience while debugging)
const ONLY = (process.env.FLOWS_ONLY || "").split(",").filter(Boolean);
// v8-3-plan V4: SHARD=i/n runs every n-th scenario (e2e-shard.mjs), the
// way the layout suite is cut. This suite was 7.3 of webkit engine's 9.3
// minutes, the longest job of the run; each scenario opens its own page, and
// round-robin puts the two longest (后台分析中应着, 第二个引擎) in different
// halves. The gate is called for every scenario, FLOWS_ONLY or not, so an
// index means the same scenario in every run.
const gate = makeScenarioGate(process.env.SHARD);
const scenario = async (name, fn) => {
  if (!gate() || (ONLY.length && !ONLY.includes(name))) return;
  const t0 = Date.now();
  try { await fn(); } catch (e) { failed++; console.error("FAIL:", name, "threw:", e.message.split("\n")[0]); }
  console.log("  —", name, ((Date.now() - t0) / 1000).toFixed(1) + "s");
};

// --- 1. 人机：应着 + 提示 -----------------------------------------------------
await scenario("人机", async () => {
  const { ctx, page, errs } = await openPage({ mode: "ai" });
  await clickMove(page, "e2", "e4");
  const t0 = Date.now();
  const n = await until(() => plies(page).then((p) => p >= 2 ? p : 0), 20000, 150);
  assert(n >= 2, "人机·新手档：1. e4 之后 20 秒内引擎应着(" + (Date.now() - t0) + "ms)");
  const g = await savedAt(page, 2, 3000);
  await page.waitForTimeout(300);
  const before = (await page.evaluate(() => window.__toasts.length));
  await page.keyboard.press("h");
  // 21.0 T3: the first press rings the piece, and names no move
  const piece = await until(() => page.evaluate((k) =>
    window.__toasts.slice(k).find((s) => /动亮圈里的这个子/.test(s)) || null, before), 10000);
  const ring = await page.evaluate(() => { const s = window.__chess.shapes(); return { circles: s.circles.length, arrows: s.arrows.length }; });
  assert(!!piece && ring.circles === 1 && ring.arrows === 0 && !(await page.evaluate((k) => window.__toasts.slice(k).some((s) => /^提示 · /.test(s)), before)),
    "21.0 T3 按 H：第一下只圈出要动的子，不说着法(" + JSON.stringify({ piece, ring }) + ")");
  await page.keyboard.press("h");
  const hint = await until(() => page.evaluate((k) =>
    window.__toasts.slice(k).find((s) => /^提示 · /.test(s)) || null, before), 10000);
  const san = hint ? hint.replace(/^提示 · /, "").split(" · ")[0].trim() : "";
  const legal = g ? g.moves() : [];
  assert(!!hint && legal.includes(san), "按 H：第二下给出当前局面里一手合法的棋", hint + " / " + (g && g.fen()));
  // 22.0 F3: a third press says it again — it used to search afresh and put the ring back
  await page.keyboard.press("Escape"); // the second press's toast away, so this one is the third's
  await page.waitForTimeout(200);
  await page.keyboard.press("h");
  await page.waitForTimeout(900);
  const third = await page.evaluate(() => { const el = document.getElementById("toast"); return { up: el.classList.contains("show"), says: el.textContent.trim(),
    ring: window.__chess.shapes().circles.length, btn: document.getElementById("btn-hint").textContent.trim(), pending: /…|\.\.\./.test(document.getElementById("btn-hint").textContent) }; });
  assert(third.up && third.says.startsWith(hint) && third.ring === 0 && third.btn !== "答案",
    "22.0 F3 按 H：第三下把同一句答案再说一遍，不回到亮圈", JSON.stringify(third));
  assert(!errs.length, "人机：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 2. 失着提醒 --------------------------------------------------------------
await scenario("失着提醒", async () => {
  // 32.0: from the position itself. It was played up to, and the reply to Qh5
  // left to the rung: the rungs play more like people now, and people play g6
  {
    const { ctx, page, errs } = await openPage({ mode: "ai", humanColor: "w" },
      { "chess.save": JSON.stringify({ v: 1, savedAt: Date.now(), pgn: "1. e4 e5 2. Qh5 Nc6 *" }) });
    try {
      const g = await savedAt(page, 4, 20000);
      await page.waitForTimeout(300);
      const k = await page.evaluate(() => window.__toasts.length);
      await clickMove(page, "h5", "f7");
      const t0 = Date.now();
      const hit = await until(() => page.evaluate((i) =>
        window.__toasts.slice(i).find((s) => /可能是严重失误/.test(s)) || null, k), 8000);
      // 21.0 T2: the warning is up while the opponent still waits — 5 plies, not 6
      const atWarn = await plies(page);
      assert(!!hit && atWarn === 5, "21.0 T2 失着提醒：" + (g.history().join(" ")) + " Qxf7+ 之后、对手应着之前出现提示(" +
        (Date.now() - t0) + "ms，" + atWarn + " 个半着)", JSON.stringify(await page.evaluate(() => window.__toasts)));
      // …and Z takes back just that move: the opponent never answered it
      await page.keyboard.press("z");
      const back = await until(async () => ((await plies(page)) === 4 ? 4 : null), 3000);
      await page.waitForTimeout(5000);
      const after = await plies(page);
      assert(back === 4 && after === 4, "21.0 T2 按 Z 只收回这一步，对手也不再应着(收回后 " + back + "，5 秒后 " + after + " 个半着)");
      // 22.0 F1: the warning goes with the wait it describes. Through 21.0 the
      // toast kept a 16.8 s clock of its own: 「对手先等一下」 and a dead 悔棋
      // stood over moves already answered, and over the end of the game.
      const holdUp = () => page.evaluate(() => { const el = document.getElementById("toast"); return !!el && el.classList.contains("show") && /Qxf7/.test(el.textContent || ""); });
      assert(!(await holdUp()), "22.0 F1 按 Z 收回之后，「对手先等一下」不再挂在屏上");
      // played anyway: the opponent answers once the hold is over
      await clickMove(page, "h5", "f7");
      const up = await until(holdUp, 5000, 50);
      // 22.0 F4: a click while the opponent is held is a premove, as it is while it thinks
      const ek = "e1", to = "d1";
      await clickMove(page, ek, to);
      const queued = await page.evaluate(() => window.__chess.shapes().arrows.some((a) => a.color === "Y"));
      // 23.0 (review-22.0 §3.1-2): through 22.0 the premove's own 「已预走」
      // toast replaced this one — the 悔棋 button went in exactly the seconds it
      // was for. The yellow arrow says the premove; the warning stays.
      const kept = await holdUp();
      assert(!!up && queued, "22.0 F4 等待期间点的一步进了预走（黄箭头），不再被悄悄丢掉", JSON.stringify({ up: !!up, queued }));
      assert(kept, "23.0 设了预走之后，失着提醒和它的「悔棋」还在屏上");
      // 23.0 (§3.1-3): the opponent's reply is waited for, not slept past —
      // and the F1 check below can no longer pass on the premove's toast
      const reply = await savedAt(page, 6, 20000);
      assert(!!reply, "21.0 T2 不收回：等一会儿之后对手照常应着");
      const gone = await until(async () => ((await holdUp()) ? null : true), 1500, 50);
      assert(!!gone, "22.0 F1 对手应着之后，这条提示已经收掉（应着后 1.5 秒内）");
      // 22.0 F4's acceptance: the premove is played once the reply is in
      const played = await savedAt(page, 7, 5000);
      const last = played ? played.history({ verbose: true }).slice(-1)[0] : null;
      assert(!!last && last.from === ek && last.to === to, "22.0 F4 对手应着之后，预走的那一步被走出(" + (played ? played.history().join(" ") : "没有第 7 个半着") + ")");
      assert(!errs.length, "失着提醒：页面没有报错", errs.join(" / "));
    } finally { await ctx.close(); }
  }
});

// --- 3. 分析 / 精析 ------------------------------------------------------------
await scenario("分析/精析", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  assert(await plies(page) === 13, "分析：导入 13 半着的对局", await plies(page));
  const busy = () => page.evaluate(() => /停/.test(document.getElementById("an-run").textContent || ""));
  const run = async (sel, ms) => {
    const t0 = Date.now();
    if (sel === "#an-deep") await showDeep(page);
    await page.click(sel);
    await until(busy, 3000, 50);
    await until(async () => !(await busy()), ms);
    const took = Date.now() - t0;
    await cardIn(page);
    return took;
  };
  const read = () => page.evaluate(() => {
    const acc = document.getElementById("acc-line");
    return {
      tags: [...document.querySelectorAll(".move-list .mvtag")].map((e) => e.textContent.trim()),
      acc: acc && !acc.hidden ? (acc.textContent || "").trim() : "",
      btn: (document.getElementById("an-run").textContent || "").trim(),
    };
  });
  const ms = await run("#an-run", 60000);
  let r = await read();
  // 22.0 A1: a review that has just arrived opens on its first key moment —
  // the board on that move, not on the last one under a card about another
  {
    const at = await until(() => page.evaluate(() => {
      const card = document.querySelector("#rv-km .km-card");
      const pos = (document.getElementById("replay-pos").textContent || "").split("/")[0].trim();
      return card && Number(pos) === Number(card.dataset.ply) + 1 ? { pos: Number(pos), ply: Number(card.dataset.ply) } : null;
    }), 5000, 100);
    assert(!!at && at.pos < 13, "22.0 A1 复盘一出来，棋盘就停在第一处关键时刻那一步(" + JSON.stringify(at) + ")，不留在最后一步");
  }
  assert(r.tags.some((t) => t === "?" || t === "??") && !!r.acc,
    "分析：" + (ms / 1000).toFixed(1) + " 秒完成，标出 ? / ??，精准度一行不为空", JSON.stringify(r));
  const msDeep = await run("#an-deep", 90000);
  r = await read();
  assert(!/停/.test(r.btn) && r.tags.some((t) => t === "?" || t === "??") && !!r.acc,
    "精析：" + (msDeep / 1000).toFixed(1) + " 秒完成，标注和精准度都还在", JSON.stringify(r));
  assert(!errs.length, "分析：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// 34.0: the report card asked for as the pass starts, and painted once it comes — even after the pass is over
await scenario("报告卡晚到", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  const held = { go: null, asked: 0 };
  await page.route(/chunk-reportcard\.js/, async (route) => { held.asked++; await new Promise((r) => { held.go = r; }); await route.continue(); });
  await openPgn(page, TRAP);
  assert(held.asked === 0, "报告卡晚到：没分析就不去取报告卡", held.asked);
  await press(page, "an-run");
  assert(await until(() => held.asked, 3000, 50) && await anBusy(page), "报告卡晚到：分析一开始就去取，不等它结束", held.asked);
  await until(async () => !(await anBusy(page)), 60000);
  const before = (await readAn(page)).acc;
  held.go();
  await cardIn(page);
  const after = (await readAn(page)).acc;
  assert(!before && /%/.test(after) && held.asked === 1, "报告卡晚到：分析结束之后才到，也照样画出来", JSON.stringify({ before, after, asked: held.asked }));
  assert(!errs.length, "报告卡晚到：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 11.0 U2: 复盘这局, one click to the moment that mattered ------------------
await scenario("复盘这局", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  // the trap played to its mate: 7...Nf3#
  await openPgn(page, TRAP.replace('[Result "*"]', '[Result "0-1"]').replace("7. Be2 *", "7. Be2 Nf3# 0-1"));
  const card = await page.evaluate(() => !document.getElementById("go-card").hidden && !!document.getElementById("go-analyse").offsetParent);
  assert(card, "复盘这局：将死之后结果卡在，「复盘这局」可按");
  const busy = () => page.evaluate(() => /停/.test(document.getElementById("an-run").textContent || ""));
  await page.click("#go-analyse");
  await until(busy, 3000, 50);
  await until(async () => !(await busy()), 60000);
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const cur = document.querySelector(".move-list .mlmove.current");
    const tag = cur && cur.querySelector(".mvtag");
    return { pos: (document.getElementById("replay-pos").textContent || "").trim(), tag: tag ? tag.textContent.trim() : "",
      tags: [...document.querySelectorAll(".move-list .mvtag")].map((e) => e.textContent.trim()) };
  });
  assert(/^\d+ \/ 14$/.test(r.pos) && !/^14 /.test(r.pos) && (r.tag === "??" || (r.tag === "?" && !r.tags.includes("??"))),
    "11.0 U2：「复盘这局」一次点击，分析完停在最重的那一手上，不在终局", JSON.stringify(r));
  assert(!errs.length, "复盘这局：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 4. 持续分析 --------------------------------------------------------------
await scenario("持续分析", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  const pressed = await setLive(page);
  const t0 = Date.now();
  const pv = await until(() => page.evaluate(() => {
    const el = document.getElementById("live-line");
    if (!el || el.hidden) return null;
    const chips = [...el.querySelectorAll(".pv-chip")].map((c) => c.textContent.trim()).filter(Boolean);
    return chips.length ? chips.join(" ") : null;
  }), 6000, 100);
  assert(pressed === "true" && !!pv, "持续分析：设置·高级里打开后 aria-pressed=true，回到棋盘 " + (Date.now() - t0) + "ms 内出现主变", pv);
  // …and it is a setting, saved with the others (openPage re-seeds the
  // settings on every load, so what is read is what the page wrote)
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}").liveOn);
  assert(kept === true, "持续分析：是一项设置，存在设置里（liveOn）", String(kept));
  const off = await setLive(page, false);
  const gone = await until(() => page.evaluate(() => { const el = document.getElementById("live-line"); return !el || el.hidden; }), 3000, 100);
  assert(off === "false" && !!gone, "持续分析：设置里关掉，引擎线收起", JSON.stringify({ off, gone }));
  assert(!errs.length, "持续分析：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 5. 棋谱库 ----------------------------------------------------------------
await scenario("棋谱库", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await page.click('#rail button[data-view="me"]').catch(() => {});
  await importVia(page, "#lib-import", LIB_PGN, "flows-lib.pgn");
  // the real path (v7-6-plan §6): type the name and go straight for 分析 —
  // the field's `change` fires on the way, as focus leaves it for the button
  await nameMe(page, "hxddh");
  const lib = () => libOf(page);
  let l = await lib();
  assert(l && l.games.length === 3, "棋谱库：三局进库", l && l.games.length);
  const t0 = Date.now();
  // the pass may already have started on its own when the names came in
  const running = await page.evaluate(() => /停/.test((document.getElementById("lib-analyse") || {}).textContent || ""));
  const visible = await page.isVisible("#lib-analyse");
  // did the click reach the button, and did the pass start? WebKit once lost
  // this click outright (the button kept its label, no toast, no search)
  await page.evaluate(() => {
    window.__libClicks = 0;
    document.addEventListener("click", (e) => {
      if (e.target && e.target.id === "lib-analyse") window.__libClicks++;
    }, true);
  });
  const started = () => until(() => page.evaluate(() =>
    /停/.test((document.getElementById("lib-analyse") || {}).textContent || "")), 3000, 100);
  let clicks = 0;
  if (!running && visible) {
    await page.click("#lib-analyse");
    clicks = 1;
    if (!(await started())) {
      console.log("棋谱库 · 第一下点击没有开始分析:", JSON.stringify(await page.evaluate(() => ({
        clicks: window.__libClicks, active: document.activeElement && document.activeElement.id,
        text: (document.getElementById("lib-analyse") || {}).textContent }))));
      await page.click("#lib-analyse");
      clicks = 2;
    }
  }
  assert(running || clicks === 1, "棋谱库：点一下「分析」就开始了", "点了 " + clicks + " 下");
  l = await until(async () => {
    const x = await lib();
    return x && x.games.every((g) => g.an) ? x : null;
  }, 120000, 500);
  const ms = Date.now() - t0;
  // what the page looked like, printed only when the pass did not finish —
  // the first WebKit run failed here with nothing to go on
  if (!l) {
    console.log("棋谱库 · 未完成时的页面:", JSON.stringify(await page.evaluate(() => {
      const b = document.getElementById("lib-analyse");
      const st = document.getElementById("lib-body");
      let x = null;
      try { x = window.__chess.library(); } catch (_) { /* shown as null */ }
      return {
        button: b ? { hidden: b.hidden, text: b.textContent.trim() } : null,
        status: st ? st.textContent.trim().slice(0, 300) : null,
        toasts: window.__toasts, go: window.__go,
        games: x ? x.games.map((g) => ({ an: !!g.an, unplayable: !!g.unplayable, side: g.side || null })) : null,
      };
    })), "running=" + running, "visible=" + visible);
  }
  const nulls = l ? l.games.map((g) => g.an.scalars.filter((s) => s == null).length) : [];
  assert(!!l && nulls.every((n) => n === 0) && l.games.every((g) => g.an.scalars.length === g.plies + 1),
    "棋谱库：三局 " + (ms / 1000).toFixed(1) + " 秒全部分析完，an.scalars 里没有 null", JSON.stringify(nulls));
  assert(!!l && l.games.every((g) => g.side), "棋谱库：打的名字在点「分析」的路上生效，三局都认领为我的");
  await page.waitForTimeout(500);
  await page.click("#lib-open");
  await page.waitForTimeout(300);
  const trap = (l || (await lib())).games.find((g) => /Nxf7/.test(g.sans));
  const go0 = await page.evaluate(() => window.__go);
  await page.click(`#lib-list button[data-lib="${trap.id}"]`);
  const c0 = Date.now();
  const tags = await until(() => page.evaluate(() => {
    const t = [...document.querySelectorAll(".move-list .mvtag")].map((e) => e.textContent.trim());
    return t.length ? t : null;
  }), 1000, 50);
  const go1 = await page.evaluate(() => window.__go);
  assert(!!tags && tags.some((t) => t === "?" || t === "??"),
    "棋谱库：点开那局，" + (Date.now() - c0) + "ms 内标注就在", JSON.stringify(tags));
  // 32.0: 「看对方怎么走」 may take one longer look at the one mistake no sentence
  // explains (retry.js shownLine: two positions, SHOW_MS). The pass over the game is not run again
  const asked = await page.evaluate((n) => window.__uci.filter((c) => /^go\b/.test(c)).slice(-n || 1e9), go1 - go0);
  assert(go1 - go0 <= 2 && (go1 === go0 || asked.every((c) => c === "go nodes 540000")),
    "棋谱库：打开时没有把全局重新分析(go " + go0 + " → " + go1 + ")", JSON.stringify(asked));
  assert(!errs.length, "棋谱库：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 6. 教学对练 --------------------------------------------------------------
await scenario("教学对练", async () => {
  const { ctx, page, errs } = await openPage({ mode: "learn" });
  // 卢塞纳：1K1k4/1P6/8/8/8/8/r7/2R5 w
  const found = await page.evaluate(() => {
    const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
    const r = rows.find((x) => /卢塞纳/.test(x.textContent || ""));
    if (r) r.click();
    return !!r;
  });
  assert(found, "教学对练：课程列表里有卢塞纳");
  await page.waitForTimeout(800);
  const occ = (sq) => page.evaluate((q) => {
    const c = document.getElementById("board"), g = c.getContext("2d");
    const step = c.width / 8, f = q.charCodeAt(0) - 97, rk = 8 - Number(q[1]);
    const d = g.getImageData(Math.round(f * step + step * 0.2), Math.round(rk * step + step * 0.2),
      Math.round(step * 0.6), Math.round(step * 0.6)).data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; lo = Math.min(lo, l); hi = Math.max(hi, l); }
    return hi - lo > 60;
  }, sq);
  const before = { d8: await occ("d8"), a2: await occ("a2") };
  await clickMove(page, "c1", "d1");
  const t0 = Date.now();
  // Black is in check from d1: the king leaves d8 or the a2 rook interposes
  const replied = await until(async () => !(await occ("d8")) || !(await occ("a2")), 15000, 250);
  assert(before.d8 && before.a2 && replied,
    "教学对练：卢塞纳 Rc1–d1+ 之后，引擎 " + (Date.now() - t0) + "ms 内应了一手", JSON.stringify(before));
  assert(!errs.length, "教学对练：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 7. 持续分析 + 棋谱库 (v7-6-plan §1a) -----------------------------------
// Live analysis on, then a library pass, then one step back on the board in
// the middle of it. Up to 7.5 that step re-armed `go infinite`, which took
// the engine's exclusive lock for good: the pass stopped at "17/23" and never
// moved again. Every game has to finish, and the live line has to come back.
await scenario("持续分析+棋谱库", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  await setLive(page);
  const livePv = () => page.evaluate(() => {
    const el = document.getElementById("live-line");
    return !!el && !el.hidden && el.querySelectorAll(".pv-chip").length > 0;
  });
  assert(!!(await until(livePv, 6000, 100)), "持续分析+棋谱库：持续分析先跑起来了");
  await page.click('#rail button[data-view="me"]');
  await importVia(page, "#lib-import", LIB_PGN, "flows-lib-live.pgn");
  await nameMe(page, "hxddh");
  await page.click("#lib-analyse");
  const lib = () => libOf(page);
  // mid-pass: wait for the first game to be filed, then step back one move
  const first = await until(async () => {
    const x = await lib();
    return x && x.games.some((g) => g.an) ? x : null;
  }, 40000, 200);
  const go0 = await page.evaluate(() => window.__go);
  await page.evaluate(() => document.getElementById("rep-prev").click());
  const t0 = Date.now();
  const l = await until(async () => {
    const x = await lib();
    return x && x.games.every((g) => g.an) ? x : null;
  }, 90000, 500);
  if (!l) {
    console.log("持续分析+棋谱库 · 卡住时:", JSON.stringify(await page.evaluate(() => ({
      button: (document.getElementById("lib-analyse") || {}).textContent,
      status: ((document.getElementById("lib-body") || {}).textContent || "").slice(0, 200),
      go: window.__go }))), "go0=" + go0);
  }
  assert(!!first && !!l, "持续分析+棋谱库：翻了一步之后，三局仍然全部分析完(" + ((Date.now() - t0) / 1000).toFixed(1) + "s)");
  // the pass is over and 持续分析 is still on: it picks up where the board is
  // — a fresh search, not the chips the pass left standing
  const back = await until(() => page.evaluate(() => {
    const idle = !/停/.test((document.getElementById("lib-analyse") || {}).textContent || "");
    const gos = window.__uci.filter((m) => /^go\b/.test(m));
    return idle && /^go infinite/.test(gos[gos.length - 1] || "");
  }), 8000, 150);
  const on = await page.getAttribute("#opt-live", "aria-pressed");
  assert(!!back && on === "true", "持续分析+棋谱库：分析跑完后持续分析自己接上");
  assert(!errs.length, "持续分析+棋谱库：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 8. 分析中不许改棋谱 (v7-6-plan §1b) -------------------------------------
// 存为变着 / 编辑注释 / a move on the board all change what the running pass
// is keyed on, and up to 7.5 one click threw a half-done 精析 away without a
// word. While it runs they are disabled (or refused, for the board); after
// it, they work again.
await scenario("分析中锁棋谱", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  const busy = () => page.evaluate(() => /停/.test(document.getElementById("an-run").textContent || ""));
  await press(page, "an-run");
  await until(busy, 3000, 50);
  await until(async () => !(await busy()), 60000);
  await neither(page, 6000);
  // (22.0 A1: the review opens on its first key moment — once its card's chunk
  // is in; this is about the last position, so wait for that and go back)
  await until(() => page.evaluate(() => !/^13 \//.test((document.getElementById("replay-pos").textContent || "").trim())), 5000, 100);
  await page.keyboard.press("End");
  await page.waitForTimeout(300);
  const state = () => page.evaluate(() => {
    const save = document.querySelector("#pv-line .pv-act");
    return { save: save ? save.disabled : null, plies: document.querySelectorAll(".move-list .mlmove:not(.mlgap)").length };
  });
  const before = await state();
  const kDeep = await page.evaluate(() => window.__toasts.length);
  await showDeep(page);
  await press(page, "an-deep");
  await until(busy, 3000, 50);
  // a couple of plies in, like the 7.5 walkthrough's 「停止 3/7」
  await until(() => page.evaluate(() => /停止 [3-9]/.test(document.getElementById("an-run").textContent || "")), 20000, 50);
  const during = await state();
  await page.click("#move-list .mlmenu");
  const menu = await page.evaluate(() => ({
    open: !document.getElementById("move-menu").hidden,
    note: document.getElementById("mm-note").disabled,
    del: document.getElementById("mm-delete").disabled,
  }));
  await page.keyboard.press("Escape").catch(() => {});
  await page.mouse.click(5, 5);
  // the pointer does not give up either: a board move is refused, and says why
  const k = await page.evaluate(() => window.__toasts.length);
  await clickMove(page, "e4", "e2");
  const refused = await until(() => page.evaluate((i) =>
    window.__toasts.slice(i).find((s) => /复盘进行中/.test(s)) || null, k), 2000, 100);
  const mid = await state();
  await until(async () => !(await busy()), 90000);
  const after = await state();
  const toasts = await page.evaluate((i) => window.__toasts.slice(i), kDeep);
  // 42.1: the card beside the board has the result; it is read out, and no toast lies over the curve
  const live = await page.evaluate(() => document.getElementById("board-live").textContent);
  assert(before.save === false, "分析中锁棋谱：分析完成后「存为变着」可点", JSON.stringify(before));
  assert(during.save === true && menu.open && menu.note && menu.del,
    "分析中锁棋谱：精析进行中「存为变着」「编辑注释」「删除分支」都不可点", JSON.stringify({ during, menu }));
  assert(!!refused && mid.plies === 13, "分析中锁棋谱：精析进行中在棋盘上走子被拒，并说明原因", JSON.stringify({ refused, mid }));
  assert(after.save === false && after.plies === 13 && /^复盘完成/.test(live) && !toasts.some((s) => /^复盘完成/.test(s)) &&
    !toasts.some((s) => /已存为变着/.test(s)),
    "分析中锁棋谱：精析照常跑完，之后「存为变着」又能点了", JSON.stringify({ after, live, toasts }));
  assert(!errs.length, "分析中锁棋谱：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 9. 分析结果存盘 (v7-6-plan §1c) -----------------------------------------
// A 分析 is 13 s of engine time on a 60-ply game. Up to 7.5 a reload threw it
// away, and so did loading the same game back from 对局历史. Both now put it
// back from storage — and without asking the engine for a single search.
await scenario("分析存盘", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  await runAn(page, "#an-run", 60000);
  const r0 = await readAn(page);
  assert(r0.tags.length > 0 && !!r0.acc, "分析存盘：先分析一遍", JSON.stringify(r0));
  await page.reload();
  await page.waitForTimeout(900);
  if (await page.isVisible("#pick-cancel")) await page.click("#pick-cancel");
  const r1 = await until(() => readAn(page).then((r) => (r.acc ? r : null)), 3000, 100);
  const go1 = await page.evaluate(() => window.__go);
  assert(!!r1 && r1.acc === r0.acc && r1.tags.join(",") === r0.tags.join(",") && go1 === 0 && !/停/.test(r1.btn),
    "分析存盘：刷新以后精准度和标注都还在，引擎一次没跑(go " + go1 + ")", JSON.stringify({ r0, r1 }));
  const kept = await page.evaluate(() => localStorage.getItem("chess.analyses"));
  assert(!errs.length, "分析存盘：页面没有报错", errs.join(" / "));
  await ctx.close();

  // 对局历史: a fresh profile holding only that store and a record of this game
  const stats = { v: 2, games: [{ id: "flows-h1", t: Date.now() - 60000, diff: "beginner", color: "b",
    result: "loss", moves: 13, pgn: TRAP, ending: "" }] };
  // pvp until the load: an ai board would offer the position to the engine
  // the moment it lands, before the record's colour is restored (the same
  // search 7.5 already made and cancelled) — that is not what is measured here
  const p2 = await openPage({ mode: "pvp" },
    { "chess.analyses": kept, "chess.stats": JSON.stringify(stats) });
  await p2.page.click('#rail button[data-view="me"]').catch(() => {});   // 9.0 S4: history is on 棋谱 (was 我的); 19.0 S1: on 我的 again
  const row = await until(() => p2.page.isVisible('#hist-body button[data-hist="0"]'), 3000, 100);
  if (row) await p2.page.click('#hist-body button[data-hist="0"]');
  const r2 = await until(() => readAn(p2.page).then((r) => (r.acc && r.tags.length ? r : null)), 3000, 100);
  const go2 = await p2.page.evaluate(() => window.__go);
  assert(!!r2 && r2.acc === r0.acc && r2.tags.join(",") === r0.tags.join(",") && go2 === 0,
    "分析存盘：从对局历史载入同一局，分析直接回来，引擎一次没跑(go " + go2 + ")", JSON.stringify({ row, r2 }));
  assert(!p2.errs.length, "分析存盘：对局历史这一步页面没有报错", p2.errs.join(" / "));
  await p2.ctx.close();
});

// --- 10. 精析回写棋谱库 (v7-6-plan §1c) ----------------------------------------
// 7.5: open a library game, 精析 it, and the library still said budget 200
// and the old accuracy. The deeper look now goes back to the entry the way
// 「再深一遍」 does, drills included (reviseMines).
await scenario("精析回写库", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" }, { "chess.mines": FAKE_MINES });
  const l0 = await libraryPass(page, "flows-lib-deep1.pgn");
  const trap0 = l0 && l0.games.find((g) => /Nxf7/.test(g.sans));
  const fake0 = (await minesOf(page)).some((m) => m.id === FAKE_DRILL.id);
  assert(!!trap0 && trap0.an.budget === 200 && fake0, "精析回写库：库分析完，那局 budget 200，300ms 的假题还在",
    JSON.stringify({ budget: trap0 && trap0.an.budget, fake0 }));
  // v10-0-plan T2: every drill the pass minted is owed a review at once
  const queued = await page.evaluate((fake) => {
    const ms = (JSON.parse(localStorage.getItem("chess.mines") || "null") || { list: [] }).list.filter((m) => m.id !== fake);
    const missed = (JSON.parse(localStorage.getItem("chess.puzzles") || "null") || {}).missed || {};
    return { n: ms.length, owed: ms.filter((m) => missed[m.id] && missed[m.id].due <= Date.now()).length };
  }, FAKE_DRILL.id);
  assert(queued.n > 0 && queued.owed === queued.n, "T2：库分析收进的错题都排进了复习、今天就到期", JSON.stringify(queued));
  await page.waitForTimeout(500);
  await page.click("#lib-open");
  await page.waitForTimeout(300);
  await page.click(`#lib-list button[data-lib="${trap0.id}"]`);
  await page.waitForTimeout(500);
  // 9.0 S5: was a click on the panel's 对局 tab; the panel is one page now,
  // and a loaded game should already be on the board — make sure of the view
  if ((await page.getAttribute("#app", "data-view")) !== "play") await page.click('#rail button[data-view="play"]');
  // 39.0: its White is the name on the player's own games, so it opens on the lesson; 精析 is in the report behind it
  await page.click("#ls-report");
  const ms = await runAn(page, "#an-deep", 90000);
  const shown = await readAn(page);
  const l1 = await libOf(page);
  const trap1 = l1.games.find((g) => g.id === trap0.id);
  const others = l1.games.filter((g) => g.id !== trap0.id).map((g) => g.an.budget);
  const pct = (shown.acc.match(/(\d+)%/g) || []).map((x) => Number(x.replace("%", "")));
  assert(trap1.an.budget === 400 && pct.length === 2 && pct[0] === trap1.an.acc.w && pct[1] === trap1.an.acc.b &&
    others.every((b) => b === 200),
    "精析回写库：精析 " + (ms / 1000).toFixed(1) + " 秒完成，库里那局 budget 200 → 400，精准度和界面一致，别的局不动",
    JSON.stringify({ budget: trap1.an.budget, acc: trap1.an.acc, shown: shown.acc, others }));
  const fake1 = (await minesOf(page)).some((m) => m.id === FAKE_DRILL.id);
  assert(!fake1, "精析回写库：回写走了 reviseMines，300ms 的假题被 400ms 撤回");
  assert(!errs.length, "精析回写库：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 11. 再深一遍 (v7-6-plan §6.2) ---------------------------------------------
await scenario("再深一遍", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" }, { "chess.mines": FAKE_MINES });
  const l0 = await libraryPass(page, "flows-lib-deep2.pgn");
  const trap0 = l0 && l0.games.find((g) => /Nxf7/.test(g.sans));
  await page.waitForTimeout(500);
  await page.click("#lib-open");
  await page.waitForTimeout(300);
  const k = await page.evaluate(() => window.__toasts.length);
  const t0 = Date.now();
  await page.click(`#lib-list button[data-lib-deep="${trap0.id}"]`);
  const l1 = await until(async () => {
    const x = await libOf(page);
    const g = x && x.games.find((e) => e.id === trap0.id);
    return g && g.an.budget === 400 ? x : null;
  }, 60000, 300);
  const done = await until(() => page.evaluate((i) =>
    window.__toasts.slice(i).find((s) => /精细复盘完/.test(s)) || null, k), 3000, 100);
  const g1 = l1 && l1.games.find((e) => e.id === trap0.id);
  assert(!!g1 && g1.an.scalars.every((x) => x != null) && g1.an.scalars.length === g1.plies + 1 && !!done,
    "再深一遍：" + ((Date.now() - t0) / 1000).toFixed(1) + " 秒按 400ms 重析完那一局，没有空洞，并报告结果", done);
  const fake1 = (await minesOf(page)).some((m) => m.id === FAKE_DRILL.id);
  assert(!fake1 && /撤销 [1-9]/.test(done || ""), "再深一遍：reviseMines 撤回了 300ms 的假题", done);
  assert(!errs.length, "再深一遍：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 12. 人机·高档 + 棋钟 (v7-6-plan §6.3) ---------------------------------------
// A clock caps the think time — since v8-0-plan B4 at a fortieth of what is
// left plus most of the increment (opponents.js thinkPlan), never past the
// rung's own. v8-1-plan T1: the UCI_Elo rungs search to their pick depth
// (expert: UCI_Elo 2570, depth 8; 13.0 made 中级 a Maia rung, and 31.0 §5.2
// made hard / hardplus Maia rungs too; 37.0 made them all: the Elo rung checked
// here is what expert falls back to without its net), so the one movetime rung left to cap is 不限档 (1.2 s); hard was
// 2200 at 900 ms through 8.0.
await scenario("人机高档棋钟", async () => {
  // Black's clock stands at 20 s with White to move, so it does not tick while
  // the engine boots (~10 s from a cold page here); the budget is then
  // 20000 / 40 = 500 ms, under 不限档's own 1200 (through 7.9: / 30 ≈ 666)
  const save = { v: 1, pgn: '[Event "flows"]\n[Result "*"]\n\n1. e4 e5 *', savedAt: Date.now(),
    clock: { tc: "3", w: 170000, b: 20000, started: true } };
  const hard = await openPage({ mode: "ai", difficulty: "extreme", humanColor: "w", timeControl: "3" },
    { "chess.save": JSON.stringify(save) });
  // the boot the page starts on its own for an ai game: wait for it to answer
  const ready = await until(() => hard.page.evaluate(() => window.__uci.includes("uci")), 30000, 200);
  await hard.page.waitForTimeout(3000);
  await clickMove(hard.page, "g1", "f3");
  const t0 = Date.now();
  const n = await until(() => plies(hard.page).then((p) => (p >= 4 ? p : 0)), 15000, 100);
  const uci = await hard.page.evaluate(() => window.__uci);
  const g = await savedAt(hard.page, 4, 3000);
  const clk = await hard.page.evaluate(() => (JSON.parse(localStorage.getItem("chess.save") || "{}").clock) || null);
  const ms = uci.filter((m) => /^go movetime/.test(m)).map((m) => Number(m.split(" ")[2]));
  assert(!!ready && n >= 4 && uci.includes("setoption name UCI_LimitStrength value false") && ms.length === 1 && ms[0] >= 450 && ms[0] <= 500,
    "人机高档棋钟：不限档、黑方钟上 20 秒，引擎满强度、压到 " + ms[0] + "ms(不是 1200)应着(" + (Date.now() - t0) + "ms)", JSON.stringify({ ready, n, uci }));
  assert(!!g && !!clk && clk.b < 20000 && clk.b > 15000 && clk.w <= 170000, "人机高档棋钟：引擎那一侧的钟在走", JSON.stringify(clk));
  assert(!hard.errs.length, "人机高档棋钟：页面没有报错", hard.errs.join(" / "));
  await hard.ctx.close();

  // 37.0: expert is a Maia rung too; without its net it is the Elo rung it was
  const normal = await openPage({ mode: "ai", difficulty: "expert", humanColor: "w", timeControl: "5+3" });
  await normal.page.route(/maia-3\.js/, (r) => r.fulfill({ status: 404, body: "" }));
  await clickMove(normal.page, "e2", "e4");
  const n2 = await until(() => plies(normal.page).then((p) => (p >= 2 ? p : 0)), 15000, 100);
  const uci2 = await normal.page.evaluate(() => window.__uci);
  // M3 review: a depth rung also carries the clock's ceiling (`go depth D movetime ceil`) so a
  // tight clock caps it; with 5+3 and a full clock that ceiling is seconds, never the binding limit
  const go2 = uci2.map((c) => /^go depth 8(?: movetime (\d+))?$/.exec(c)).find(Boolean);
  assert(n2 >= 2 && uci2.includes("setoption name UCI_Elo value 2570") && !!go2 && (go2[1] == null || Number(go2[1]) >= 2000) &&
    !uci2.some((c) => /^go movetime/.test(c)),
    "人机高档棋钟：expert 档、5+3 钟上时间充足，按 UCI_Elo 2570、搜到选着的第 8 层应着，钟给的上限不卡它（v8-1-plan T1）", JSON.stringify(uci2));
  assert(!normal.errs.length, "人机高档棋钟：expert 档页面没有报错", normal.errs.join(" / "));
  await normal.ctx.close();
});

// --- 13. multipv=3：分析与持续分析 (v7-6-plan §6.4) ------------------------------
await scenario("多主变", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp", multipv: 3 });
  await openPgn(page, TRAP);
  await runAn(page, "#an-run", 90000);
  // (22.0 A1: the review opens on its first key moment — once its card's chunk
  // is in; this is about the last position, so wait for that and go back)
  await until(() => page.evaluate(() => !/^13 \//.test((document.getElementById("replay-pos").textContent || "").trim())), 5000, 100);
  await page.keyboard.press("End");
  await page.waitForTimeout(300);
  // 7.8 §2: the review's desk — three rows numbered 1 2 3 (the principal line
  // is no longer a separate 「引擎主变」), each one line of text with a score box
  const desk = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el || el.hidden) return { rows: [] };
    return {
      head: (el.querySelector(".pv-head .pv-label") || {}).textContent || "",
      rows: [...el.querySelectorAll(".pv-row")].map((r) => {
        const box = r.querySelector(".pv-eval");
        const chip = r.querySelector(".pv-chip");
        return { no: r.querySelector(".pv-no").textContent, box: box.textContent, tip: box.title,
          dark: box.classList.contains("is-black"), h: r.getBoundingClientRect().height,
          chipH: chip ? chip.getBoundingClientRect().height : 0 };
      }),
    };
  }, sel);
  const rv = await desk("#pv-line");
  const uci = await page.evaluate(() => window.__uci);
  assert(rv.rows.length === 3 && uci.includes("setoption name MultiPV value 3"),
    "多主变：multipv=3 分析，最后一个局面下列出三条线", JSON.stringify(rv));
  const shapeOk = (d) => d.rows.length === 3 && d.rows.map((r) => r.no).join("") === "123" &&
    d.rows.every((r) => /^([+−]\d+\.\d|0\.0|#\d+)$/.test(r.box) && r.h > 0 && r.h < r.chipH * 1.6);
  assert(shapeOk(rv), "多主变：三条线编号 1/2/3，每条一行、左边一个分值框（+1.2 / −0.4 / #3）", JSON.stringify(rv.rows));
  assert(rv.rows.every((r) => /胜率 \d+%/.test(r.tip)), "多主变：胜率挪到分值框的悬停说明里", JSON.stringify(rv.rows.map((r) => r.tip)));
  assert(/深度 \d+/.test(rv.head), "多主变：深度写在分析台的标题行", rv.head);
  // the review's arrows: line 1 (or the mistake arrow standing in for it) and
  // the lighter ones, off the analysis
  const rvShapes = await page.evaluate(() => window.__chess.shapes().arrows.filter((a) => a.color === "E" || a.color === "e"));
  assert(rvShapes.length >= 1, "多主变：复盘时棋盘上有引擎的箭头", JSON.stringify(rvShapes));
  await setLive(page);
  const rows = await until(() => page.evaluate(() => {
    const el = document.getElementById("live-line");
    const n = el && !el.hidden ? [...el.querySelectorAll(".pv-row .pv-eval")].filter((b) => b.textContent).length : 0;
    return n === 3 ? n : 0;
  }), 6000, 100);
  assert(rows === 3, "多主变：持续分析同时显示三条线", rows);
  const lv = await desk("#live-line");
  assert(shapeOk(lv), "多主变：持续分析也是一行一条、带分值框", JSON.stringify(lv.rows));
  assert(/深度 \d+/.test(lv.head), "多主变：持续分析的标题行写着深度", lv.head);
  const live = await page.evaluate(() => window.__chess.shapes().arrows.filter((a) => a.color === "E"));
  assert(live.length === 1, "多主变：持续分析时棋盘上有第一条线的引擎箭头", JSON.stringify(live));
  // 「显示引擎箭头」 off: no engine arrow at all
  // 30.0 心智减法: the toggle is the review toolbar's 箭头, beside 实时引擎
  await press(page, "opt-engine-arrows");
  await page.waitForTimeout(300);
  const offArrows = await page.evaluate(() => window.__chess.shapes().arrows.filter((a) => a.color === "E" || a.color === "e"));
  assert(offArrows.length === 0, "多主变：关掉「显示引擎箭头」，棋盘上就没有引擎箭头", JSON.stringify(offArrows));
  // a chip in line 2 walks the board into that line
  const pinned = await page.evaluate(() => {
    const b = document.querySelector('#live-line .pv-row[data-line="1"] .pv-chip');
    if (!b) return null;
    b.click();
    return document.getElementById("preview-badge").hidden === false;
  });
  assert(pinned === true, "多主变：点第 2 条线里的一步，棋盘走进这条变化", pinned);
  assert(!errs.length, "多主变：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 14. 从 FEN 起始、黑先的对局 (v7-6-plan §6.5) --------------------------------
// The trap again, handed over after 1. e4: Black moves first and the list
// opens on "1. … e5". Every mark has to land on the move it judges — an
// off-by-one here moves White's blunders onto Black's replies.
await scenario("FEN黑先", async () => {
  const FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  const pgn = '[Event "flows"]\n[Site "-"]\n[Date "2026.09.25"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n' +
    '[SetUp "1"]\n[FEN "' + FEN + '"]\n\n1... e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 *\n';
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, pgn);
  const head = await page.evaluate(() => {
    const row = document.querySelector(".move-list .mlrow");
    return row ? { no: (row.querySelector(".mlnum") || {}).textContent, gap: !!row.querySelector(".mlgap") } : null;
  });
  assert((await plies(page)) === 12 && !!head && head.no === "1." && head.gap, "FEN黑先：12 半着，棋谱从「1. … e5」开始", JSON.stringify(head));
  await runAn(page, "#an-run", 60000);
  const r = await readAn(page);
  const sans = ["e5", "Nf3", "Nc6", "Bc4", "Nd4", "Nxe5", "Qg5", "Nxf7", "Qxg2", "Rf1", "Qxe4+", "Be2"];
  // data-i is the ply, 1-based: odd plies are Black's here. The accuracy is
  // the report card's headline now (v7-7-plan §5): each figure over its side
  const marked = r.tags.filter((x) => /\?$/.test(x)).map((x) => sans[parseInt(x, 10) - 1]);
  assert(marked.length > 0 && marked.some((s) => s === "Nxe5" || s === "Nxf7") && !!r.acc && /\d+%\s*白.*\d+%\s*黑/.test(r.acc),
    "FEN黑先：分析完，? / ?? 落在白方的 Nxe5 / Nxf7 上，双方精准度都有", JSON.stringify({ marked, acc: r.acc }));
  assert(!errs.length, "FEN黑先：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 15. 为什么 + 再试一次 (v7-8-plan §3) ---------------------------------------
// The walk-through game x02: 9. a3 walks into …Nxc2+, the knight hitting king
// and rook at once. The report has to say so — 捉双 and 车 — and 再试一次 from
// the position before 9. a3 has to mark a3 wrong and the engine's move right.
// The fixed-line version of the same sentence is in test-explain.mjs; this is
// the real engine's line reaching the page.
await scenario("为什么", async () => {
  const pgn = '[Event "flows"]\n[Site "-"]\n[Date "2026.09.26"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n\n' +
    "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7 7. Qf3+ Ke6 8. Nc3 Nb4 9. a3 Nxc2+ 10. Kd1 Nxa1 11. Nxd5 Kd6 *\n";
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, pgn);
  assert((await plies(page)) === 22, "为什么：导入 22 半着的对局", await plies(page));
  await runAn(page, "#an-run", 90000);
  // 9. a3 is ply 16 (0-based), data-i 17 in the move list
  const tag = await page.evaluate(() => {
    const b = document.querySelector('.move-list .mlmove[data-i="17"] .mvtag');
    return b ? b.textContent.trim() : "";
  });
  assert(tag === "?" || tag === "??", "为什么：9. a3 被标成 ? 或 ??", tag);
  const row = await page.evaluate(() => {
    const r = document.querySelector('.rv-moment[data-ply="16"]');
    return r ? { why: r.querySelector(".rv-mo-why").textContent, retry: !!r.querySelector(".rv-mo-retry") } : null;
  });
  assert(!!row && /捉双/.test(row.why) && /车/.test(row.why) && row.retry,
    "为什么：报告里 9. a3 的说明有「捉双」和「车」，旁边是「再试一次」", JSON.stringify(row));
  // on the move itself, under the engine line
  await openFullReport(page);
  await page.click('.rv-moment[data-ply="16"] .rv-mo-jump');
  await page.waitForTimeout(200);
  // 18.0 R4: said once — under the engine line, or by the 关键时刻 card
  // when it is on this move (both at once was the walkthrough's duplicate)
  const whyAt = () => page.evaluate(() => {
    const w = document.getElementById("why-line");
    const card = document.querySelector('#rv-km:not([hidden]) .km-card[data-ply="16"]');
    return { line: w && !w.hidden ? w.textContent : "", card: card ? card.textContent : "", folded: !!card && !card.querySelector(".km-why:not([hidden])") };
  });
  let at = await whyAt();
  // 21.0 T1: on the card, a move you can replay opens folded — the reason is
  // the answer — and 为什么 opens it
  if (at.card && at.folded) {
    assert(!/捉双/.test(at.line + at.card), "21.0 T1 为什么：能再试一次的这一步，理由先不说（它就是答案）", JSON.stringify(at));
    await page.click('#rv-km button[data-act="why"]');
    await page.waitForTimeout(200);
    at = await whyAt();
  }
  const said = at.line || at.card;
  assert(/捉双/.test(said) && /车/.test(said) && !(at.line && at.card),
    "为什么：光标停在 9. a3 上，这一句说一次（引擎线下面，或关键时刻卡片）", JSON.stringify(at));
  // 39.0: the report says the one thing once — its summary's sentence, and no second line under it
  assert(await page.evaluate(() => !document.getElementById("rv-work") && (document.body.innerText.match(/去学这一课|这盘就记一件事/g) || []).length === 0),
    "39.0：复盘栏不再把同一件事说第二遍");

  if (process.env.FLOWS_SHOTS) await page.screenshot({ path: process.env.FLOWS_SHOTS + "/why-line.png" });

  // 再试一次: a3 again is wrong
  await page.click('.rv-moment[data-ply="16"] .rv-mo-retry');
  await page.waitForTimeout(200);
  const box = await page.evaluate(() => {
    const b = document.getElementById("retry-box");
    return { shown: !!b && !b.hidden, pv: !document.getElementById("pv-line").hidden, ask: b ? b.textContent : "" };
  });
  assert(box.shown && !box.pv && /第 9 回合/.test(box.ask), "再试一次：出现练习框，问第 9 回合；引擎线收起（那是答案）", JSON.stringify(box));
  await clickMove(page, "a2", "a3");
  const wrong = await until(() => page.evaluate(() => {
    const v = document.querySelector("#retry-box .rt-verdict");
    return v && v.classList.contains("is-wrong") ? {
      best: (document.querySelector("#retry-box .rt-best .why-san") || {}).title || "",
      why: (document.querySelector("#retry-box .rt-why") || {}).textContent || "",
    } : null;
  }), 5000);
  // 19.0 T1: the first miss keeps the answer back — no best move, no arrow,
  // and two ways on: 再想想 and 看答案; 看答案 then gives the move and its reason
  assert(!!wrong && !wrong.best &&
    await page.evaluate(() => !!document.getElementById("rt-show") && /再想想/.test(document.getElementById("rt-again").textContent)),
    "19.0 T1 再试一次：再走 a3 判错，先不给答案，给「再想想」「看答案」", JSON.stringify(wrong));
  // …and what the move allows: the engine's reply, named
  const reply = await until(() => page.evaluate(() => { const e = document.querySelector("#retry-box .rt-reply"); return e ? e.textContent : null; }), 15000);
  assert(!!reply && /a3 之后，对方可以走 \S+/.test(reply), "19.0 T1 再试一次：走错时说这一步之后对方能走什么（「" + reply + "」）");
  await page.click("#rt-show");
  await page.waitForTimeout(150);
  const shown = await page.evaluate(() => ({
    best: (document.querySelector("#retry-box .rt-best .why-san") || {}).title || "",
    why: (document.querySelector("#retry-box .rt-why") || {}).textContent || "",
  }));
  Object.assign(wrong || {}, shown);
  assert(!!shown.best && /捉双/.test(shown.why), "再试一次：点「看答案」才给出引擎最佳和那一句", JSON.stringify(shown));
  if (process.env.FLOWS_SHOTS) await page.screenshot({ path: process.env.FLOWS_SHOTS + "/retry-wrong.png" });
  // …and the engine's move is right
  await page.click("#rt-again");
  await page.waitForTimeout(150);
  const g = new Chess("r1bq1b1r/ppp3pp/4k3/3np3/1nB5/2N2Q2/PPPP1PPP/R1B1K2R w KQ - 4 9");
  const mv = wrong ? g.move(wrong.best) : null;
  if (mv) await clickMove(page, mv.from, mv.to);
  const right = await until(() => page.evaluate(() => {
    const v = document.querySelector("#retry-box .rt-verdict");
    return !!v && v.classList.contains("is-right");
  }), 20000);
  assert(!!mv && right, "再试一次：走引擎最佳 " + (mv && mv.san) + " 判对");
  if (process.env.FLOWS_SHOTS) await page.screenshot({ path: process.env.FLOWS_SHOTS + "/retry-right.png" });
  await page.click("#rt-back");
  await page.waitForTimeout(200);
  const back = await page.evaluate(() => ({
    box: document.getElementById("retry-box").hidden,
    why: !document.getElementById("why-line").hidden || !!document.querySelector('#rv-km:not([hidden]) .km-card[data-ply="16"]'),
    sel: (document.querySelector(".move-list .mlmove.cur, .move-list .mlmove[aria-current]") || {}).dataset,
  }));
  assert(back.box && back.why, "再试一次：「回到复盘」回到 9. a3 这一手，说明还在", JSON.stringify(back));
  assert(!errs.length, "为什么：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 16. 再试一次，持续分析开着；升变 (Codex on #83) --------------------------------
// 1. Kf1?? lets …Rb2 win the b-pawn; 1. b8=Q+ was the move. With 持续分析 on,
// 再试一次 must stop it: its line is the answer, and `go infinite` holds the
// engine, so a move that needs checking would wait on it forever. And the
// right answer is a promotion, whose chooser has to stand in the b-file.
await scenario("再试一次·持续分析与升变", async () => {
  const FEN = "6k1/1P6/8/8/8/8/r7/6K1 w - - 0 1";
  const pgn = '[Event "flows"]\n[Site "-"]\n[Date "2026.09.26"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n' +
    '[SetUp "1"]\n[FEN "' + FEN + '"]\n\n1. Kf1 Rb2 2. Ke1 Rxb7 *\n';
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, pgn);
  await runAn(page, "#an-run", 60000);
  const tag = await page.evaluate(() => {
    const b = document.querySelector('.move-list .mlmove[data-i="1"] .mvtag');
    return b ? b.textContent.trim() : "";
  });
  assert(tag === "?" || tag === "??", "升变：1. Kf1 被标成 ? 或 ??", tag);
  await setLive(page);
  const liveUp = await until(() => page.evaluate(() => {
    const el = document.getElementById("live-line");
    return !!el && !el.hidden && /\d/.test(el.textContent);
  }), 8000);
  assert(liveUp, "持续分析：打开后有引擎线");
  await openFullReport(page);
  await page.click('.rv-moment[data-ply="0"] .rv-mo-retry');
  await page.waitForTimeout(300);
  const during = await page.evaluate(() => ({
    box: !document.getElementById("retry-box").hidden,
    live: !document.getElementById("live-line").hidden,
  }));
  assert(during.box && !during.live, "再试一次：持续分析的引擎线收起（那是答案）", JSON.stringify(during));
  // neither the mistake nor the best: this one goes to the engine
  await clickMove(page, "g1", "h1");
  const judged = await until(() => page.evaluate(() => {
    const v = document.querySelector("#retry-box .rt-verdict");
    return v && (v.classList.contains("is-right") || v.classList.contains("is-wrong")) ? v.className : null;
  }), 20000);
  assert(!!judged, "再试一次：持续分析开着，要引擎判的一步也能判完", judged || await page.evaluate(() => document.getElementById("retry-box").outerHTML.slice(0, 600)));
  await page.click("#rt-again");
  await page.waitForTimeout(150);
  await clickMove(page, "b7", "b8");
  await page.waitForTimeout(250);
  const promo = await page.evaluate(() => {
    const b = document.getElementById("board").getBoundingClientRect();
    const sz = b.width / 8;
    return [...document.querySelectorAll("#promo-modal button[data-p]")].map((x) => {
      const r = x.getBoundingClientRect();
      return { col: Math.round((r.left - b.left) / sz), row: Math.round((r.top - b.top) / sz), w: Math.round(r.width) };
    });
  });
  const inFile = promo.length === 4 && promo.every((p, i) => p.col === 1 && p.row === i && p.w > 10);
  assert(inFile, "再试一次：升变的四个棋子排在 b 列上", JSON.stringify(promo));
  await page.click('#promo-modal button[data-p="q"]');
  const right = await until(() => page.evaluate(() => {
    const v = document.querySelector("#retry-box .rt-verdict");
    return !!v && v.classList.contains("is-right");
  }), 20000);
  assert(right, "再试一次：b8=Q+ 判对");
  await page.click("#rt-back");
  await page.waitForTimeout(300);
  const after = await until(() => page.evaluate(() => {
    const el = document.getElementById("live-line");
    return !!el && !el.hidden;
  }), 8000);
  assert(after, "回到复盘：持续分析接着跑");
  assert(!errs.length, "再试一次·持续分析与升变：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 17. 持续分析：指着一步时，那一行不动 (Codex on #83) -----------------------
// The pointer on a chip shows that line on the board. A later depth used to
// rewrite the chip under it, and the board kept the old line: the two said
// different things until the pointer left. While a chip owns the preview its
// line stands still, like it does under a press; the head's depth still runs.
await scenario("持续分析·悬停", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, '[Event "flows"]\n[Site "-"]\n[Date "2026.09.26"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n\n' +
    "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. c3 d6 6. O-O O-O *\n");
  await setLive(page);
  const chip = '#live-line .pv-row[data-line="0"] .pv-chip';
  assert(!!(await until(() => page.evaluate((s) => !!document.querySelector(s), chip), 6000, 50)), "持续分析·悬停：引擎线出来了");
  await page.hover(chip);
  const read = () => page.evaluate(() => {
    const row = document.querySelector('#live-line .pv-row[data-line="0"]');
    const head = document.querySelector("#live-line .pv-label");
    const d = /(\d+)\s*$/.exec(head ? head.textContent : "");
    return { sans: [...row.querySelectorAll(".pv-chip")].map((b) => b.dataset.san).join(" "),
      depth: d ? Number(d[1]) : 0, badge: !document.getElementById("preview-badge").hidden };
  });
  const r0 = await read();
  let changed = null, last = r0;
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) {
    await page.waitForTimeout(100);
    last = await read();
    if (last.sans !== r0.sans && !changed) changed = last.sans;
  }
  assert(r0.badge && !changed, "持续分析·悬停：指着的那一行不变，棋盘上的预览和它一致", JSON.stringify({ r0, changed }));
  assert(last.depth > r0.depth, "持续分析·悬停：深度照样往上走", r0.depth + " → " + last.depth);
  // off the desk: the rows catch up
  await page.mouse.move(2, 2);
  await page.waitForTimeout(600);
  const after = await read();
  assert(!after.badge, "持续分析·悬停：移开之后预览撤掉", JSON.stringify(after));
  assert(!errs.length, "持续分析·悬停：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 18. 再试一次之后再分析，棋盘回到复盘 (Codex on #83) ------------------------
// 精析 replacing the record ends 再试一次 — the question was the old record's.
// The panel went, but the canvas had already drawn the attempt in that same
// commit and nothing drew it again: the board showed Kf1 while a click acted
// on the replay's position. What is on the canvas after the pass has to be
// what a fresh draw of the same state gives.
await scenario("再试一次·重新分析", async () => {
  const pgn = '[Event "flows"]\n[Site "-"]\n[Date "2026.09.26"]\n[White "hxddh"]\n[Black "rival"]\n[Result "*"]\n' +
    '[SetUp "1"]\n[FEN "6k1/1P6/8/8/8/8/r7/6K1 w - - 0 1"]\n\n1. Kf1 Rb2 2. Ke1 Rxb7 *\n';
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, pgn);
  await runAn(page, "#an-run", 60000);
  await openFullReport(page);
  await page.click('.rv-moment[data-ply="0"] .rv-mo-retry');
  await page.waitForTimeout(200);
  await clickMove(page, "g1", "f1");
  const wrong = await until(() => page.evaluate(() => !!document.querySelector("#retry-box .rt-verdict.is-wrong")), 5000);
  assert(wrong, "重新分析：再试一次里再走 Kf1，判错");
  await runAn(page, "#an-deep", 90000);
  await page.waitForTimeout(300);
  const shot = () => page.evaluate(() => document.getElementById("board").toDataURL());
  const a = await shot();
  const gone = await page.evaluate(() => document.getElementById("retry-box").hidden);
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.waitForTimeout(400);
  const b = await shot();
  assert(gone && a === b, "重新分析：练习框收起，棋盘上画的是复盘的局面，不是练习里走的那一步", JSON.stringify({ gone, same: a === b }));
  assert(!errs.length, "再试一次·重新分析：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// v8-0-plan B2: the same game analysed twice — two fresh pages, the second
// one's engine first sent through unrelated searches — gives the same
// numbers and the same grades. Through 7.9 (`go movetime`) it did not.
await scenario("复盘可复现", async () => {
  const one = async (dirty) => {
    const { ctx, page, errs } = await openPage({ mode: "pvp" });
    if (dirty) {
      await page.evaluate(async () => {
        for (const f of ["r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", "8/5pk1/6p1/8/3R4/6P1/5PKP/2r5 b - - 0 40"]) {
          await window.__chess.engine.analyze(f, 150, { multipv: 4 });
        }
      });
    }
    await openPgn(page, TRAP);
    const ms = await runAn(page, "#an-run", 90000);
    const an = await page.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem("chess.analyses") || "null");
      const e = kept && kept.list && kept.list[kept.list.length - 1];
      return e ? { v: e.an.v, scalars: e.an.scalars, grades: e.an.grades, tags: e.an.tags, deep: e.an.deep } : null;
    });
    const uci = await page.evaluate(() => window.__uci || []);
    await ctx.close();
    return { an, ms, errs, uci };
  };
  const a = await one(false), b = await one(true);
  assert(!!a.an && a.an.v === 2 && Array.isArray(a.an.grades) && a.an.grades.every((g) => typeof g === "string"),
    "复盘可复现：分析存下的是新方法（v 2），每一手都有分级", JSON.stringify(a.an && a.an.grades));
  assert(!!b.an && JSON.stringify(a.an.scalars) === JSON.stringify(b.an.scalars) && JSON.stringify(a.an.grades) === JSON.stringify(b.an.grades),
    "复盘可复现：同一局两遍（第二遍前引擎先搜过别的局面），逐点评估与分级完全相同",
    JSON.stringify({ a: a.an && a.an.grades, b: b.an && b.an.grades }));
  assert(a.an.deep && a.an.deep.length > 0 && a.uci.some((c) => /^go nodes \d+$/.test(c)) && !a.uci.some((c) => /^go movetime/.test(c)),
    "复盘可复现：搜索是定节点（go nodes），有着法被加深", JSON.stringify({ deep: a.an.deep }));
  console.log("  分析 TRAP（13 手）用时 " + (a.ms / 1000).toFixed(1) + " s / " + (b.ms / 1000).toFixed(1) + " s");
  assert(!a.errs.length && !b.errs.length, "复盘可复现：页面没有报错", a.errs.concat(b.errs).join(" / "));
});

// --- v8-0-plan B4：对手阶梯、角色、认输与提和、你的等级分、棋钟节奏 --------------
// 红（7.9）：新对局对话框里没有角色卡，对阵条上是「Stockfish」；引擎输定了也
// 走到被将死为止，从不提和；人机对局不计等级分；有棋钟时引擎照样几百毫秒就应。

/** A white move after which Black has nothing to take and the game goes on. */
/** a position without its move counters: what threefold repetition compares */
const posKey = (fen) => fen.split(" ").slice(0, 4).join(" ");
/** the positions `g` has been through, from its set-up position, and how often */
function seenPositions(g) {
  const h = new Chess(g.header().FEN || undefined);
  const out = new Map([[posKey(h.fen()), 1]]);
  const add = () => { const k = posKey(h.fen()); out.set(k, (out.get(k) || 0) + 1); };
  for (const san of g.history()) { h.move(san); add(); }
  return out;
}
function quietMove(g) {
  // a position not seen yet first: always the first quiet move shuffles one
  // piece to and fro, and a threefold repetition ends a game the test wants
  // to keep playing (WebKit's replies got there before the second draw offer).
  // The reply counts too: in the bare bishops ending the engine's bishop
  // shuffles, and a fresh move of ours still let its reply make a position
  // the third time (Chromium, 「再过十手」: over at halfmove 74) — so no move
  // after which some reply would repeat a position a third time
  const seen = seenPositions(g);
  const third = (h) => h.moves({ verbose: true }).some((r) => {
    const x = new Chess(h.fen());
    x.move(r);
    return (seen.get(posKey(x.fen())) || 0) >= 2;
  });
  for (const fresh of [true, false]) for (const m of g.moves({ verbose: true })) {
    if (m.captured || m.promotion) continue;
    const h = new Chess(g.fen());
    h.move(m);
    if (h.game_over() || h.moves({ verbose: true }).some((x) => x.captured)) continue;
    if (fresh && seen.has(posKey(h.fen()))) continue;
    if ((seen.get(posKey(h.fen())) || 0) >= 2 || third(h)) continue;
    return m;
  }
  // nothing that quiet (a knight loose among the pawns): any move that
  // neither captures nor ends the game — White is a queen and more ahead
  const ok = (m) => { const h = new Chess(g.fen()); h.move(m); return !h.game_over(); };
  return g.moves({ verbose: true }).find((m) => !m.captured && !m.promotion && ok(m)) ||
    // in check with only captures to answer it (a knight checking a boxed-in
    // king): take — the game has to go on for the scenario to reach its point
    g.moves({ verbose: true }).find((m) => !m.promotion && ok(m)) || null;
}

/** Play quiet white moves against the engine until `stop()` says so. */
async function playQuietly(page, stop, maxMoves) {
  for (let i = 0; i < maxMoves; i++) {
    if (await stop()) return true;
    // the engine may still be on its move: wait for White's turn (or the end)
    const g = await until(async () => {
      const x = await savedGame(page);
      return x.turn() === "w" || x.game_over() || (await stop()) ? x : null;
    }, 15000, 150) || await savedGame(page);
    if (await stop()) return true;
    // why a run gives up is printed always: CI is where it happens (#89)
    if (g.turn() !== "w" || g.game_over()) { console.log("  playQuietly stops at move " + i + ": turn " + g.turn() + ", over " + g.game_over() + ", " + g.fen()); return false; }
    const m = quietMove(g);
    if (!m) { console.log("  no quiet move:", g.fen()); return !!(await stop()); }
    const n0 = g.history().length;
    await clickMove(page, m.from, m.to);
    await until(async () => (await stop()) || (await savedGame(page)).history().length >= n0 + 2, 15000, 150);
  }
  return !!(await stop());
}

const setupSave = (fen) => JSON.stringify({ v: 1, savedAt: Date.now(),
  pgn: '[Event "flows"]\n[SetUp "1"]\n[FEN "' + fen + '"]\n[Result "*"]\n\n*' });

await scenario("对手角色", async () => {
  // (32.0: a persona picked — 跟着我的水平 would open on somebody weak for a player it knows nothing of)
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "normal", humanColor: "w", oppAuto: false });
  await page.click("#idle-new");
  await page.waitForTimeout(400);
  const dialog = () => page.evaluate(() => ({
    open: document.getElementById("newgame-modal").classList.contains("show"),
    cards: [...document.querySelectorAll("#op-grid .op-card")].map((b) => ({
      id: b.dataset.op, shown: !b.hidden && !!b.offsetParent, name: b.querySelector(".op-name").textContent.trim(),
      rating: Number(b.querySelector(".op-rating").textContent), style: b.querySelector(".op-style").textContent.trim(),
      av: !!b.querySelector(".op-av svg"), on: b.classList.contains("active") })),
    focus: document.activeElement && document.activeElement.dataset.op,
    seg: !!document.getElementById("op-seg"),
  }));
  const dlg = await dialog();
  const shownIds = (d) => d.cards.filter((c) => c.shown).map((c) => c.id);
  // v8-1-plan T1: one card per rung
  assert(dlg.open && dlg.cards.length >= 18 && dlg.cards.every((c) => c.name && c.av && c.rating > 0 && c.style),
    "对手角色：新对局对话框里每档一张角色卡，每张有头像、名字、等级分和风格", JSON.stringify(dlg.cards.slice(0, 3)));
  assert(dlg.cards.every((c, i) => i === 0 || c.rating > dlg.cards[i - 1].rating), "对手角色：等级分从弱到强排",
    dlg.cards.map((c) => c.rating).join(","));
  // 33.0: all of them are on the page, in ladder order (five around the pick
  // through 32.0, the rest behind 全部 21 位对手)
  const mid = shownIds(dlg);
  assert(!dlg.seg && mid.length === 21 && dlg.cards.find((c) => c.id === "sol").on,
    "对手角色（33.0）：没有分段，21 位全在，当前对手（中级·索尔）亮着", mid.join(","));
  assert(dlg.cards.filter((c) => c.on).length === 1 && dlg.focus === dlg.cards.find((c) => c.on).id,
    "对手角色：空棋盘的「新局」打开时，当前的角色亮着、焦点在它上面", JSON.stringify({ focus: dlg.focus }));
  // a card by keyboard: focus it, Space (Enter in this dialog is 开始); nothing
  // moves under the pick, and focus stays on the card
  await page.focus('#op-grid .op-card[data-op="ivy"]');
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  const top = await dialog();
  // 24.0 (review-23.0 W7): a card is picked where it is
  assert(top.cards.find((c) => c.id === "ivy").on && shownIds(top).join() === mid.join() && top.focus === "ivy",
    "对手角色（24.0 W7）：键盘空格选艾薇，卡片原地不动，焦点留在她身上", JSON.stringify({ shown: shownIds(top), focus: top.focus }));
  const who = () => page.evaluate(() => ({ name: document.getElementById("op-pick").textContent.trim(), face: !!document.querySelector("#ng-face svg") }));
  await page.click('#op-grid .op-card[data-op="lina"]');
  await page.waitForTimeout(150);
  const w = await who();
  assert(/莉娜/.test(w.name) && w.face && (await dialog()).cards.find((c) => c.id === "lina").on,
    "对手角色（33.0）：点莉娜，左边是她的头像和名字，她的卡亮着", JSON.stringify(w));
  await page.click("#ng-start");
  await page.waitForTimeout(600);
  const st = await page.evaluate(() => ({
    s: JSON.parse(localStorage.getItem("chess.settings") || "{}"),
    role: document.getElementById("black-role").textContent.trim(),
    level: document.getElementById("black-level").textContent.trim(),
    hello: document.getElementById("op-hello").hidden ? "" : document.getElementById("op-hello").textContent.trim(),
    card: document.getElementById("idle-name").textContent.trim(),
    face: !!document.querySelector(".pstrip.at-top svg"),
  }));
  assert(st.s.difficulty === "learner" && st.s.personaId === "principled" && st.role === "莉娜" && /练习 \d+ · 重原则/.test(st.level),
    "对手角色：选莉娜 = 练习档 × 重原则，对阵条写着名字、档位、等级分和风格", JSON.stringify(st));
  // 27.0 (review-26.0 §5.4): a persona picked is a persona kept — 跟着我的水平 off
  assert(st.s.oppAuto === false, "对手角色（27.0）：点了一位对手，「跟着我的水平」就关了", JSON.stringify({ oppAuto: st.s.oppAuto }));
  // v11-0-plan P: the card names her once, beside her face; the line is hers alone
  assert(st.card === "莉娜" && st.face && st.hello && !/^莉娜/.test(st.hello), "对手角色：开局前，空棋盘的右栏是她的名字和开场白，头像在棋盘上方", JSON.stringify(st));
  await page.evaluate(() => { window.__uci = []; });
  // h3, not e4: 31.0 gave a styled opponent an opening book, and it answers e4
  // from it, with no engine at all, whenever its chunk is here in time
  await clickMove(page, "h2", "h3");
  const n = await until(() => plies(page).then((p) => (p >= 2 ? p : 0)), 20000, 150);
  const uci = await page.evaluate(() => window.__uci);
  // 19.0 T5: 练习 is a Maia rung — the net draws the move; Stockfish only
  // scores the few moves a person might play (32.0 `slip`: depth 6, only
  // those moves; the same look serves the resign and draw rules)
  const hm = await page.evaluate(() => window.__chess.engine.human());
  assert(n >= 2 && uci.some((c) => /^go depth 6 nodes 250000 searchmoves( [a-h][1-8][a-h][1-8]){2,14}$/.test(c)) && !uci.includes("go depth 2") && hm && hm.fails === 0 && hm.ms > 0,
    "对手角色：练习档由 Maia 落子（引擎只给人会走的那几着打分）并应着", JSON.stringify({ uci: uci.filter((c) => /^go|MultiPV/.test(c)), hm }));
  assert(!errs.length, "对手角色：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("引擎认输", async () => {
  // White's whole army against a king: the engine's own search says lost from
  // the first move, and after ten of its moves (opponents.js: sustained, not a
  // first-move verdict) it resigns. 42.1: it had a knight and two pawns, and
  // White here neither takes nor guards — in one run of many the knight ate
  // the army, +65 to level in sixteen moves, and there was nothing to resign
  const fen = "4k3/8/8/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1";
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" },
    { "chess.save": setupSave(fen) });
  const resigned = () => page.evaluate(() => (JSON.parse(localStorage.getItem("chess.save") || "{}").resigned) || null);
  const ok = await playQuietly(page, resigned, 16);
  const after = await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem("chess.stats") || "{}");
    const last = (st.games || []).slice(-1)[0] || null;
    const card = document.getElementById("go-card");
    return { last, rating: st.rating || null, card: card && !card.hidden ? card.textContent.replace(/\s+/g, " ").trim() : "",
      say: document.getElementById("go-say").hidden ? "" : document.getElementById("go-say").textContent.trim(),
      rate: document.getElementById("go-rating").hidden ? "" : document.getElementById("go-rating").textContent.trim() };
  });
  assert(ok && (await resigned()) === "b", "引擎认输：输定了的一方（黑，引擎）认输，不再拖到被将死",
    // what the rule had to go on: was the opponents module there, and what each search said
    ok ? "" : JSON.stringify({ ok, module: await page.evaluate(() => !!window.CHESS_OPPONENTS), scores: await page.evaluate(() => window.__scores), errs }));
  assert(!!after.last && after.last.result === "win" && after.last.ending === "resigned" && /认输/.test(after.card),
    "引擎认输：记为你赢、对方认输，结果卡上写着", JSON.stringify({ last: after.last && { r: after.last.result, e: after.last.ending }, card: after.card }));
  // a position set up by hand is not a rated game (#89 review): recorded, not rated
  assert(!after.rating && after.last.unrated === "setup" && !Number.isFinite(after.last.ra) && after.rate === "",
    "引擎认输：摆出来的局面，记战绩但不计等级分，结果卡上也没有分数行", JSON.stringify({ rate: after.rate, ra: after.last && after.last.ra, u: after.last && after.last.unrated }));
  assert(/^皮普：我少了 \d+ 分的子力，这盘认输。$/.test(after.say), "引擎认输：角色的终局一句只说事实", after.say);
  // restart: the ending is still the engine's resignation
  await page.reload();
  await page.waitForTimeout(1200);
  const card2 = await page.evaluate(() => document.getElementById("go-reason").textContent.trim());
  assert(/黑方认输/.test(card2), "引擎认输：重开之后，结果仍是黑方认输", card2);
  assert(!errs.length, "引擎认输：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("领先时提和先问", async () => {
  // 19.0 T5: +6.7 up, an offered draw was simply accepted — a queen and a
  // rook up now (twenty quiet king moves in, so the offer is allowed), the
  // app asks first; 继续下 keeps the game, the second time it is a draw
  const save = JSON.stringify({ v: 1, savedAt: Date.now(), pgn: '[Event "flows"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/R3K2Q w - - 0 1"]\n[Result "*"]\n\n' +
    "1. Kf1 Kd8 2. Kg1 Ke8 3. Kg2 Kd8 4. Kf2 Ke8 5. Ke2 Kd8 6. Kd2 Ke8 7. Kd1 Kd8 8. Kc1 Ke8 9. Kb1 Kd8 10. Kc2 Ke8 *" });
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": save });
  await page.waitForTimeout(800);
  const ask = async () => {
    await page.evaluate(() => document.getElementById("btn-offerdraw").click());
    await page.waitForFunction(() => document.getElementById("confirm-modal").classList.contains("show"), null, { timeout: 15000 }).catch(() => {});
    return page.evaluate(() => document.getElementById("confirm-modal").classList.contains("show") ? document.getElementById("confirm-message").textContent : "");
  };
  const asked = await ask();
  assert(/优势很大/.test(asked), "领先时提和先问：领先 5 分以上，先问一句", asked);
  await page.click("#confirm-cancel");
  await page.waitForTimeout(500);
  const live = await page.evaluate(() => !(JSON.parse(localStorage.getItem("chess.save") || "{}").drawAgreed));
  assert(live, "领先时提和先问：点「继续下」，这局接着下");
  await ask();
  await page.click("#confirm-ok");
  await page.waitForTimeout(800);
  const drawn = await page.evaluate(() => !!(JSON.parse(localStorage.getItem("chess.save") || "{}").drawAgreed));
  assert(drawn, "领先时提和先问：确认之后才是和棋");
  assert(!errs.length, "领先时提和先问：页面没有报错", errs.join(" / "));
  await ctx.close();
});

/** The last stats record, the stored rating and the result card's two lines. */
const filedOf = (page) => page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem("chess.stats") || "{}");
  const last = (st.games || []).slice(-1)[0] || null;
  const shown = (id) => (document.getElementById(id).hidden ? "" : document.getElementById(id).textContent.trim());
  return { n: (st.games || []).length, rating: st.rating || null, rate: shown("go-rating"), say: shown("go-say"),
    last: last && { r: last.result, diff: last.diff, style: last.style, ra: last.ra, unrated: last.unrated || null } };
});

/** A game from the standard start, one move short of Scholar's mate (Qxf7#). */
const scholarSave = () => JSON.stringify({ v: 1, savedAt: Date.now(),
  pgn: '[Event "flows"]\n[Result "*"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *' });

/** Resign the game on the board, through the confirmation. */
async function resign(page) {
  await page.evaluate(() => document.getElementById("btn-resign").click());
  await page.waitForTimeout(300);
  await page.click("#confirm-ok");
  await page.waitForTimeout(600);
}

// --- 27.0 §5.1: 自动复盘 ------------------------------------------------------
// A game against the engine ends and nobody presses anything: the quick scan
// runs, the record gets its accuracy and `mx`, the bar says the outcome and
// its 复盘这局 opens the review without a second pass. A new game started
// while the pass runs stops it at once, silently, nothing half-filed. Off in
// 设置, nothing runs.
await scenario("自动复盘", async () => {
  const lastRec = (page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("chess.stats") || "null"); return s && s.games.length ? s.games[s.games.length - 1] : null; });
  const busy = (page) => page.evaluate(() => /停/.test(document.getElementById("an-run").textContent || ""));
  {
    // 42.0: nobody is at the board to read the bar: the toast says it
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": scholarSave() });
    await page.waitForTimeout(800);
    await clickMove(page, "h5", "f7");
    await page.click('#rail button[data-view="home"]');
    const said = await until(() => page.evaluate(() => window.__toasts.find((x) => /复盘完成/.test(x)) || null), 30000);
    assert(!!said && !errs.length, "42.0：复盘跑完时人在别的页，提示照说「复盘完成」（" + said + "）", errs.join(" / "));
    await ctx.close();
  }
  {
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": scholarSave() });
    await page.waitForTimeout(800);
    await clickMove(page, "h5", "f7"); // Qxf7#
    const rec = await until(async () => { const r = await lastRec(page); return r && Array.isArray(r.mx) ? r : null; }, 30000);
    assert(!!rec && rec.result === "win" && Number.isFinite(rec.acc) &&
      rec.mx.every((x) => Array.isArray(x) && x.length === 2 && Number.isInteger(x[0]) && x[0] % 2 === 0 && (x[1] === null || typeof x[1] === "string")),
      "27.0 §5.1：下完不按任何按钮，自动复盘把精准度和 mx（[半回合, 母题]，只记自己的 ? / ??）写进这局的记录", JSON.stringify(rec && { acc: rec.acc, mx: rec.mx }));
    await until(async () => !(await busy(page)), 10000);
    await page.waitForTimeout(300);
    const bar = await page.evaluate(() => ({ reason: document.getElementById("go-reason").textContent, btn: !!document.getElementById("go-analyse").offsetParent, label: document.getElementById("go-analyse").textContent.trim(),
      view: document.getElementById("eval-curve").getAttribute("aria-valuenow"), toasts: window.__toasts.slice() }));
    assert(/已复盘/.test(bar.reason) && bar.btn && bar.label === "完整报告" /* nothing to stop at in it; 「看复盘」 where there is */ && !bar.toasts.some((x) => /复盘完成/.test(x)), // 42.0: the bar says it, so no toast over it; from another page it is said (next)
      "27.0 §5.1：结果出来时，终局条上写着「已复盘」，按钮成了「完整报告」（" + bar.reason + "）", JSON.stringify(bar));
    const go0 = await page.evaluate(() => window.__go);
    await page.click("#go-analyse");
    await page.waitForTimeout(800);
    const opened = await page.evaluate(() => ({ go: window.__go, busy: /停/.test(document.getElementById("an-run").textContent || ""), wrap: !document.getElementById("eval-wrap").hidden }));
    assert(opened.wrap && !opened.busy && opened.go === go0, "27.0 §5.1：点「复盘这局」直接打开复盘，不再跑第二遍（" + JSON.stringify({ go0, ...opened }) + "）");
    assert(!errs.length, "自动复盘：页面没有报错", errs.join(" / "));
    await ctx.close();
  }
  {
    // the record field the learner model reads (§5.3): the trap's 4. Nxe5? and
    // 5. Nxf7?? are White's, plies 6 and 8 — the player's own, nothing of Black's
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": JSON.stringify({ v: 1, savedAt: Date.now(), pgn: TRAP }) });
    await page.waitForTimeout(800);
    await resign(page);
    const rec = await until(async () => { const r = await lastRec(page); return r && Array.isArray(r.mx) ? r : null; }, 40000);
    const plyList = rec ? rec.mx.map((x) => x[0]) : [];
    assert(!!rec && rec.result === "loss" && plyList.includes(8) && plyList.every((k) => k % 2 === 0) &&
      rec.mx.every((x) => x[1] === null || typeof x[1] === "string"),
      "27.0 §5.1：认输的那局，mx 记下自己的失着（含 5. Nxf7?? = 第 8 个半回合）", JSON.stringify(rec && rec.mx));
    assert(!errs.length, "自动复盘（mx）：页面没有报错", errs.join(" / "));
    await ctx.close();
  }
  {
    // the yield: resign a longer game, and start the next one while the pass runs
    const save = JSON.stringify({ v: 1, savedAt: Date.now(), pgn: TRAP });
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": save });
    await page.waitForTimeout(800);
    await resign(page);
    const ran = await until(() => busy(page), 8000, 50);
    assert(ran, "27.0 §5.1：认输之后，自动复盘在后台开始");
    // the button, not N: under load a key can land while the resign dialog is still closing
    await page.evaluate(() => document.getElementById("btn-new").click());
    await page.waitForSelector("#ng-start", { state: "visible", timeout: 10000 });
    // timed in the page, from the click reaching 开始 to the button letting go:
    // Playwright's own click took ~1 s on WebKit while the pass ran (3+ s on CI),
    // and a stopwatch around it timed the harness, not the yield
    await page.evaluate(() => {
      window.__yield = { at: null, freed: null };
      document.getElementById("ng-start").addEventListener("click", () => { window.__yield.at = performance.now(); }, { capture: true, once: true });
      const b = document.getElementById("an-run");
      new MutationObserver(() => { if (window.__yield.at != null && window.__yield.freed == null && !/停/.test(b.textContent || "")) window.__yield.freed = performance.now(); })
        .observe(b, { childList: true, characterData: true, subtree: true });
    });
    await page.click("#ng-start");
    const stopped = await until(async () => !(await busy(page)), 5000, 50);
    const y = await page.evaluate(() => window.__yield);
    const took = y.at != null && y.freed != null ? Math.round(y.freed - y.at) : y.at != null && stopped ? 0 : Infinity;
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({ toasts: window.__toasts.slice(), plies: document.querySelectorAll(".move-list .mlmove:not(.mlgap)").length }));
    const filed = await lastRec(page);
    assert(stopped && took < 1500 && after.plies === 0, "27.0 §5.1：开始下一盘，自动复盘立刻让路（" + took + " ms）");
    assert(!!filed && filed.result === "loss" && !("mx" in filed) && !Number.isFinite(filed.acc) && !after.toasts.some((x) => /保留前|已停止|复盘完成/.test(x)),
      "27.0 §5.1：让路的那一遍什么都不留下、什么都不说", JSON.stringify({ filed: filed && { acc: filed.acc, mx: filed.mx }, toasts: after.toasts }));
    // …and the engine is the game's again: the reply comes
    await clickMove(page, "e2", "e4");
    const reply = await until(() => plies(page).then((n) => n >= 2), 15000);
    assert(reply, "27.0 §5.1：让路之后，对局引擎照常应着");
    assert(!errs.length, "自动复盘（让路）：页面没有报错", errs.join(" / "));
    await ctx.close();
  }
  {
    // 设置 · 下完自动复盘, off: the switch persists, and nothing runs
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": scholarSave() });
    await page.waitForTimeout(800);
    const was = await page.getAttribute("#opt-auto-review", "aria-pressed");
    await page.evaluate(() => document.getElementById("opt-auto-review").click());
    const now = await page.getAttribute("#opt-auto-review", "aria-pressed");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}").autoReview);
    assert(was === "true" && now === "false" && saved === false, "27.0 §5.1：设置里「下完自动复盘」默认开，点一下关掉并记住（" + [was, now, saved] + "）");
    await clickMove(page, "h5", "f7");
    await page.waitForTimeout(4000);
    const r = await lastRec(page);
    assert(!!r && r.result === "win" && !("mx" in r) && !(await busy(page)), "27.0 §5.1：关掉之后，下完不自动复盘", JSON.stringify(r && { acc: r.acc, mx: r.mx }));
    assert(!errs.length, "自动复盘（关）：页面没有报错", errs.join(" / "));
    await ctx.close();
  }
});

await scenario("你将死引擎", async () => {
  // #89 review: a position set up by hand (FEN, the editor) is recorded
  // but not rated — mating from it says nothing about the player's level
  const fen = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";
  const one = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": setupSave(fen) });
  await one.page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  await clickMove(one.page, "a1", "a8");
  await one.page.waitForTimeout(600);
  const set = await filedOf(one.page);
  assert(set.last && set.last.r === "win" && set.last.unrated === "setup" && !Number.isFinite(set.last.ra) && !set.rating && set.rate === "",
    "你将死引擎：摆出来的局面将死它，记为你赢，但不计等级分", JSON.stringify(set));
  assert(!one.errs.length, "你将死引擎（摆局）：页面没有报错", one.errs.join(" / "));
  await one.ctx.close();
  // Codex #89: a human move that ends the game files the rating after the
  // move's own sync(); with the opponents chunk already here that filing is
  // synchronous, and the result card must still show the rating line
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" },
    { "chess.save": scholarSave() });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  const ready = await page.evaluate(() => !!window.CHESS_OPPONENTS);
  await clickMove(page, "h5", "f7");
  await page.waitForTimeout(600);
  const after = await filedOf(page);
  assert(ready && after.last && after.last.r === "win" && after.last.diff === "beginner" && Number.isFinite(after.last.ra),
    "你将死引擎：记为你赢，计入人机等级分", JSON.stringify({ ready, last: after.last }));
  // 10.0 M0 / 28.0 M0: a provisional rating has no 「本局 +305」 jump (may carry 跟着我的水平's next opponent)
  assert(/^你的水平 约 \d+–\d+(?: · 接下来换成 .+)?$/.test(after.rate), "你将死引擎 / 22.0 B1：结果卡当场写着「你的水平」（不等下一次重画；还没准时是一段，32.0），暂定不写本局的跳幅，也不再带近期表现分", after.rate);
  // Codex #89: clearing the statistics takes the filing off the result card too
  // (9.0 S5: Ctrl+, opens the settings page; 清除统计 is in its 数据 category,
  // and the rail, not the window's ×, goes back to the board)
  await page.keyboard.press("Control+,");
  await page.waitForTimeout(300);
  await page.click("#cat-data");
  await page.click("#stats-clear");
  await page.waitForTimeout(300);
  await page.click("#confirm-ok").catch(() => {});
  await page.waitForTimeout(400);
  await page.click('#rail button[data-view="play"]');
  await page.waitForTimeout(300);
  const cleared = await page.evaluate(() => ({ stats: localStorage.getItem("chess.stats"),
    rate: document.getElementById("go-rating").hidden ? "" : document.getElementById("go-rating").textContent.trim() }));
  assert(!cleared.stats && cleared.rate === "", "你将死引擎：清除统计后，结果卡上的分数跟着撤掉", JSON.stringify(cleared));
  assert(!errs.length, "你将死引擎：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// 31.0 §4.4: a premove onto the last rank asks for the piece; through 30.0
// it always queened
await scenario("预走升变", async () => {
  const fen = "7k/1P4pp/8/8/8/8/6PP/4K3 w - - 0 1";
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "extreme", humanColor: "w" }, { "chess.save": setupSave(fen) });
  await until(() => page.evaluate(() => window.__uci.includes("uci")), 30000, 200);
  await page.waitForTimeout(2500);
  await clickMove(page, "e1", "d2");
  await clickMove(page, "b7", "b8");
  const asked = await until(() => page.evaluate(() => document.getElementById("promo-modal").classList.contains("show")), 2000, 50);
  await page.click('#promo-modal button[data-p="n"]');
  const g = await savedAt(page, 3, 15000);
  const last = g ? g.history({ verbose: true }).slice(-1)[0] : null;
  assert(!!asked && !!last && last.from === "b7" && last.to === "b8" && last.promotion === "n",
    "31.0 §4.4 预走到底线的兵先问升什么；选了马，对手应着之后走出 b8=N", JSON.stringify({ asked: !!asked, h: g && g.history() }));
  assert(!errs.length, "预走升变：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("续下后结果卡", async () => {
  // #89 review: 从这里续下 keeps the game's record (it is the same game, filed
  // once, at its first ending), so the continuation's ending is not rated —
  // and the card must not show the first ending's rating line
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" },
    { "chess.save": scholarSave() });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  await clickMove(page, "h5", "f7");
  await page.waitForTimeout(600);
  const first = await filedOf(page);
  await page.evaluate(() => document.getElementById("board").focus());
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById("retry-here").click());
  await page.waitForTimeout(300);
  await page.click("#confirm-ok");
  await page.waitForTimeout(500);
  await clickMove(page, "h5", "f7");
  await page.waitForTimeout(600);
  const again = await filedOf(page);
  const card = await page.evaluate(() => !document.getElementById("go-card").hidden);
  assert(/^你的水平 /.test(first.rate) && card && again.n === first.n && again.rate === "",
    "续下后结果卡：续下再将死，结果卡在，但不再挂着上一个结局的等级分行", JSON.stringify({ first: first.rate, again: again.rate, n: [first.n, again.n], card }));
  assert(!errs.length, "续下后结果卡：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("中途换档", async () => {
  // #89 review: the game is rated against the opponent it was played
  // against — bound when the engine first plays, kept in the save — and a
  // rung changed mid-game leaves it recorded but unrated
  // (27.0: a persona picked — the binding, not 跟着我的水平, is what this checks)
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w", oppAuto: false });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  const replied = (n) => until(() => plies(page).then((p) => (p >= n ? p : 0)), 20000, 150);
  const restart = async () => {
    await page.reload();
    await page.waitForTimeout(1200);
    await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  };
  // 10.0 M0: the rung is chosen on the new-game dialog's cards only, so it
  // changes under a game in progress only as saved settings the next load
  // reads — moved here, then the app restarts
  const toRung = async (id) => {
    await page.evaluate((x) => sessionStorage.setItem("flows.diff", x), id);
    await restart();
  };
  const newGame = async () => {
    await page.keyboard.press("n");
    await page.waitForTimeout(300);
    await page.click("#ng-start");
    await page.waitForTimeout(400);
  };
  // one: 新手 all the way, through a restart → rated against 新手
  await clickMove(page, "e2", "e4");
  await replied(2);
  await page.waitForTimeout(300);
  await restart();
  await resign(page);
  const one = await filedOf(page);
  assert(!!one.last && one.last.diff === "beginner" && Number.isFinite(one.last.ra) && /^你的水平 /.test(one.rate),
    "中途换档：同一档下完（中间重开过），按这一档计分", JSON.stringify(one));
  // two: 新手 for the engine's reply, then 满强度 before resigning → unrated
  await newGame();
  await clickMove(page, "e2", "e4");
  await replied(2);
  await toRung("extreme");
  await page.waitForTimeout(200);
  await resign(page);
  const two = await filedOf(page);
  assert(two.n === one.n + 1 && two.last.r === "loss" && two.last.diff === "beginner" && two.last.unrated === "changed" &&
    !Number.isFinite(two.last.ra) && !!two.rating && Math.round(two.rating.r) === Math.round(one.rating.r) && two.rate === "连战 2 盘，0–2",
    "中途换档：下到一半换成满强度再认输 —— 记下这盘，但不计分（等级分不动，卡上没有分数，只有连战的比分）", JSON.stringify(two));
  assert(/^皮普：/.test(two.say), "中途换档：终局那句仍是这盘的对手（皮普）说的", two.say);
  // three: the binding survives a restart — 新手's reply, restart, 满强度, resign
  await toRung("beginner");
  await newGame();
  await clickMove(page, "e2", "e4");
  await replied(2);
  await page.waitForTimeout(300);
  await restart();
  await toRung("extreme");
  await page.waitForTimeout(200);
  await resign(page);
  const three = await filedOf(page);
  assert(three.n === two.n + 1 && three.last.diff === "beginner" && three.last.unrated === "changed" && !Number.isFinite(three.last.ra),
    "中途换档：对手随存档一起重开 —— 重开后再换档，照样不计分", JSON.stringify(three));
  assert(!errs.length, "中途换档：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("跟着我的水平", async () => {
  // 27.0 (review-26.0 §5.4): a save from before 27.0 (no oppAuto) with a game
  // rating of 1300 and two wins against 本: the dialog opens on 跟着我的水平,
  // matched to 本 (the rung 1300 is expected to score ~55% against); a loss
  // makes it two wins in three there — one rung up, said on the result bar
  const now = Date.now();
  const won = (i) => ({ id: "w" + i, t: now - 600000 + i * 1000, color: "w", result: "win", moves: 40, pgn: "", ending: "mate", tc: "-", diff: "easy", style: "off", lad: 4, rb: 1290, ra: 1300 });
  const stats = JSON.stringify({ v: 2, games: [won(1), won(2)], rating: { r: 1300, rd: 60, vol: 0.06, at: now - 1000, n: 12 } });
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "normal", humanColor: "w" }, { "chess.stats": stats });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  const dlg = () => page.evaluate(() => ({
    open: document.getElementById("newgame-modal").classList.contains("show"),
    auto: document.getElementById("op-auto").getAttribute("aria-pressed"),
    autoText: document.getElementById("op-auto").textContent.trim(),
    on: [...document.querySelectorAll("#op-grid .op-card.active")].map((b) => b.dataset.op),
    s: JSON.parse(localStorage.getItem("chess.settings") || "{}"),
  }));
  await page.click("#idle-new");
  await page.waitForTimeout(400);
  const d0 = await dlg();
  assert(d0.open && d0.auto === "true" && d0.autoText === "跟着我的水平" && d0.on.join() === "ben",
    "跟着我的水平：旧存档第一次打开对话框，默认跟着水平，按 1300 配到本（1285）", JSON.stringify(d0));
  await page.click("#ng-start");
  await page.waitForTimeout(600);
  const d1 = await dlg();
  assert(d1.s.oppAuto === true && d1.s.difficulty === "easy", "跟着我的水平：开始后写进设置（oppAuto: true，本）", JSON.stringify(d1.s));
  await clickMove(page, "e2", "e4");
  await until(() => plies(page).then((p) => (p >= 2 ? p : 0)), 20000, 150);
  await page.waitForTimeout(300);
  await resign(page);
  const after = await filedOf(page);
  const s2 = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}"));
  assert(after.last && after.last.r === "loss" && after.last.diff === "easy" && after.rate.includes("接下来换成 尼可（" + Math.round(shown(1378)) + "）") && s2.difficulty === "easyplus",
    "跟着我的水平：三盘赢两盘，自动升一档，终局条上一句「接下来换成 尼可（…）」", JSON.stringify({ rate: after.rate, diff: s2.difficulty }));
  // the dialog: on 尼可, auto on; a card turns it off, the entry back on; Esc keeps the settings
  await page.keyboard.press("n");
  await page.waitForTimeout(400);
  const d3 = await dlg();
  assert(d3.open && d3.auto === "true" && d3.on.join() === "nico", "跟着我的水平：再开对话框，亮着尼可，仍是跟着水平", JSON.stringify(d3));
  await page.click('#op-grid .op-card[data-op="vera"]');
  await page.waitForTimeout(150);
  const d4 = await dlg();
  await page.click("#op-auto");
  await page.waitForTimeout(150);
  const d5 = await dlg();
  assert(d4.auto === "false" && d4.on.join() === "vera" && d5.auto === "true" && d5.on.length === 1 && d5.on[0] !== "vera",
    "跟着我的水平：点薇拉就关掉，点「跟着我的水平」又按水平配回来", JSON.stringify({ d4: [d4.auto, d4.on], d5: [d5.auto, d5.on] }));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const s3 = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}"));
  assert(s3.oppAuto === true && s3.difficulty === "easyplus", "跟着我的水平：Esc 不开始，设置不变", JSON.stringify(s3));
  assert(!errs.length, "跟着我的水平：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("引擎提和", async () => {
  // opposite bishops and nothing else, move 50, the clock at 40: a dead draw
  // that the rules do not end. After eight level evaluations the engine offers.
  const fen = "8/8/4k3/8/4b3/8/3B4/4K3 w - - 40 50";
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "easy", humanColor: "w" },
    { "chess.save": setupSave(fen) });
  const offered = () => page.evaluate(() => !document.getElementById("draw-offer").hidden);
  let ok = await playQuietly(page, offered, 14);
  const bar = await page.evaluate(() => document.getElementById("draw-offer").textContent.replace(/\s+/g, " ").trim());
  assert(ok && /本 提议和棋/.test(bar), "引擎提和：死和局面里引擎提和，一条不挡棋盘的提示条", bar);
  // a move on the board is a decline: the bar goes once the press is over
  const g = await savedGame(page);
  const m = quietMove(g);
  await clickMove(page, m.from, m.to);
  await page.waitForTimeout(600);
  assert(!(await offered()) && !(await page.evaluate(() => JSON.parse(localStorage.getItem("chess.save") || "{}").drawAgreed)),
    "引擎提和：走一步棋 = 不接受，提示条收起，棋照下");
  ok = await playQuietly(page, offered, 14);
  if (process.env.FLOWS_DEBUG) console.log("  scores:", JSON.stringify(await page.evaluate(() => window.__scores)));
  assert(ok, "引擎提和：再过十手，它又提了一次", JSON.stringify(await page.evaluate(() => window.__scores)));
  await page.click("#draw-accept");
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem("chess.stats") || "{}");
    const last = (st.games || []).slice(-1)[0] || {};
    return { agreed: !!JSON.parse(localStorage.getItem("chess.save") || "{}").drawAgreed, last,
      bar: !document.getElementById("draw-offer").hidden, reason: document.getElementById("go-reason").textContent.trim() };
  });
  assert(after.agreed && !after.bar && after.last.result === "draw" && after.last.ending === "drawAgreed" && after.last.unrated === "setup" && !Number.isFinite(after.last.ra),
    "引擎提和：点「接受」—— 和棋成立、计入战绩（摆出来的局面，不计等级分），提示条收起", JSON.stringify({ a: after.agreed, r: after.last.result, e: after.last.ending, reason: after.reason }));
  assert(!errs.length, "引擎提和：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("棋钟节奏", async () => {
  // 30+0 at the beginner rung: the reply is paced to the clock (opponents.js
  // thinkPlan: a 40th of it, halved, up to 3 s; 25.4: scaled by the position,
  // think-time.js, never past 3 s) — its own clock pays for it
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w", timeControl: "30" });
  await clickMove(page, "e2", "e4");
  await until(() => plies(page).then((p) => (p >= 2 ? p : 0)), 30000, 150);   // the boot
  const g = await savedGame(page);
  const m = quietMove(g) || g.moves({ verbose: true })[0];
  const clk0 = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.save") || "{}").clock);
  await clickMove(page, m.from, m.to);
  const t0 = Date.now();
  await until(() => plies(page).then((p) => (p >= 4 ? p : 0)), 15000, 50);
  const dt = Date.now() - t0;
  const clk1 = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.save") || "{}").clock);
  // 25.4: the pace (3 s here) is a mean that breathes with the position —
  // an opening move from memory is held about 0.55 of it — never past 3 s
  assert(dt >= 1000 && dt < 6000, "棋钟节奏：30 分钟的棋，新手档也按钟上的时间想（开局凭记忆约 1.5 秒，不超过 3 秒），不是 0.35 秒（" + dt + "ms）");
  assert(!!clk0 && !!clk1 && clk0.b - clk1.b >= 900, "棋钟节奏：想的时间记在它自己的钟上", JSON.stringify({ clk0, clk1 }));
  assert(!errs.length, "棋钟节奏：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- v8-1-plan F4：后台批量分析中走一步，引擎应手要等多久 ------------------------
// A library pass going (`go nodes`, one ply at a time) and a game against the
// normal rung on the board. Three numbers per reply:
//   reply   the player's move in the list → the engine's reply in the list,
//           the rung's own 700 ms of thought included
//   wait    the player's move in the list → the reply's `go` on the worker:
//           the wait before the engine even starts thinking (the acceptance)
//   queued  bestMove() called → its search holds the engine (engine.js's
//           __engineProbe)
// The same game measures them first with nothing in the background, so the
// two sets differ only by the pass.
//
// The page is 900×700, not the suites' 1400×1000: headless Chromium here
// rasterises the board canvas in software, and after every move the main
// thread stalls for the frame (a trace: CanvasRenderingContext2D::
// FinalizeFrame + ProduceCanvasResource, ~1.1 s a move at 1400×1000, ~0.4 s
// at 900×700). The stall lands on quiet and busy alike, but it is time a
// WebView with a GPU does not spend, and at the larger size it alone is over
// the 1 s line.
const pctl = (xs, p) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] : null;
};
const spread = (xs, k) => ({ p50: pctl(xs.map((x) => x[k]), 0.5), p90: pctl(xs.map((x) => x[k]), 0.9), n: xs.length });
async function replyWaits(page, moves) {
  const out = [];
  for (let k = 0, restarts = 0; k < moves; k++) {
    let g = await savedGame(page);
    // quiet moves lose: a mate, or a resignation. A new game (as a player
    // would) and on — the pass keeps going under it either way
    const ended = await page.evaluate(() => { try { const s = JSON.parse(localStorage.getItem("chess.save") || "{}"); return !!(s.resigned || s.drawAgreed); } catch { return false; } });
    if (ended || g.game_over()) {
      if (++restarts > 3) break;
      await page.keyboard.press("n");
      await page.waitForTimeout(300);
      await page.click("#ng-start");
      await page.waitForTimeout(600);
      g = await savedGame(page);
    }
    const n = g.history().length;
    const m = quietMove(g) || g.moves({ verbose: true })[0];
    const mark = await page.evaluate(() => performance.now());
    await clickMove(page, m.from, m.to);
    if (!(await until(() => plies(page).then((p) => p >= n + 2), 20000, 50))) continue; // a resignation instead of a reply
    await savedAt(page, n + 2, 3000);
    out.push(await page.evaluate(([c, t0]) => {
      const at = (i) => (window.__plyAt.find((x) => x[0] >= t0 && x[1] >= i) || [])[0];
      const t1 = at(c + 1), t2 = at(c + 2);
      const go = window.__at.find((x) => x[0] >= t1 && /^go (movetime|depth)/.test(x[1]));
      return { reply: Math.round(t2 - t1), wait: go ? Math.round(go[0] - t1) : null, queued: window.__queued[window.__queued.length - 1] };
    }, [n, mark]));
    // land the next move somewhere else inside a background search
    await page.waitForTimeout(250 + (k * 137) % 400);
  }
  return out.filter(Boolean);
}
const BG_PGN = GAMES.slice(0, 8).map((x, i) => {
  const g = new Chess();
  for (const san of x.san) g.move(san, { sloppy: true });
  g.header("Event", "bg", "Site", "-", "Date", "2026.09." + String(10 + i), "White", "hxddh", "Black", "rival" + i, "Result", "*");
  return g.pgn();
}).join("\n\n") + "\n";
const F4_VIEW = { viewport: { width: 900, height: 700 } };
/** Import BG_PGN, claim hxddh, start the pass; back on the board when `back`. */
async function startBgPass(page, back) {
  await page.click('#rail button[data-view="me"]');
  await importVia(page, "#lib-import", BG_PGN, "flows-bg.pgn");
  await nameMe(page, "hxddh");
  await page.click("#lib-analyse");
  const on = await until(() => page.evaluate(() => window.__at.some((x) => x[1] === "go nodes 90000")), 30000, 100);
  if (back) { await page.click('#rail button[data-view="play"]'); await page.waitForTimeout(400); }
  return on;
}
/** The pass's filed games, oldest first: per ply the scalar and the best move. */
const filedGames = async (page) => {
  const l = await libOf(page);
  return (l ? l.games : []).filter((g) => g.an).sort((a, b) => (a.t || 0) - (b.t || 0))
    .map((g) => ({ black: g.black, scalars: g.an.scalars, bests: g.an.bests }));
};
/** Play against the normal rung with the pass going; the waits and what the pass filed. */
async function playBesideThePass(settings) {
  // 21.0 T2: the coach now looks before the reply, and a flagged move holds the
  // reply for a take-back — that is the coach's time, not the scheduler's,
  // which is what this measures; the coach's own path is 失着提醒's.
  // 27.0 §5.1 / 29.0: autoReview runs a wide (multi-worker) pass 1 s after a
  // game ends; replyWaits plays quiet moves that lose, so leave it off here
  // lest it fire `go nodes 90000` on worker 0 / lane 2 alongside the library pass.
  const { ctx, page, errs } = await openPage(Object.assign({ mode: "ai", difficulty: "normal", humanColor: "w", coachOn: false, autoReview: false }, settings), null, F4_VIEW);
  await clickMove(page, "e2", "e4");
  await until(() => plies(page).then((p) => (p >= 2 ? p : 0)), 30000, 150); // the boot
  const quiet = await replyWaits(page, 6);
  const bgOn = await startBgPass(page, true);
  const reruns0 = await page.evaluate(() => window.__reruns);
  const busy = await replyWaits(page, 12);
  const after = await page.evaluate(() => ({
    reruns: window.__reruns,
    // which worker each kind of search went to
    moveOn: [...new Set(window.__at.filter((x) => /^go (movetime|depth)/.test(x[1])).map((x) => x[2]))],
    // (the pass's 200 = 90k nodes; the coach's 120 after each reply is not the pass)
    passOn: [...new Set(window.__at.filter((x) => x[1] === "go nodes 90000").map((x) => x[2]))],
    cut: window.__toasts.some((s) => /两次都没给出评估/.test(s)),
  }));
  // let the game the pass is on finish, so every filed game had moves played beside it
  const n0 = (await filedGames(page)).length;
  await until(async () => (await filedGames(page)).length >= Math.max(n0 + 1, 2), 120000, 500);
  const filed = await filedGames(page);
  await ctx.close();
  const res = { quiet: { reply: spread(quiet, "reply"), wait: spread(quiet, "wait"), queued: spread(quiet, "queued") },
    busy: { reply: spread(busy, "reply"), wait: spread(busy, "wait"), queued: spread(busy, "queued") } };
  return { res, busy, bgOn, preempted: after.reruns - reruns0, after, filed, errs };
}
/** The same games through the same pass with nobody playing: the reference. */
async function referencePass(games) {
  const { ctx, page, errs } = await openPage({ mode: "pvp" }, null, F4_VIEW);
  await startBgPass(page, false);
  await until(async () => (await filedGames(page)).length >= games, 240000, 500);
  const filed = await filedGames(page);
  await ctx.close();
  return { filed, errs };
}
/** Ply by ply, the positions where a preempted pass and a quiet one disagree. */
function samePerPly(a, b) {
  const diffs = [];
  let plies = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (!y || x.black !== y.black) { diffs.push(i + ":missing"); continue; }
    for (let k = 0; k < x.scalars.length; k++) {
      plies++;
      if (x.scalars[k] !== y.scalars[k] || x.bests[k] !== y.bests[k]) diffs.push(i + "/" + k + ":" + x.scalars[k] + "≠" + y.scalars[k]);
    }
  }
  return { plies, diffs };
}
const F4_REC = { before: process.argv.includes("--record-before"), after: RECORDING };
let f4 = null;
await scenario("后台分析中应着", async () => {
  const r = await playBesideThePass({});
  console.log("F4 应手等待:", JSON.stringify(r.res), "preempted=" + r.preempted);
  console.log("F4 逐手(后台):", JSON.stringify(r.busy));
  const ok = r.bgOn && r.busy.length >= 6;
  assert(ok, "后台分析中应着：棋谱库在后台一步一步分析，人机对局照常走了 " + r.busy.length + " 手", JSON.stringify(r.res));
  assert(!r.after.cut, "后台分析中应着：棋谱库没有因为下棋断掉（「引擎两次都没给出评估」）");
  if (!F4_REC.before) {
    assert(r.res.busy.wait.p90 != null && r.res.busy.wait.p90 <= 1000,
      "后台分析中应着：引擎开始想应着之前的等待 p90 ≤ 1 s（" + r.res.busy.wait.p90 + " ms；没有后台时 " + r.res.quiet.wait.p90 + " ms）");
    assert(r.res.busy.wait.p90 <= r.res.quiet.wait.p90 + 150,
      "后台分析中应着：有后台分析时，这段等待比没有时多不过 150 ms（" + r.res.busy.wait.p90 + " / " + r.res.quiet.wait.p90 + "）");
    assert(r.preempted >= Math.min(3, r.busy.length) && r.res.busy.queued.p90 <= r.res.quiet.wait.p90 + 150,
      "后台分析中应着：棋谱库那一步被抢占了 " + r.preempted + " 次，应着排队 p90 " + r.res.busy.queued.p90 + " ms");
  }
  // v8-1-plan F4: what a preempted pass files is what a quiet one files
  const ref = await referencePass(r.filed.length);
  const same = samePerPly(r.filed, ref.filed);
  console.log("F4 逐步对比:", r.filed.length + " 局 " + same.plies + " 步", same.diffs.slice(0, 8).join(" "));
  if (!F4_REC.before) {
    assert(r.filed.length >= 1 && same.plies >= 30 && !same.diffs.length,
      "后台分析中应着：被抢占 " + r.preempted + " 次的那几局（" + r.filed.length + " 局 " + same.plies + " 步），和没人下棋时分析的逐步相同", same.diffs.slice(0, 8).join(" "));
  }
  assert(!r.errs.length && !ref.errs.length, "后台分析中应着：页面没有报错", r.errs.concat(ref.errs).join(" / "));
  f4 = { res: r.res, preempted: r.preempted, compared: { games: r.filed.length, plies: same.plies, differing: same.diffs.length } };
});

// part 3: the second worker, default off (v8-1-plan §8.7) — what it costs in
// memory and what it changes for the same game and pass
await scenario("第二个引擎", async () => {
  if (F4_REC.before) return;
  // memory: this node's process tree (Chromium and all its children), before
  // any engine, with one, with two. Linux only; elsewhere just not measured.
  const treeRss = () => {
    try {
      const kids = new Map();
      for (const d of fs.readdirSync("/proc")) {
        if (!/^\d+$/.test(d)) continue;
        try {
          const st = fs.readFileSync("/proc/" + d + "/stat", "utf8");
          const ppid = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
          if (!kids.has(ppid)) kids.set(ppid, []);
          kids.get(ppid).push(Number(d));
        } catch { /* gone */ }
      }
      let kb = 0;
      const walk = (p) => {
        for (const c of kids.get(p) || []) {
          try { kb += Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync("/proc/" + c + "/status", "utf8"))[1]); } catch { /* gone */ }
          walk(c);
        }
      };
      walk(process.pid);
      return Math.round(kb / 1024);
    } catch { return null; }
  };
  // the engine knobs are handed over after the settings are read: through
  // 8.0 a saved Hash reached the engine only when its segment was clicked
  {
    const { ctx, page } = await openPage({ mode: "pvp", hash: 64 }, null, F4_VIEW);
    await page.evaluate(() => window.__chess.engine.analyze("rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1", 120));
    const uci = await page.evaluate(() => window.__uci.filter((m) => /Hash/.test(m)));
    // 19.0 S4: 引擎内存 is no longer a setting — an old file's Hash 64 reads as the default
    assert(uci.length && uci.every((m) => m === "setoption name Hash value 32"), "第二个引擎：旧设置里存着的 Hash 64 不再生效，启动时交给引擎的是默认的 32（" + uci.join(", ") + "）");
    await ctx.close();
  }
  const mem = {};
  {
    const { ctx, page } = await openPage({ mode: "pvp" }, null, F4_VIEW);
    await page.waitForTimeout(1500);
    const rss0 = treeRss();
    await page.evaluate(() => window.__chess.engine.analyze("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", 200));
    await page.waitForTimeout(1500);
    const rss1 = treeRss();
    await page.evaluate(() => { window.__chess.engine.setOptions({ bgWorker: true }); return window.__chess.engine.analyze("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", 200, { bg: true }); });
    await page.waitForTimeout(1500);
    const rss2 = treeRss();
    const workers = await page.evaluate(() => window.__workers.length);
    if (rss0 != null) Object.assign(mem, { rssNoEngineMB: rss0, firstEngineMB: rss1 - rss0, secondEngineMB: rss2 - rss1, hashMB: 32 });
    console.log("F4 内存(进程树 RSS):", JSON.stringify(mem), "workers=" + workers);
    assert(workers === 2, "第二个引擎：打开 bgWorker 之后，后台分析在第二个 worker 上");
    await ctx.close();
  }
  const r = await playBesideThePass({ bgWorker: true });
  console.log("F4 应手等待(第二个引擎):", JSON.stringify(r.res));
  assert(r.bgOn && r.busy.length >= 6 && // (13.0: the Maia worker, made for 中级's moves, sits between the two in the list)
    r.after.moveOn.join() === "0" && r.after.passOn.length === 1 && r.after.passOn[0] > 0,
    "第二个引擎：设置里打开后，人机的应着在第一个 worker、棋谱库在第二个上（" + JSON.stringify([r.after.moveOn, r.after.passOn]) + "）");
  assert(r.preempted === 0, "第二个引擎：两边互不抢占");
  const ref = await referencePass(r.filed.length);
  const same = samePerPly(r.filed, ref.filed);
  assert(r.filed.length >= 1 && same.plies >= 30 && !same.diffs.length,
    "第二个引擎：第二个 worker 分析的（" + same.plies + " 步）和第一个 worker 上的逐步相同", same.diffs.slice(0, 8).join(" "));
  assert(!r.errs.length && !ref.errs.length, "第二个引擎：页面没有报错", r.errs.concat(ref.errs).join(" / "));
  if (f4) f4.secondWorker = { res: r.res, memory: mem, compared: { games: r.filed.length, plies: same.plies, differing: same.diffs.length } };
});
if (f4 && (F4_REC.before || F4_REC.after) && !failed) {
  const prev = Object.assign({
    what: "v8-1-plan F4：棋谱库后台分析进行中，人机对局（normal 档）每一手的等待。reply＝你的着法进着法表→引擎应着进着法表；wait＝你的着法进着法表→应着的 go 发到 worker（验收看它的 p90）；queued＝bestMove() 调用→它的搜索拿到引擎。before 是 8.0 的单链 exclusive()，after 是三级调度；determinism 是被抢占过的那几局与没人下棋时逐步比较；secondWorker 是默认关的第二个 worker（进程树 RSS 的增量，Hash 32）",
    script: "scripts/test-engine-flows-e2e.mjs --record（before：8.0 的 engine.js 上 --record-before）",
  }, readMeasured().engineScheduler);
  const env = "Chromium headless, 900×700, " + os.cpus().length + " cores; library pass at 200 (90k nodes/ply) beside a game at the normal rung";
  if (F4_REC.before) record("engineScheduler", Object.assign({}, prev, { before: { env, quiet: f4.res.quiet, busy: f4.res.busy } }));
  else record("engineScheduler", Object.assign({}, prev, { env, after: { quiet: f4.res.quiet, busy: f4.res.busy, preempted: f4.preempted },
    determinism: f4.compared, secondWorker: f4.secondWorker || null }));
}

// --- 13.0 I: 人会怎么走 ---------------------------------------------------------
// Under the review's engine lines: what 1500 players play here (no game
// rating yet), from Maia in its worker; it follows the cursor, it moves
// under 持续分析's lines on the analysis board, and 设置·高级 turns it off.
await scenario("人会怎么走", async () => {
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await openPgn(page, TRAP);
  await runAn(page, "#an-run", 60000);
  const line = () => page.evaluate(() => {
    const el = document.getElementById("human-line");
    return el && !el.hidden && !el.getAttribute("aria-busy") && /%/.test(el.textContent)
      ? { text: el.textContent.trim(), under: el.previousElementSibling && el.previousElementSibling.id } : null;
  });
  await page.keyboard.press("Home");
  const at0 = await until(line, 20000, 100);
  assert(!!at0 && /^1500 分段的人：/.test(at0.text) && /e4 \d+%/.test(at0.text) && at0.under === "pv-line",
    "人会怎么走：复盘的引擎线下面，开局局面里 1500 分的人走 e4 的比例", JSON.stringify(at0));
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  const at6 = await until(() => line().then((l) => (l && l.text !== (at0 && at0.text) ? l : null)), 10000, 100);
  assert(!!at6 && /^1500 分段的人：/.test(at6.text), "人会怎么走：跟着复盘游标走（第 6 步之后换了一行）", JSON.stringify(at6));
  const t0 = Date.now();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  const fast = await until(() => line().then((l) => (l && l.text !== (at6 && at6.text) ? l : null)), 10000, 50);
  assert(!!fast && Date.now() - t0 < 3000, "人会怎么走：连按六步，最后一个局面 3 秒内有答案（" + (Date.now() - t0) + "ms）");
  // the analysis board: under 持续分析's lines
  await page.click('#rail button[data-view="home"]');
  await page.evaluate(() => { document.getElementById("today-more").open = true; }); await page.click("#today-analyse");
  await page.click("#an-board");
  await page.waitForTimeout(600);
  if (await page.isVisible("#confirm-modal.show").catch(() => false)) { await page.click("#confirm-ok"); await page.waitForTimeout(600); }
  const board = await until(line, 20000, 100);
  assert(!!board && board.under === "live-line" && /e4 \d+%/.test(board.text), "人会怎么走：分析棋盘上在持续分析的线下面", JSON.stringify(board));
  // 设置·高级: off, and it stays off after a reload
  await page.click('#rail button[data-view="settings"]');
  await page.click("#cat-game");
  const was = await page.getAttribute("#opt-human-line", "aria-pressed");
  await page.click("#opt-human-line");
  await page.click('#rail button[data-view="play"]');
  await page.waitForTimeout(300);
  const off = await page.evaluate(() => document.getElementById("human-line").hidden);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}").humanLine);
  assert(was === "true" && off && saved === false, "人会怎么走：默认开；设置·高级里关掉就不显示，并存进设置", JSON.stringify({ was, off, saved }));
  assert(!errs.length, "人会怎么走：页面没有报错", errs.join(" / "));
  await ctx.close();
});

// --- 13.0 H: a Maia rung plays ------------------------------------------------
// 初级 (easy) is Maia now (37.0: Maia-3): it answers from the net, in its worker, in
// well under a frame budget's worth of work per move — and with its weights
// gone it still answers, as the Stockfish rung it was.
await scenario("Maia对手", async () => {
  for (const missing of [false, true]) {
    const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "easy" });
    if (missing) await page.route(/maia-3\.js/, (r) => r.fulfill({ status: 404, body: "" }));
    let n = 0;
    const moves = [["e2", "e4"], ["d2", "d4"], ["g1", "f3"]];
    for (let i = 0; i < moves.length; i++) {
      const g = await savedGame(page);
      // the Stockfish rung's reply is drawn at random: after 2…Bb4+ the
      // planned 3.Nf3 is illegal, so any legal move (not a promotion) stands in
      const legal = g.moves({ verbose: true }).filter((m) => !m.promotion);
      const mv = legal.some((m) => m.from === moves[i][0] && m.to === moves[i][1]) ? moves[i]
        : legal.length ? [legal[0].from, legal[0].to] : null;
      if (!mv) break;
      await clickMove(page, mv[0], mv[1]);
      n = await until(() => plies(page).then((p) => (p >= 2 * (i + 1) ? p : 0)), 20000, 100);
      if (!n) break;
      await page.waitForTimeout(200);
    }
    const st = await page.evaluate(() => window.__chess.engine.human());
    if (!missing) {
      assert(n >= 6 && st.fails === 0 && st.ms > 0 && st.ms <= 200,
        "Maia 对手：初级三手都由 Maia-3 应着，每手在 worker 里 ≤ 200 ms（最后一手 " + st.ms + " ms）", JSON.stringify({ n, st }));
    } else {
      assert(n >= 6 && st.fails >= 1, "Maia 对手：权重文件缺了，初级照样应着（退回 Stockfish 档）", JSON.stringify({ n, st }));
    }
    assert(!errs.length, "Maia 对手：页面没有报错", errs.join(" / "));
    await ctx.close();
  }
});

// --- 32.0: 零基础到 1000 分 ------------------------------------------------------

const LESSON_ROAD = ["board", "setup", "howtomove", "pawn", "rook", "bishop", "knight", "queen", "king", "check", "mate"];
const learnt = (ids, at) => JSON.stringify({ v: 1, done: Object.fromEntries(ids.map((id) => [id, 1])), last: 0, ord: 2, ...(at ? { at } : {}) });
const FRESH = { mode: "learn", ob: { n: 1, done: true, fresh: true } };
const nameAbove = (page) => page.evaluate(() => {
  return ["black-role", "black-level"].map((id) => document.getElementById(id).textContent.trim()).join(" ");
});

// Lessons 1–11 done: Today's one road is the first whole game, and 开始 opens
// it, against somebody a beginner can play (planner.js firstWeek).
await scenario("第一盘棋", async () => {
  const { ctx, page, errs } = await openPage(FRESH, { "chess.learn": learnt(LESSON_ROAD) });
  await page.click('#rail button[data-view="home"]');
  await page.waitForTimeout(500);
  const hero = await page.evaluate(() => ({ text: document.getElementById("today-page") ? document.getElementById("today-page").innerText : document.body.innerText,
    more: !!(document.getElementById("today-cont") && document.getElementById("today-cont").offsetParent) }));
  assert(/下第一盘棋/.test(hero.text) && !hero.more, "第一周：学完十一课，「今天」上只有一条路，是下第一盘棋");
  await page.click("#today-go");
  const mode = await until(() => page.evaluate(() => document.getElementById("app").dataset.mode === "ai" && document.getElementById("app").dataset.view === "play"), 8000);
  await page.waitForTimeout(400);
  const opp = await nameAbove(page);
  const r = Number((/(\d{3,4})/.exec(opp) || [])[1]);
  assert(mode && r > 0 && r < 900, "第一周：开始就进对局，对手在 900 分以下（" + opp + "）");
  await clickMove(page, "e2", "e4");
  assert((await until(() => plies(page).then((n) => (n >= 2 ? n : 0)), 20000)) >= 2, "第一周：走一步，对手应一步");
  // 悔棋: the game goes on, unrated, and the page says so while it happens
  await page.click("#undo");
  await page.waitForTimeout(400);
  assert(await page.evaluate(() => window.__toasts.includes("用过提示、悔棋或走前提醒，这盘不计分")), "帮忙不计分：第一次悔棋时说一声这盘不计分");
  assert(!errs.length, "第一周：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("帮忙不计分", async () => {
  // the mate is on the board; a hint first, and the game is filed unrated
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" }, { "chess.save": scholarSave() });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  const before = await nameAbove(page);
  await page.click("#btn-hint");
  assert(await until(() => page.evaluate(() => window.__toasts.some((x) => /用过提示、悔棋或走前提醒，这盘不计分/.test(x))), 15000), "帮忙不计分：第一次提示时说一声这盘不计分");
  await page.keyboard.press("Escape");
  await clickMove(page, "h5", "f7");
  await page.waitForTimeout(900);
  const rec = await page.evaluate(() => { const g = JSON.parse(localStorage.getItem("chess.stats") || "{}").games || []; return { n: g.length, un: g.length && g[g.length - 1].unrated, ra: g.length && g[g.length - 1].ra }; });
  assert(rec.n === 1 && rec.un === "helped" && rec.ra == null, "帮忙不计分：用过提示的一盘记进战绩，不动等级分", JSON.stringify(rec));
  assert((await nameAbove(page)) === before, "终局之后：棋盘上方还是刚下完这盘的对手（" + before + "）", await nameAbove(page));
  assert(!errs.length, "帮忙不计分：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("小对局", async () => {
  // 兵's last task: pawns against pawns, to the far rank. Any legal move is
  // answered; the board never leaves the lesson, whoever gets there first.
  const { ctx, page, errs } = await openPage(FRESH, { "chess.learn": learnt(["howtomove", "rook", "bishop", "queen", "king", "knight"], { id: "pawn", ti: 3 }) });
  const at = () => page.evaluate(() => window.__chess.lesson());
  const start = await until(at, 8000);
  assert(!!start && !/[qrbn]/i.test(start.split(" ")[0]), "小对局：兵课最后一题摆出来的只有兵和王（" + start + "）");
  let answered = 0;
  for (let i = 0; i < 3; i++) {
    const fen = await until(async () => { const f = await at(); return f && / w /.test(f) ? f : null; }, 6000);
    if (!fen) break;
    const m = new Chess(fen).moves({ verbose: true }).filter((x) => x.piece === "p" && !x.promotion)[0];
    if (!m) break;
    await clickMove(page, m.from, m.to);
    const back = await until(async () => { const f = await at(); return f && f !== fen && / w /.test(f) ? f : null; }, 6000);
    if (back) answered++;
  }
  assert(answered >= 2, "小对局：走一步，对方的兵应一步（" + answered + " 个来回）");
  assert(!errs.length, "小对局：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("一件事", async () => {
  // A won game thrown away on move 13 (Qf3 into Qxf3): the review says one
  // thing, the board shows why, the move is played again, and the position is
  // kept to be asked again days later.
  const g = new Chess();
  for (const m of "e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Bc5 d3 d6 Bg5 h6 Bh4 g5 Nxg5 hxg5 Bxg5 Rg8 h4 Nd4 Nd5 Be6 Nxf6+ Qxf6 Qf3 Qxf3 gxf3 Nxc2+ Kd2 Nxa1 Rxa1 Bxf2".split(" ")) g.move(m);
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" },
    { "chess.save": JSON.stringify({ v: 1, savedAt: Date.now(), pgn: '[Event "flows"]\n[Result "*"]\n\n' + g.pgn() + " *" }) });
  await page.waitForFunction(() => !!window.CHESS_OPPONENTS, null, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => document.getElementById("btn-resign").click());
  await page.waitForTimeout(300);
  await page.click("#confirm-ok");
  await until(() => page.evaluate(() => (JSON.parse(localStorage.getItem("chess.stats") || "{}").games || []).some((x) => x.acc != null)), 60000);
  await page.evaluate(() => { const b = [...document.querySelectorAll("#go-card button")].find((x) => /复盘/.test(x.textContent)); if (b) b.click(); });
  // 34.0: the review of your own game opens as a short lesson — one thing, ask, answer, wrap
  // (a piece is a figure here, not a letter: Bxf6 reads 「xf6」)
  const ls = () => page.evaluate(() => { const e = document.getElementById("ls"); return e && e.offsetParent ? e.innerText.replace(/\s+/g, " ") : null; });
  const said = await until(ls, 15000);
  assert(/第 13 回合/.test(said || "") && !/xf6/.test(said || ""), "34.0 短课：第一屏只说一件事，不说答案（" + said + "）");
  assert(!(await page.isVisible("#rv-km")), "34.0 短课：完整报告这时不在屏上");
  // 38.0: the net was asked, how many at the player's level play it is on record, and said from 15% up
  const rec38 = await page.evaluate(() => { const l = (JSON.parse(localStorage.getItem("chess.analyses") || "{}").list || []).map((x) => x.an).filter((x) => x.one != null); return l[l.length - 1] || null; });
  assert(!!rec38 && rec38.one === 24 && Number.isInteger(rec38.same) && rec38.same >= 0 && rec38.same <= 100 && (rec38.same >= 15) === /% 也会这样走/.test(said || ""),
    "38.0 短课：同水平的人有多少也会这样走，记下了（" + (rec38 && rec38.same) + "%），15% 起才说", JSON.stringify(rec38 && { one: rec38.one, same: rec38.same }) + " " + said);
  await page.click("#ls-go");
  await page.waitForTimeout(700);
  const ask = await ls();
  assert(/找一步更好的/.test(ask || "") && !/xf6/.test(ask || ""), "34.0 短课：第二屏请你自己走，答案不露出来", ask);
  await clickMove(page, "g5", "f6");
  const ans = await until(async () => { const x = await ls(); return /找到了\s*xf6/.test(x || "") && !/找一步更好的/.test(x) ? x : null; }, 20000);
  assert(!!ans, "34.0 短课：走对 Bxf6 之后才说答案和原因", await ls());
  // on through any second question to the last page
  for (let k = 0; k < 6 && !(await page.isVisible("#ls-again")); k++) {
    if (await page.isVisible("#ls-go")) await page.click("#ls-go");
    else if (await page.isVisible("#ls-show")) await page.click("#ls-show");
    await page.waitForTimeout(700);
  }
  assert(await page.isVisible("#ls-again"), "34.0 短课：最后一屏是「再下一盘」", await ls());
  assert((await minesOf(page)).some((m) => m.played === "Qf3"), "34.0 短课：这一步已经记下，过几天再考");
  await page.click("#ls-report");
  // …and the whole report is one click away, on the same move
  const card = await until(() => page.evaluate(() => { const e = document.getElementById("rv-km"); return e && e.offsetParent && /13\./.test(e.textContent) ? e.textContent : null; }), 10000);
  const sum = await page.evaluate(() => (document.getElementById("rv-summary") || {}).textContent || "");
  assert(!!card && /第 1[23] (?:步|回合)/.test(sum), "一件事：完整报告的卡片就停在短课讲的那一步，总结说的是同一处（" + sum + "）", (card || "").slice(0, 120));
  await page.click('#rv-km [data-act="show"]');
  const told = await until(() => page.evaluate(() => { const e = document.querySelector("#rv-km .km-shown"); return e ? e.textContent : null; }), 20000);
  assert(/^走到这里，你丢了 后/.test(told || ""), "一件事：「看对方怎么走」走完，说出丢了什么（" + told + "）");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.click('#rv-km [data-act="retry"]'); // (its word depends on whether it was asked before)
  await page.waitForTimeout(500);
  await clickMove(page, "g5", "f6");
  const later = await until(() => page.evaluate(() => /隔几天会再问你一次/.test(document.body.innerText)), 15000);
  assert(!!later, "一件事：重走走对（Bxf6）之后，说隔几天会再问一次");
  const kept = await minesOf(page);
  assert(kept.some((m) => m.played === "Qf3"), "一件事：这个局面在错题里，会再来", JSON.stringify(kept.map((m) => m.played)));
  assert(!errs.length, "一件事：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("导入的棋", async () => {
  // 39.0: a game from a file is reviewed as one of yours — once it is known which side you were
  const MOVES = "1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 4. Bc4 d6 5. Ng5 d5 6. exd5 Na5 7. Bb5+ c6 8. dxc6 bxc6 9. Ba4 h6 10. Nge4 Nxe4 11. Nxe4 Qd4 12. d3 Qxa4 13. b3 Qb4+ 14. Bd2 Qb6 15. Bxa5 Qxa5+ 16. Qd2 Qxd2+ 17. Nxd2 Bc5";
  const pgn = (w, b) => `[White "${w}"]\n[Black "${b}"]\n[Result "0-1"]\n\n${MOVES} 0-1`;
  const { ctx, page, errs } = await openPage({ mode: "pvp" });
  await page.setViewportSize({ width: 1024, height: 612 });
  const paste = async (text) => {
    await page.click('#rail button[data-view="home"]');
    await page.evaluate(() => { document.getElementById("today-more").open = true; });
    await page.click("#today-analyse"); await page.waitForTimeout(300);
    await page.fill("#an-text", text); await page.click("#an-go"); await page.waitForTimeout(300);
    await page.evaluate(() => { const b = document.getElementById("confirm-ok"); if (b && b.offsetParent) b.click(); });
  };
  const seen = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return e && e.offsetParent ? e.innerText.replace(/\s+/g, " ") : null; }, sel);
  const inView = (sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e || !e.offsetParent) return false; const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && !!h && e.contains(h); }, sel);

  await paste("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxd7 Nf6");
  const told = await until(() => page.evaluate(() => { const m = document.body.innerText.match(/棋谱第.*请检查这一步/); return m && m[0]; }), 5000);
  assert(/第 4 回合白方的「Bxd7」/.test(told || ""), "导入的棋：棋谱有一步走不了时，说出是第几回合的哪一步（" + told + "）");
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);

  await paste(pgn("Ann", "Bo"));
  const q = await until(() => seen("#ls"), 60000);
  assert(/你是哪一方/.test(q || "") && /Ann/.test(q) && /Bo/.test(q) && /黑方胜/.test(q), "导入的棋：先问你是哪一方，列出两个名字和结果（" + q + "）");
  assert(!(await page.evaluate(() => { const t = document.getElementById("toast"); return t.classList.contains("show") || getComputedStyle(t).pointerEvents !== "none"; })), "42.1 导入的棋：导入成了，上一次「走不了」的提示就收掉，也不再挡着点击");
  assert(!/回合/.test(q || "") && !(await seen("#rv-km")), "导入的棋：还没答之前，不露出是哪一步", q);
  assert(await inView('.ls-side[data-side="b"]') && await inView("#ls-none"), "导入的棋：1024×612 里三个回答都看得见");
  await page.click('.ls-side[data-side="w"]');
  const first = await until(async () => { const x = await seen("#ls"); return /这盘只讲一件事/.test(x || "") ? x : null; }, 30000);
  assert(/第 12 回合/.test(first || "") && await inView("#ls-go"), "导入的棋：选了白方，接着就是白方那一步的短课（" + first + "）");
  await page.click("#ls-report");
  await until(() => seen("#rv-km"), 5000);
  assert(await inView('#rv-km [data-act="retry"], #rv-km .km-acts .act-btn'), "复盘栏：1024×612 里「再试一次」不用滚动就看得见");

  await paste(pgn("Ann", "Cy"));
  const again = await until(async () => { const x = await seen("#ls"); return /这盘只讲一件事|你是哪一方/.test(x || "") ? x : null; }, 60000);
  assert(/这盘只讲一件事/.test(again || ""), "导入的棋：同一个名字的第二盘不再问（" + again + "）");

  await paste(pgn("Dee", "Eve"));
  await until(async () => /你是哪一方/.test((await seen("#ls")) || ""), 60000);
  await page.click("#ls-none");
  const rep = await until(() => seen("#rv-km"), 8000);
  assert(!!rep && !(await seen("#ls")), "导入的棋：「都不是」打开完整报告", rep);
  await page.reload(); await page.waitForTimeout(1500);
  if ((await page.getAttribute("#app", "data-view")) !== "play") await page.click('#rail button[data-view="play"]');
  const back = await until(() => page.evaluate(() => { const d = document.getElementById("sec-moves").dataset; return d.lesson || d.card || null; }), 15000);
  assert(back === "1" || back === "here", "导入的棋：答过「都不是」，重开应用不再问", back);
  assert(!errs.length, "导入的棋：页面没有报错", errs.join(" / "));
  await ctx.close();
});

await scenario("对手模块补载", async () => {
  // after 38.0: the opponents module failed to load once and was not asked for again: the whole session had
  // no persona and no resignation, and its games were never rated (WebKit on main, 2026-12-26: no resignation)
  let asked = 0;
  const { ctx, page, errs } = await openPage({ mode: "ai", difficulty: "beginner", humanColor: "w" },
    { "chess.save": setupSave("4k3/8/8/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1") }, null,
    (p) => p.route("**/chunk-opponents.js*", (r) => (++asked <= 2 ? r.abort() : r.continue())));
  const there = await until(() => page.evaluate(() => !!window.CHESS_OPPONENTS), 15000);
  assert(there && asked === 3, "对手模块补载：头两次没加载成，会再试", JSON.stringify({ asked }));
  const resigned = () => page.evaluate(() => (JSON.parse(localStorage.getItem("chess.save") || "{}").resigned) || null);
  assert(await playQuietly(page, resigned, 16) && (await resigned()) === "b", "对手模块补载：之后照常认输");
  assert(/^皮普：/.test(await page.evaluate(() => document.getElementById("go-say").textContent.trim())), "对手模块补载：角色也回来了");
  assert(!errs.length, "对手模块补载：页面没有报错", errs.join(" / "));
  await ctx.close();
});

const { shard, total } = gate.done();
if (shard.count > 1) console.log(`shard ${shard.index}/${shard.count}: ${Math.ceil((total - shard.index + 1) / shard.count)} of ${total} scenarios`);
await browser.close();
server.close();
console.log("用时", ((Date.now() - T0) / 1000).toFixed(1) + "s");
if (failed) { console.error(failed + " 项失败"); process.exit(1); }
console.log("engine flows e2e: all passed");
