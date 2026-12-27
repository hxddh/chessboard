/**
 * 残局训练营, end to end on the REAL Stockfish (v8-1-plan T2).
 *
 *   1 分块      the first frame fetches no chunk-endgames.js; 训练 · 残局 does
 *               (9.0 S3: the segment, not a mixed 学习 目录), and its 目录
 *               lists the 90 positions under five themes and nothing else
 *   2 走错      a position played wrong (马拦兵, not Ne3+): the engine at full
 *               strength queens, the run fails, and the position is in the
 *               review queue (learn key → eg.srs), due now
 *   3 走对      the same position played right: Ne3+ … Nxc2 is a draw by
 *               insufficient material, the goal; it is marked done and walks
 *               up the review ladder
 *   4 我的      the section counts it (1/90), shows no review due, and
 *               训练 · 残局 opens where it was left, else the next untried position;
 *               残局 picks up where it was left (9.0 S3) after 课程
 *   5 旧存档    an 8.0 learn key (no eg) loads: the course progress is kept
 *               and the camp reads 0/90
 *   6 三语      zh-CN / en / ja at 1400 and 520 wide: nothing in the camp's
 *               list, its lesson card or its 我的 section is cut off
 *
 * The engine plays White's opponent at 满强度 (tier extreme); the page is
 * served from src/web with the real engine-src.js (generated if missing).
 *   node scripts/test-endgames-e2e.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "src", "web");
{
  const src = path.join(ROOT, "js", "engine-src.js");
  if (!fs.existsSync(src) || fs.statSync(src).size <= 2000000) {
    execFileSync(process.execPath, [path.join(HERE, "gen-engine-src.mjs")], { stdio: "inherit" });
  }
}
const { launchBrowser, ENGINE } = await import("./e2e-browser.mjs");

const served = [];
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  served.push(p);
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
console.log("引擎:", ENGINE);

async function openPage(settings, seed, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1400, height: 1000 }, locale: (settings && settings.langId) || "zh-CN" });
  await ctx.addInitScript(([s, sd]) => {
    if (!sessionStorage.getItem("eg.seeded")) {
      localStorage.setItem("chess.settings", JSON.stringify(Object.assign({ langId: "zh-CN", sideTab: "play", soundOn: false }, s)));
      localStorage.setItem("chess.panelOpen", "1");
      for (const [k, v] of Object.entries(sd || {})) localStorage.setItem(k, v);
      sessionStorage.setItem("eg.seeded", "1");
    }
    window.__toasts = [];
    let last = "";
    new MutationObserver(() => {
      const el = document.getElementById("toast");
      const s2 = el ? (el.textContent || "").trim() : "";
      if (s2 && s2 !== last) window.__toasts.push(s2);
      last = s2;
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, [settings, seed || null]);
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForTimeout(900);
  if (await page.isVisible("#pick-cancel")) await page.click("#pick-cancel");
  return { ctx, page, errs };
}
async function until(fn, ms, step = 200) {
  const t0 = Date.now();
  let v;
  for (;;) {
    v = await fn();
    if (v || Date.now() - t0 > ms) return v;
    await new Promise((r) => setTimeout(r, step));
  }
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
const learnKey = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem("chess.learn") || "null"); } catch { return null; } });
const campItems = (page) => page.evaluate(() => document.querySelectorAll("#lesson-list button[data-eg]").length);
/** 9.0 S3: the segment lit in 训练's switch (null when it is hidden) */
const trainSeg = (page) => page.evaluate(() => {
  const row = document.getElementById("train-seg");
  const b = row && !row.hidden && row.querySelector("button[data-seg].active");
  return b ? b.dataset.seg : null;
});
/** 9.0 S3: into 训练's 残局 segment — the camp's own catalog */
async function toEndgames(page) {
  // a page (我的, 今天) may cover the board while the switch under it is lit
  if ((await page.evaluate(() => document.getElementById("app").dataset.view)) !== "train") await page.click('#rail button[data-view="train"]');
  if ((await trainSeg(page)) !== "endgame") await page.click('#train-seg button[data-seg="endgame"]');
  return until(() => campItems(page), 8000);
}
async function openEndgame(page, id) {
  await toEndgames(page);
  return page.evaluate((x) => {
    const b = document.querySelector('#lesson-list button[data-eg="' + x + '"]');
    if (b) b.click();
    return !!b;
  }, id);
}
/** what the board shows, from the canvas: is square `sq` occupied */
const occ = (page, sq) => page.evaluate((q) => {
  const c = document.getElementById("board"), g = c.getContext("2d");
  const step = c.width / 8, f = q.charCodeAt(0) - 97, rk = 8 - Number(q[1]);
  const d = g.getImageData(Math.round(f * step + step * 0.2), Math.round(rk * step + step * 0.2), Math.round(step * 0.6), Math.round(step * 0.6)).data;
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; lo = Math.min(lo, l); hi = Math.max(hi, l); }
  return hi - lo > 60;
}, sq);

