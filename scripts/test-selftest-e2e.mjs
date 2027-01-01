/**
 * Browser check for the automation build's page-side scenarios
 * (src/web/js/selftest-scenarios.js, v8-2-plan V1 step 2), before any runner
 * has launched the real app with them: every scenario runs here, in the order
 * scripts/automation-scenarios.mjs runs them, on one browser profile (a
 * restart is a new page in the same context), with window.zero stubbed.
 *
 * The stub stands in for main.zig: chess.selftestMode names the scenario;
 * chess.selftestReport keeps every report (scenario mode: it does not exit);
 * chess.selftestAck keeps the shot the driver last acknowledged (26.0 H);
 * chess.fetchGames does what main.zig does with CHESS_SYNC_BASE set — the
 * same paths and queries, against scripts/fake-sync-server.mjs, the answer
 * cut into games, `since` applied, {pgn, count, last} or the error code —
 * and chess.fetchProgress counts the games as they stream in. main.zig's own
 * half (the rebase, the http) is its Zig tests; the real app with the real
 * WebView is the CI job (build-macos.yml / build-windows.yml "automation").
 *
 * What only this can catch before CI: a scenario that throws, waits for
 * something the page never does, or judges the fake server's answers wrong.
 *
 *   node scripts/test-selftest-e2e.mjs
 */
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { launchBrowser, ENGINE } from "./e2e-browser.mjs";
import { startFakeSyncServer } from "./fake-sync-server.mjs";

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
const assert = (cond, msg) => {
  if (cond) console.log("ok:", msg);
  else { failed++; console.error("FAIL:", msg); }
};

const fake = await startFakeSyncServer({ delayMs: 40, games: 100 });
const UA = "chessboard (+https://github.com/hxddh/chessboard)";

