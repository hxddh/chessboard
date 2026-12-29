/**
 * 复盘里的「为什么错」和「再试一次」。
 *
 * v8-0-plan F4 (M3): app.js's 7.8 §3 section, moved whole — the reason a ?
 * or ?? was a mistake (explain.js's sentence, memoised per analysis record),
 * the report card's list of them, the line under the engine lines while the
 * cursor stands on one, and 再试一次 itself: its state on top of the
 * replay, the board model it draws, the click and move handlers and the
 * verdict panel. Moved, not rewritten: the bodies are the ones app.js had.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createRetry()`, createLibraryUI's shape; nothing here reaches back into
 * app.js.
 *
 * 30.0: it is chunk-retry.js, asked for once a game has an analysis
 * (retry-lazy.js) — 12 KB off the first paint. So the pure modules come in
 * the bag too, from retry-lazy.js's imports: a chunk bundles what it imports,
 * and a second chess.js or engine.js here would be a second engine. They are
 * still the very objects app.js holds (the test seam's ChessEngine patch
 * reaches this file as before).
 * @module review/retry
 */

import { showLine, showSmall, showBetter, farLines, further, furtherWords, wantsFar } from "./show-line.js";
import { positionalFact } from "../positional.js";

/** 32.0: how long each move of the line stands on the board */
const STEP_MS = 1100;
/**
 * @param {object} d everything this module borrows from app.js
 */
/** 31.0 §3.1: a think at least this long (s), with time on the clock, is not a time-trouble slip */
export const THOUGHT_S = 30;

