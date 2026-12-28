/**
 * 谜题答错了，看对方怎么应（40.0）。
 *
 * A wrong move used to be taken back at once with a sentence under the board;
 * for two in three it had nothing to say (docs/v40-0-plan.md §1), and most of
 * what it did say called an even trade a lost man. Now the move stays on the
 * board, the opponent's best answer is played against it, the card says what
 * that came to, and the board goes back to the question. A click on the board
 * at any moment ends the showing and is taken as the next try.
 *
 * It never says what the right move is, nor which tactic to look for: the way
 * to the answer is 看提示. Every sentence is read off the engine's own search
 * of the position after the move: the mate it runs into, the man its line
 * leaves you without once trades are cancelled (explain.js), or the win chance
 * on each side of it.
 * @module trainer/refute-show
 */
import { Chess } from "../chess.js";
import { ChessEngine } from "../engine.js";
import { explainMistake } from "../explain.js";

/** The engine budget for each side of the move, and how long a card waits for it. */
export const REFUTE_BUDGET = 150;
const WAIT_MS = 6000;
/** How long the wrong move stands before the answer, and the answer before the question comes back. */
const BEFORE_MS = 550, AFTER_MS = 2000;

const MATE_CATS = ["m1", "m2", "m3"];

/**
 * What the opponent's answer comes to, as one fact.
 * @param {object} x fen (before the move), played (SAN), line (the engine's line after it, SAN),
 *   to (your win chance after it, 0–100, or null), mated (their mate, in moves, or null), cat
 * @returns {{key: string, san?: string, piece?: string}|null}
 */
export function refuteFact(x) {
  const g = new Chess(x.fen);
  if (!g.move(x.played)) return null;
  if (g.in_stalemate()) return { key: "stale" };
  const h = new Chess(g.fen()), line = [];
  for (const u of x.line || []) {
    const mv = h.move(u) || (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) ? h.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }) : null);
    if (!mv) break;
    line.push(mv.san);
  }
  const m = line.length ? g.move(line[0]) : null;
  if (!m) return null;
  const san = m.san;
  if (g.in_checkmate()) return { key: "mates", san };
  if (x.mated != null && x.mated <= 5) return { key: "soon", san };
  const ex = explainMistake({ fen: x.fen, played: x.played, best: null, line }, Chess);
  // a pawn is said only where the win chance went with it
  if (ex && ex.lost && (ex.lost.piece !== "p" || (x.to != null && x.to <= 62))) {
    return { key: m.captured === ex.lost.piece ? "lost" : "lostSoon", san, piece: ex.lost.piece };
  }
  if (x.to != null && x.to <= 35) return { key: "turns", san };
  if (x.to != null && x.to <= 62) return { key: "holds", san };
  return MATE_CATS.includes(x.cat) ? { key: "noMate", san } : x.to != null ? { key: "less", san } : { key: "plain", san };
}

/**
 * @param {object} d store, sync, t, tf, evalScalar, Review, BoardView, animateReply
 */
export function createRefuteShow(d) {
  const { store, sync, t, tf, evalScalar, Review, BoardView, animateReply } = d;
  const live = (pz, run) => store.session.puzzle === pz && pz.refute === run && !pz.done;

  /** The board goes back to the question. */
  function end(pz) {
    if (!pz || !pz.demo) return false;
    pz.demo = null;
    BoardView.cancelAnim();
    return true;
  }
  /** The wrong move on the board, then the answer to it, then the question again. */
  function play(pz, run) {
    const demo = pz.demo || (pz.demo = { g: new Chess(run.after), last: run.last, arrow: null });
    setTimeout(() => {
      if (!live(pz, run) || pz.demo !== demo) return;
      const m = demo.g.move(run.san);
      if (!m) { end(pz); sync(); return; }
      demo.last = { from: m.from, to: m.to };
      demo.arrow = demo.last;
      animateReply(m);
      sync();
      setTimeout(() => { if (live(pz, run) && pz.demo === demo) { end(pz); sync(); } }, AFTER_MS);
    }, Math.max(0, run.at + BEFORE_MS - Date.now()));
  }

  /**
   * A move was wrong: keep it on the board, ask what answers it, say so.
   * @param {object} pz the puzzle, its position already back before the move
   * @param {object} x fen, bad (the move), after (the position it made), base (the sentence
   *   when there is no engine to ask), keep (said beside what the answer came to)
   * @param {{line?: string[], from?: number, to?: number}} [judged] what the check of the move already searched
   */
  function start(pz, x, judged) {
    const side = x.bad.color, san = x.bad.san;
    const run = pz.refute = { after: x.after, last: { from: x.bad.from, to: x.bad.to }, side: side === "w" ? "b" : "w", at: Date.now(), san: null };
    const plain = () => { end(pz); pz.fb.sub = x.base; };
    if (!ChessEngine || (store.session.engineDown && !ChessEngine.isReady())) { plain(); return; }
    pz.demo = { g: new Chess(x.after), last: run.last, arrow: null };
    pz.fb.sub = t("pz.rf.wait");
    const wp = (e) => { const cp = evalScalar(e); if (cp == null) return null; const w = Review.winPct(cp); return Math.round(side === "w" ? w : 100 - w); };
    const drop = (from, to) => (from != null && to != null && from - to >= 5 ? tf("pz.rf.drop", [san, from, to]) : "");
    const say = (sub) => { pz.fb.sub = [x.keep, sub].filter(Boolean).join(" ") || (MATE_CATS.includes(pz.p.cat) ? t("pz.noForcedMate") : ""); };
    const answer = (e) => {
      const line = e && e.pv && e.pv.length ? e.pv : e && e.best ? [e.best] : [];
      const cp = evalScalar(e), mated = cp != null && (side === "w" ? cp : -cp) <= -9000 ? Math.abs(e.mate || 99) : null;
      const to = wp(e), f = refuteFact({ fen: x.fen, played: san, line, to, mated, cat: pz.p.cat });
      if (!f) { plain(); sync(); return null; }
      run.san = f.san || null;
      pz.fb.say = { key: "pz.rf." + f.key, side: run.side, san: f.san || san, piece: f.piece || null };
      say(judged ? drop(judged.from, judged.to) : "");
      if (run.san) play(pz, run); else setTimeout(() => { if (live(pz, run) && end(pz)) sync(); }, AFTER_MS);
      sync();
      return to;
    };
    if (judged && judged.eval) { answer(judged.eval); return; }
    // a slow engine does not hold the board: the question comes back, the sentence when it can
    setTimeout(() => { if (live(pz, run) && !pz.fb.say && pz.demo) { plain(); sync(); } }, WAIT_MS);
    ChessEngine.analyze(x.after, REFUTE_BUDGET).then((e) => {
      if (!live(pz, run) || !pz.fb || pz.fb.ok) return;
      const to = answer(e);
      if (to == null) return;
      ChessEngine.analyze(x.fen, REFUTE_BUDGET).then((e0) => {
        if (!live(pz, run) || !pz.fb || pz.fb.ok) return;
        say(drop(wp(e0), to));
        sync();
      }, () => {});
    }, () => { if (live(pz, run)) { plain(); sync(); } });
  }

  /** 再看一遍 */
  function again(pz) {
    const run = pz && pz.refute;
    if (!run || !run.san || pz.done) return;
    store.game.selection = null;
    pz.demo = null;
    run.at = Date.now();
    play(pz, run);
    sync();
  }
  return { start, again, end, can: (pz) => !!pz && !!pz.refute && !!pz.refute.san && !pz.done };
}
