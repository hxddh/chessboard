/**
 * 41.0：连用两个月。排课和复习都用应用自己的模块（planner.js、srs.js），一天一天往下走。
 *
 * 单独看哪一天，40.x 的计划都说得通：先还债，再练弱项，再来一盘。连着看才露馅——
 * 三个位置天天被占满，60 天只排到 4 次课；每天只还 3 题，欠账越滚越多。
 * 这里问的就是连着看的那些事：课轮得到、弱项轮得到、欠账还得清。
 * 纯函数、不开浏览器，随静态检查跑。
 */
import path from "path";
import { fileURLToPath } from "url";
import { loadAppModules } from "./lib/app-module.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const { ChessPlanner: P, ChessSrs: S } = loadAppModules(["src/web/js/srs.js", "src/web/js/planner.js"]);
let failed = 0;
const assert = (ok, msg, got) => { if (ok) console.log("ok  ", msg); else { failed++; console.error("FAIL", msg, got === undefined ? "" : JSON.stringify(got)); } };

const DAYS = 60;
/** One player, `DAYS` evenings. `p`: how often an answer is right; `skip`: how often the day is missed. */
function live({ p, seed, skip = 0, rep = 0 }) {
  let z = seed, id = 0, lastLesson = -9, lessons = 0, maxOwed = 0, days = 0, minutes = 0;
  const rnd = () => (z = (z * 1103515245 + 12345) % 2147483648) / 2147483648;
  const queue = {}, seen = {};
  for (let d = 0; d < DAYS; d++) {
    if (rnd() < skip) continue;
    days++;
    const now = new Date(2026, 0, 1 + d, 20).getTime(), owed = S.dueCount(queue, now);
    maxOwed = Math.max(maxOwed, owed);
    const { steps } = P.plan({ owed, mineUnsolved: 0, focus: null, weakCat: "m2", weakMotif: null, libMotif: null, libQueued: 0,
      gameMotif: d > 5 ? { motif: "hanging", games: 4, n: 5 } : null, lessonNext: 11 + lessons, opUnsolved: true,
      lessonDue: d - lastLesson >= 2, repDay: d % 3 === 0, repDue: rep, playedToday: false, fresh: false, placed: false, first: null });
    minutes += P.minutes(steps);
    for (const s of steps) {
      seen[s.kind] = (seen[s.kind] || 0) + 1;
      if (s.kind === "review") {
        for (const k of S.dueQueue(queue, now, 20).slice(0, s.n)) {
          // missed, then walked through to the end: owed again tomorrow
          const right = rnd() < p, e = S.onSolve(right ? queue[k] : S.onMiss(queue[k], now), now);
          if (e) queue[k] = e; else delete queue[k];
        }
      } else if (s.kind === "motif" || s.kind === "weak") {
        for (let i = 0; i < s.n; i++) if (rnd() > p) queue["p" + id++] = S.onMiss(null, now);
      } else if (s.kind === "lesson") { lessons++; lastLesson = d; } else if (s.kind === "game") queue["g" + id++] = Object.assign(S.onMiss(null, now), { q: 1 });
    }
  }
  return { lessons, maxOwed, weak: (seen.motif || 0) + (seen.weak || 0), rep: seen.repdue || 0, perDay: Math.round(minutes / days), days };
}
const SEEDS = [1, 7, 23, 99, 500, 1234, 4242, 9001];
const worst = (o) => {
  const r = SEEDS.map((seed) => live(Object.assign({ seed }, o))), min = (k) => Math.min(...r.map((x) => x[k])), max = (k) => Math.max(...r.map((x) => x[k]));
  return { lessons: min("lessons"), weak: min("weak"), rep: min("rep"), maxOwed: max("maxOwed"), perDay: max("perDay") };
};
const every = worst({ p: 0.7 }), sharp = worst({ p: 0.85 }), book = worst({ p: 0.7, rep: 4 }), away = worst({ p: 0.7, skip: 0.4 });
console.log("每天都来 · 对七成", every, "\n每天都来 · 对八成五", sharp, "\n有自己的开局书", book, "\n四成日子没来", away);
assert(every.lessons >= 20 && sharp.lessons >= 20, "60 天至少排到 20 次课", [every.lessons, sharp.lessons]);
assert(every.weak >= 8 && sharp.weak >= 8, "弱项也轮得到", [every.weak, sharp.weak]);
assert(every.maxOwed <= 20 && sharp.maxOwed <= 20, "复习欠账不超过 20 题", [every.maxOwed, sharp.maxOwed]);
assert(book.rep >= 15 && book.lessons >= 15, "有自己的开局书：谱和课都轮得到", book);
assert(away.lessons >= 12 && away.maxOwed <= 25, "常缺席的人：课还在，欠账不滚", away);
assert(every.perDay <= 30, "一天的量在半小时以内", every.perDay);
process.exit(failed ? 1 : 0);