/** sync.zig syncStatusError */
const statusError = (s) => (s === 0 ? "offline" : s === 200 ? null : s === 404 || s === 410 ? "not_found" : s === 429 ? "rate_limited" : "http");
/** sync.zig pgnUtcMs */
const utcMs = (g) => {
  const d = /\[UTCDate "(\d{4})\.(\d{2})\.(\d{2})"\]/.exec(g), t = /\[UTCTime "(\d{2}):(\d{2}):(\d{2})"\]/.exec(g);
  return d && t ? Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], +t[3]) : null;
};
const games = (body) => body.split(/^(?=\[Event )/m).map((g) => g.trim()).filter((g) => g.startsWith("[Event "));
let progress = null;
/** One GET as sync.zig's httpGet does it: the status, or 0 when nothing came back. */
async function get(url, accept, onText) {
  return new Promise((resolve) => {
    const req = http.get(url, { headers: { "user-agent": UA, accept } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { text += c; if (onText) onText(text); });
      res.on("end", () => resolve({ status: res.statusCode, text }));
      res.on("error", () => resolve({ status: 0, text: "" }));
    });
    req.on("error", () => resolve({ status: 0, text: "" }));
  });
}
/** sync.zig syncFetch, with the sites' host swapped for the fake server's. */
async function nativeFetch(p) {
  const answer = (list, since) => {
    const kept = list.filter((g) => !(since && utcMs(g) != null && utcMs(g) < since)).slice(0, p.max);
    const times = kept.map(utcMs).filter((x) => x != null);
    const r = { pgn: kept.join("\n\n"), count: kept.length };
    if (times.length) r.last = Math.max(...times);
    return r;
  };
  if (p.site === "lichess") {
    let q = "max=" + p.max + "&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence&clocks=true&evals=true&opening=false";
    if (p.since) q += "&since=" + p.since + "&sort=dateAsc";
    progress = 0;
    const r = await get(fake.base + "/api/games/user/" + p.user + "?" + q, "application/x-chess-pgn", (t) => { progress = Math.min(p.max, (t.match(/^\[Event /gm) || []).length); });
    progress = null;
    const e = statusError(r.status);
    return e ? (e === "http" ? { error: e, status: r.status } : { error: e }) : answer(games(r.text), p.since || 0);
  }
  const list = await get(fake.base + "/pub/player/" + p.user.toLowerCase() + "/games/archives", "application/json");
  const e = statusError(list.status);
  if (e) return { error: e };
  const months = JSON.parse(list.text).archives;
  const out = [];
  for (let i = months.length - 1; i >= 0 && i >= months.length - 3 && out.length < p.max; i--) {
    const m = await get(months[i].replace("https://api.chess.com", fake.base), "application/json");
    if (statusError(m.status)) break;
    const gs = JSON.parse(m.text).games.filter((g) => (g.rules || "chess") === "chess").map((g) => g.pgn.trim());
    out.push(...gs.reverse());
  }
  return answer(out, 0);
}

const browser = await launchBrowser();
console.log("引擎:", ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
// 12.0 R: as sync.zig does, an answer over PART_BYTES is held and read back
// through chess.fetchedPart in parts that end on a UTF-8 boundary
const PART_BYTES = 16 * 1024;
let held = null, heldTicket = 0, heldParts = 0;
await ctx.exposeFunction("__nativeFetch", async (p) => {
  const r = await nativeFetch(p);
  const text = Buffer.from(JSON.stringify(r), "utf8");
  if (text.length <= PART_BYTES) return r;
  held = text; heldTicket += 1;
  return { held: heldTicket, bytes: text.length };
});
await ctx.exposeFunction("__nativePart", (q) => {
  if (!held || q.ticket !== heldTicket || q.from > held.length) return { error: "gone" };
  let end = Math.min(q.from + PART_BYTES, held.length);
  while (end < held.length && end > q.from && (held[end] & 0xc0) === 0x80) end--;
  const part = held.subarray(q.from, end).toString("utf8");
  heldParts += 1;
  if (end === held.length) held = null;
  return { part, next: end };
});
await ctx.exposeFunction("__nativeProgress", () => (progress == null ? { busy: false, count: 0 } : { busy: true, count: progress }));

/** One launch: a new page on the same profile, running `scenario`; its last report. */
async function launch(scenario, drive, expectOk = true) {
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.addInitScript((scenario) => {
    window.__reports = [];
    window.__listeners = {};
    window.zero = {
      invoke: (cmd, payload) => {
        if (cmd === "chess.selftestMode") return Promise.resolve({ on: true, scenario });
        if (cmd === "chess.selftestReport") { window.__reports.push(JSON.parse(JSON.stringify(payload))); return Promise.resolve({ written: true }); }
        // 26.0 H: the handshake — this test plays the driver, setting __shotAck once its screenshot is taken
        if (cmd === "chess.selftestAck") return Promise.resolve({ shot: window.__shotAck || "" });
        if (cmd === "chess.fetchGames") return window.__nativeFetch(payload);
        if (cmd === "chess.fetchProgress") return window.__nativeProgress();
        if (cmd === "chess.fetchedPart") return window.__nativePart(payload);
        if (cmd === "chess.openPgn" || cmd === "chess.saveText") return Promise.resolve({ cancelled: true });
        return Promise.resolve(true);
      },
      on: (name, cb) => { (window.__listeners[name] = window.__listeners[name] || []).push(cb); return () => {}; },
      off: () => {},
      platform: { supports: () => Promise.resolve(true) },
      os: { addRecentDocument: () => Promise.resolve(true), clearRecentDocuments: () => Promise.resolve(true),
        showNotification: () => Promise.resolve(true), revealPath: () => Promise.resolve(true) },
      clipboard: { readText: () => Promise.resolve(""), writeText: () => Promise.resolve(true) },
    };
    window.__fire = (name, detail) => { for (const cb of window.__listeners[name] || []) cb(detail); };
  }, scenario);
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const last = () => page.evaluate(() => window.__reports[window.__reports.length - 1] || null);
  const stage = async (want, ms = 60000) => {
    const end = Date.now() + ms;
    for (;;) {
      const r = await last();
      if (r && (r.stage === want || r.stage === "done")) return r;
      if (Date.now() > end) return r;
      await page.waitForTimeout(100);
    }
  };
  if (drive) await drive(page, stage);
  const r = await stage("done", 120000);
  await page.close();
  assert(errs.length === 0, scenario + ": no page errors (" + errs.join(" | ") + ")");
  const bad = r ? Object.entries(r.checks || {}).filter(([, c]) => !c.pass).map(([k, c]) => k + ": " + c.err) : ["no report"];
  if (expectOk) assert(r && r.stage === "done" && r.ok === true, scenario + ": every check passed (" + (bad.join("; ") || Object.keys(r.checks).join(", ")) + ")");
  return r;
}

const seed = await launch("rep-seed");
assert(seed.checks.syncOff && seed.checks.syncOff.pass, "rep-seed: 允许联网同步 is off on a fresh profile (R5)");
// 22.0 G4′: the first launch of a fresh profile shows the first-run question, and says which language it came up in
assert(seed.checks.firstRun && seed.checks.firstRun.pass && seed.checks.firstRun.options === 3 && seed.checks.firstRun.lang === "zh-CN",
  "22.0 G4′ rep-seed: the first-run question is up with its three ways in, in the page's language (" + JSON.stringify(seed.checks.firstRun) + ")");
const indexed = await launch("rep-index");
const ix = indexed.checks.indexed || {};
assert(ix.lines && ix.lines.length === 2 && ix.records.length > 0 && ix.due > 0,
  "rep-index: the boot moved the two lines into chessboard.book, with records and cards due (" + JSON.stringify(ix) + ")");
const reread = await launch("rep-read");
const rb = reread.checks.readBack || {};
assert(JSON.stringify(rb.records) === JSON.stringify(ix.records) && JSON.stringify(rb.lines) === JSON.stringify(ix.lines), "rep-read: the same records and lines after a restart (R17)");

const sync = await launch("sync");
const li = sync.checks.lichess || {};
assert(li.count === 100 && li.progress && li.progress.distinct >= 3 && li.progress.rising, "sync: 100 games, 已取到 k 局 counting up (" + JSON.stringify(li.progress) + ")");
assert(li.frames && li.frames.frames > 0, "sync: the frames were timed meanwhile (" + JSON.stringify(li.frames) + ")");
// 12.0 R: the 100 games came back held and in parts, and joined to the same answer
assert(heldParts >= 10 && li.count === 100, "12.0 R sync: the 100-game answer was read back in " + heldParts + " parts, not one frame");
const asked = fake.requests.filter((r) => r.path === "/api/games/user/slow_tester");
assert(asked.length === 3 && !asked[0].query.since && asked.slice(1).every((r) => r.query.since && r.query.sort === "dateAsc"), "sync: the second and third Lichess requests carry since= and sort=dateAsc (R6a)");
assert(sync.checks.chesscom && sync.checks.chesscom.count === 9, "sync: Chess.com's month without its four Chess960 games (R7)");
for (const k of ["error:lichess:offline_user", "error:lichess:missing_user", "error:chesscom:missing_user", "error:lichess:limited_user"]) {
  assert(sync.checks[k] && sync.checks[k].pass, "sync: " + k + " reads as " + (sync.checks[k] && sync.checks[k].key));
}

const pseed = await launch("prefetch-seed");
const pread = await launch("prefetch-read");
assert(pseed.checks.seeded.n === 409 && pread.checks.prefetch.n === pseed.checks.seeded.n,
  "prefetch: the next launch's chunk-boot.js prefetch answered with the whole library (" + pseed.checks.seeded.n + " → " + pread.checks.prefetch.n + ", " + pread.checks.prefetch.ms + " ms) (R18)");

const menus = await launch("menus", async (page, stage) => {
  const a = await stage("armed");
  if (!a || a.stage !== "armed") return;
  await page.evaluate(() => window.__fire("shortcut", { command: "game.new" }));
  const b = await stage("next");
  if (!b || b.stage !== "next") return;
  await page.evaluate(() => window.__fire("shortcut", JSON.stringify({ command: "view.repertoire" })));
});
assert(menus.checks["game.new"].pass && menus.checks["view.repertoire"].pass, "menus: game.new opens 新对局, view.repertoire shows 我的开局书");

// 21.0 G1: the pages walk — every page judged as drawn, each held for the
// driver's screenshot (here page.screenshot stands in for screencapture /
// CopyFromScreen) until the driver acknowledges it (26.0 H), the review's
// engine scripted as test-review-e2e.mjs does
const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), "chess-g1-"));
const shotsTaken = {};
const pages = await launch("pages", async (page) => {
  await page.waitForFunction(() => window.__chess && window.__chess.engine);
  await page.evaluate(() => {
    window.__chess.engine.isReady = () => true;
    window.__chess.engine.analyze = async (fen) => ({ cp: 20, mate: null, turn: fen.split(" ")[1], best: null, pv: [] });
  });
  const end = Date.now() + 300000;
  while (Date.now() < end) {
    const st = await page.evaluate(() => { const r = window.__reports[window.__reports.length - 1]; return r ? r.stage : null; });
    if (st === "done") return;
    if (st && st.startsWith("size:")) {
      await page.setViewportSize(st === "size:small" ? { width: 520, height: 530 } : { width: 1024, height: 690 });
      await page.evaluate((n) => { window.__shotAck = n; }, "size-" + st.slice(5));
    }
    if (st && st.startsWith("shot:") && !(st.slice(5) in shotsTaken)) {
      await page.screenshot({ path: path.join(shotDir, st.slice(5) + ".png") });
      const after = await page.evaluate(() => window.__reports[window.__reports.length - 1].stage);
      shotsTaken[st.slice(5)] = after === st;
      await page.evaluate((n) => { window.__shotAck = n; }, st.slice(5));
    }
    await page.waitForTimeout(100);
  }
});
const pageChecks = Object.keys(pages.checks || {}).filter((k) => k.startsWith("page:"));
assert(pageChecks.length === 22 && pageChecks.every((k) => pages.checks[k].pass),
  "21.0 G1 / 22.0 G3′ / 42.1 pages: 22 pages judged drawn, nine of them in Chinese (" + pageChecks.map((k) => k.slice(5) + (pages.checks[k].pass ? "" : " ✗ " + pages.checks[k].err)).join("，") + ")");
