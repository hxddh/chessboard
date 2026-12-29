/**
 * 谜题：战术训练、开局题、错题自炼与做题评级。
 *
 * The puzzle trainer as it stood in app.js — the book (hand-written, mined,
 * opening drills and the personal book), the state on disk, the ratings, the
 * review queue, the move handler with its engine-checked alternatives, the
 * answer walk and the side panel. Carved out in v8-0-plan F4 without a change
 * in behaviour.
 *
 * v8-2-plan F1 split it again by what each part is for, still without a
 * change in behaviour; this file is what is left in the middle — a puzzle
 * seated, a move judged, the verdict filed, the next one found, the way out
 * of the trainer into a game (背完接着下, 看那局棋), and the side panel:
 *
 *   puzzle-book.js      题库 — the book, the state on disk, the tiers and the
 *                       review queue; created first, since creating it loads
 *                       the state
 *   puzzle-rating.js    评级 — the Glicko ratings and what an answer is filed as
 *   puzzle-openings.js  开局题 — the tree the drills are judged against
 *   puzzle-mine.js      错题自炼 — the engine's second look and the line
 *   puzzle-mate.js      杀棋 — the mate searches (pure)
 *   puzzle-modes.js     冲刺 / 连胜 and the theme page (v8-0-plan B1)
 *   visual.js           看 N 步后 / 盲走收官 (v8-2-plan T2) — the door; the
 *                       modes are chunk-visual.js (visual-modes.js)
 *
 * Where a new way to train plugs in (v8-2-plan T2): a module of its own,
 * created below beside the modes and handed what it needs the same way; its
 * content and data are a chunk, never the bundle (F1). It puts a puzzle on
 * the board through seatPuzzle(cat, idx, p, run), and a puzzle that carries
 * a `run` hands its verdicts to the mode — puzzleWrong, puzzleSolved and
 * showPuzzleAnswer each stop at `pz.run` — instead of the review queue and
 * the rating.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createPuzzlesUI()` (createLibraryUI's shape); nothing here reaches back
 * into app.js. The repertoire, the library and today's plan are created after
 * this module, so app.js hands those in as small forwarders. The parts above
 * get that same bag and the pieces of each other they read; the pure modules
 * (Srs, Picker, Progress, Mistakes, Drills) each imports for itself, the same
 * objects the book hands app.js.
 * @module trainer/puzzles
 */