// --- 1. 分块 ------------------------------------------------------------------
{
  served.length = 0;
  const { ctx, page, errs } = await openPage({ mode: "ai" });
  await page.waitForTimeout(600);
  assert(!served.some((p) => p.includes("chunk-endgames")), "人机模式打开：不取 chunk-endgames.js");
  const n = await toEndgames(page);
  assert(served.some((p) => p.includes("chunk-endgames")), "进训练 · 残局以后才取分块");
  const cat = await page.evaluate(() => ({
    parts: [...document.querySelectorAll("#lesson-list .lesson-part")].map((h) => h.textContent),
    lessons: document.querySelectorAll("#lesson-list button[data-i], #lesson-list button[data-c], #lesson-list button[data-gs]").length,
    head: document.getElementById("lesson-list-h").textContent,
    seg: document.querySelector("#train-seg button.active") && document.querySelector("#train-seg button.active").dataset.seg,
    view: document.getElementById("app").getAttribute("data-view"),
  }));
  const parts = cat.parts.filter((s) => /残局训练营/.test(s));
  assert(n === 90 && parts.length === 5 && cat.parts.length === 5, "残局的目录就是训练营：5 个主题、90 个残局（" + n + "，" + parts.length + "）", cat.parts.join(" | "));
  assert(cat.lessons === 0 && /全部 90 个残局/.test(cat.head) && cat.seg === "endgame" && cat.view === "train",
    "9.0 S3：残局这一段的目录只有残局（没有课、没有名局），标题「全部 90 个残局」", JSON.stringify(Object.assign({}, cat, { parts: undefined })));
  assert(!errs.length, "分块：页面没有报错", errs.join(" / "));
  await ctx.close();
}

