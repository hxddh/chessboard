/**
 * 35.0: can a player keep up with their own book of mistakes?
 *
 * Half a year, a day at a time, through the app's own rules — mistakes.js
 * files the drills and pushes the oldest out of a full book, srs.js says what
 * is owed today — for a player who gets four reviews in five right. Under
 * 34.0 (three drills a game, 1 → 3 → 7 → 21) a game and five reviews a day
 * taught nothing at all. `learned` is GRADUATE clean solves in a row; `left`
 * is one more, a fortnight later, after which the drill leaves the queue.
 * Seeded: the same numbers on every run.
 *   node scripts/test-review-load.mjs
 */
import { loadAppModules } from "./lib/app-module.mjs";
const { ChessSrs: S, ChessMistakes: M } = loadAppModules(["src/web/js/srs.js", "src/web/js/mistakes.js"]);
const DAY = 864e5, T0 = new Date(2027, 0, 4, 19).getTime(), DAYS = 180, RUNS = 5, RIGHT = 0.8;
const MOTIFS = ["fork", "hanging", "pin", "", "", "mateThreat", "loss"];

function halfYear(gamesAWeek, reviewsADay) {
  const T = { filed: 0, learned: 0, left: 0, lost: 0 };
  for (let run = 1; run <= RUNS; run++) {
    let seed = run * 97, list = [];
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const ps = { solved: {}, missed: {} }, learned = new Set();
    for (let d = 0; d < DAYS; d++) {
      const now = T0 + d * DAY;
      for (const id of S.dueQueue(ps.missed, now, 20).slice(0, reviewsADay)) {
        if (rnd() >= RIGHT) { ps.missed[id] = S.onMiss(ps.missed[id], now); continue; }
        ps.solved[id] = true;
        const e = S.onSolve(ps.missed[id], now);
        if (!e || e.s >= S.GRADUATE) learned.add(id);
        if (e) ps.missed[id] = e; else { delete ps.missed[id]; T.left++; }
      }
      if (rnd() < gamesAWeek / 7) {
        // a game with six blunders in it: the book takes what capPerGame lets through
        const from = { kind: "game", id: "g" + d };
        const cands = Array.from({ length: 6 }, (_, k) => ({ id: "mine:" + d + "-" + k, ply: k * 7, loss: 100 + rnd() * 500, motif: MOTIFS[Math.floor(rnd() * 7)], from }));
        const r = M.addMines(list, M.capPerGame(cands, M.PER_GAME, list), now, M.learnedIds(ps, S.GRADUATE));
        list = r.list; T.filed += r.added;
        M.queueFresh(ps.missed, r.ids, now, S.onMiss);
        for (const id of r.dropped) { if (!learned.has(id)) T.lost++; delete ps.missed[id]; delete ps.solved[id]; }
      }
    }
    T.learned += learned.size;
  }
  const pct = (n) => Math.round((100 * n) / T.filed);
  return { filed: T.filed / RUNS, learned: pct(T.learned), left: pct(T.left), lost: pct(T.lost) };
}

let failed = 0;
const assert = (ok, m) => { if (!ok) failed++; console[ok ? "log" : "error"]((ok ? "ok: " : "FAIL: ") + m); };
for (const [name, g, r, min] of [["每天 1 盘、复习 5 题", 7, 5, 50], ["每周 3 盘、每天复习 5 题", 3, 5, 80], ["每天 1 盘、复习 10 题", 7, 10, 80]]) {
  const x = halfYear(g, r);
  assert(x.learned >= min, `35.0 ${name}:半年 ${x.filed} 道错题学会 ${x.learned}%(要 ≥ ${min}%),十四天后复查也过、离队 ${x.left}%,没学会就被挤掉 ${x.lost}%`);
}
if (failed) process.exit(1);