assert(Object.keys(shotsTaken).length === 22 && Object.values(shotsTaken).every(Boolean),
  "21.0 G1 pages: each page held still for its screenshot (" + JSON.stringify(shotsTaken) + ")");
{
  // 26.0 H: and moved on only once the driver said it had it
  const acks = Object.keys(pages.checks || {}).filter((k) => k.startsWith("ack:"));
  assert(acks.length === 22 && acks.every((k) => pages.checks[k].pass),
    "26.0 H pages: every shot was acknowledged before the page moved on (" + acks.map((k) => k.slice(4) + " " + (pages.checks[k].pass ? pages.checks[k].ms + " ms" : "✗ " + pages.checks[k].err)).join("，") + ")");
}
{
  // 22.0 G3′: the four Chinese pages really were Chinese; F6: the profile's
  // own language and appearance are back afterwards
  const zh = ["zh-home", "zh-play", "zh-train-course", "zh-settings"].map((n) => pages.checks["page:" + n] || {});
  assert(zh.every((c) => c.pass && c.lang === "zh-CN"), "22.0 G3′ pages: 今天、下棋、课程、设置 are judged in Chinese too (" + zh.map((c) => c.lang || c.err).join("，") + ")");
}
{
  // 42.1: a picture of 下棋 is of a game to begin, one of a review is of the review, and the small window was small
  const win = (n) => ((pages.checks["page:" + n] || {}).win || {}).w;
  assert(["play", "zh-play", "zh-large-play", "zh-small-play", "dark-play", "review", "zh-review"].every((n) => (pages.checks["page:" + n] || {}).pass) &&
    win("zh-small-home") === 520 && win("zh-small-play") === 520 && win("dark-home") === 1024,
    "42.1 pages: each picture is of what its name says, and two are of the smallest window (" + ["zh-large-play", "zh-small-home", "zh-small-play", "dark-home"].map((n) => n + " " + win(n)).join("，") + ")");
}
const play = pages.checks["page:play"] || {};
assert(play.board && play.board.colours >= 2 && !play.board.tainted, "21.0 G1 pages: the board canvas was read as pixels (" + JSON.stringify(play.board) + ")");
assert(pages.checks.errors && pages.checks.errors.pass, "21.0 G1 pages: no uncaught error (" + (pages.checks.errors && pages.checks.errors.err) + ")");
if (process.env.KEEP_SHOTS) fs.cpSync(shotDir, process.env.KEEP_SHOTS, { recursive: true });
fs.rmSync(shotDir, { recursive: true, force: true });

