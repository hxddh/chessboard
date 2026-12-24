/**
 * 35.0: the coach against what people really play.
 *
 * Its cases were written by hand until now, and on people's own games one
 * 「你丢了一个子」 in nine was wrong — the man was taken straight back. This
 * holds it to the exchanges of 506 Lichess games (CC0,
 * players around 1100 and 1500), each exchange judged once by the bundled
 * engine: 600,000 nodes, its line played until nothing is left hanging.
 *
 *   wrong   it says a man is lost, and the forced moves give it back (what is
 *           left is under two pawns)
 *   said    of the losses that count — two pawns or more, still gone at the end
 *           of the line, ten points of win chance — how many it speaks of
 *
 * `dev` and `hold` are what the rules were chosen on; `new` is 294 games (36.0)
 * nobody had looked at when they were fixed. The bars stand on `new` alone and
 * on all of them together (docs/v36-0-plan.md).
 *   node scripts/test-coach-human.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";

const { Chess, happened } = loadAppModules(["src/web/js/chess.js", "src/web/js/settle.js", "src/web/js/play-coach.js"]);
const F = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/coach-human.json"), "utf8"));
const LOSS = new Set(["lost", "less", "run"]);
let failed = 0;
const assert = (ok, m) => { if (!ok) failed++; console[ok ? "log" : "error"]((ok ? "ok: " : "FAIL: ") + m); };

const T = { dev: [0, 0, 0, 0, 0], hold: [0, 0, 0, 0, 0], new: [0, 0, 0, 0, 0] }, slow = [];
for (const g of F.games) {
  const t = T[g.set], game = new Chess(), hist = [], truth = new Map(g.at.map(([j, d, ev]) => [j, { d, ev }]));
  for (const san of g.san.split(" ")) {
    hist.push(game.move(san));
    const j = hist.length, at = truth.get(j);
    if (j < 2 || !hist[j - 1].captured && !hist[j - 2].captured) continue; // nothing taken, nothing said
    const t0 = performance.now(), card = happened(Chess, game.fen(), hist, game.turn());
    slow.push(performance.now() - t0);
    const loss = !!card && LOSS.has(card.kind);
    if (at && at.ev) { t[0]++; if (loss) t[1]++; }
    if (loss) { t[2]++; if (!at) t[4]++; else if (at.d > -2) t[3]++; }
  }
}
const pct = (a, b) => (100 * a / b).toFixed(1) + "%";
for (const k of ["dev", "hold", "new"]) console.log(`${k}: 该说的丢子 ${T[k][0]} 处,说出 ${T[k][1]}(${pct(T[k][1], T[k][0])});说了 ${T[k][2]} 次丢子,说错 ${T[k][3]}(${pct(T[k][3], T[k][2])})`);
for (const [name, [ev, said, cards, wrong, blind]] of [["没见过的对局", T.new], ["全部 " + F.games.length + " 盘", T.dev.map((x, i) => x + T.hold[i] + T.new[i])]]) {
  assert(blind === 0, "35.0 教练,"+ name + ":每一句「丢了」都有引擎核对过的答案(没核对的 " + blind + " 句)");
  assert(wrong / cards <= 0.015, `36.0 教练,${name}:说错 ${wrong}/${cards} = ${pct(wrong, cards)}(要 ≤ 1.5%)`);
  assert(said / ev >= 0.75, `36.0 教练,${name}:该说的丢子说出 ${said}/${ev} = ${pct(said, ev)}(要 ≥ 75%)`);
}
slow.sort((a, b) => a - b);
console.log(`一次判断 ${slow[slow.length >> 1].toFixed(0)} ms(中位),${slow[Math.floor(slow.length * 0.95)].toFixed(0)} ms(95%)`);

/**
 * …and the one lesson after a game: how many have a reason — in the sentence, or
 * in the line played out on the board — and how many only 「更好的是 X」.
 */
{
  const C = loadAppModules(["src/web/js/chess.js", "src/web/js/review.js", "src/web/js/positional.js", "src/web/js/explain.js", "src/web/js/review/show-line.js", "src/web/js/review/lesson.js"]);
  C.ChessExplain.facts.positional = C.positionalFact;
  const words = (s) => s.split(" ").filter(Boolean), heads = {}, none = {}, all = {};
  for (const [set, fen, played, best, bestLine, line, a, b, after, before] of JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/lesson-human.json"), "utf8")).rows) {
    const ex = C.ChessExplain.explainMistake({ fen, played, best, bestLine, line: words(line), evalBefore: a, evalAfter: b }, C.Chess);
    let k = C.kindOf(C.ChessExplain.explainKey(ex), C.ChessExplain.explainMotif(ex));
    if (k.head === "plain") {
      const s = C.showLine({ fen, played, line: words(line), bestLine: words(bestLine) }, C.Chess) || (after && C.showLine({ fen, played, line: words(after), bestLine: words(before) }, C.Chess))
        || (after && C.showSmall({ fen, played, line: words(after), bestLine: words(before) }, C.Chess)) || C.showSmall({ fen, played, line: words(line), bestLine: words(bestLine) }, C.Chess);
      if (s) k = C.kindShown(s);
    }
    heads[k.head] = (heads[k.head] || 0) + 1;
    all[set] = (all[set] || 0) + 1;
    if (k.head === "plain") none[set] = (none[set] || 0) + 1;
  }
    console.log("短课标题:" + Object.entries(heads).sort((x, y) => y[1] - x[1]).map((x) => x.join(" ")).join(",") + ";说不出原因的 " + Object.keys(all).map((s) => s + " " + pct(none[s] || 0, all[s])).join(","));
  const fresh = Object.keys(all).filter((k) => /^new/.test(k)), sum = (h, ks) => ks.reduce((x, k) => x + (h[k] || 0), 0);
  for (const [name, ks] of [["没见过的对局", fresh], ["全部", Object.keys(all)]]) {
    const m = sum(all, ks), p = sum(none, ks);
    assert(p / m <= 0.12, `36.0 短课,${name}:${m} 次复盘里说不出原因的 ${p}(${pct(p, m)},要 ≤ 12%)`);
  }
}
if (failed) process.exit(1);
