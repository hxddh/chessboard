/**
 * Launch the packaged app in self-test mode, twice, and read its verdict.
 *
 * 6.0 to 7.3 shipped an app whose engine never started. Every check the
 * release ran was green, because none of them ever launched the packaged app:
 * CI drove Chromium and WebKit, which stand in for WebView2 and WKWebView but
 * are not them. This is the one step that runs the real thing. The platform
 * build pipelines call it on the binary they just packaged, before uploading.
 *
 * CHESS_SELFTEST=1 makes the page run its checks (app.js runSelftest); the
 * native side writes the page's report to CHESS_SELFTEST_OUT and exits 0 or 1
 * (main.zig). Each launch gets 120 s. The report carries one entry per check:
 *
 *   engine   Stockfish starts and gives a legal move (7.5)
 *   opponent Maia-3, the net twenty of the twenty-one opponents play with, plays a
 *            real move for two of them, timed; Stockfish in its place fails (38.0)
 *   appdata  the native save file takes a write and gives it back (7.6)
 *   chunk    js/chunk-eco.js loads over zero:// and names 1.e4 c5 (7.6), and
 *            the language and mined-puzzle chunks load too (v8-0-plan F5)
 *   restart  a localStorage marker survives a restart (7.6)
 *   sound    the default sound set builds and renders offline, not silent (7.7)
 *   idb      IndexedDB on the zero:// origin: the library's database takes a
 *            marker and gives it back, and keeps it across the restart
 *            (v8-1-plan N3 — Playwright's WebKit only ever saw http(s))
 *   chunkSync the language chunks chunk-boot.js document.write()s had run
 *            before bundle.js (v8-1-plan N3, v8-0-plan F5)
 *   nativeIo chess.openPgn / chess.saveText answer a probe, and the platform
 *            gives the native side both file dialogs (v8-1-plan N2 / N3)
 *
 * All but `restart` and `idb` the page judges for itself, on each launch.
 * Those two need two launches: every launch reports the marker it found and
 * writes a fresh one, and the second launch must have found the one the
 * first wrote. That comparison happens here, which is why the app is
 * launched twice. `chunkSync` also needs both: a launch in Chinese plans no
 * language chunk and so shows nothing (it switches the next launch to
 * English), and one of the two launches must have planned one and passed.
 *
 * The step fails unless every check passed on both launches, and the failure
 * names the checks that did not.
 *
 * Both launches run with one temporary profile (review P3-7): HOME, and
 * APPDATA on Windows, point into this run's temp folder, so the app's own
 * data directory — the profile/ mirror, the `lang` file the menus are picked
 * by, the self-test's appdata round trip — is a fresh one that the second
 * launch shares with the first, and a local run leaves nothing of it in the
 * developer's real profile. The WebView's own storage does not follow:
 * WKWebView keeps localStorage and IndexedDB under the real user's
 * ~/Library (it asks the system for the home folder, not $HOME), and the
 * SDK starts WebView2 with no user-data folder, which puts it beside the
 * exe (or, when the exe's folder cannot be written to, main.zig sends it to
 * %LOCALAPPDATA%\Chessboard\WebView2 — v8-4-plan V1; build-windows.yml runs
 * this script once more from such a folder). So a local run still leaves the restart / idb markers, and the
 * English the first launch switches to (chunkSync), in that storage; on a
 * CI runner, which starts empty, the two are one and the same fresh state.
 *
 * The app starts in that temp folder, then in its own folder, never in the checkout: the
 * checkout has a frontend/dist of its own, and until 8.2.1 the Windows
 * build read its page from the current directory (v8-3-plan V1) — run from
 * the repository the self-test passed while the packaged app, started from
 * Explorer, had no page at all.
 *
 *   node scripts/selftest-app.mjs <path to the packaged executable>
 */