export function createRetry(d) {
  const {
    doc, store, t, tf, tdot, sideName, analysisFor, sanHistory, gameAt, startFen, boardMoveNo, writeSan,
    setViewIndex, inModal, sync, draw, kingSquare, cursorSquare, bestArrowAt, choosePromotion,
    selectSquare, clearSelection, moveSound, evalScalar, SCAN_BUDGET, toast,
    Chess, ChessBoardView, ChessEngine, ChessExplain, ChessMistakes, ChessReview, youSide,
    clockAt, PRESSURE,
  } = d;
  const document = doc;
  ChessExplain.facts.positional = positionalFact;
  ChessExplain.facts.further = further; // 39.0
  ChessExplain.facts.words = (key) => furtherWords(key, store.ui.langId);
  const BoardView = ChessBoardView;
  const Review = ChessReview;

  // --- 7.8 §3: why a ? or ?? was a mistake, and 再试一次 ---------------------
  //
  // The sentence is explain.js's: the refutation (the first move of the
  // engine line after the mistake) with its motif when motif.js is sure, what
  // that line wins, and the engine's own choice. Everything it reads is
  // already in the analysis record — `pvs[i + 1]` is the line after ply i
  // (continued by lineAfter where the game followed it), `pvs[i]` and
  // `bests[i]` the line and the move before it — so this is a
  // derivation like bestArrowAt: nothing stored, nothing to migrate.

  /** Memo per analysis record: a record is replaced, never edited. */
  const whyMemo = new WeakMap();

  /** The facts about ply `i` of the analysed game, or null. */
  function mistakeFacts(i) {
    const a = analysisFor();
    if (!a || !a.tags || !a.bests) return null;
    const tag = a.tags[i];
    if (tag !== "?" && tag !== "??") return null;
    let memo = whyMemo.get(a);
    if (!memo) { memo = new Map(); whyMemo.set(a, memo); }
    if (memo.has(i)) return memo.get(i);
    const h = sanHistory();
    const ex = i < h.length && a.bests[i] ? ChessExplain.explainMistake({ far: a.far && a.far[i],
      fen: gameAt(i).fen(), played: h[i], best: a.bests[i],
      bestLine: a.pvs ? a.pvs[i] : null, line: a.pvs ? ChessExplain.lineAfter(a.pvs, h, i) : null, evalBefore: a.scalars && a.scalars[i], evalAfter: a.scalars && a.scalars[i + 1],
    }, Chess) : null;
    memo.set(i, ex);
    return ex;
  }

  /**
   * v8-0-plan A4: what 再试一次 asks at ply `i` wherever the engine chose a
   * move — a key moment is not always a ? or ?? (a ?!, a missed win, or a
   * !! / ! to find again). A marked move has its reason (mistakeFacts);
   * any other is the bare question: the move played, unless it WAS the
   * engine's choice (then there is nothing wrong to play again), and the
   * engine's move as the answer. Memoised beside the reasons.
   */
  /** The best move at ply `i` as an arrow, whatever the move's grade. */
  function retryArrow(i) {
    const a = analysisFor();
    const uci = a && a.bests ? a.bests[i] : null;
    return uci && uci.length >= 4 ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
  }

  function retryFacts(i) {
    const ex = mistakeFacts(i);
    if (ex) return ex;
    const a = analysisFor();
    const h = sanHistory();
    const uci = a && a.bests ? a.bests[i] : null;
    if (!uci || uci.length < 4 || i >= h.length) return null;
    let memo = whyMemo.get(a);
    if (!memo) { memo = new Map(); whyMemo.set(a, memo); }
    if (memo.has("q" + i)) return memo.get("q" + i);
    const g = gameAt(i);
    const b = new Chess(g.fen()).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
    const ex2 = b ? { side: g.turn(), played: b.san === h[i] ? null : h[i], refute: null, lost: null, better: { san: b.san } } : null;
    memo.set("q" + i, ex2);
    return ex2;
  }

  /**
   * 30.0: the clock, when the game carried one ([%clk]) and the mover was
   * short of it — under PRESSURE (progress-metrics.js, the library's own
   * line: a tenth of the side's first reading). The reading before ply `i`
   * is the one after the same side's previous move. "m:ss", or null.
   */
  function clockNote(i) {
    if (!clockAt || !Number.isInteger(i) || i < 0) return null;
    const first = clockAt(i % 2), before = i >= 2 ? clockAt(i - 2) : first;
    if (!Number.isFinite(first) || !Number.isFinite(before) || !(first > 0) || before >= first * PRESSURE) return null;
    const s = Math.max(0, Math.round(before));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  /**
   * 31.0 §3.1: the other side of clockNote — a mistake made with time on the
   * clock *and* after a long think: the clock after it is at least
   * THOUGHT_S below the one before it (an increment only hides time spent,
   * so the think was at least that long), and the clock before it was not
   * low. Then it is not the clock's fault; the sentence says so. "m:ss" of
   * the think, or null — no clock, a short think, or little time left.
   */
  function clockThought(i) {
    if (!clockAt || !Number.isInteger(i) || i < 0 || clockNote(i)) return null;
    const first = clockAt(i % 2), before = i >= 2 ? clockAt(i - 2) : first, after = clockAt(i);
    if (![first, before, after].every(Number.isFinite) || !(first > 0)) return null;
    const spent = Math.round(before - after);
    if (spent < THOUGHT_S) return null;
    return Math.floor(spent / 60) + ":" + String(spent % 60).padStart(2, "0");
  }

  /** The sentence into `node`, moves drawn the way the move list draws them; `i`: the ply, for the clock; `say`: other words for its keys (lesson.js). */
  function writeWhy(node, ex, i, say = t) {
    node.replaceChildren();
    for (const p of ChessExplain.explainParts(ex, say)) {
      if (typeof p === "string") { node.appendChild(document.createTextNode(p)); continue; }
      const s = document.createElement("span");
      s.className = "why-san";
      writeSan(s, p.san, p.color);
      node.appendChild(s);
    }
    const clk = clockNote(i), thought = clk ? null : clockThought(i);
    if (clk || thought) {
      const c = document.createElement("span");
      c.className = "why-clock";
      c.textContent = clk ? tf("rv.clockLow", [clk]) : tf("rv.clockAmple", [thought]);
      node.appendChild(c);
    }
  }

  /**
   * 32.0: what the board can show about ply `i` — the line that punishes it,
   * or the one it missed (review/show-line.js), or null.
   *
   * 39.0: where the pass's own lines give no reason, or only a count of men,
   * a second look is asked for, once, and kept with the analysis (`far`); what
   * is said and shown is what both say. With neither man nor mate nor any of
   * the smaller things in it, that is said too, and the line is the better move's.
   */
  function shownLine(i) {
    const a = analysisFor(), ex = mistakeFacts(i);
    if (!a || !ex) return null;
    const memo = whyMemo.get(a), key = "s" + i;
    if (memo.has(key)) return memo.get(key);
    const h = sanHistory(), fen = gameAt(i).fen(), far = a.far && a.far[i], words = (s) => (s || "").split(" ").filter(Boolean);
    const x = { fen, played: h[i], line: ChessExplain.lineAfter(a.pvs || [], h, i), bestLine: words(a.pvs && a.pvs[i]) };
    const keep = (s) => { memo.set(key, s); return s; };
    const quick = () => showLine(x, Chess);
    // a sentence with a reason in it does not need the board to make its case
    if (far || !wantsFar(ChessExplain.explainKey(ex))) return keep(ex.show || ex.small || (/^ex\.(better$|pos)/.test(ChessExplain.explainKey(ex)) ? null : quick()) || (far && !ex.better.pos ? showBetter({ played: h[i], bestLine: words(far.b)[0] === x.bestLine[0] ? words(far.b) : x.bestLine }) : null));
    if (store.session.analyzing) return null;
    if (!ChessEngine || !ChessEngine.isReady || !ChessEngine.isReady()) return keep(quick() || showSmall(x, Chess));
    keep(null);
    farLines(ChessEngine, Chess, fen, h[i]).then((f) => {
      if (!f) return;
      a.far = Object.assign({}, a.far, { [i]: f });
      memo.delete(key); memo.delete(i);
      if (analysisFor() === a) { d.farFound(a); sync(); }
    }).catch(() => {});
    return null;
  }
  /**
   * 39.0: a second look at each of `at` that wants one, all at once, into
   * `pass.far` — for the pass itself, which chooses by reasons (analysis.js).
   */
  function secondLook(pass, at) {
    if (!ChessEngine.isReady()) return null;
    const into = pass.far; // the caller may stop waiting, and take what is there
    const want = at.filter((i) => !pass.far[i] && wantsFar(ChessExplain.explainKey(ChessExplain.explainMistake({ fen: pass.fens[i], played: pass.sans[i], best: pass.bests[i], bestLine: pass.pvs[i],
      line: ChessExplain.lineAfter(pass.pvs, pass.sans, i), evalBefore: pass.scalars[i], evalAfter: pass.scalars[i + 1] }, Chess))));
    return Promise.all(want.map((i) => farLines(ChessEngine, Chess, pass.fens[i], pass.sans[i]).then((f) => { if (f) into[i] = f; }, () => {})));
  }
  /** Play it on the board, a move at a time; any way back to the game stops it. */
  function playShown(i) {
    const s = shownLine(i);
    if (!s) return;
    const fen = gameAt(i).fen();
    // the game's own cursor stays after the move: before it, the panel's engine
    // line is the answer, beside a 再试一次 that asks for it
    setViewIndex(i + 1);
    const run = store.session.showRun = { ply: i, over: false };
    const step = (k) => {
      // k > 0: still ours, and still held on the board
      if (store.session.showRun !== run || (k && !store.ui.previewPinned)) return;
      d.pinLine(fen, s.sans, k);
      if (k + 1 < s.sans.length) { setTimeout(() => step(k + 1), STEP_MS); return; }
      run.over = true;
      if (d.said) d.said(showSays(s));
      sync();
    };
    step(0);
  }
  const SHOWN = { mated: "rv.show.mated", loses: "rv.show.loses", losesFor: "rv.show.losesFor", missed: "rv.show.missed", missedFor: "rv.show.missedFor", missedMate: "rv.show.missedMate",
    better: "rv.show.better", chased: "rv.show.chased", chase: "rv.show.chase", uncastled: "rv.show.uncastled" };
  /** 「走到这里，你丢了马。」 — the men, by name (review/show-line.js) */
  function showSays(s) {
    const names = (l) => tdot(...l.map((k) => t("piece." + k)));
    return tf(SHOWN[s.mate ? (s.kind === "mated" ? "mated" : "missedMate") : s.back.length ? s.kind + "For" : s.kind], [names(s.men), names(s.back)]);
  }
  /** The fact the line on the board ended on, while it stands there; else "". */
  function shownFact(i) {
    const r = store.session.showRun, s = r && r.over && r.ply === i && store.ui.previewPinned ? shownLine(i) : null;
    return s ? showSays(s) : "";
  }

  /** 「9. a3」 / 「9… Nb4」 — ply `i` of the main line, numbered. */
  function plyLabel(i) {
    return boardMoveNo(i) + (gameAt(i).turn() === "w" ? ". " : "… ");
  }

  /** The plies the report lists: every ? and ??, the player's only in an ai game. */
  function mistakePlies() {
    const a = analysisFor();
    if (!a || !a.tags) return [];
    const out = [];
    const firstMover = startFen() ? (startFen().split(" ")[1] === "b" ? "b" : "w") : "w";
    const you = youSide(store);
    a.tags.forEach((tag, i) => {
      if (tag !== "?" && tag !== "??") return;
      const side = (i % 2 === 0) === (firstMover === "w") ? "w" : "b";
      if (you && side !== you) return;
      if (a.bests && a.bests[i]) out.push(i);
    });
    return out;
  }

  /** The report card's list: a row per ? / ??, its reason and 再试一次. */
  function renderMistakeList(el) {
    const plies = mistakePlies();
    if (!plies.length) return;
    const a = analysisFor();
    const h = sanHistory();
    const box = document.createElement("div");
    box.className = "rv-moments";
    const cap = document.createElement("div");
    cap.className = "rv-moments-cap";
    cap.textContent = t("rv.mistakes");
    box.appendChild(cap);
    for (const i of plies) {
      const ex = mistakeFacts(i);
      const row = document.createElement("div");
      row.className = "rv-moment";
      row.dataset.ply = String(i);
      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "rv-mo-jump num";
      const san = document.createElement("span");
      writeSan(san, h[i], gameAt(i).turn());
      const mark = document.createElement("span");
      mark.className = "rv-mark " + (a.tags[i] === "??" ? "t-bad" : "t-mid");
      mark.textContent = a.tags[i];
      jump.append(document.createTextNode(plyLabel(i)), san, mark);
      jump.title = t("rv.jumpTip");
      jump.onclick = () => setViewIndex(i + 1);
      const why = document.createElement("span");
      why.className = "rv-mo-why";
      if (ex) writeWhy(why, ex, i);
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "pv-act rv-mo-retry";
      retry.textContent = t("rv.retry");
      retry.onclick = () => startRetry(i);
      row.append(jump, why);
      if (ex && ex.better) row.appendChild(retry);
      box.appendChild(row);
    }
    el.appendChild(box);
  }

  /**
   * Under the engine line, while the cursor stands on a ? or ??: the reason,
   * and 再试一次. Rebuilt only when what it shows changes (7.6: never swap
   * the button under a press).
   */
  function renderWhyLine() {
    const box = document.getElementById("why-line");
    if (!box) return;
    const i = store.game.viewIndex - 1;
    // 18.0 R4: the 关键时刻 card on this same move already says it, with its
    // own 再试一次 — the reason and the button were on screen twice
    const card = document.querySelector('#rv-km:not([hidden]) .km-card[data-ply="' + i + '"]');
    const ex = i >= 0 && !store.session.retry && !inModal() && !card ? mistakeFacts(i) : null;
    // the facts themselves, not the game's signature: 分析 again or 精析
    // replaces the record for the same game, and its reason may differ (Codex, #83)
    // 27.0 (W9, review-24.0): 再试一次 once on screen — the card's own, on another move, is there
    const cardRetry = !!document.querySelector('#rv-km:not([hidden]) [data-act="retry"]:not([hidden])');
    const key = ex ? JSON.stringify([i, store.ui.langId, sanHistory()[i], ex, cardRetry]) : "";
    box.hidden = !ex;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren();
    if (!ex) return;
    const why = document.createElement("span");
    why.className = "why-text";
    writeWhy(why, ex, i);
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "pv-act";
    retry.id = "why-retry";
    retry.textContent = t("rv.retry");
    retry.onclick = () => startRetry(i);
    box.append(why);
    if (!cardRetry) box.append(retry);
  }

  /**
   * 再试一次: the position before the mistake, on the board, one move to find.
   *
   * Not a puzzle: switching mode would leave the review, the analysis and the
   * report behind, and coming back is the whole point. It is a small state
   * on top of the replay — the board draws `retry.g`, a click moves on it,
   * and any replay navigation (a move-list row, ←/→, the curve) ends it,
   * because each of those is a way of saying "back to the game".
   *
   * Judged by the rule the personal drills use: the engine's move is right,
   * the mistake again is wrong, anything else is searched after both moves at
   * the budget of the pass that marked it and accepted when it costs less
   * than Review.WIN_MISTAKE win-percentage points against the best (25.0;
   * through 24.0 it was Review.MISTAKE centipawns). Since 25.1 both ask
   * Mistakes.judgeAlt, which is that rule.
   */
  function startRetry(i, run) {
    const ex = retryFacts(i);
    const a = analysisFor();
    if (!ex || !ex.better || !a) return;
    setViewIndex(i);
    const fen = gameAt(i).fen();
    // `run`: 从错误中学 (v8-0-plan A4) — the chain this question is one of.
    // It rides on the retry itself, so any way back to the game (which
    // clears the retry) ends the run with it.
    store.session.retry = { a, ply: i, fen, g: new Chess(fen), ex, side: ex.side, last: null, verdict: null, tried: null, run: run || null, misses: 0, shown: false, reply: null };
    store.game.selection = null;
    BoardView.cancelAnim();
    sync();
    const box = document.getElementById("retry-box");
    if (box && box.scrollIntoView) box.scrollIntoView({ block: "nearest" });
  }

  /** 34.0: 直接看答案 — the position before it, with the engine's move on the board and nothing tried */
  function showAnswer(i) {
    if (!store.session.retry || store.session.retry.ply !== i) startRetry(i);
    const r = store.session.retry;
    if (!r) return;
    Object.assign(r, { g: new Chess(r.fen), last: null, tried: null, reply: null, cost: null, shown: true, verdict: "shown" });
    sync();
  }

  /**
   * 从错误中学 (v8-0-plan A4, Lichess's "Learn from your mistakes"): every ?
   * and ?? of this game that 再试一次 can ask, one after another — the
   * report's list of mistakes (mistakePlies: the player's own in an engine
   * game), as a run.
   */
  function learnPlies() {
    return mistakePlies().filter((i) => { const ex = retryFacts(i); return !!(ex && ex.better); });
  }
  function startLearn() {
    const plies = learnPlies();
    if (plies.length) startRetry(plies[0], { plies, k: 0, right: 0, judged: {} });
  }
  /** The next question of the run, or its end: back to the game, and the tally. */
  function nextLearn() {
    const r = store.session.retry;
    if (!r || !r.run) return;
    const run = r.run;
    if (run.k + 1 < run.plies.length) { startRetry(run.plies[run.k + 1], Object.assign({}, run, { k: run.k + 1 })); return; }
    endRetry();
    toast(tf("rt.learnDone", [run.right, run.plies.length]), "fix");
  }
  /** A verdict, counted once per question for the run's tally (a second try is practice). */
  function settle(r, v) {
    r.verdict = v;
    if (!r.run || (v !== "right" && v !== "wrong") || r.run.judged[r.ply]) return;
    r.run.judged[r.ply] = v;
    if (v === "right") r.run.right++;
  }
  /** 32.0: found again — the drill banked from this mistake is asked later, not again today */
  function foundAgain(r) {
    if (r.verdict === "right" && !r.shown && !r.misses && d.found) r.later = d.found(r.fen, sanHistory()[r.ply]);
  }

  /** Leave 再试一次, standing on the mistake so its reason is on screen. */
  function endRetry() {
    const r = store.session.retry;
    store.session.retry = null;
    store.game.selection = null;
    if (r) setViewIndex(r.ply + 1);
    else sync();
  }

  /** Put the position back and let the player try again. */
  function resetRetry() {
    const r = store.session.retry;
    if (!r || r.verdict === "checking") return;
    Object.assign(r, { g: new Chess(r.fen), last: null, verdict: null, tried: null, reply: null, cost: null });
    store.game.selection = null;
    sync();
  }

  function retryModel() {
    const r = store.session.retry;
    const g = r.g;
    return {
      position: g.board(), flipped: store.game.flipped,
      selected: store.game.selection ? store.game.selection.sq : null,
      legalTargets: store.game.selection ? store.game.selection.targets : [],
      lastMove: r.last,
      checkSquare: g.in_check() ? kingSquare(g, g.turn()) : null,
      mated: g.in_checkmate(),
      // after a verdict, the engine's choice as the arrow — "either way, show
      // the best move" — drawn from the position before the move tried; read
      // off the analysis itself, since a graded moment that is no mistake
      // (!!, 仅此一着, 错失良机) has a retry too and bestArrowAt keeps to mistakes (Codex #89)
      hintMove: answerShown(r) ? retryArrow(r.ply) : null,
      stars: [], cursor: cursorSquare(), drag: store.ui.dragging,
      coords: store.ui.coordsOn, blind: store.ui.blindfold,
    };
  }

  function retryClick(sq) {
    const r = store.session.retry;
    if (r.verdict || r.g.turn() !== r.side) return;
    const g = r.g;
    if (store.game.selection && store.game.selection.targets.includes(sq)) {
      const from = store.game.selection.sq;
      const vmv = g.moves({ square: from, verbose: true }).find((m) => m.to === sq);
      if (vmv && vmv.promotion) {
        choosePromotion(g.turn(), sq).then((p) => { if (p) retryMove(from, sq, p); });
        return;
      }
      retryMove(from, sq, "q");
      return;
    }
    const piece = g.get(sq);
    if (piece && piece.color === r.side) {
      selectSquare(sq, g.moves({ square: sq, verbose: true }).map((m) => m.to));
      return;
    }
    clearSelection();
  }

  async function retryMove(from, to, promotion) {
    const r = store.session.retry;
    if (!r || r.verdict) return;
    const mv = r.g.move({ from, to, promotion });
    if (!mv) return;
    store.game.selection = null;
    r.last = { from: mv.from, to: mv.to };
    r.tried = mv.san;
    BoardView.cancelAnim();
    moveSound(mv, r.g);
    const quick = ChessExplain.retryQuick(mv.san, r.ex);
    // 27.0 (§5.5): the same mistake again costs what the pass measured it at
    const sc = r.a.scalars || [];
    if (quick === "wrong" && sc[r.ply] != null && sc[r.ply + 1] != null) r.cost = ChessMistakes.costOf(sc[r.ply], sc[r.ply + 1], r.side, Review);
    if (quick) { settle(r, quick); foundAgain(r); missed(r); sync(); return; }
    // 25.1 (review-25.0 §5): analyze() boots an engine nothing has started
    // yet (a review opened from the library); only a failed boot is 「判断不了」
    if (!ChessEngine || (store.session.engineDown && !ChessEngine.isReady())) { r.verdict = "unknown"; sync(); return; }
    r.verdict = "checking";
    sync();
    const probe = new Chess(r.fen);
    probe.move(r.ex.better.san);
    const budget = r.a.budget || SCAN_BUDGET;
    let eBest = null, eAlt = null;
    try {
      eBest = await ChessEngine.analyze(probe.fen(), budget);
      eAlt = await ChessEngine.analyze(r.g.fen(), budget);
    } catch (_) {}
    if (store.session.retry !== r) return;
    const cpBest = evalScalar(eBest), cpAlt = evalScalar(eAlt);
    if (cpBest == null || cpAlt == null) { r.verdict = "unknown"; sync(); return; }
    // 25.0 (review-24.0 N1, owner): judged on the review's own scale — the
    // win-percentage it gave away, as the move it retries was marked. In
    // centipawns, +5.85 against a best of +7.15 was 「不对」 in a won game.
    // 25.1: the drills' rule, Mistakes.judgeAlt, is that scale too now — one rule
    const v = ChessMistakes.judgeAlt(cpBest, cpAlt, r.side, Review);
    r.cost = v;
    settle(r, v.ok ? "right" : "wrong");
    foundAgain(r);
    missed(r, eAlt);
    sync();
  }

  /**
   * 19.0 T1: a miss is answered with what the move allows, and another go —
   * the engine's move and its arrow wait for the second miss or 看答案.
   * Through 18.0 the first wrong try showed 「引擎的最佳：Bb3」 at once.
   */
  function missed(r, after) {
    if (r.verdict !== "wrong") return;
    r.misses++;
    if (r.misses >= 2) r.shown = true;
    const reply = after && after.best;
    if (reply) { r.reply = replySan(r.g, reply); return; }
    if (!ChessEngine || !ChessEngine.isReady || !ChessEngine.isReady()) return;
    const g = r.g;
    ChessEngine.analyze(g.fen(), r.a.budget || SCAN_BUDGET).then((e) => {
      if (store.session.retry !== r || r.g !== g || !e || !e.best) return;
      r.reply = replySan(g, e.best);
      sync();
    }).catch(() => {});
  }
  // 25.0 (review-24.0 N1): the reply is named only when it does something —
  // takes, checks or mates. 「Qxh7 之后，对方可以走 Rh8」 named a move that
  // threatens nothing, as if it were the reason.
  function replySan(g, uci) {
    try { const m = new Chess(g.fen()).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" }); return m && /[x+#]/.test(m.san) ? m.san : null; } catch (_) { return null; }
  }
  /** Is the engine's answer on screen: a right move, an unjudged one, the second miss or 看答案. */
  function answerShown(r) {
    return !!r.verdict && r.verdict !== "checking" && (r.verdict !== "wrong" || r.shown);
  }

  /** The 再试一次 panel: the question, then the verdict, the best move and why. */
  function renderRetry() {
    const box = document.getElementById("retry-box");
    if (!box) return;
    let r = store.session.retry;
    // the game or its analysis changed underneath: the question is gone too
    // — and the board may already have drawn the attempt in this same commit,
    // so it draws again (Codex, #83)
    if (r && (analysisFor() !== r.a || inModal())) {
      store.session.retry = r = null;
      store.game.selection = null;
      draw();
    }
    const key = r ? JSON.stringify([r.ply, r.verdict, r.tried, r.shown, r.reply, r.cost, store.ui.langId, r.run && [r.run.k, r.run.plies.length]]) : "";
    box.hidden = !r;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren();
    if (!r) return;
    const p = (cls, text) => {
      const d = document.createElement("p");
      d.className = cls;
      if (text != null) d.textContent = text;
      box.appendChild(d);
      return d;
    };
    if (r.run) p("rt-prog", tf("rt.progress", [r.run.k + 1, r.run.plies.length]));
    p("rt-ask", tf("rt.ask", [boardMoveNo(r.ply), sideName(r.side)]));
    const status = p("rt-verdict");
    status.setAttribute("role", "status");
    if (r.verdict && r.tried) {
      const tried = document.createElement("span");
      tried.className = "why-san";
      writeSan(tried, r.tried, r.side);
      const word = { right: t("rt.right"), wrong: t("rt.wrong"), checking: t("rt.checking"), unknown: t("rt.noEngine") }[r.verdict];
      status.classList.add("is-" + r.verdict);
      status.append(tried, document.createTextNode(" · " + word));
    }
    // 27.0 (review-26.0 §5.5): a bare 「不对」 says what the move cost, in win
    // chance — unless the line under it names the reply that refutes it
    const c = r.verdict === "wrong" && !(r.reply && !r.shown) && r.cost;
    if (c) p("rt-cost", c.mate ? t("rt.mate") : tf("rt.cost", [c.from, c.to]));
    /** A sentence with moves in it, drawn the way the move list draws them: `moves` [san, side] fill {0}, {1} */
    const withMoves = (cls, key, moves) => {
      const d = p(cls), tpl = t(key).split(/\{\d\}/);
      moves.forEach(([san, side], k) => {
        const s = document.createElement("span");
        s.className = "why-san";
        writeSan(s, san, side);
        d.append(tpl[k], s);
      });
      d.append(tpl[moves.length] || "");
    };
    if (r.verdict === "wrong" && !r.shown && r.reply) withMoves("rt-reply", "rt.reply", [[r.tried, r.side], [r.reply, r.side === "w" ? "b" : "w"]]);
    // 24.0 (review-23.0 W10): a right answer is not followed by the old
    // mistake's 「why」 again — the engine's move stays, as confirmation
    // — unless it is the very move you played (25.0, review-24.0: 「Bg5 · 走对了 /
    // 引擎的最佳：Bg5」 said it twice)
    const right = r.verdict === "right";
    if (answerShown(r) && !(right && r.tried === r.ex.better.san)) {
      withMoves("rt-best", "rt.best", [[r.ex.better.san, r.side]]);
      // a move that was the engine's own choice (a !! or ! key moment) has no
      // reason: explain.js would only say 「更好的是」 the move itself (#89 review)
      if (r.ex.played != null && !right) writeWhy(p("rt-why"), r.ex);
    }
    if (right && r.later) p("rt-later", t("rt.later"));
    const row = document.createElement("div");
    row.className = "rt-acts";
    if (r.verdict && r.verdict !== "checking") {
      const again = document.createElement("button");
      again.type = "button";
      again.className = "pv-act";
      again.id = "rt-again";
      again.textContent = t(answerShown(r) ? "rt.again" : "rt.think");
      again.onclick = resetRetry;
      row.appendChild(again);
    }
    // 28.0 M3: carry a right retry move into an unrated sparring game from that position
    if (right && d.playOn) {
      const go = document.createElement("button");
      go.type = "button";
      go.className = "pv-act";
      go.id = "rt-play-on";
      go.textContent = t("rt.playOn");
      go.onclick = () => d.playOn({ fen: r.g.fen(), side: r.side, note: t("rt.playOnToast") });
      row.appendChild(go);
    }
    if (r.verdict && !answerShown(r) && r.verdict !== "checking") {
      const show = document.createElement("button");
      show.type = "button";
      show.className = "pv-act";
      show.id = "rt-show";
      show.textContent = t("rt.show");
      show.onclick = () => { r.shown = true; sync(); };
      row.appendChild(show);
    }
    // 从错误中学: once judged, on to the next one — or, after the last, done
    if (r.run && answerShown(r)) {
      const next = document.createElement("button");
      next.type = "button";
      next.className = "pv-act rt-next";
      next.id = "rt-next";
      next.textContent = t(r.run.k + 1 < r.run.plies.length ? "rt.next" : "rt.finish");
      next.onclick = nextLearn;
      row.appendChild(next);
    }
    const back = document.createElement("button");
    back.type = "button";
    back.className = "pv-act";
    back.id = "rt-back";
    back.textContent = t("rt.back");
    back.onclick = endRetry;
    row.appendChild(back);
    box.appendChild(row);
  }

  // --- a mistake into the book, by hand (report-card.js's until 35.0) ----------
  /** The drill ply `i` would be filed as — what the automatic miner makes (mistakes.js drillFrom) — or null. */
  function drillAt(i) {
    const a = analysisFor(), uci = a && a.bests ? a.bests[i] : null, g = uci ? gameAt(i) : null;
    if (!g) return null;
    // the budget's fallback describes a record written before `budget` existed
    const cand = ChessMistakes.drillFrom(g.fen(), sanHistory()[i], uci, Math.round(Review.lossAt(a.scalars, i, g.turn())), i, Chess,
      { budget: a.budget || 120, src: "hand", from: d.boardDrillSource() });
    if (cand && a.pvs && typeof a.pvs[i] === "string") cand.pv = a.pvs[i];
    return cand;
  }
  const inBook = (cand) => store.session.mines.some((m) => m.id === cand.id);
  /** "have" when it is in the book, "can" when it could be, null when there is nothing to drill */
  function bankState(i) {
    const cand = drillAt(i);
    return cand ? (inBook(cand) ? "have" : "can") : null;
  }
  function bank(i) {
    const cand = drillAt(i), ps = store.session.puzzleState;
    if (!cand) { toast(t("rv.bankNone"), "fix"); return; }
    if (inBook(cand)) { toast(t("rv.bankDup")); return; }
    const solvedIds = ChessMistakes.learnedIds(ps, d.Srs.GRADUATE);
    const r = ChessMistakes.addMines(store.session.mines, [cand], Date.now(), solvedIds);
    store.session.mines = r.list;
    d.saveMines();
    for (const id of r.dropped) { delete ps.solved[id]; delete ps.missed[id]; }
    if (ChessMistakes.queueFresh(ps.missed, r.ids, Date.now(), d.Srs.onMiss) || r.dropped.length) d.savePuzzleState();
    store.commit("session", "sync");
    toast(tf("rv.banked", [cand.solution[0]]));
  }

  return { renderMistakeList, bank, bankState, renderWhyLine, startRetry, retryModel, retryClick, renderRetry, clockNote, clockThought,
    secondLook, mistakeFacts, shownLine, playShown, shownFact, retryFacts, writeWhy, showAnswer, plyLabel, learnPlies, startLearn, mistakePlies,
    /** 28.0 M2: red refutation arrow & threatened squares for ply `i`, or empty shapes */
    causeShapes: (i) => { const ex = mistakeFacts(i); return ex ? ChessExplain.causeShapes(ex, gameAt(i).fen(), Chess) : { arrows: [], circles: [] }; },
    /** 19.0 T2: the motif the reason for ply `i` names, or null */
    mistakeClass: (i) => ChessExplain.mistakeClassOf(mistakeFacts(i)), mistakeMotif: (i) => ChessExplain.explainMotif(mistakeFacts(i)), mistakeKey: (i) => ChessExplain.explainKey(mistakeFacts(i)) };
}