// 21.0 G1: the judge is not a rubber stamp. judgePage, imported into a live
// page as a module, must fail a page whose stylesheet never arrived and a
// board canvas with nothing drawn on it — what 20.0 shipped with green CI.
async function judgeIn(page, step, before) {
  return page.evaluate(async ({ step, before }) => {
    const m = await import("/js/selftest-scenarios.js");
    document.querySelector("#rail .rail-btn[data-view=\"" + step.view + "\"]").click();
    await new Promise((r) => setTimeout(r, 600));
    if (before === "clear-board") { const cv = document.getElementById("board"); cv.getContext("2d").clearRect(0, 0, cv.width, cv.height); }
    try { m.judgePage(step, m.uaDefaults()); return "passed"; } catch (e) { return e.message; }
  }, { step, before });
}
{
  const page = await ctx.newPage();
  await page.route("**/styles.css", (r) => r.abort());
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => window.__chess && document.getElementById("rail"));
  const said = await judgeIn(page, { name: "home", view: "home" });
  await page.close();
  assert(/styles\.css has 0 rules/.test(said) && /browser default|browser's button style|display:block/.test(said),
    "21.0 G1 judge: a page without its stylesheet fails (" + said.slice(0, 200) + ")");
}
{
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => window.__chess && document.getElementById("rail"));
  const ok = await judgeIn(page, { name: "play", view: "play", board: true });
  const said = await judgeIn(page, { name: "play", view: "play", board: true }, "clear-board");
  await page.close();
  assert(ok === "passed" && /board canvas is blank/.test(said), "21.0 G1 judge: the drawn board passes, a cleared one fails (" + ok + " / " + said.slice(0, 160) + ")");
}

const none = await launch("no-such", null, false);
assert(none && none.stage === "done" && none.ok === false && /no scenario/.test(none.err || ""), "an unknown scenario reports itself failed, not ok (" + (none && none.err) + ")");
await ctx.close();
await browser.close();
await fake.close();
server.close();
if (failed) { console.error(failed + " 项失败"); process.exit(1); }
console.log("自检场景（页面一半）全部通过");