import { Chess } from "../chess.js";
import { ChessEngine } from "../engine.js";
import { ChessMistakes as Mistakes } from "../mistakes.js";
import { ChessOpeningTree } from "../opening-tree.js";
import { ChessPuzzleDb } from "../puzzle-db.js";
import { ChessPicker as Picker } from "../picker.js";
import { ChessProgress as Progress } from "../progress.js";
import { ChessRating } from "../rating.js";
import { ChessSrs as Srs } from "../srs.js";
import { ChessTally as Tally } from "../tally.js";
import { mateInOne, blackForcedLost, findRefutation, bestDefense } from "./puzzle-mate.js";
import { createPuzzleBook } from "./puzzle-book.js";
import { createPuzzleMine } from "./puzzle-mine.js";
import { createPuzzleModes, isThemeCat, THEME_CAT, isGroupCat, GROUP_CAT, groupOfCat } from "./puzzle-modes.js";
import { createPuzzleOpenings } from "./puzzle-openings.js";
import { createPuzzleRating } from "./puzzle-rating.js";
import { createPuzzleHint } from "./puzzle-hint.js";
import { createVisual } from "./visual.js";
import { tdot } from "../tdot.js";
import { createRefuteShow } from "./refute-show.js";
import { createAgain } from "./again.js";
import { createReviewEnding } from "./review-end-lazy.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createPuzzlesUI(d) {
  const {
    Audio2, BoardView, RepUI, animateReply, appGameOver, avail, checkNewAchievements, choosePromotion,
    clearPreview, clearSelection, confirmNative, cursorSquare, dailyJump, dailyStepIsHere, el, gameLoadPgn,
    gameReset, invalidateEngine, kingSquare, loadHistoryRecord, loadLibraryEntry, loadStats, maybeEngineTurn,
    motifKeyOf, moveSound, puzzleIdea, puzzleMotif, puzzleName, goalName, renderPuzzleTally, renderRepertoire,
    resetClocks, sanHistory, saveGame, saveSettings, selectSquare, setIcon, setText, setViewIndex, sideName,
    startLearn, stopLearn, store, sync, t, tf, toast, switchMode, setSideTab, drawRatingTrend, playNext,
  } = d;

  // v8-2-plan F1: the parts, in the order the old file ran them. The book
  // first: creating it loads the puzzle state. The modes come last, so the
  // book and the ratings reach them through forwarders.
  const Book = createPuzzleBook({ ...d, Modes: { themeList: (id) => Modes.themeList(id), groupList: (g) => Modes.groupList(g) } });
  const {
    saveProgress, bookNow, isOpeningCat, openingTreeFor, puzzleTier, savePuzzleState, owedNow,
    reviewWaits, reviewBank, puzzlesInCat, bookWaits, paintBookList,
  } = Book;
  const Rating = createPuzzleRating({ ...d, ...Book, Modes: { rateThemes: (p, score, r) => Modes.rateThemes(p, score, r) } });
  const { playerRating, seenRating, puzzleRatingOf, ratePuzzleOnce, markMissed, clearMissed } = Rating;
  const { opCurrent, opTreeMove, gradeCard, seatRepSide, openingWhy, syncOpSideSeg } =
    createPuzzleOpenings({ ...d, ...Book, puzzleWrong, puzzleSolved });
  const { verifyAlt, verifyMineAlt, judgeOffered, mineWhy, solveWhy, costWords, renderPuzzleLine } = createPuzzleMine({ ...d, ...Book, puzzleScript, onSolved: () => puzzleSolved(), onWrong: (r, v) => puzzleWrong(r, v) });
  const Refute = createRefuteShow({ store, sync, t, tf, evalScalar: d.evalScalar, Review: d.Review, BoardView, animateReply }); // 40.0
  // v8-0-plan B1: 冲刺 / 连胜, the themes, the rating on the view (puzzle-modes.js);
  // the book and the ratings go in whole (ALL_PUZZLES, isRatedCat, savePuzzleState,
  // puzzleRating, playerRating are what it reads of them)
  const Modes = createPuzzleModes({
    ...Book, ...Rating,
    doc: document, store, t, tf, el, avail, setText, sync, toast, Audio2, drawRatingTrend, motifKeyOf,
    saveSettings, switchMode, setSideTab, seatPuzzle, startPuzzles, puzzleHumanSide, makeVis: (k, alive) => Vis.make(k, alive),
    onPlaced: d.onPlaced, goHome: d.goHome, answerMove: (pz) => Hint.answerMove(pz),
  });
  // 40.0: three of the same kind after a review (again.js)
  const Again = createAgain({ doc: document, store, t, sync, Db: ChessPuzzleDb, Modes: { ...Modes }, level: d.level, seat: (cat, idx, p) => seatPuzzle(cat, idx, p), switchMode, playNext, savePuzzleState });
  // v8-2-plan T2: 看 N 步后 and 盲走收官, beside the modes above — the door
  // (trainer/visual.js); the modes themselves are chunk-visual.js
  const Vis = createVisual({
    ...Book, ...Rating, store, t, tf, tdot, el, avail, setText, sync, toast, Audio2, Chess, ChessRating,
    seatPuzzle, puzzleMove, puzzleHumanSide, startRun: Modes.startRun, finishRun: Modes.finishRun,
  });

  const PUZZLE_CAT_IDS = ["m1", "m2", "m3", "win", "tac", "real", "def", "draw", "op", "rep", "mine", "review"];
  const PUZZLE_MOVES = { m1: 1, m2: 2, m3: 3 };
  /** scripted-line categories: exact-line play, opponent replies from the script */
  const SCRIPTED_CATS = { win: true, op: true, rep: true, tac: true, draw: true, real: true, mine: true };

  /** the scripted line of the current puzzle (openings: line; win: solution) */
  function puzzleScript(p) {
    // a due card (v8-1-plan T3) asks one move; its line is the way there and that move
    if (p.card) return p.line;
    // an opening drill in progress reads its script off the tree: the path so
    // far, then the book's main continuation — the stored line may already
    // have been left by a weighted reply
    const pz = store.session.puzzle;
    if (isOpeningCat(p.cat) && pz && pz.p === p && Array.isArray(pz.opPath)) {
      const kid = ChessOpeningTree.childrenAt(openingTreeFor(p), pz.opPath)[0];
      return kid ? pz.opPath.concat(kid.san) : pz.opPath.slice();
    }
    return p.line || p.solution;
  }

  const isBuiltInCat = (c) => c !== "review" && c !== "mine" && c !== "rep" && c !== "repdue";
  function startPuzzleAt(cat, idx) {
    const here = store.session.puzzle;
    if (Again.on() && here && here.cat === cat && here.idx === idx) { Again.reseat(); return; } // 重来 there
    if ((cat === "review" && reviewWaits(() => startPuzzleAt(cat, idx))) || (isBuiltInCat(cat) && bookWaits(() => startPuzzleAt(cat, idx)))) return; // 26.0 E / 29.0
    const list = puzzlesInCat(cat);
    if (!list.length) {
      // no puzzle survives the filter: clear the board and the counters too,
      // otherwise the previous puzzle stays on screen and the "n/N" chip keeps
      // counting a set that is no longer being shown
      store.session.puzzle = null;
      store.game.selection = null;
      BoardView.cancelAnim();
      sync();
      toast(t("pz.noneInTier"));
      return;
    }
    idx = ((idx % list.length) + list.length) % list.length;
    store.session.puzzleState.cat = cat;
    savePuzzleState();
    seatPuzzle(cat, idx, list[idx]);
  }

  /**
   * Put puzzle `p` on the board as number `idx` of `cat` — startPuzzleAt's
   * second half, and a run's way in (`run`: trainer/runs.js's record).
   */
  function seatPuzzle(cat, idx, p, run) {
    if (!p) p = puzzlesInCat(cat)[idx];
    if (!p) return;
    End.hide(); Again.moved();
    (store.session.pzSeen || (store.session.pzSeen = new Set())).add(p.id); // 40.0: puzzle-modes.js nearestIdx
    // 19.0 S6: `shownR` is the difficulty as the puzzle started (the first answer moves it; a retry keeps it)
    const was = store.session.puzzle, shownR = was && was.p.id === p.id && was.cat === cat ? was.shownR : puzzleRatingOf(p);
    store.session.puzzle = { cat, idx, p, g: p.fen ? new Chess(p.fen) : new Chess(), stage: 0, done: false, misses: 0, usedAnswer: false, helpArrow: null, last: null, rated: false, opPath: isOpeningCat(p.cat) ? [] : null, run: run || null, shownR };
    // a due card (v8-1-plan T3): the moves that lead to its position are played for you
    if (p.card) {
      const pz = store.session.puzzle;
      for (const san of p.pre) { const m = pz.g.move(san); if (!m) break; pz.last = { from: m.from, to: m.to }; }
      pz.opPath = pz.g.history();
      pz.stage = pz.opPath.length;
    } else if (isOpeningCat(p.cat) && p.side === "b") {
      // playing Black: the app opens with White's book move, you answer
      const first = store.session.puzzle.g.move(p.line[0]);
      if (first) {
        store.session.puzzle.stage = 1;
        store.session.puzzle.last = { from: first.from, to: first.to };
        store.session.puzzle.opPath = [first.san];
      }
    }
    store.game.selection = null;
    BoardView.cancelAnim();
    sync();
  }

  function startPuzzles() {
    if (Again.on()) { Again.serve(); return; }
    // 14.0 A3: a placement closed half way comes back first
    if (!store.session.run && Modes.resumePlacement()) return;
    // v8-0-plan B1: a theme resumes as a theme (its bands load first)
    if (isThemeCat(store.session.puzzleState.cat)) { Modes.startTheme(store.session.puzzleState.cat.slice(THEME_CAT.length)); return; }
    // 9.0 S3: …and a group as a group
    if (isGroupCat(store.session.puzzleState.cat)) { Modes.startGroup(store.session.puzzleState.cat.slice(GROUP_CAT.length)); return; }
    let cat = PUZZLE_CAT_IDS.includes(store.session.puzzleState.cat) || store.session.puzzleState.cat === "repdue" ? store.session.puzzleState.cat : "m1";
    // the due list is chunk-rep.js's: at launch it may still be booting — wait
    // for it once rather than read "nothing due" off a list not there yet (M3 评审)
    if (cat === "repdue" && !RepUI.booted() && !store.session.repWaited) {
      store.session.repWaited = true;   // once a session: a chunk that failed is not waited for again
      const was = store.session.puzzleState.cat;
      RepUI.ready().then(() => {
        if (store.session.mode === "puzzle" && !store.session.run && store.session.puzzleState.cat === was) startPuzzles();
      });
      return;
    }
    // v8-1-plan T3: nothing due any more — the book's lines, as 「开始背」 does
    if (cat === "repdue" && !puzzlesInCat(cat).length) cat = "rep";
    if (cat === "rep") seatRepSide();
    if ((cat === "review" && reviewWaits(startPuzzles)) || (isBuiltInCat(cat) && bookWaits(startPuzzles))) return; // 26.0 E / 29.0
    // don't strand the user on an empty review tab — or an emptied personal
    // book, which retires drills on its own (mistakes.js cap)
    // …or an emptied repertoire, which is a file the player can delete
    if ((cat === "review" || cat === "mine" || cat === "rep") && !puzzlesInCat(cat).length) {
      store.session.puzzleState.cat = GROUP_CAT + "mate";
      startPuzzles();
      return;
    }
    const list = puzzlesInCat(cat);
    // 40.0: a player with a rating starts near it, as in a kind or a theme — the list opens on the first lessons' diagrams
    let idx = (store.session.puzzleState.rating || Number.isFinite(d.level())) && Book.isRatedCat(cat) && isBuiltInCat(cat) ? Modes.groupStartIdx(list) : list.findIndex((p) => !store.session.puzzleState.solved[p.id]);
    if (idx < 0) idx = 0;
    startPuzzleAt(cat, idx);
  }
  function stopPuzzles() { End.off(); store.session.again = null; Modes.endRun(); store.session.run = null; store.session.puzzle = null; }

  function puzzleModel() {
    const demo = store.session.puzzle.demo; // 40.0: the wrong move and its answer (refute-show.js)
    const g = demo ? demo.g : store.session.puzzle.g;
    const mark = store.session.puzzle.mark || null;
    return {
      // v8-0-plan A5: a move's ✓ or ✗ on its square, and once solved no
      // check glow — a mate that solved the puzzle was lit in the check's red
      mark, success: !!(store.session.puzzle.done && mark && mark.ok),
      position: g.board(),
      flipped: store.session.puzzle.p.side === "b", // face the chair you sit in
      selected: store.game.selection ? store.game.selection.sq : null,
      legalTargets: store.game.selection ? store.game.selection.targets : [],
      lastMove: demo ? demo.last : store.session.puzzle.last,
      checkSquare: g.in_check() ? kingSquare(g, g.turn()) : null,
      mated: g.in_checkmate(),
      hintMove: demo ? null : store.session.puzzle.helpArrow,
      shapes: demo ? { arrows: demo.arrow ? [{ from: demo.arrow.from, to: demo.arrow.to, color: "R" }] : [], circles: [] } : Hint.shapes(store.session.puzzle),
      blind: !!store.session.puzzle.hidden, // 盲走 (v8-2-plan T2): the men are withheld
      stars: [],
      cursor: cursorSquare(),
      // the drag is part of the picture, not a thing pushed in beforehand
      drag: store.ui.dragging,
    };
  }

  /**
   * 42.0: the goal line as the panel sets it, the course's way: which one,
   * small, over what it asks; the terms under it where they are a sentence.
   */
  function goalHead(line) {
    if (store.session.puzzle.run && store.session.puzzle.run.kind === "place") return { eye: "", title: line, sub: "" };
    const at = line.indexOf(" · "), name = at < 0 ? line : line.slice(0, at), tail = at < 0 ? "" : line.slice(at + 3), rest = tail.charAt(0).toUpperCase() + tail.slice(1);
    if (store.session.puzzle.p.cat === "mine") return { eye: name, title: rest, sub: "" };
    if (isOpeningCat(store.session.puzzle.p.cat)) {
      const eco = /^([A-E]\d\d) (.+)$/.exec(name); // 「C50 意大利开局」: the code is the small line
      return { eye: eco ? eco[1] : "", title: eco ? eco[2] : name, sub: rest };
    }
    const no = / #(\w+)$/.exec(name), what = no ? name.slice(0, no.index) : name;
    const nth = !no ? "" : /^\d/.test(no[1]) ? tf("pz.no", [no[1]]) : "#" + no[1]; // 「#F0037」: a name, not a count
    const short = rest.length <= 14; // 「白先」, 「黑先，两步内将死」: part of the name
    if (short) return { eye: nth, title: tail ? tdot(what, tail) : what, sub: "" };
    return { eye: nth, title: what, sub: rest };
  }
  function puzzleGoalText() {
    // an opening drill is titled by the line the board is on (7.6)
    const p = opCurrent(store.session.puzzle);
    if (p.cat === "mine") {
      return tf("pz.goalMine", [p.played]); // 27.0 (W8): no 「当时亏 X 分」 — pawns, beside a rating's 分
    }
    if (p.card) return tf("rep.goalCard", [puzzleName(p)]);
    if (isOpeningCat(p.cat)) return tf(p.side === "b" ? "pz.goalOpB" : "pz.goalOp", [puzzleName(p), Math.ceil(p.line.length / 2)]);
    // v8-0-plan B1: a Lichess puzzle keeps its side, and the goal says which
    const b = p.side === "b";
    const place = !!(store.session.puzzle.run && store.session.puzzle.run.kind === "place");
    const label = place ? t("pz.cat." + p.cat) : goalName(p);
    if (p.cat === "win") return tf(b ? "pz.goalWinB" : "pz.goalWin", [label, p.gain]);
    if (p.cat === "tac") return tf(b ? "pz.goalTacB" : "pz.goalTac", [label, t("pz.forcing"), p.gain]);
    if (p.cat === "real") return tf("pz.goalReal", [label, p.men, p.gain]);
    if (p.cat === "def") return tf(b ? "pz.goalDefB" : "pz.goalDef", [label]);
    if (p.cat === "draw") return tf("pz.goalDraw", [label]);
    // the count is a word in Chinese ("一步"), a numeral in English — so it
    // goes through the dictionary rather than being interpolated raw
    // 12.0 F: a name that already says 「一步杀」 does not say it twice
    if (label.startsWith(t("pz.cat." + p.cat))) return tf(b ? "pz.goalSideB" : "pz.goalSide", [label]);
    return tf(b ? "pz.goalMateB" : "pz.goalMate", [label, t("pz.n." + (PUZZLE_MOVES[p.cat] || 1))]);
  }

  /** The chair the solver sits in: white everywhere except black op drills. */
  function puzzleHumanSide() {
    return store.session.puzzle && store.session.puzzle.p.side === "b" ? "b" : "w";
  }

  function puzzleClick(sq) {
    if (!store.session.puzzle || store.session.puzzle.done) return;
    Refute.end(store.session.puzzle); // the player goes on: the showing is over
    const g = store.session.puzzle.g;
    if (g.game_over() || g.turn() !== puzzleHumanSide()) return;
    // 看 N 步 (v8-2-plan T2): a square is an answer, not a move on this board
    const own = store.session.puzzle.run && store.session.puzzle.run.own;
    if (own && own.click(sq)) return;
    const piece = g.get(sq);
    if (store.game.selection && store.game.selection.targets.includes(sq)) {
      const from = store.game.selection.sq;
      const vmv = g.moves({ square: from, verbose: true }).find((m) => m.to === sq);
      if (vmv && vmv.promotion) {
        choosePromotion(g.turn(), sq).then((p) => { if (p) puzzleMove(from, sq, p); });
        return;
      }
      puzzleMove(from, sq, "q");
      return;
    }
    if (piece && piece.color === puzzleHumanSide()) {
      selectSquare(sq, g.moves({ square: sq, verbose: true }).map((m) => m.to));
      return;
    }
    clearSelection();
  }

  function puzzleMove(from, to, promotion) {
    if (store.session.puzzle.verifying) return; // the engine is still judging the last move
    store.session.puzzle.refute = null;
    const g = store.session.puzzle.g;
    const mv = g.move({ from, to, promotion });
    if (!mv) return;
    store.game.selection = null;
    store.session.puzzle.helpArrow = store.session.puzzle.helpPiece = null;
    store.session.puzzle.last = { from: mv.from, to: mv.to };
    // v8-0-plan A5: where the solver's move landed, for its ✓ / ✗
    Object.assign(store.session.puzzle, { mark: null, solverTo: mv.to });
    BoardView.cancelAnim(); // the solver's own move — see animateReply
    moveSound(mv, g);
    // A real-game tactic grades the key move and nothing else. The two plies
    // after it are a demonstration, not a second question: in a 25-piece
    // position the follow-up usually has several equally good moves, and
    // marking one of them wrong would teach the opposite of the lesson. The
    // point of this category is finding the one move that wins — once it is
    // found, the rest is there to show what it won.
    if (store.session.puzzle.p.cat === "real") {
      const script = puzzleScript(store.session.puzzle.p);
      if (mv.san !== script[0]) { puzzleWrong(t("pz.notTheMove")); return; }
      store.session.puzzle.stage = 1;
      for (let i = 1; i < script.length; i++) {
        const m = g.move(script[i]);
        if (!m) break;
        store.session.puzzle.last = { from: m.from, to: m.to };
        store.session.puzzle.stage = i + 1;
      }
      puzzleSolved();
      return;
    }
    if (store.session.puzzle.p.cat === "mine" && store.session.puzzle.stage === 0 &&
        mv.san !== store.session.puzzle.p.solution[0]) {
      const p = store.session.puzzle.p;
      if (Mistakes.isAccepted(p, mv.san)) { puzzleSolved(); return; }
      if (mv.san === p.played) { const why = mineWhy(p); puzzleWrong(why ? tf("pz.mine.repeatWhy", [why]) : t("pz.mine.repeat")); return; }
      judgeOffered(mv, verifyMineAlt, (v) => tf("pz.mine.strongerCost", [costWords(v)]));
      return;
    }
    if (isOpeningCat(store.session.puzzle.p.cat)) { opTreeMove(g, mv); return; }
    if (SCRIPTED_CATS[store.session.puzzle.p.cat]) {
      // scripted line: exact match, opponent replies straight from the script
      const script = puzzleScript(store.session.puzzle.p);
      if (mv.san !== script[store.session.puzzle.stage]) {
        const c = store.session.puzzle.p.cat;
        // 7.0: a different FIRST move that is just as good is right.
        //
        // `tac` and `win` graded by exact SAN and nothing else, which is the
        // opposite of what every other category here argues for — `real`:
        // "several follow-ups are equally good, and marking one of them wrong
        // would teach the opposite of the lesson"; `def`: "insisting on one
        // stored move would mark a perfectly good defence wrong"; `mine`
        // already re-checked with the engine. Measured over 140 of the 894
        // mined tac/win puzzles at depth 18: 6% had a second solution within
        // 50cp and another 6% stored an answer that was not even the engine's
        // first choice — so about one in nine told a player who found an
        // equally good move that they were wrong, and docked their Glicko
        // rating and re-queued the puzzle for it.
        //
        // Only the first move: from there the script is a demonstration, not
        // a second question, exactly as `real` explains.
        if ((c === "tac" || c === "win") && store.session.puzzle.stage === 0) {
          const pz0 = store.session.puzzle;
          if (Array.isArray(pz0.p.alts) && pz0.p.alts.includes(mv.san)) { puzzleSolved(); return; }
          judgeOffered(mv, (m) => verifyAlt(m, { remember: true }),
            () => (c === "win" ? (mv.captured ? t("pz.wrongCapture") : t("pz.biggerPrize")) : findMotifText(pz0.p)));
          return;
        }
        puzzleWrong(
          c === "win" ? (mv.captured ? t("pz.wrongCapture") : t("pz.biggerPrize")) :
          c === "tac" ? (store.session.puzzle.stage === 0 ? findMotifText(store.session.puzzle.p) : t("pz.takeTarget")) :
          c === "draw" ? t("pz.notDrawn") :
          c === "mine" ? (mv.san === store.session.puzzle.p.played ? t("pz.mine.repeat") : t("pz.mine.stronger")) :
          openingWhy(g, mv, script[store.session.puzzle.stage]));
        return;
      }
      store.session.puzzle.stage++;
      if (store.session.puzzle.stage < script.length) {
        const rm = g.move(script[store.session.puzzle.stage]);
        if (rm) {
          store.session.puzzle.last = { from: rm.from, to: rm.to };
          animateReply(rm);
          moveSound(rm, g);
          store.session.puzzle.stage++;
        }
      }
      if (store.session.puzzle.stage >= script.length) { puzzleSolved(); return; }
      puzzleGoodMove();
      sync();
      return;
    }
    // Defensive puzzles are graded on the position, not on matching a script.
    // The question they ask is "is the mate still there?" — so any move that
    // answers no is right, exactly as it would be in a real game. Insisting on
    // one stored move would mark a perfectly good defence wrong.
    if (store.session.puzzle.p.cat === "def") {
      if (!g.game_over() && mateInOne(g)) {
        const still = mateInOne(g);
        puzzleWrong(tf("pz.stillMate", [still, sideName(g.turn())]));
        return;
      }
      puzzleSolved();
      return;
    }
    if (g.in_checkmate()) { puzzleSolved(); return; }
    const totalMoves = PUZZLE_MOVES[store.session.puzzle.p.cat] || 1;
    const remaining = totalMoves - (store.session.puzzle.stage + 1);
    if (remaining <= 0) {
      // used the last move without mating — explain what black gets to play
      const escape = g.moves()[0];
      puzzleWrong(escape ? tf("pz.notMateYetMove", [escape, sideName(g.turn())]) : t("pz.notMateYet"));
      return;
    }
    // midpoint: the stored line, or any alternate that still forces mate
    const onLine = mv.san === store.session.puzzle.p.solution[store.session.puzzle.stage * 2];
    if (!onLine) {
      const refutation = findRefutation(g, remaining);
      if (refutation) {
        puzzleWrong(tf("pz.refuted", [refutation, sideName(g.turn())]));
        return;
      }
    }
    store.session.puzzle.stage++;
    const reply = onLine ? store.session.puzzle.p.solution[store.session.puzzle.stage * 2 - 1] : bestDefense(g, remaining);
    const rm = reply ? g.move(reply) : null;
    if (rm) {
      store.session.puzzle.last = { from: rm.from, to: rm.to };
      animateReply(rm);
      moveSound(rm, g);
    }
    puzzleGoodMove();
    sync();
  }

  function puzzleWrong(reason, judged) {
    const pz = store.session.puzzle;
    const afterBadFen = pz.g.fen();
    // the move is taken back; its ✗ stays on the square it went to (A5)
    const bad = pz.g.undo();
    const beforeFen = pz.g.fen();
    pz.mark = bad ? { sq: bad.to, ok: false } : null;
    if (pz.run) { pz.last = null; Modes.runMissed(reason); return; }
    pz.last = null;
    pz.misses++;
    store.session.pzStreak = 0;
    markMissed(pz.p.id); // a missed puzzle joins the review queue
    Audio2.playWrong();
    const base = reason || t("pz.noForcedMate");
    // The correction: this is the app telling you what you got wrong, which
    // in the puzzle and opening modes is the entire product. 7.7 (v7-7-plan
    // §4): on the feedback card beside the board rather than in a toast over
    // it. 40.0: and on the board — the answer to the move, played (refute-show.js).
    pz.fb = { ok: false, head: t("pz.fb.retry"), sub: base };
    if (bad && !isOpeningCat(pz.p.cat)) {
      Refute.start(pz, { fen: beforeFen, bad, after: afterBadFen, base,
        keep: pz.p.cat === "mine" && pz.stage === 0 && bad.san === pz.p.played ? t("pz.mine.repeat") : "" }, judged);
    }
    store.commit("session", "sync");
  }

  /** A right move that is not yet the end of the puzzle: say so (7.7 §4). */
  function puzzleGoodMove() {
    store.session.puzzle.mark = markRight();
    store.session.puzzle.fb = { ok: true, head: t("pz.fb.best"), sub: t("pz.fb.keepGoing") };
  }

  /**
   * The feedback card under the task (7.7, v7-7-plan §4) — what the last
   * move was. Lichess's shape: a tick and 「最佳着」, or a cross and 「再想想」
   * with the way to the answer; on the solve, the run of clean solves and
   * what the answer did to the rating.
   */
  function renderPuzzleFeedback() {
    const box = el("puzzle-feedback");
    if (!box) return;
    const pz = store.session.puzzle;
    const fb = pz && pz.fb;
    avail(box, !!fb);
    if (!fb) return;
    box.classList.toggle("ok", fb.ok);
    box.classList.toggle("bad", !fb.ok && !fb.seen); box.classList.toggle("seen", !!fb.seen);
    setIcon(el("puzzle-fb-ic"), fb.ok ? "check" : fb.seen ? "eye" : "x");
    if (fb.say) writeSay(el("puzzle-fb-head"), fb.say); else setText(el("puzzle-fb-head"), fb.head);
    setText(el("puzzle-fb-sub"), fb.sub || "");
    const meta = el("puzzle-fb-meta");
    const parts = [];
    if (fb.ok && pz.done && store.session.pzStreak >= 2) parts.push(tf("pz.fb.streak", [store.session.pzStreak]));
    if (pz.rating && (pz.done || !fb.ok)) {
      const d = pz.rating.delta;
      parts.push(tf("ui.pair", [pz.rating.provisional ? tf("rating.prov", [pz.rating.now]) : pz.rating.now, d > 0 ? "+" + d : d < 0 ? "−" + -d : "±0"]));
    }
    avail(meta, parts.length > 0);
    setText(meta, tdot(...parts));
    if (meta) meta.classList.toggle("up", !!(pz.rating && pz.rating.delta > 0));
    // the way to the answer, after a miss, while there is still a question
    const way = !fb.ok && !fb.seen && !pz.done && !pz.helpArrow, seen = way && Refute.can(pz);
    avail(el("puzzle-fb-hint"), way);
    avail(el("puzzle-fb-again"), seen);
    avail(el("puzzle-fb-acts"), way);
    Rating.paintLessonDoor(el("puzzle-fb-lesson"), !fb.ok && pz.p); // 30.0: a stubborn one → its lesson
  }

  /** 40.0: 「黑走 ♝a8 就化解了」 — a template with one move in it, drawn as the move list draws moves. */
  function writeSay(box, f) {
    const text = tf(f.key, [t("pz.rf." + f.side), "\u0001", f.piece ? t("piece." + f.piece) : ""]);
    const sig = JSON.stringify([text, f.san]);
    if (!box || box.dataset.sig === sig && box.childElementCount) return;
    box.dataset.sig = sig;
    const [a, b] = text.split("\u0001"), s = document.createElement("span");
    s.className = "why-san";
    d.writeSan(s, f.san, f.key === "pz.rf.stale" ? (f.side === "w" ? "b" : "w") : f.side);
    box.replaceChildren(a, s, b || "");
  }

  /** Arrow for the correct move at the current stage. */
  // 14.0 A2: 提示, then 答案 (puzzle-hint.js)
  const Hint = createPuzzleHint({ store, t, toast, markMissed, puzzleHumanSide: () => puzzleHumanSide(), runAnswer: () => Modes.runAnswer(),
    stored: (pz) => (SCRIPTED_CATS[pz.p.cat] ? puzzleScript(pz.p)[pz.stage] : pz.p.solution[pz.stage * 2]),
    movesLeft: (pz) => (PUZZLE_MOVES[pz.p.cat] || 1) - pz.stage });
  function showPuzzleAnswer() { if (Refute.end(store.session.puzzle)) store.commit("session", "draw"); Hint.show(); }
  const hintLevel = () => Hint.level(store.session.puzzle);

  /** A right move's ✓, on the square the solver's move landed on (v8-0-plan A5). */
  const findMotifText = (p, a = (p.solution && p.solution[0]) || "") => tf(/[+#]$/.test(a) ? "pz.findMotif" : /x/.test(a) ? "pz.findMotifCapture" : "pz.findMotifQuiet", [puzzleMotif(p)]); // 24.0 W2: the answer's kind of move
  function markRight() {
    const sq = store.session.puzzle.solverTo;
    return sq ? { sq, ok: true } : null;
  }

  function puzzleSolved() {
    store.session.puzzle.done = true;
    store.session.puzzle.mark = store.session.puzzle.usedAnswer ? null : markRight(); // 24.0 W1: a shown answer is no solve
    store.game.selection = null;
    if (!store.session.puzzle.usedAnswer) Audio2.playWin();
    if (store.session.puzzle.run) { Modes.runSolved(); return; } // v8-0-plan B1
    // an opening drill is credited to the line the board is on (7.6)
    const sp = opCurrent(store.session.puzzle);
    // a clean first-try solve retires the puzzle from review; a shaky one keeps it.
    // 14.0 A2: the piece shown (提示) is a solve, half its gain kept; the answer is no solve
    const pz = store.session.puzzle, unaided = pz.misses === 0 && !pz.usedAnswer && !pz.usedHint;
    if (unaided) clearMissed(sp.id);
    // a due card is graded on its own schedule, not solved into the tally (v8-1-plan T3)
    if (sp.card) gradeCard(unaided);
    else if (!store.session.puzzleState.solved[sp.id] && !pz.usedAnswer) {
      if (pz.misses === 0) ratePuzzleOnce(sp.id, 1, pz.usedHint);
      store.session.puzzleState.solved[sp.id] = true;
      // a clean first solve counts into the lifetime tally; a solve after
      // misses already counted those misses — counting the solve too would
      // let one shaky puzzle wash its own signal out (18.0 R5: so would a hint's)
      if (store.session.puzzle.misses === 0 && !store.session.puzzle.usedAnswer && !store.session.puzzle.usedHint) {
        Picker.recordAnswer(store.session.puzzleState, store.session.puzzle.p.cat, false, motifKeyOf(store.session.puzzle.p));
        Progress.recordAnswer(store.session.progress, store.session.puzzle.p.cat, false, Date.now());
        // a personal drill solved clean: the mistake is redeemed, and the week remembers
        if (store.session.puzzle.p.cat === "mine") Progress.recordRedeemed(store.session.progress, Date.now());
        saveProgress();
      }
      savePuzzleState();
      checkNewAchievements();
    }
    // the record pane's 背下来 N/M and the tally count this solve now, not
    // after a reload (7.6)
    if (isOpeningCat(sp.cat)) renderRepertoire();
    renderPuzzleTally();
    const verb = store.session.puzzle.p.cat === "mine" ? t("pz.doneMine") :
      isOpeningCat(store.session.puzzle.p.cat) ? t("pz.doneOp") :
      store.session.puzzle.p.cat === "def" ? t("pz.doneDef") :
      store.session.puzzle.p.cat === "draw" ? t("pz.doneDraw") :
      store.session.puzzle.p.cat === "real" ? t("pz.doneReal") :
      store.session.puzzle.p.cat === "win" || store.session.puzzle.p.cat === "tac" ? t("pz.doneWin") : t("pz.doneMate");
    const name = puzzleName(sp);
    const why = solveWhy(sp, name);
    if (store.session.puzzle.p.cat === "mine") store.session.puzzle.lineAt = 0;
    // the run of clean first-try solves this sitting, and the card that says
    // so — the tick, the verb, the puzzle's name (7.7 §4; was a toast)
    const clean = unaided;
    store.session.pzStreak = clean ? store.session.pzStreak + 1 : 0;
    store.session.puzzle.fb = { ok: !pz.usedAnswer, seen: !!pz.usedAnswer, head: clean ? t("pz.fb.best") : pz.usedAnswer ? t("pz.fb.answered") : verb,
      sub: tdot(clean ? verb : "", name, why) };
    sync();
  }

  /**
   * Carry a finished puzzle into a game, against an opponent of your choosing.
   *
   * Rehearsing six plies and then being handed the next drill is where the
   * opening trainer stopped being about openings: a line is only worth
   * knowing for the game it leads to. An opening goes on with its moves
   * intact; 37.0: any other puzzle from the position its answer reached
   * (「赢了一个马」 is worth something once the game has been won with it).
   * The new-game dialog asks who, and warns about a game under way.
   */
  function playOnFromPuzzle() {
    const pz = store.session.puzzle;
    if (!canPlayOn(pz)) return;
    const open = isOpeningCat(pz.p.cat), line = open ? pz.g.pgn() : "";
    d.playFrom({ fen: pz.g.fen(), side: puzzleHumanSide(), ...(line.trim() ? { pgn: line, open: true } : null) });
  }
  /** not in a run (闯关, 看 N 步, 盲走): the next question is what follows there */
  const canPlayOn = (pz) => !!pz && !!pz.done && !pz.run && !pz.g.game_over();

  /**
   * The game a drill was mined from, if it is still on disk.
   *
   * 7.2 (A2). `from` is a reference, not a copy, and both the things it can
   * point at roll over: the library keeps 500 games and 战绩 keeps 500
   * records, and 战绩 can be cleared outright. So every read asks whether the
   * source is still there — and the entry point is drawn only when this
   * answers yes. A button that opens nothing is exactly the promise P3 exists
   * to stop the interface making.
   */
  function drillSourceOf(p) {
    const from = p && p.from;
    if (!from || !from.id) return null;
    if (from.kind === "lib") {
      const entry = (store.session.library || []).find((g) => g && g.id === from.id);
      return entry ? { kind: "lib", entry } : null;
    }
    const rec = loadStats().games.find((g) => g && g.id === from.id);
    return rec ? { kind: "game", rec } : null;
  }

  /**
   * 「看那局棋」: leave the trainer and open the drill's source game, stopping
   * the cursor on the move it was mined from.
   *
   * The drill's fen is the position *before* the blunder, so the cursor goes
   * one ply later: that lands on the move itself — the one the move list
   * marks ?? and the one just failed again — rather than on the moment
   * before it, where the board would look identical to the puzzle just left.
   *
   * The trainer is left before the load, because the load asks whether it may
   * replace the board and the answer may be no. That is why it is left through
   * leaveTrainer: a cancelled jump puts the same drill (and run) back.
   */
  async function openDrillSource() {
    const pz = store.session.puzzle;
    const p = pz && pz.p;
    const src = drillSourceOf(p);
    if (!src) return;
    const ply = Number.isFinite(p.ply) ? p.ply : null;
    // a run's drill (a mined one can be served in 冲刺) keeps its run too (Codex on #88)
    const back = leaveTrainer();
    const ok = src.kind === "lib" ? await loadLibraryEntry(src.entry) : await loadHistoryRecord(src.rec);
    // nothing was loaded and the mode never left 做题 — put the drill back
    if (!ok) { back(); return; }
    if (ply != null) setViewIndex(ply + 1);
    saveGame();
    sync();
  }

  /**
   * Step out of 教学 / 做题 so a game can go on the board (7.6 §3d).
   *
   * The mode itself is left as it is — the load that follows sets it, and a
   * load can be refused (the 「替换当前棋局？」 question). What is returned
   * puts the trainer back exactly where it was for that case: the same
   * drill, the same lesson, the same classic. Outside the trainer modes
   * there is nothing to leave and nothing to restore.
   * @returns {() => void}
   */
  function leaveTrainer() {
    const mode = store.session.mode;
    if (mode !== "learn" && mode !== "puzzle") return () => {};
    // the trainer objects themselves, not their indices: restarting from an
    // index resets a puzzle's stage, misses and hints, a lesson to its first
    // task and a classic to its first move — so cancelling the load used to
    // throw the training in progress away (Codex on #79). Stopping only drops
    // these references (stopLearn also bumps the lesson's token, which just
    // cancels a demo in flight), and a refused load changes nothing else.
    const kept = { puzzle: store.session.puzzle, learn: store.session.learn, study: store.session.study, classic: d.Held.pause() };
    invalidateEngine();
    clearPreview();
    // a 冲刺 / 连胜 is parked, not ended: stopPuzzles would file its score
    // and stop its clock before the answer is in (Codex on #88). A yes
    // leaves the mode through switchMode, whose stopPuzzles files it then.
    if (mode === "puzzle") { Modes.parkRun(); store.session.puzzle = null; } else stopLearn();
    return () => {
      store.session.mode = mode;
      if (mode === "puzzle") {
        if (kept.puzzle) { store.session.puzzle = kept.puzzle; Modes.unparkRun(); } else { Modes.endRun(); startPuzzles(); }
      } else if (kept.study || kept.learn) {
        store.session.learn = kept.learn;
        store.session.study = kept.study;
        if (kept.classic) kept.classic();
      } else startLearn();
      sync();
    };
  }

  // 34.0: the page a review ends on (trainer/review-end-lazy.js)
  const End = createReviewEnding({ store, t, sync, dailyJump, playNext, smartNext, left: () => puzzlesInCat("review").length });

  function nextPuzzle() {
    if (Again.on()) { Again.next(); return; }
    // 19.0 S6: 下一题 is the panel's one way on (为你出一题 and 先清复习 were
    // two more): from a finished run's card or an empty board, the picker's
    // pick; past a puzzle, the reviews owed first (below), then more of this kind
    const run = store.session.run;
    if ((run && run.over) || (!run && !store.session.puzzle)) { smartNext(); return; }
    if (!store.session.puzzle || store.session.puzzle.run) return;
    // 7.6 §3g: while 今天的训练 is running, 下一题 is the plan's next step.
    // It used to be only "the next one in this category" — so the step that
    // had just been completed was left for whatever the category held, and an
    // emptied review queue graduated to 一步杀 instead of to the plan's next
    // item. Where the current step is this category, that is still the move.
    const d = store.session.daily;
    const step = d && d.steps[d.i];
    // 34.0: a review ends in what it came to (review-end.js), not in the next thing
    if (step && !dailyStepIsHere(step) && !End.on && store.session.puzzle.cat === "review" && End.show()) return;
    if (step && !dailyStepIsHere(step) && dailyJump(step)) { store.commit("session", "sync"); return; }
    if (End.on) { End.go(); return; }
    if (store.session.puzzle.cat === "review" && reviewWaits(nextPuzzle)) return;
    // (a puzzle just solved after a miss is still owed, but not again at once)
    const pc = store.session.puzzle.cat, here = store.session.puzzle.done && Srs.isDue(store.session.puzzleState.missed[store.session.puzzle.p.id], Date.now());
    if (pc !== "review" && pc !== "repdue" && !isOpeningCat(pc) && owedNow() > (here ? 1 : 0)) { smartNext(); return; }
    let list = puzzlesInCat(store.session.puzzle.cat);
    // v8-1-plan T3: the card just answered has left the due list (or, missed,
    // gone to its end), so the one now at this index is the next
    if (store.session.puzzle.cat === "repdue") {
      if (!list.length) {
        toast(t("rep.dueDone"));
        store.session.puzzleState.cat = "rep"; savePuzzleState();
        startPuzzles();
        return;
      }
      startPuzzleAt("repdue", store.session.puzzle.idx % list.length);
      return;
    }
    if (store.session.puzzle.cat === "review") {
      // a clean re-solve shrinks the queue; graduate to m1 when it empties
      if (!list.length) {
        if (End.show()) return;
        const left = Object.keys(store.session.puzzleState.missed || {}).length; // 18.0 R5: today ≠ cleared
        toast(left ? tf("pz.reviewTodayDone", [left]) : t("pz.reviewEmptyDone")); store.session.puzzleState.cat = "m1"; savePuzzleState();
        startPuzzles();
        return;
      }
      startPuzzleAt("review", store.session.puzzle.idx % list.length);
      return;
    }
    // 9.0 S3: a kind or a theme serves near the rating, as it started; 14.0
    // A2: and so does a built-in rated category (it went in list order)
    if (isGroupCat(pc) || isThemeCat(pc) || (Book.isRatedCat(pc) && pc !== "mine")) {
      const near = Modes.nearestIdx(list, store.session.puzzle.idx);
      if (near >= 0) { startPuzzleAt(pc, near); return; }
    }
    // prefer the next unsolved one, wrapping around
    for (let d = 1; d <= list.length; d++) {
      const i = (store.session.puzzle.idx + d) % list.length;
      if (!store.session.puzzleState.solved[list[i].id]) { startPuzzleAt(store.session.puzzle.cat, i); return; }
    }
    startPuzzleAt(store.session.puzzle.cat, store.session.puzzle.idx + 1);
  }

  /**
   * 14.0 A3: 背开局 is not a puzzle — no rating card, review or kinds beside
   * it (they are the puzzles'), and the line it is learning: the moves made
   * so far, how far into it (the moves to come stay hidden: they are the drill).
   */
  function paintDrill(sec) {
    const pz = store.session.puzzle, line = pz && !pz.run && Array.isArray(pz.p.line) ? pz.p.line : null;
    const drill = !!pz && !pz.run && (isOpeningCat(pz.cat) || pz.cat === "repdue");
    sec.classList.toggle("is-drill", drill);
    const el = document.getElementById("pz-drill");
    if (!el) return;
    el.hidden = !(drill && line);
    if (el.hidden) return;
    const played = pz.g.history().slice(0, line.length);
    const moves = played.map((san, i) => (i % 2 ? "" : (i / 2 + 1) + ". ") + san).join(" ");
    const text = tdot(tf("pz.drillAt", [Math.min(played.length, line.length), line.length]), moves);
    if (el.textContent !== text) el.textContent = text;
  }

  /**
   * 已解 N / M for what is being practised: inside a kind (9.0 S3) that
   * kind's count, built-in and bank together — the built-in book's 1,386
   * beside a kind of 53k was two different "all" on one screen (10.0 M0).
   */
  function solvedOf() {
    const st = store.session.puzzleState, cat = st.cat, g = isGroupCat(cat) && cat.slice(GROUP_CAT.length);
    // 14.0 A1: the category's own — the whole book moved with mines and repertoire (26.0 F: the one ledger's count)
    return g ? [Tally.solvedIn(st, Modes.groupList(g)), Modes.groupCount(g)] : Tally.progressIn(st, puzzlesInCat(cat));
  }
  function syncPuzzleUI() {
    paintPuzzlePanel();
    Again.paint();
    // v8-0-plan B1: the rating, the run card and the theme row, over the rest
    if (store.session.mode === "puzzle") Modes.render();
  }

  /**
   * 9.0 S3: the picker under the puzzle — the review card with what is due,
   * the six kinds with their counts, the tile of what is on the board lit.
   * Built once in the markup, only relabelled here (7.6).
   */
  function paintPicker(cat) {
    const due = puzzlesInCat("review").length;
    const rv = el("pz-review");
    if (rv) {
      rv.classList.toggle("active", cat === "review" || cat === "mine"); // 19.0 S6: 我的错题 is 复习's
      setText(el("pz-review-n"), due ? tf("pz.dueN", [due]) : t("pz.dueNone"));
    }
    const on = isThemeCat(cat) ? null : groupOfCat(cat);
    document.querySelectorAll("#pz-groups button[data-group]").forEach((b) => {
      const g = b.dataset.group;
      b.classList.toggle("active", g === on);
      b.setAttribute("aria-pressed", g === on ? "true" : "false");
      const n = g === "opening" ? ALL_PUZZLES.filter((p) => p.cat === "op").length : Modes.groupCount(g);
      setText(b.querySelector(".pz-tile-n"), tf("pz.countN", [n]));
    });
  }

  function paintPuzzlePanel() {
    const sec = document.getElementById("sec-puzzle");
    if (!sec) return;
    sec.hidden = store.session.mode !== "puzzle";
    if (store.session.mode !== "puzzle") return;
    // with no puzzle on the board (a group or a theme waiting for its first
    // band) the picker stays usable, so the player can go elsewhere
    paintPicker(store.session.puzzle ? store.session.puzzle.cat : store.session.puzzleState.cat);
    if (!store.session.puzzle) {
      syncOpSideSeg(store.session.puzzleState.cat);
      const emptyProg = document.getElementById("puzzle-progress");
      if (emptyProg) emptyProg.textContent = tf("pz.solvedCount", solvedOf());
      const emptyTask = document.getElementById("puzzle-task");
      if (emptyTask) emptyTask.textContent = t("theme.loading");
      for (const id of ["puzzle-eye", "puzzle-sub"]) el(id).hidden = true;
      const emptyList = document.getElementById("puzzle-list");
      if (emptyList) emptyList.replaceChildren();
      avail(el("puzzle-feedback"), false);
      return;
    }
    const list = puzzlesInCat(store.session.puzzle.cat);
    const missedCount = puzzlesInCat("review").length;
    const prog = document.getElementById("puzzle-progress");
    if (prog) {
      prog.textContent = store.session.puzzle.cat === "review"
        ? tf("pz.missedCount", [missedCount])
        : store.session.puzzle.cat === "repdue" ? tf("rep.dueLeft", [list.length])
        : tf("pz.solvedCount", solvedOf());
    }
    syncOpSideSeg(store.session.puzzle.cat);
    End.paint();
    paintDrill(sec);
    const task = document.getElementById("puzzle-task");
    if (task) {
      // the goal; the strip over the board has the rating (15.0 S3)
      task.dataset.goal = puzzleGoalText();
      const over = store.session.puzzle.done && !store.session.puzzle.run, h = goalHead(task.dataset.goal);
      task.textContent = over ? t(store.session.puzzle.usedAnswer ? "pz.answeredNext" : "pz.solvedNext") : h.title;
      for (const [id, said] of [["puzzle-eye", h.eye], ["puzzle-sub", over ? "" : h.sub]]) { const n = el(id); n.textContent = said; n.hidden = !said; }
    }
    renderPuzzleLine();
    renderPuzzleFeedback();
    // opening drills are rote memorisation without the "why" — show the idea
    const ideaEl = document.getElementById("puzzle-idea");
    if (ideaEl) {
      const idea = puzzleIdea(opCurrent(store.session.puzzle));
      ideaEl.hidden = !idea;
      ideaEl.textContent = idea ? tdot(t("pz.idea"), idea) : "";
    }
    // a finished opening line offers the game it was drilled for; that is the
    // reward, so it takes the primary emphasis from "next puzzle"
    const on = canPlayOn(store.session.puzzle), lead = on && isOpeningCat(store.session.puzzle.p.cat);
    const playOn = document.getElementById("puzzle-playon");
    if (playOn) {
      playOn.hidden = !on;
      playOn.classList.toggle("primary", lead);
    }
    // 「看那局棋」 (7.2): only for a drill mined from a game that is still
    // filed — see drillSourceOf for why that has to be asked every time
    const srcBtn = document.getElementById("puzzle-source");
    if (srcBtn) srcBtn.hidden = !drillSourceOf(store.session.puzzle.p);
    // 「答案」 lives in the chrome's hint slot only (7.4 §5 — see index.html):
    // renderGameActions() empties that slot once the puzzle is done, the
    // same P3 rule the panel copy used to keep here.
    // 19.0 S6: the after-solve 先清复习 nudge went: 下一题 itself goes to the reviews owed
    const next = document.getElementById("puzzle-next");
    if (next) next.classList.toggle("primary", store.session.puzzle.done && !lead);
    paintBookList(list);
  }

  /** The puzzle panel's controls — wired from app.js's boot as before (v8-0-plan F4). */
  function wirePuzzlePanel() {
    Modes.wire();
    // 9.0 S3: the six kinds, and the review queue as its own card
    document.getElementById("pz-groups").onclick = (ev) => {
      const b = ev.target.closest("button[data-group]");
      if (b) Modes.goGroup(b.dataset.group);
    };
    document.getElementById("pz-review").onclick = () => {
      if (store.session.run) { Modes.endRun(); store.session.run = null; }
      const go = () => {
        // 19.0 S6: 我的错题 is here now — with nothing owed, your own drills
        const cat = puzzlesInCat("review").length ? "review" : store.session.mines.length ? "mine" : null;
        if (!cat) { toast(t("pz.noMissed")); return; }
        store.session.puzzleState.cat = cat;
        savePuzzleState();
        startPuzzles();
      };
      // v8-1-plan T6: a queue of bank puzzles only is empty until their bands are here
      if (!reviewWaits(go)) go();
    };
    document.getElementById("op-side-seg").onclick = (ev) => {
      const b = ev.target.closest("button[data-side]");
      const cur = store.session.puzzleState.opSide === "b" ? "b" : "w";
      if (!b || b.dataset.side === cur) return;
      store.session.puzzleState.opSide = b.dataset.side;
      savePuzzleState();
      // land on this chair's first unsolved line, same as entering the mode
      startPuzzles();
    };
    document.getElementById("puzzle-retry").onclick = () => {
      if (store.session.puzzle) { startPuzzleAt(store.session.puzzle.cat, store.session.puzzle.idx); toast(t("pz.restarted")); }
    };
    document.getElementById("puzzle-next").onclick = () => { nextPuzzle(); };
    // the feedback card's way to the answer: the same as the chrome's 答案
    document.getElementById("puzzle-fb-hint").onclick = () => { showPuzzleAnswer(); };
    document.getElementById("puzzle-fb-again").onclick = () => { Refute.again(store.session.puzzle); };
    const playOnEl = document.getElementById("puzzle-playon");
    if (playOnEl) playOnEl.onclick = () => { playOnFromPuzzle(); };
    const drillSrcEl = document.getElementById("puzzle-source");
    if (drillSrcEl) drillSrcEl.onclick = () => { openDrillSource(); };
    const fold = document.getElementById("pz-list-fold");
    if (fold) fold.addEventListener("toggle", () => { if (fold.open) sync(); });
    document.getElementById("puzzle-list").onclick = (ev) => {
      const b = ev.target.closest("button[data-i]");
      if (b && store.session.puzzle) startPuzzleAt(store.session.puzzle.cat, Number(b.dataset.i));
    };
  }
  /** 为你出一题 (9.0 S3) — 19.0 S6: 下一题's rule, and 今天's 题 card's. */
  function smartNext() {
    // 9.0 S3: from a finished run's card, back to practice
    if (store.session.run) { Modes.endRun(); store.session.run = null; }
    // the review rung reads the queue: a due bank puzzle's band first (v8-1-plan T6)
    if (bookWaits(smartNext) || reviewWaits(smartNext)) return;
    // the rating rung only once a first answer has moved the rating — a fresh
    // profile is still sent exploring
    const rated = Array.isArray(store.session.puzzleState.rhist) && store.session.puzzleState.rhist.length > 0;
    const pick = Picker.pickNext(store.session.puzzleState, bookNow(), Srs, puzzleTier, motifKeyOf,
      puzzleRatingOf, rated ? ChessRating.pickRange(playerRating()) : null, Date.now(), reviewBank());
    if (pick.kind === "done") { toast(t("pz.smart.done")); return; }
    store.session.puzzleState.cat = pick.cat;
    // same contract for the side segment: if the picker chose an opening line
    // from the chair not currently shown, switch chairs so the pick is servable
    const picked = bookNow().find((p) => p.id === pick.id);
    if (picked && isOpeningCat(picked.cat) && isOpeningCat(pick.cat))
      store.session.puzzleState.opSide = picked.side === "b" ? "b" : "w";
    savePuzzleState();
    const list = puzzlesInCat(pick.cat);
    const idx = Math.max(0, list.findIndex((p) => p.id === pick.id)), prevId = store.session.puzzle && store.session.puzzle.p && store.session.puzzle.p.id;
    startPuzzleAt(pick.cat, idx);
    toast(pick.kind === "review" ? (pick.id === prevId ? t("pz.smart.again") : tf("pz.smart.review", [pick.due])) : // 25.0 L3: the same one, said so
          pick.kind === "rated" ? tf("pz.smart.rated", [pick.rating]) :
          pick.kind === "motif" ? tf("pz.smart.motif", [t("motif." + pick.motif)]) :
          pick.kind === "weak" ? tf("pz.smart.weak", [t("pz.cat." + pick.cat)]) :
          tf("pz.smart.explore", [t("pz.cat." + pick.cat)]));
  }

  // exactly what the one-file trainer returned (M1 评审): the book's and the
  // ratings' other names stay inside the trainer. Srs, Picker, Progress and
  // Mistakes are the same modules the book imports.
  const { onMinedArrived, ALL_PUZZLES, Library, loadMines, saveMines, Planner, loadPuzzleState, practiceLeft } = Book;
  const { ratingLabel, ratingTip } = Rating;
  const { startPlacement, goTheme } = Modes; // v10-0-plan T1 (the first-run question), A3 (⌘K)
  return {
    wirePuzzlePanel,
    onMinedArrived, ALL_PUZZLES, Library, Mistakes, loadMines, saveMines, Progress, Planner,
    saveProgress, bookNow, loadPuzzleState, savePuzzleState, Srs, Picker,
    owedNow, ratingLabel, ratingTip, practiceLeft, puzzlesInCat, bookWaits,
    startPuzzleAt, startPuzzles, stopPuzzles, puzzleModel, puzzleHumanSide, puzzleClick,
    showPuzzleAnswer, hintLevel, leaveTrainer, nextPuzzle, smartNext, syncPuzzleUI, Again, closeThemes: () => Modes.closeThemes(), startPlacement, goTheme,
  };
}