// --- 2–4. 走错、走对、「我的」 --------------------------------------------------
{
  const { ctx, page, errs } = await openPage({ mode: "learn", view: "play" });
  assert(await openEndgame(page, "mi-n-stop"), "走错：点开「马拦兵：带将的双击」");
  await page.waitForTimeout(500);
  const card = await page.evaluate(() => ({
    title: document.getElementById("lesson-title").textContent, task: document.getElementById("lesson-task").textContent,
    text: document.getElementById("lesson-text").textContent, status: document.getElementById("status") ? document.getElementById("status").textContent : "",
    opp: document.getElementById("black-role") ? document.getElementById("black-role").textContent : "",
  }));
  assert(/马拦兵/.test(card.title) && /守和/.test(card.task), "卡片写着名字和目标（守和）", JSON.stringify(card).slice(0, 200));
  assert(/残局库/.test(card.text) && !/Syzygy/.test(card.text), "出处一行写明查过残局库（v9-0-plan S6：不写 Syzygy 这个名字）", card.text.slice(-80));
  assert(/全力/.test(card.opp), "对手是全力档的引擎", card.opp);
  assert((await occ(page, "d1")) && (await occ(page, "c2")), "局面摆上了（d1 马、c2 兵）");
  // wrong: Kf2 lets the pawn run; the engine queens at full strength
  await clickMove(page, "g2", "f2");
  // 22.0 A3: said under the task card (the toast is for when the card is out of sight)
  const failedRun = await until(() => page.evaluate(() => { const fb = document.getElementById("lesson-fb");
    return (fb && !fb.hidden && /已排进复习/.test(fb.textContent) ? fb.textContent : null) || window.__toasts.find((s) => /已排进复习/.test(s)) || null; }), 20000, 250);
  assert(!!failedRun, "走错：引擎升变，判失败并排进复习", failedRun);
  let lk = await learnKey(page);
  const e1 = lk && lk.eg && lk.eg.srs && lk.eg.srs["mi-n-stop"];
  assert(!!e1 && e1.s === 0 && e1.due <= Date.now() && !(lk.eg.done || {})["mi-n-stop"], "走错：learn 键里记进复习队列、今天到期，不算做过", JSON.stringify(lk && lk.eg));
  // right: the run restarts itself after the failure (lessons.js learnRetryTask)
  await until(async () => (await occ(page, "d1")) && !(await occ(page, "f2")), 6000, 200);
  await clickMove(page, "d1", "e3");
  const replied = await until(async () => !(await occ(page, "c4")), 20000, 250);
  assert(replied, "走对：Ne3+ 之后引擎应了一手");
  const kingTook = await page.evaluate(() => null);
  void kingTook;
  // Nxc2 if the pawn is still there (the king may already have given it up)
  if (await occ(page, "c2")) await clickMove(page, "e3", "c2");
  const done = await until(() => page.evaluate(() => /完成/.test(document.getElementById("lesson-task").textContent)), 20000, 250);
  assert(done, "走对：吃掉兵就是子力不足的和棋，目标达成");
  lk = await learnKey(page);
  // due at the next midnight, however near it is (an hour ahead failed at 23:55 on main, 2026-12-26)
  const e2 = lk && lk.eg && lk.eg.srs && lk.eg.srs["mi-n-stop"];
  assert(lk && lk.eg.done["mi-n-stop"] > 0 && e2 && e2.s === 1 && e2.ivl === 1 && e2.due > lk.eg.done["mi-n-stop"], "走对：记为做过，复习往后排", JSON.stringify(lk && lk.eg));
  const next = await page.evaluate(() => { const b = document.getElementById("lesson-next"); return { shown: !b.hidden, text: b.textContent, primary: b.classList.contains("primary") }; });
  assert(next.shown && /下一个残局/.test(next.text) && next.primary, "「下一个残局」亮着", JSON.stringify(next));
  // 我的
  await page.click('#rail button[data-view="me"]');
  await until(() => page.evaluate(() => !document.getElementById("sec-endgame").hidden), 6000);
  const me = await page.evaluate(() => ({
    shown: !document.getElementById("sec-endgame").hidden, meta: document.getElementById("eg-meta").textContent,
    rows: document.querySelectorAll("#eg-body .stat-row").length,
    doors: document.querySelectorAll("#sec-endgame button").length,
  }));
  // 9.0 S3: a record, not a second way in — the camp is 训练 · 残局
  assert(me.shown && me.meta === "1/90" && me.rows === 5 && me.doors === 0, "我的：训练营 1/90，五行，没有到期的复习，也没有第二个入口", JSON.stringify(me));
  await toEndgames(page);
  const opened = await page.evaluate(() => ({ view: document.getElementById("page-me").hidden, title: document.getElementById("lesson-title").textContent }));
  assert(opened.view && /马拦兵/.test(opened.title) && (await trainSeg(page)) === "endgame", "回到训练 · 残局：接着上次打开的那个（马拦兵）", JSON.stringify(opened));
  // 9.0 S3: each segment opens where it was left — 课程 and back to 残局 is 马拦兵 again
  await page.click('#train-seg button[data-seg="course"]');
  await page.waitForTimeout(500);
  const course = await page.evaluate(() => ({ title: document.getElementById("lesson-title").textContent, eg: document.querySelectorAll("#lesson-list button[data-eg]").length, les: document.querySelectorAll("#lesson-list button[data-i]").length }));
  assert(!/马拦兵/.test(course.title) && course.eg === 0 && course.les > 0 && (await trainSeg(page)) === "course", "9.0 S3：切到课程，目录换成课程的", JSON.stringify(course));
  await page.click('#train-seg button[data-seg="endgame"]');
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => document.getElementById("lesson-title").textContent);
  const lkBack = await learnKey(page);
  assert(/马拦兵/.test(back) && lkBack && lkBack.eg && lkBack.eg.last === "mi-n-stop", "9.0 S3：再切回残局，接着刚才那个（马拦兵），learn 键记着 eg.last", back + " " + JSON.stringify(lkBack && lkBack.eg && lkBack.eg.last));
  assert(!errs.length, "走错走对：页面没有报错", errs.join(" / "));
  await ctx.close();
}

