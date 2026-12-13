/**
 * 错题自炼：引擎复核另一步好棋，答案的道理与引擎主变。
 *
 * The personal book's extras, from trainer/puzzles.js — carved out in
 * v8-2-plan F1 without a change in behaviour. verifyAlt also judges a
 * different first move in the mined 战术 / 得子 puzzles; it lives here
 * because the personal drill is where it began (5.1).
 * @module trainer/puzzle-mine
 */
import { Chess } from "../chess.js";
import { ChessEngine } from "../engine.js";
import { ChessExplain } from "../explain.js";
import { ChessMistakes as Mistakes } from "../mistakes.js";
import { lineMotif, mateMotif } from "../motif.js";
import { tdot } from "../tdot.js";

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * @param {object} d app.js's bag, the book (puzzle-book.js) and the trainer's puzzleScript
 */
export function createPuzzleMine(d) {
  const {
    BoardView, Review, evalScalar, store, sync, t, tf, toast, writeSan, saveMines, puzzleScript, onSolved, onWrong,
  } = d;

  /**
   * 5.1: the personal drill asks "what should I have played" and until now
   * accepted exactly one string — the engine's first choice at the budget of
   * the pass that minted it. Any other sound move was "weaker" (audit F3).
   * Now a different move is checked against the stored answer at the same
   * budget: costs less than a mistake, it is accepted and remembered.
   */
  async function verifyAlt(mv, opts) {
    const pz = store.session.puzzle;
    const p = pz.p;
    const g = pz.g;
    // 25.1 (review-25.0 §5): asked, not only when already up — analyze()
    // boots it. Through 25.0 a puzzle opened before anything had started the
    // engine (the trainer never does) answered null here, and every other
    // first move was marked wrong and cost rating. Only a boot that already
    // failed says no at once.
    if (!ChessEngine || (store.session.engineDown && !ChessEngine.isReady())) return null;
    const stored = puzzleScript(p)[0];
    if (!stored) return null;
    // 120 and not SCAN_BUDGET: this is what a drill mined BEFORE the budget
    // was stored was mined at. It is a fact about old records, not a default
    // for new work — raising it here would claim those drills were searched
    // deeper than they were, and the whole point of storing the budget is
    // that a shallower pass may not overrule a deeper one (5.1, audit F2).
    const budget = (p.rev && p.rev.budget) || 120;
    const side = p.fen.split(" ")[1];
    const afterAlt = g.fen();
    const probe = new Chess(p.fen);
    if (!probe.move(stored)) return null;
    const afterBest = probe.fen();
    pz.verifying = true;
    sync();
    let eBest = null, eAlt = null;
    try {
      eBest = await ChessEngine.analyze(afterBest, budget);
      eAlt = await ChessEngine.analyze(afterAlt, budget);
    } catch (_) {}
    pz.verifying = false;
    if (store.session.puzzle !== pz || pz.done) return null;
    const cpBest = evalScalar(eBest), cpAlt = evalScalar(eAlt);
    if (cpBest == null || cpAlt == null) return null;
    const v = Mistakes.judgeAlt(cpBest, cpAlt, side, Review);
    if (v.ok && opts && opts.remember) {
      p.alts = Array.isArray(p.alts) ? p.alts : [];
      if (!p.alts.includes(mv.san)) { p.alts.push(mv.san); saveMines(); }
    }
    return v;
  }
  const verifyMineAlt = (mv) => verifyAlt(mv, { remember: true });
  /**
   * 25.2: a first move other than the stored one, put to the engine (`ask`:
   * verifyAlt or verifyMineAlt) — right and said so, wrong in `wrongWords(v)`,
   * or not judged and taken back. The personal book and the mined 战术 / 得子
   * puzzles answered this in two copies in trainer/puzzles.js.
   */
  function judgeOffered(mv, ask, wrongWords) {
    const pz = store.session.puzzle;
    ask(mv).then((v) => {
      if (store.session.puzzle !== pz || pz.done) return;
      if (!v) { puzzleUnjudged(); return; }
      if (v.ok) { toast(tf("pz.mine.alsoFine", [mv.san, v.to, v.from])); onSolved(); return; }
      onWrong(wrongWords(v));
    });
  }
  /** 25.1: verifyAlt could not judge the move — taken back, and not counted as a miss */
  function puzzleUnjudged() {
    const pz = store.session.puzzle;
    pz.g.undo();
    pz.mark = pz.last = null;
    pz.fb = { ok: false, head: t("pz.fb.retry"), sub: t("rt.noEngine") };
    sync();
  }

  /**
   * Why the stored answer is the answer — the line the pass kept. 27.0 (§5.5):
   * no 「亏了约 3.2 分」 — the stored loss is centipawns with no position to
   * read a win chance off, and pawns are not a word the player is told.
   */
  function mineWhy(p) {
    const rest = typeof p.pv === "string" ? p.pv.split(" ").slice(1, 4).join(" ") : "";
    return rest ? tf("pz.mine.whyLine", [p.solution[0], rest]) : "";
  }
  /** 28.0 M2: concise motif summary on non-mine, non-opening puzzle solve. */
  function solveWhy(p, name) {
    if (!p) return "";
    if (p.cat === "mine") return mineWhy(p);
    if (p.cat === "op" || p.cat === "rep" || p.cat === "repdue" || !Array.isArray(p.solution) || !p.solution.length) return "";
    let m = null;
    try {
      m = mateMotif(p.fen, p.solution, Chess) || (lineMotif(p.fen, p.solution, Chess) || {}).motif || null;
    } catch (_) { m = null; }
    if (!m) return "";
    const label = t("motif." + m);
    return label && (!name || !name.includes(label)) ? label : "";
  }
  /** 28.0 M2: instant 1-ply check for a wrong puzzle move (mate-in-1 or hung piece). */
  function quickRefute(bad, afterBadFen) {
    if (!bad || !afterBadFen) return "";
    let after;
    try { after = new Chess(afterBadFen); } catch (_) { return ""; }
    const replies = after.moves({ verbose: true });
    for (const m of replies) {
      const p = new Chess(afterBadFen);
      p.move(m);
      if (p.in_checkmate()) return tf("pz.refuteMate1", [bad.san, m.san]);
    }
    if (bad.piece !== "k") {
      for (const m of replies) {
        if (m.to !== bad.to || !m.captured) continue;
        const p = new Chess(afterBadFen);
        p.move(m);
        const rec = p.moves({ verbose: true }).some((r) => r.to === bad.to && r.captured);
        if (!rec || VAL[m.piece] < VAL[bad.piece]) return tf("pz.refuteHang", [bad.san, m.san]);
      }
    }
    return "";
  }
  /** 28.0 M2: explain why a wrong puzzle move fails without spoiling the answer. */
  function refuteWrong(pz, beforeFen, bad, afterBadFen, baseReason) {
    if (!pz || !bad || !beforeFen || !afterBadFen) return "";
    const fast = quickRefute(bad, afterBadFen);
    if (fast) return fast;
    if (!ChessEngine || !ChessEngine.isReady()) return "";
    const m0 = pz.misses;
    ChessEngine.analyze(afterBadFen, 150).then((r) => {
      if (store.session.puzzle !== pz || pz.done || pz.misses !== m0 || !pz.fb || pz.fb.ok) return;
      const line = r && r.pv && r.pv.length ? r.pv : (r && r.best ? [r.best] : []);
      if (!line.length) return;
      const ex = ChessExplain.explainMistake({ fen: beforeFen, played: bad.san, best: null, line }, Chess);
      const why = ex ? ChessExplain.explainText(ex, t) : "";
      if (why) { pz.fb.sub = tdot(why, baseReason); sync(); }
    }, () => {});
    return "";
  }
  /** 27.0 (W1): what a move offered instead cost — the win chance, or the mate it let go, never a mate score in pawns */
  const costWords = (v) => (v.mate ? t("rt.mate") : tf("rt.cost", [v.from, v.to]));

  /**
   * 5.2 / 28.0 M2: the solution / engine line under a finished puzzle, as
   * clickable chips that walk the puzzle board step by step. Personal drills
   * walk their engine PV; multi-move tactics / mate / endgame puzzles walk
   * their verified solution line (up to 8 plies).
   */
  function puzzleLineSans(p) {
    if (!p || !Array.isArray(p.solution) || !p.solution[0]) return [];
    let line;
    if (p.cat === "mine") {
      const pv = typeof p.pv === "string" ? p.pv.split(" ").filter(Boolean) : [];
      line = pv.length && pv[0] === p.solution[0] ? pv : [p.solution[0]].concat(pv.slice(0, 4));
    } else if (p.cat === "op" || p.cat === "rep" || p.cat === "repdue" || p.solution.length < 2) {
      return [];
    } else {
      line = p.solution;
    }
    // only as far as the position actually allows — a revised answer may
    // have orphaned an older continuation
    const g = new Chess(p.fen);
    const ok = [];
    for (const s of line.slice(0, p.cat === "mine" ? 6 : 8)) {
      const m = g.move(s) || (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(s)
        ? g.move({ from: s.slice(0, 2), to: s.slice(2, 4), promotion: s[4] || "q" }) : null);
      if (!m) break;
      ok.push(m.san);
    }
    return ok;
  }
  function walkPuzzleLine(k) {
    const pz = store.session.puzzle;
    if (!pz || !pz.done) return;
    const sans = puzzleLineSans(pz.p);
    const g = new Chess(pz.p.fen);
    let last = null;
    for (let i = 0; i <= k && i < sans.length; i++) {
      const m = g.move(sans[i]);
      if (!m) break;
      last = { from: m.from, to: m.to };
    }
    pz.g = g;
    pz.last = last;
    pz.lineAt = k;
    store.game.selection = null;
    BoardView.cancelAnim();
    store.commit("game", "sync");
  }
  function renderPuzzleLine() {
    const el = document.getElementById("puzzle-line");
    if (!el) return;
    const pz = store.session.puzzle;
    const sans = pz && pz.done ? puzzleLineSans(pz.p) : [];
    el.hidden = !sans.length;
    el.replaceChildren();
    if (!sans.length) return;
    const lab = document.createElement("span");
    lab.className = "pv-label";
    lab.textContent = t("pz.line");
    el.appendChild(lab);
    const at = Number.isInteger(pz.lineAt) ? pz.lineAt : sans.length - 1;
    const start = pz.p.fen.split(" ")[1] === "b" ? "b" : "w";
    const chip = (text, k, color) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pv-chip" + (k === at ? " active" : "");
      b.dataset.k = String(k);
      if (color) writeSan(b, text, color); else b.textContent = text;
      b.onclick = () => walkPuzzleLine(k);
      el.appendChild(b);
    };
    chip(t("pz.lineStart"), -1, null);
    sans.forEach((san, k) => chip(san, k, k % 2 === 0 ? start : (start === "w" ? "b" : "w")));
  }

  return {
    verifyAlt, verifyMineAlt, judgeOffered, mineWhy, solveWhy, refuteWrong, costWords, renderPuzzleLine,
  };
}