import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) {
  console.error("FAIL: 没有找到要自检的可执行文件：" + exe);
  process.exit(1);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chess-selftest-"));
// the one profile both launches share (see above): made once, here, never per launch
const home = path.join(dir, "home");
const profile = process.platform === "win32"
  ? { HOME: home, APPDATA: path.join(home, "AppData", "Roaming") }
  : { HOME: home };
for (const d of Object.values(profile)) fs.mkdirSync(d, { recursive: true });
const LIMIT_MS = 120000;
const CHECKS = ["engine", "opponent", "appdata", "chunk", "restart", "sound", "idb", "chunkSync", "nativeIo"];

/** One launch. @returns {Promise<{report: object|null, code: number|null, why: string|null}>} */
async function launch(n, cwd) {
  const out = path.join(dir, "report-" + n + ".json");
  const t0 = Date.now();
  const child = spawn(path.resolve(exe), [], {
    cwd,
    env: { ...process.env, ...profile, CHESS_SELFTEST: "1", CHESS_SELFTEST_OUT: out },
    stdio: "inherit",
  });
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  let timer = null;
  const timedOut = new Promise((resolve) => { timer = setTimeout(() => resolve(null), LIMIT_MS); });
  const result = await Promise.race([exited, timedOut]);
  // the pending timer would otherwise keep node alive for the full limit
  // after the app has already answered (the first CI run sat there, green)
  clearTimeout(timer);
  if (!result) {
    child.kill();
    // let the killed process go before the next launch opens the same profile
    await exited.catch(() => {});
    return { report: null, code: null, why: LIMIT_MS / 1000 + " 秒内应用没有交回自检结果（窗口没起来，或页面没跑到自检）" };
  }
  let report = null;
  try { report = JSON.parse(fs.readFileSync(out, "utf8")); } catch { /* reported below */ }
  console.log("第 " + n + " 次启动：退出码 " + result.code + (result.signal ? "（信号 " + result.signal + "）" : "") +
    "，用时 " + Math.round((Date.now() - t0) / 1000) + " 秒");
  console.log("第 " + n + " 次启动的自检报告：" + (report ? JSON.stringify(report) : "（没有写出报告）"));
  if (!report) return { report: null, code: result.code, why: "应用退出了，但没有写出自检报告" };
  if (report.ok === true && result.code !== 0) return { report, code: result.code, why: "报告说 ok，退出码却是 " + result.code };
  return { report, code: result.code, why: null };
}

// v8-3-plan V1: the first launch in this run's temp folder, the second in the
// executable's own folder — the current directory a double click in Explorer
// (or Finder's launch of Contents/MacOS) gives it. Neither is the checkout.
const runs = [await launch(1, dir), await launch(2, path.dirname(path.resolve(exe)))];

// check → the reasons it failed, per launch
const failures = new Map();
const fail = (check, why) => { if (!failures.has(check)) failures.set(check, []); failures.get(check).push(why); };
runs.forEach((run, i) => {
  const n = "第 " + (i + 1) + " 次启动";
  if (run.why) fail("launch", n + "：" + run.why);
  if (!run.report) return;
  const checks = run.report.checks || {};
  for (const k of CHECKS) {
    const c = checks[k];
    if (!c) fail(k, n + "：报告里没有这一项（报告来自更早的页面？）");
    else if (c.pass !== true) fail(k, n + "：" + (c.err || "没有通过"));
  }
  if (run.report.ok !== true && !Object.keys(checks).length) fail("engine", n + "：" + (run.report.err || "原因不明"));
});
const [a, b] = runs.map((r) => r.report && r.report.checks && r.report.checks.restart);
if (a && b && a.pass && b.pass && b.found !== a.wrote) {
  fail("restart", "第 2 次启动读到的 localStorage 标记是 " + JSON.stringify(b.found ?? null) +
    "，第 1 次写的是 " + JSON.stringify(a.wrote) + " —— 重启之后状态没留下来");
}

// v8-1-plan N3: the same restart comparison, for IndexedDB on zero://
const [ia, ib] = runs.map((r) => r.report && r.report.checks && r.report.checks.idb);
if (ia && ib && ia.pass && ib.pass && ib.found !== ia.wrote) {
  fail("idb", "第 2 次启动在 IndexedDB（chessboard.games 的 meta 表）里读到的标记是 " + JSON.stringify(ib.found ?? null) +
    "，第 1 次写的是 " + JSON.stringify(ia.wrote) + " —— zero:// 上的 IndexedDB 重启后没留下来，棋谱库只能退回 localStorage");
}
const synced = runs.map((r) => r.report && r.report.checks && r.report.checks.chunkSync)
  .filter((c) => c && c.pass && Array.isArray(c.planned) && c.planned.length);
if (runs.every((r) => r.report) && !synced.length && !failures.has("chunkSync")) {
  fail("chunkSync", "两次启动都没有要加载的语言块（都是中文），document.write 的同步加载一次也没验证到");
}

console.log("各项：" + CHECKS.map((k) => k + " " + (failures.has(k) ? "FAIL" : "ok")).join("，"));
if (failures.size) {
  for (const [check, whys] of failures) for (const why of whys) console.error("FAIL: " + check + " —— " + why);
  console.error("FAIL: 打包好的应用自检没过：" + [...failures.keys()].join("、"));
  process.exit(1);
}
const r1 = runs[0].report;
console.log("ok: 打包好的应用启动了引擎（第一步 " + r1.move + "，" + r1.checks.engine.ms + " ms），Maia-3 替两档对手真走了一步（" + r1.checks.opponent.moves.map((m) => m.id + " " + m.san + "，网络 " + m.net + " ms、连等待 " + m.all + " ms").join("；") + "），存档读写来回一致，" +
  "eco 分块查到「" + r1.checks.chunk.name + "」，重启后 localStorage 标记还在，" +
  r1.checks.sound.sounds + " 种音效离线渲染都有声；IndexedDB 标记重启后还在，" +
  synced[0].planned.join("、") + " 在首帧前已经执行，chess.openPgn / chess.saveText 都在");
process.exit(0);