// --- 5. 旧存档 ----------------------------------------------------------------
{
  const old = JSON.stringify({ v: 1, done: { board: true, squares: true }, last: 1 });
  const { ctx, page, errs } = await openPage({ mode: "learn" }, { "chess.learn": old });
  // 9.0 S3: 学习 opens on 课程 — the camp's list is 残局's, so wait for the lesson card
  // 26.0 F (L5): the bookmark (第 2 课) is done, so 课程 goes on to the next unfinished
  // one — the same lesson 今天 recommends (planner.js nextLesson); 8.0's progress still reads
  // 38.0: the course begins with moving a piece, and these two lessons come later in it:
  // the next one not done is 第 1 课, which that player never had to begin with
  await until(() => page.evaluate(() => /第 1 课/.test(document.getElementById("lesson-title").textContent)), 8000);
  const r = await page.evaluate(() => ({ prog: document.getElementById("learn-progress").textContent, title: document.getElementById("lesson-title").textContent }));
  assert(/2\/\d+/.test(r.prog) && /第 1 课/.test(r.title), "8.0 的教学进度照读：做过 2 课，接着新顺序里还没做的第一课", JSON.stringify(r));
  await page.click('#rail button[data-view="me"]');
  const meta = await until(() => page.evaluate(() => document.getElementById("eg-meta").textContent), 6000);
  assert(meta === "0/90", "……训练营从 0/90 开始", meta);
  const lk = await learnKey(page);
  assert(lk && lk.done.board && lk.done.squares && lk.last === 0, "……存回去的 learn 键没丢东西（书签跟着打开的那一课）", JSON.stringify(lk));
  assert(!errs.length, "旧存档：页面没有报错", errs.join(" / "));
  await ctx.close();
}

