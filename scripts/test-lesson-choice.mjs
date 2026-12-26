/**
 * 38.0: the one move a review is about is one its player could have found.
 *
 * review-grade.js oneThing, over the ? and ?? of real rated games
 * (scripts/fixtures/lesson-choice.json, by measure-lesson.mjs — no engine and
 * no net here). Of the moves 37.0 chose, too many had a better move that
 * fewer than a tenth of people 400 points above would play; the promise is
 * under one in ten, without costing the lesson its reason.
 */
import fs from "fs";
import path from "path";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";

const { ChessReviewGrade: G } = loadAppModules(["src/web/js/chess.js", "src/web/js/review.js", "src/web/js/review-grade.js"]);
const { sets } = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/lesson-choice.json"), "utf8"));
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok: " : "FAIL: ") + what); if (!ok) failed++; };

const m = (ply, swing) => ({ ply, tag: "??", swing });
const all = () => true;
check(G.oneThing([m(1, 40), m(3, 30)], all, (i) => (i === 1 ? 0.02 : 0.5)).ply === 3, "a move out of reach gives way to one that cost nearly as much");
check(G.oneThing([m(1, 40), m(3, 10)], all, (i) => (i === 1 ? 0.02 : 0.5)).ply === 1, "…not to one that cost far less");
check(G.oneThing([m(1, 40), m(3, 30), m(5, 28)], (i) => i !== 3, (i) => (i === 1 ? 0.02 : 0.5)).ply === 5, "…and among those in reach a reason comes first");
check(G.oneThing([m(1, 40), m(3, 30)], all, () => undefined).ply === 1 && G.oneThing([m(1, 40), m(3, 30)], all).ply === 1, "with no answer from the net the choice is 35.0's");

for (const [month, games] of Object.entries(sets)) {
  const tally = (f) => {
    const got = games.map(([, rows]) => {
      const by = new Map(rows.map((r) => [r[0], r]));
      // as the card is dealt: the three costliest (review-grade.js keyMoments)
      const list = rows.map((r) => ({ ply: r[0], tag: r[1], swing: r[2] })).sort((a, b) => b.swing - a.swing || a.ply - b.ply).slice(0, G.MOMENTS_PER_SIDE);
      return by.get(f(list, by).ply);
    });
    const pct = (g) => 100 * got.filter(g).length / got.length;
    return { far: pct((r) => r[4] < 0.1), why: pct((r) => r[3]), cost: got.reduce((a, r) => a + r[2], 0) / got.length };
  };
  const was = tally((l, by) => G.oneThing(l, (i) => !!by.get(i)[3]));
  const now = tally((l, by) => G.oneThing(l, (i) => !!by.get(i)[3], (i) => by.get(i)[4]));
  const say = (x) => x.far.toFixed(1) + "% out of reach, " + x.why.toFixed(1) + "% with a reason, " + x.cost.toFixed(1) + " points lost";
  console.log(month + ", " + games.length + " games — 37.0's choice: " + say(was) + "; now: " + say(now));
  check(games.length >= 150, month + ": enough games to say so (" + games.length + ")");
  check(now.far < 10, month + ": fewer than one review in ten is about a move out of reach (" + now.far.toFixed(1) + "%)");
  check(now.why >= was.why - 2, month + ": and it still has its reason as often (" + now.why.toFixed(1) + "% against " + was.why.toFixed(1) + "%)");
}
process.exit(failed ? 1 : 0);