// --- 6. 三语，不截断 ------------------------------------------------------------
{
  const seed = JSON.stringify({ v: 1, done: {}, last: 0, eg: { done: { "kp-keysq": 1, "dr-vancura": 1 }, srs: { "rp-lucena2": { s: 0, n: 1, due: 1, ivl: 0 } } } });
  for (const lang of ["zh-CN", "en", "ja"]) {
    for (const viewport of [{ width: 1400, height: 900 }, { width: 520, height: 800 }]) {
      const tag = lang + " " + viewport.width;
      const { ctx, page, errs } = await openPage({ mode: "learn", langId: lang }, { "chess.learn": seed }, viewport);
      await page.evaluate(() => { const d = document.getElementById("lesson-fold"); if (d) d.open = true; });
      await openEndgame(page, "rp-lucena2");
      await page.waitForTimeout(400);
      const cut = (sel) => page.evaluate((s) => {
        const out = [];
        const scope = document.querySelector(s);
        const box = scope.getBoundingClientRect();
        for (const e of scope.querySelectorAll("button, .side-h, .stat-k, .stat-v, .lesson-title, .lesson-task, .lesson-part, #lesson-text p")) {
          if (!e.offsetParent || e.getBoundingClientRect().width <= 1) continue; // 15.0 S2: a screen reader's line is not drawn
          // 9.0 S3: the 教学 heading is for a screen reader only (sr-only:
          // a 1px box by design) — the switch over the panel names the segment
          if (e.classList.contains("sr-only")) continue;
          const r = e.getBoundingClientRect();
          if (e.scrollWidth > e.clientWidth + 1 || r.right > box.right + 1) out.push((e.id || e.textContent.trim().slice(0, 16)) + " " + e.scrollWidth + ">" + e.clientWidth);
        }
        return out;
      }, sel);
      const learnCut = await cut("#sec-learn");
      assert(learnCut.length === 0, tag + "：学习卡片和训练营目录没有被裁掉的字", learnCut.join(", "));
      // v8-3-plan T5: a card of the second part — its longest name, and the
      // longer source line of a position still waiting for the online table
      await page.evaluate(() => { const d = document.getElementById("lesson-fold"); if (d) d.open = true; });
      await openEndgame(page, "mi-same-b");
      await page.waitForTimeout(400);
      const pendCut = await cut("#sec-learn");
      const pendSrc = await page.evaluate(() => [...document.querySelectorAll("#lesson-text p")].map((p) => p.textContent).join(" "));
      assert(pendCut.length === 0 && /残局库|tablebase|テーブルベース/.test(pendSrc), tag + "：第二部的卡片（出处一行最长的那张）没有被裁掉的字",
        pendCut.join(", ") + " | " + pendSrc.slice(-60));
      const strip = await page.evaluate(() => { const e = document.getElementById("tr-head"); return e && e.offsetParent ? { t: e.textContent, over: e.scrollHeight > e.clientHeight + 1 } : null; });
      assert(!strip || !strip.over || strip.t.length > 0, tag + "：任务条有字", JSON.stringify(strip));
      await page.click('#rail button[data-view="me"]').catch(() => {});
      await until(() => page.evaluate(() => !document.getElementById("sec-endgame").hidden), 6000);
      const meCut = await cut("#sec-endgame");
      const rev = await page.evaluate(() => { const r = [...document.querySelectorAll("#eg-body .stat-row")].pop(); return r ? r.textContent : ""; });
      assert(meCut.length === 0 && /\d/.test(rev), tag + "：「我的」训练营一节没有被裁掉的字，到期复习写成一行（" + rev + "）", meCut.join(", "));
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(sideways <= 0, tag + "：页面不横向滚动（" + sideways + "px）");
      assert(!errs.length, tag + "：页面没有报错", errs.join(" / "));
      await ctx.close();
    }
  }
}

// --- 19.0 T3: the move that gives the win away is named when it is made ----
// 关键格 (Kd3, Pd2 v Kd6): 1.Kc3? steps off the key squares and …Kc5 holds
// (the engine: +5.7 before, 0.0 after; 1.Kd4 keeps +5.7).
// Through 18.0 the camp played on in silence and said 「和棋了」 a dozen moves
// later. Now it stops on Kc3, says so with the lesson's rule, and Z takes it back.
{
  const { ctx, page, errs } = await openPage({ mode: "learn" });
  assert(await openEndgame(page, "kp-keysq"), "T3：打开「关键格」");
  await page.waitForTimeout(1500); // the start is searched once, in the background
  const goal = await page.evaluate(() => document.getElementById("lesson-task").textContent);
  assert(/让兵升变/.test(goal), "19.0 T3：王兵残局的目标写「让兵升变」，不写将死", goal);
  await clickMove(page, "d3", "c3");
  const said = await until(() => page.evaluate(() => { const t = document.getElementById("lesson-task").textContent; return /走成了和棋/.test(t) ? t : null; }), 15000);
  assert(!!said && /先走王/.test(said) && /Z/.test(said), "19.0 T3：1.Kc3 当场停下：「这一步把胜局走成了和棋」，复述要领，说按 Z 退回", said);
  await page.keyboard.press("z");
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => document.getElementById("lesson-task").textContent);
  assert(!/走成了和棋/.test(back) && await occ(page, "d3") && !(await occ(page, "c3")), "19.0 T3：按 Z 退回，王回到 d3，提示复原", back);
  // the right way still works: the king onto a key square
  await clickMove(page, "d3", "d4");
  const replied = await until(() => page.evaluate(() => !/走成了和棋/.test(document.getElementById("lesson-task").textContent) && !document.querySelector(".engine-busy")), 15000);
  assert(replied, "19.0 T3：王走上关键格（Kd4）不会被叫停");
  assert(errs.length === 0, "T3：没有页面异常 — " + errs.join(" / "));
  await ctx.close();
}

// --- 25.4 (design-constraints §8): a wrong move is answered with why, as the
// opening drills answer theirs — explain.js's sentence, read off the engine's
// line after the move. In the camp: 车的残局「串击」 (Ra8, Pa7 v Ke7, Ra1),
// 1.Rf8? puts the rook next to the king — the stop says the win went, and now
// also that …Kxf8 takes the rook. In a course lesson: 第 56 课 (mg-trade),
// 1.Qd6?? — the lesson's own hint was all it said; now it says the queen was left unguarded.
{
  const { ctx, page, errs } = await openPage({ mode: "learn" });
  assert(await openEndgame(page, "rp-skewer"), "25.4：打开「串击」");
  await page.waitForTimeout(1500);
  await clickMove(page, "a8", "f8");
  const said = await until(() => page.evaluate(() => { const t = document.getElementById("lesson-task").textContent; return /走成了和棋：/.test(t) && /xf8/.test(t) ? t : null; }), 20000);
  assert(!!said && /Z/.test(said), "25.4 残局：1.Rf8? 叫停时说出为什么——对方 …Kxf8 吃掉车（explain.js 的句子），仍复述要领、说按 Z 退回",
    said || await page.evaluate(() => document.getElementById("lesson-task").textContent));
  assert(errs.length === 0, "25.4 残局：没有页面异常 — " + errs.join(" / "));
  await ctx.close();
}
{
  const { ctx, page, errs } = await openPage({ mode: "learn", view: "train", trainSeg: "course" },
    { "chess.learn": JSON.stringify({ v: 1, done: {}, last: 55 }) });   // 26.0 F: a bookmark on an unfinished lesson is where 课程 opens
  const title = await until(() => page.evaluate(() => { const t = document.getElementById("lesson-title").textContent; return /^第 56 课/.test(t) ? t : null; }), 10000);
  assert(!!title, "25.4：(打开第 56 课)", title);
  await page.waitForTimeout(800);
  // 27.0: no entry demo any more; were one playing, a click on the board would skip it, as a player would
  for (let i = 0; i < 20; i++) {
    const busy = await page.evaluate(() => { const b = document.getElementById("lesson-demo"); return !!b && !b.hidden && b.disabled; });
    if (!busy) break;
    const r = await page.evaluate(() => { const q = document.getElementById("board").getBoundingClientRect(); return { x: q.left + q.width / 16, y: q.bottom - q.height / 16 }; });
    await page.mouse.click(r.x, r.y);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(500);
  await clickMove(page, "d1", "d6");
  const fbText = () => page.evaluate(() => [(document.getElementById("lesson-fb") || {}).textContent || "", ...(window.__toasts || [])].join(" | "));
  const said = await until(async () => { const s = await fbText(); return /xd6，后没有保护住/.test(s) ? s : null; }, 20000);
  assert(!!said, "25.4 课程：1.Qd6?? 走错时说出为什么——对方 …xd6 吃掉没保护的后（不只是课的提示）", said || await fbText());
  // the explanation is about the move made; the answer is the lesson's own hint's business
  const why = (said || "").split(" | ")[0].split(" · ")[0];
  assert(!!why && !/Qxd8|♕xd8/.test(why), "25.4 课程：解释本身不报答案（Qxd8）", said);
  assert(errs.length === 0, "25.4 课程：没有页面异常 — " + errs.join(" / "));
  await ctx.close();
}

await browser.close();
server.close();
if (failed) { console.error(failed + " 项失败"); process.exit(1); }
console.log("endgames e2e: all passed");
