/**
 * 复盘分析：一局棋的全盘分析、结果的保存与取回、精准度，和分析后自动收错题。
 *
 * v8-0-plan F4 (M3): the orchestration around review-pass.js, moved out of
 * app.js — the analysis the board is standing on (analysisFor, memoised per
 * commit), 分析 / 精析 (analyzeGame: the pass, the marks, the grades, the
 * record, the hand-off to the library and to the mistakes book), the
 * analyses kept across a reload (analysis-store.js glue), the per-ply losses
 * and accuracy, and the three analysis buttons. Moved, not rewritten: the
 * bodies are the ones app.js had. The mistakes book and the statistics stay
 * app.js's; what this needs of them arrives in the bag.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createAnalysis()`, createLibraryUI's shape; nothing here reaches back into
 * app.js. Two of its callees are made after it (the review panel and the
 * library), so those two arrive as thin forwarders. The pure modules are
 * imported, not passed, because they are the same objects app.js imports
 * (patching ChessEngine through the test seam patches this file's copy too).
 * @module review/analysis
 */
import { Chess } from "../chess.js";
import { ChessAnalysisStore } from "../analysis-store.js";
import { ChessEco } from "../eco-lookup.js";
import { ChessEngine } from "../engine.js";
import { ChessHost } from "../host.js";
import { ChessMistakes } from "../mistakes.js";
import { ChessProgress } from "../progress.js";
import { clkOf, factsOf } from "../progress-metrics.js";
import { ChessReview } from "../review.js";
import { ChessReviewGrade as Grade } from "../review-grade.js";
import { ChessReviewPass } from "../review-pass.js";
import { ChessPgnParser } from "../pgn-parser.js";
import { ChessTree } from "../game-tree.js";
import { ChessSrs } from "../srs.js";
import { ChessExplain, MISTAKE_KINDS } from "../explain.js";
import { motifOf } from "../motif.js";
import { tdot } from "../tdot.js";
import { phaseLetter, MX_RULE } from "../game-misses.js";
import { playedAt } from "../learner.js";
import { humanEngine } from "../human-lazy.js";
import { shown } from "../scale.js";
import { ownSide, youSide } from "../app-state.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createAnalysis(d) {
  const {
    store, game, Persist, t, tf, toast, sync, sanHistory, baseGame, bootEngine, saveSettings,
    setAnalyzeUI, stopLiveAnalysis, LibraryUI, boardDrillSource, saveMines, savePuzzleState, saveProgress,
    naturalGameOver, ruleTerminated, loadStats, saveStats, renderStats, earlyNote,
  } = d;
  const Host = ChessHost;
  const Mistakes = ChessMistakes;
  const Progress = ChessProgress;
  const Review = ChessReview;

  /** 30.0: the [%clk] reading after ply `i` of the line on the board, seconds, or null. */
  function clockAt(i) {
    const id = store.game.line[i + 1], n = id != null ? ChessTree.nodeAt(store.game.tree, id) : null;
    return n ? clkOf(n.comment) : null;
  }

  // --- review analysis: full-strength eval per position → curve + move tags ---

  /** White-perspective centipawns; mates mapped to ±(10000 − plies·10). */
  function evalScalar(e) {
    if (!e) return null;
    const sign = e.turn === "w" ? 1 : -1;
    if (e.mate != null) {
      const mag = 10000 - Math.min(Math.abs(e.mate), 50) * 10;
      return e.mate > 0 ? sign * mag : -sign * mag;
    }
    if (e.cp != null) return sign * e.cp;
    return null;
  }

  /**
   * The analysis, if it still belongs to the game on the board.
   *
   * Memoised for one sync-and-paint cycle, because the check is not cheap and
   * this sits in the render path. `analysis.sig` is a PGN, and on an 80-move
   * game `game.pgn()` costs ~3.3ms — a fifth of a 60fps frame. 1.22 put the
   * best-move arrow in the board model, which is rebuilt on EVERY draw()
   * including every animation frame, so a 12-frame replay slide was spending
   * ~40ms serialising the same PGN twelve times.
   *
   * The memo is exact rather than merely fast: it is dropped whenever the game
   * commits, so a frame can never be looking at an analysis of a different
   * position. Up to 1.25 it was dropped at the top of sync() instead, which
   * was correct only for as long as "sync() runs after every state change"
   * stayed true — an invariant held by hand at 65 call sites.
   */
  function analysisFor() {
    // Keyed on the analysis object too, so replacing it invalidates the memo
    // without every one of the seven assignment sites having to remember. The
    // game commit covers the other direction: the game changing underneath an
    // unchanged analysis.
    if (store.session._analysisTick && store.session._analysisTick.a === store.session.analysis) return store.session._analysisTick.v;
    store.session._analysisTick = { a: store.session.analysis, v: store.session.analysis && store.session.analysis.sig === game.pgn() ? store.session.analysis : null };
    return store.session._analysisTick.v;
  }

  /**
   * What 分析 spends per position, in ms. 精析 spends 400.
   *
   * 6.1 set this to 120 and measured the two-pass agreement there; 7.0 swapped
   * Stockfish 18 for 19 lite-single, which is a different engine and therefore
   * a different noise floor, so the number was re-measured — three independent
   * 28-game passes at 120 / 200 / 400 ms (docs/measured.json winPctNoise).
   *
   * Read the runs PAIRED, each against itself, because the run-to-run spread
   * is as wide as the effect:
   *
   *            ?  120→200    ??  120→200
   *   run A    60 → 73 %     86 → 88 %
   *   run B    64 → 73 %     82 → 84 %
   *   run C    58 → 64 %     80 → 82 %
   *
   * Three out of three improve on both marks, which is why 200 is worth
   * 1.67× the time: `?` is the mark a player reads on a single move and acts
   * on, and at 120 ms it agreed with itself about three times in five.
   * `?!` improves too (42 → 47 % pooled) and is still nowhere near the 60 %
   * line §5 set, which is why 7.0 stopped showing it by default rather than
   * trying to buy it with depth — 400 ms does not rescue it either.
   */
  const SCAN_BUDGET = 200;
  /** 38.0: what a finished pass waits for the net before it chooses without it. */
  const REACH_MS = 5000;

  /**
   * 27.0 §5.1 (review-26.0): the review runs itself. A game against the engine
   * that was just filed (recordOutcome) gets the 复盘 button's own quick scan
   * in the background, unless 设置 · 下完自动复盘 is off. Only on an engine that
   * boots — a stub or a failed boot gets no pass that could never end — and
   * only while that game is still the one on the board, unanalysed. It yields
   * to anything that needs the engine or the board: turn.js invalidateEngine
   * (a new game, a load, a move) stops it at once and it says
   * nothing; the button stays for a re-run or 精析. 40.1: 训练 is neither — it
   * has its own board, and the pass is behind its searches.
   */
  function autoReview() {
    if (store.ui.autoReview === false || store.session.engineDown) return;
    const id = store.game.recordedId;
    // bootEngine: up already after a game against it; a boot that fails or never ends starts nothing
    bootEngine().then((up) => up && setTimeout(() => {
      if (store.game.recordedId === id && ownSide(store, true) && !analysisFor() && sanHistory().length &&
        (naturalGameOver() || ruleTerminated())) analyzeGame(SCAN_BUDGET, 1); // 32.0: still over — 续下 keeps the record's id
    }, 1e3));
  }

  /**
   * 41.0: the reviews that did not get to run — the app was closed over one, or
   * the next game began on top of it. A game filed while 下完自动复盘 is on is
   * owed one (`due` on its record, off again with its accuracy: recordAccuracy),
   * and this pays, newest first, a few seconds after the start and after
   * each automatic review. The game need not be on the board: when it is, the
   * pass is the one autoReview would have run; when not, it is read off
   * its record and leaves the board, the panel and `analyzing` alone.
   */
  const OWED_DAYS = 14, AGAIN_MS = 20e3, owing = { on: false, timer: 0, tried: new Set() };
  /** Somebody is playing, or another pass has the engine: this one waits. */
  const taken = () => !!(store.session.analyzing || store.session.libRun || store.session.engineThinking || store.session.hintPending || store.session.liveOn ||
    (store.ui.view === "play" && store.session.mode === "ai" && sanHistory().length && !(naturalGameOver() || ruleTerminated())));
  const nextOwed = () => loadStats().games.filter((g) => g.due && g.pgn && Date.now() - g.t < OWED_DAYS * 864e5 && !owing.tried.has(g.id)).pop();
  function resumeReview(ms = 4e3) {
    clearTimeout(owing.timer);
    if (store.ui.autoReview === false || !nextOwed()) return;
    owing.timer = setTimeout(async () => {
      if (owing.on || store.ui.autoReview === false) return;
      if (store.session.engineDown || taken()) { resumeReview(AGAIN_MS); return; }
      const rec = nextOwed();
      if (!rec || !(await bootEngine())) return;
      if (taken()) { resumeReview(AGAIN_MS); return; }
      const g = new Chess();
      if (!g.load_pgn(rec.pgn, { sloppy: true }) || !g.history().length) { owing.tried.add(rec.id); resumeReview(); return; }
      const h = g.history(), here = h.join(" ") === sanHistory().join(" ") && !!ownSide(store, true) && (naturalGameOver() || ruleTerminated());
      while (g.undo()); // (the start: a set-up position stays one)
      if (here) store.game.recordedId = rec.id;
      owing.on = true;
      try { if (here && !analysisFor()) await analyzeGame(SCAN_BUDGET, 1); else await analyzeGame(SCAN_BUDGET, 1, { rec, h, base: g }); }
      finally { owing.on = false; }
      // paid, or stopped by something else: that one waits its turn again
      if (rec.due && !taken()) owing.tried.add(rec.id);
      resumeReview(rec.due ? AGAIN_MS : 1e3);
    }, ms);
  }

  /** The player's level as Lichess says it, or null before a rated game. */
  const rated = () => { const r = loadStats().rating; return r ? shown(r.r) : null; };
  /**
   * 38.0: how many people a little stronger play the better move at each of
   * `list` (human/reach.js). Null when the net is not there or not quick: the
   * choice is then 35.0's.
   */
  async function reachIn(pass, list) {
    const at = list.filter((m) => (m.tag === "?" || m.tag === "??") && !m.good).map((m) => m.ply);
    if (!at.length) return null;
    const late = new Promise((r) => { setTimeout(r, REACH_MS, null); });
    return Promise.race([late, humanEngine().then((H) => H.reach(Chess, pass, at, rated() || 1500))]).catch(() => null);
  }

  /**
   * 39.0: …and, at the same time, a second look at the mistakes among them the
   * pass has no sure reason for (review/show-line.js wantsFar), into `pass.far`. The
   * review waits for it no longer than for the net; what has not come by then
   * is asked for as its move is shown (review/retry.js shownLine).
   */
  async function bothIn(pass, list) {
    const R = list.length && d.reasons ? await d.reasons().catch(() => null) : null;
    pass.far = pass.far || {};
    const late = new Promise((r) => { setTimeout(r, REACH_MS, null); }), at = list.filter((m) => (m.tag === "?" || m.tag === "??") && !m.good).map((m) => m.ply);
    const far = R && R.secondLook(pass, at);
    const [reach] = await Promise.all([reachIn(pass, list), Promise.race([late, far])]);
    pass.far = Object.assign({}, pass.far); // one that comes later than this is not half in the record
    return reach;
  }

  /**
   * 39.0: the choice again, for a game whose player is only known now —
   * 「你是哪一方」 is asked of a pass that is over (review/lesson.js who).
   */
  async function chooseOne() {
    const a = analysisFor(), side = youSide(store), h = sanHistory();
    if (!a || !side || !Array.isArray(a.grades)) return;
    const g = baseGame(), fens = [g.fen()];
    for (const san of h) { g.move(san); fens.push(g.fen()); }
    const list = Grade.keyMoments({ sans: h, scalars: a.scalars, bests: a.bests, seconds: a.seconds || [] }, a.grades, fens[0].split(" ")[1], (i) => i)[side];
    if (!list.length) return;
    const pass = { fens, sans: h, bests: a.bests, scalars: a.scalars, pvs: a.pvs, far: Object.assign({}, a.far) };
    const reach = await bothIn(pass, list);
    a.far = Object.assign({}, a.far, pass.far);
    const one = Grade.oneThing(list, (i) => ChessExplain.hasReason(pass, i, Chess), reach && ((i) => (reach.get(i) || {}).up));
    if (one) a.one = one.ply;
  }

  /** @param {{rec: object, h: string[], base: object}} [off] a filed game that is not on the board (resumeReview) */
  async function analyzeGame(movetime, auto, off) {
    if (store.session.analyzing || !ChessEngine) return;
    if (!off) await stopLiveAnalysis();
    const perMove = movetime || SCAN_BUDGET;
    const h = off ? off.h : sanHistory();
    if (!h.length) { toast(t("msg.analysis.noGame"), "fix"); return; }
    const sig = off ? null : game.pgn(), gone = () => !off && game.pgn() !== sig;
    // 40.1: whose game this is, asked as the review starts. Through 40.0 it was
    // asked as it ended, and with 训练 on the board by then the answer was
    // nobody: 「复盘完成」, and no accuracy, no mistake and no lesson kept.
    const mine = off ? off.rec.color : youSide(store, true), own = off ? off.rec.color : ownSide(store, true);
    const g = off ? off.base : baseGame();
    const fens = [g.fen()];
    for (const san of h) { g.move(san); fens.push(g.fen()); }
    if (!off) {
      store.session.analyzing = true;
      store.session.analyzeAbort = false;
      store.session.autoPass = !!auto;
      store.session.analyzeProgress = "0/" + fens.length;
      store.session.analyzeMarks = null;
      setAnalyzeUI();
    }
    // v8-0-plan B2: the pass itself — every position at the budget, then the
    // moves that matter again, deeper — is review-pass.js, so the measurement
    // of its reproducibility runs this very code
    // 14.0 B: two positions at a time where there is a second engine to run
    // one on (engine.js passWidth) — 20 moves in about half the time, the same numbers
    let cloudEvals = null;
    if (!off && perMove <= SCAN_BUDGET && store.game.tree && store.game.line && store.game.line.length === fens.length) {
      const ce = store.game.line.map((id) => {
        const n = ChessTree.nodeAt(store.game.tree, id);
        return n && n.comment ? ChessPgnParser.parseEvalTag(n.comment) : null;
      });
      if (ce.some((v) => v != null)) cloudEvals = ce;
    }
    const p = await ChessReviewPass.runPass({ fens, sans: h, budget: perMove, lines: store.ui.multipv, evalScalar, cloudEvals,
      width: ChessEngine.passWidth ? ChessEngine.passWidth() : 1,
      // v8-1-plan F4: a pass is background work, below a hint or 持续分析
      analyze: (fen, b, o) => ChessEngine.analyze(fen, b, Object.assign({ bg: true, wide: true }, o)),
      halt: () => (off ? (taken() ? "gone" : null) : gone() ? "gone" : store.session.analyzeAbort ? "abort" : null),
      progress: (d, n, sofar) => { if (off) return; store.session.analyzeProgress = d + "/" + n; setAnalyzeUI(); markSoFar(fens, sofar); } });
    const { scalars, pvs, bests, linesAt, depths } = p;
    if (off && p.halted) return;
    if (!off) store.session.autoPass = false;
    if (p.halted === "gone") { store.session.analyzing = false; store.session.analyzeProgress = ""; setAnalyzeUI(); return; }
    if (p.halted) {
      store.session.analyzing = false; store.session.analyzeAbort = false; store.session.analyzeProgress = "";
      // 27.0 §5.1: a pass nobody asked for leaves nothing behind when it yields
      // — no partial curve standing in for the review, no message
      if (auto) { sync(); return; }
      // keep whatever was already measured — a partial curve still helps
      if (p.at > 1) {
        store.session.analysis = { sig, scalars, tags: h.map(() => null), pvs, bests };
        toast(tf("msg.analysis.kept", [p.at - 1]));
      } else toast(t("msg.analysis.stopped"));
      sync();
      return;
    }
    // centipawn loss from the mover's perspective — the mover of ply i is the
    // side to move in fens[i] (FEN-start games may begin with black)
    const tags = h.map((_, i) => {
      const a = scalars[i], b = scalars[i + 1];
      if (a == null || b == null) return null;
      const mover = fens[i].split(" ")[1] === "w" ? "w" : "b";
      // 6.0: marks by win-percentage drop, not centipawns. Measured on the
      // same four games (docs/measured.json winPctNoise): two 120 ms scans
      // agree on ?! 67 % of the time against 32 % for the centipawn cut-off,
      // because a centipawn is worth much less at +5 than at 0 and the
      // win-percentage curve already knows that. One source for the
      // thresholds: the move list, the curve markers and the arrow all read
      // the same call (v6-plan Q2.5).
      return Review.classifyByWinPct(Review.winPctDrop(a, b, mover));
    });
    // v8-0-plan B2: the finer grades, 谱着 read off the ECO table (loaded here
    // if nothing has asked for it yet — without it no move is called book)
    try { await ChessEco.ready(); } catch (_) { /* graded without book moves */ }
    p.book = Grade.bookPlies(fens, (f) => !!ChessEco.lookupPosition(new Chess(f)));
    const pass = { fens, sans: h, tags, bests, scalars, pvs, losses: plyLosses(fens, scalars) }, grades = Grade.gradeMoves(p, Chess);
    // 35.0: the one move this review is about, chosen here once (review-grade.js
    // oneThing) — the lesson, the board and the drill are all that move
    const km = Grade.keyMoments({ sans: h, scalars, bests, seconds: p.seconds || [] }, grades, fens[0].split(" ")[1], (i) => i), list = mine ? km[mine] : [];
    // 39.0: what a line comes to further on counts as a reason (explain.js facts.further), and that is the review's chunk
    const reach = await bothIn(pass, list);
    if (gone()) { store.session.analyzing = false; store.session.analyzeProgress = ""; setAnalyzeUI(); return; }
    const one = Grade.oneThing(list, (i) => ChessExplain.hasReason(pass, i, Chess), reach && ((i) => (reach.get(i) || {}).up)), had = one && reach && reach.get(one.ply);
    // `v: 2` marks a node-limited, deepened, graded pass: analysis-store.js
    // never lets an earlier record (timed, ungraded) stand in for one
    const an = { sig, scalars, tags, pvs, bests, linesAt, depths, budget: perMove, acc: accuracyFrom(fens, scalars, h),
      v: 2, seconds: p.seconds, deep: p.deep.flatMap((d, i) => (d ? [i] : [])), grades };
    if (!off) store.session.analysis = an;
    if (one) an.one = one.ply;
    if (pass.far && Object.keys(pass.far).length) an.far = pass.far;
    if (had && rated()) an.same = Math.round(had.same * 100); // 38.0: how many at the player's level play it too
    if (!off) { store.session.analyzing = false; store.session.analyzeProgress = ""; }
    fileAnalysis(fens[0], h, an, off ? off.rec.id : store.game.recordedId);
    // Whether one side of this game is this player. An imported game keeps
    // whatever mode was on (usually ai), so the mode alone said "you" about a
    // pasted game and drilled whichever side humanColor last named — the
    // opponent's mistakes, half the time (Codex on #113). Only a game from
    // this app's own record (recordedId) has a "you".
    const hasYou = !!own;
    // a library game on the board: the deeper look goes back to its entry
    // (7.6 §1c). The miner below only runs where the game has a "you";
    // anywhere else the library's own miner takes this one.
    LibraryUI.adoptBoardAnalysis({ fens, sans: h, scalars, bests, pvs, budget: perMove, one: an.one }, !hasYou);
    const rev = { budget: perMove, src: "auto", from: off ? { kind: "game", id: off.rec.id } : boardDrillSource() };
    const cands = hasYou ? withMotifs(Mistakes.candidatesFrom(pass, own, Chess, rev)) : [];
    // 27.0 §5.1 / 28.0 M0: the player's ? / ?? plies and their unified motif (refutation first, then missed tactic)
    if (hasYou) recordAccuracy(own, tags.flatMap((tag, i) => (Mistakes.MINED.has(tag) && fens[i].split(" ")[1] === own
      ? [[i, (cands.find((c) => c.ply === i) || {}).motif || plyMotif(pass, i)]] : [])), off && { an, rec: off.rec, fen: fens[0] });
    // 错题自炼: the pass just judged every move — bank the player's ?? plies
    // as drills before the judgement scrolls away. Only in games where one
    // side is this player (ai mode); a pvp or imported game has no "you".
    let mined = 0, again = 0, revised = 0, withdrawn = 0;
    if (hasYou) {
      // 5.1: a deeper pass first corrects what the book already says about
      // this game — a changed answer, a ?? that did not survive the depth —
      // and only then adds what is new (audit F2)
      const rv = Mistakes.reviseMines(store.session.mines, cands, pass, own, rev);
      // 37.0: a mistake the book already has, made again in this game, is owed again today
      // — by the date the game was played: an old one reviewed now says nothing about since
      const filed = off ? off.rec : loadStats().games.find((g) => g.id === store.game.recordedId);
      const re = Mistakes.relapse(rv.list, cands, store.session.puzzleState, { now: Date.now(), playedAt: filed ? playedAt(filed) : undefined, onMiss: ChessSrs.onMiss });
      again = re.ids.length;
      const solvedIds = Mistakes.learnedIds(store.session.puzzleState, ChessSrs.GRADUATE);
      const r = Mistakes.addMines(rv.list, Mistakes.capPerGame(cands, Mistakes.PER_GAME, rv.list, an.one), Date.now(), solvedIds); // 21.0 T5
      const dropped = rv.retired.concat(r.dropped);
      if (re.marked || r.added || dropped.length || rv.updated.length || rv.filled.length) {
        store.session.mines = r.list;
        saveMines();
        // retired drills take their queue entries with them — an orphan id in
        // missed would owe a review nothing can serve
        for (const id of dropped) {
          delete store.session.puzzleState.solved[id];
          delete store.session.puzzleState.missed[id];
        }
        // v10-0-plan T2: what the game got wrong is owed a review at once
        if (Mistakes.queueFresh(store.session.puzzleState.missed, r.ids, Date.now(), ChessSrs.onMiss) || again || dropped.length) savePuzzleState();
        mined = r.added;
        revised = rv.updated.length;
        withdrawn = rv.retired.length;
        if (r.added) { Progress.recordMined(store.session.progress, r.added, Date.now()); saveProgress(); }
      }
    }
    if (off && !analysisFor()) restoreAnalysis(); // (opened from the list while it ran)
    sync();
    // 25.0 (review-24.0 N5, 一本账): the count is the key moments card's own
    // list — the same call, the same side — not a second tally of ?/?? tags
    // (24.0 still said 「1 处失着」 over a card of 「2 / 2」: a ?! and a good move)
    const bad = mine ? km[mine].length : km.w.length + km.b.length;
    // Stop while deepening (p.deepCut): graded and filed all the same (review of PR #87)
    const say = tdot(bad ? tf("msg.analysis.doneMoments", [bad]) : t("msg.analysis.doneClean"), mined ? tf("msg.mined", [mined]) : "", again ? tf("msg.again", [again]) : "");
    const done = tdot(say,
      revised ? tf("msg.minesRevised", [revised]) : "", withdrawn ? tf("msg.minesWithdrawn", [withdrawn]) : "", p.deepCut && t("msg.analysis.deepStopped"),
      // 25.4: the first game's review and the fifth say where the loop has got to
      hasYou && earlyNote ? earlyNote() : "");
    if (off) { toast(tdot(t("msg.analysis.owed"), mined ? tf("msg.mined", [mined]) : "", again ? tf("msg.again", [again]) : "")); return; }
    // 42.0: the result page and the lesson say it where the game is on the board; the toast is for anywhere else
    const early = hasYou && earlyNote ? earlyNote(true) : "";
    const away = !!document.querySelector("#app.page-on");
    // 42.1: a game with no side of yours, in the column beside the board: its
    // card has the count, and the toast lay over the curve. Read out all the same.
    const pane = document.getElementById("sec-moves"), live = document.getElementById("board-live");
    const box = pane && pane.getBoundingClientRect(), b = document.getElementById("board").getBoundingClientRect();
    if (!away && done === say && bad && box && box.width && box.left >= b.right) {
      if (live) live.textContent = done;
      const was = document.getElementById("toast"); // 「已导入 2 回合」, still up after a short game's review, lay there too
      if (was.classList.contains("t-ok") && was.dataset.act !== "1") was.click(); // closes it (notices.js)
    }
    else if (!auto || !ownSide(store) || away) toast(done);
    else if (early) toast(early);
    if (auto && !owing.on) resumeReview(1e3); // 41.0: and one the game before never got
    // 27.0 §5.1: the result bar says it too, and its 复盘这局 opens what is there
    if (auto) { store.session.autoDone = { sig, say }; sync(); return; }
    // A deep pass is 400ms a ply — over half a minute on a long game, which is
    // long enough that people go and do something else. A toast behind another
    // window is a message that was never delivered. (25.1: `done` was read
    // here and bound nowhere — every background finish threw instead of
    // notifying; scope.mjs now checks free variables again.)
    if (!store.ui.appForeground) Host.notify({ title: t("ntf.analysisDone"), body: done });
  }

  /**
   * 14.0 B: the marks of the moves measured so far, while the pass runs — the
   * move list and the board show them as they come in rather than all at the
   * end. The deepening can still change a mark; the finished analysis
   * replaces these. Repainted only when a mark appears, not per search.
   */
  function markSoFar(fens, p) {
    if (!p || !p.scalars) return;
    const tags = p.scalars.slice(1).map((b, i) => {
      const a = p.scalars[i];
      return a == null || b == null ? null : Review.classifyByWinPct(Review.winPctDrop(a, b, fens[i].split(" ")[1] === "w" ? "w" : "b"));
    });
    const was = store.session.analyzeMarks;
    store.session.analyzeMarks = { tags };
    if (!was || was.tags.join() !== tags.join()) sync();
  }

  /**
   * v11-0-plan U2: where 复盘这局 lands once the pass is in — the player's
   * worst move (the costliest ? or ??, review-grade.js oneThing; in a game of the player's
   * own against the engine, only their moves), as the replay index that shows it with its mark.
   * Null for a clean game: then the review opens where the game ended.
   */
  function keyMoment() {
    const a = store.session.analysis;
    if (!a || !a.tags) return null;
    if (a.one != null) return a.one + 1; // 35.0: the pass chose it
    const first = baseGame().turn();
    // only a game with a "you" filters by side — 25.1: the key moments card's
    // test (app-state.js youSide), so 复盘这局 lands on the card it opens
    // with; 11.0 (Codex on #116) used the miner's, and a pasted game landed
    // on the opponent's ?? under a card that led with yours (14.0 B)
    const mine = youSide(store);
    const side = (k) => ((k % 2 === 0) === (first === "w") ? "w" : "b");
    // 32.0: the costliest, not the first — the one the card and the summary speak of
    const k = Grade.oneThing(a.tags.map((tag, ply) => ({ ply, tag, swing: ChessReview.winPctDrop(a.scalars[ply], a.scalars[ply + 1], side(ply)) }))
      .filter((m) => !mine || side(m.ply) === mine));
    return k ? k.ply + 1 : null;
  }

  // --- 7.6 §1c: analyses kept across a reload --------------------------------
  //
  // A finished pass is filed under the line it measured (analysis-store.js),
  // and every path that puts a game on the board asks for it back — the
  // launch, 对局历史, 打开 and the library. Nothing here searches: a hit is
  // the stored arrays with this game's `sig`, a miss is no analysis.
  function analysesList() {
    if (!store.session.analysesKept) store.session.analysesKept = ChessAnalysisStore.load(Persist.read("analyses").value);
    return store.session.analysesKept;
  }
  function fileAnalysis(fen, sans, an, id) {
    // 30.0: each ply's phase by material (game-misses.js), for the diagnosis
    if (an && typeof an.ph !== "string") {
      try {
        const g = new Chess(fen || undefined), ph = [];
        for (const s of sans) { ph.push(phaseLetter(g.fen())); if (!g.move(s)) break; }
        an = Object.assign({}, an, { ph: ph.join("") });
      } catch (_) { /* no phases: the move numbers answer */ }
    }
    LibraryUI.keepReview(fen, sans, an, id); // 41.0: with its game, for good — the list below is the newest, whole
    const next = ChessAnalysisStore.put(analysesList(), fen, sans, an, Date.now());
    if (next === store.session.analysesKept) return;
    store.session.analysesKept = next;
    Persist.setJson("analyses", ChessAnalysisStore.dump(next));
  }
  /** The stored analysis of the line on the board, ready to use, or null. */
  function recallAnalysis() {
    const fen = baseGame().fen(), h = sanHistory(), an = ChessAnalysisStore.find(analysesList(), fen, h) || LibraryUI.reviewOf(fen, h);
    return an ? Object.assign({}, an, { sig: game.pgn() }) : null;
  }
  /** Put the stored analysis of the game just loaded back; true when there was one. */
  function restoreAnalysis() {
    store.session.analysis = sanHistory().length ? recallAnalysis() : null;
    return !!store.session.analysis;
  }

  /**
   * Centipawn loss for every ply of a pass, from the mover's chair.
   *
   * One routine for all three callers — the board's analysis pass, the
   * library's, and the reload that repairs records 7.0 wrote. It was three
   * copies until 7.1, and two of them had the same bug: they subtracted the
   * raw scalars instead of going through `Review.lossOf`, which pulls both
   * ends into ±EVAL_WINDOW first. 6.1 fixed that on the eval curve for a
   * reason worth repeating here: one ply where a fast search announced mate
   * and the next where it only reported a large plus differ by ~9000, and
   * charging that difference to the mover records the worst blunder the
   * scale can express against somebody who did nothing wrong.
   *
   * `null` — not 0 — where a ply was not measured. Zero is a *measurement*
   * saying "this move gave away nothing", and averaging it in flatters the
   * player; every consumer here already skips non-finite entries.
   * @param {string[]} fens position before each ply, plus the final one
   * @param {(number|null)[]} scalars evaluation after each, index 0 = start
   * @returns {(number|null)[]} one entry per ply
   */
  function plyLosses(fens, scalars) {
    const out = [];
    for (let i = 0; i + 1 < fens.length; i++) {
      const a = scalars[i], b = scalars[i + 1];
      out.push(a == null || b == null ? null
        : Review.lossOf(a, b, fens[i].split(" ")[1] === "w" ? "w" : "b"));
    }
    return out;
  }

  /**
   * Name what each drill is about, from the move that refutes it.
   *
   * The motif of the move the player *played* is rarely anything — a blunder
   * usually has no pattern; the move that punishes it does, which is the
   * argument `analyseLibraryGame` already makes about the diagnosis. Here it
   * pays for something else: `addMines` keeps the newest few drills of every
   * motif when the cap bites, and it can only do that if a drill says which
   * motif it is (v7-1-plan §1.2). Unnameable is fine — those share one
   * bucket, which is the honest reading of "not a pattern".
   */
  /** 28.0 M0: the single motif rule at ply `i` of a pass (refutation first, then missed tactic). */
  function plyMotif(pass, i) {
    if (!pass || !pass.fens || !pass.sans || i == null || i < 0 || i >= pass.sans.length) return null;
    const pvs = pass.pvs;
    const line = pvs ? ChessExplain.lineAfter(pvs, pass.sans, i) : (pass.bests && pass.bests[i + 1] ? [pass.bests[i + 1]] : null);
    return ChessExplain.mistakeMotifOf({
      fen: pass.fens[i], played: pass.sans[i], best: pass.bests && pass.bests[i],
      bestLine: pvs ? pvs[i] : null, line, far: pass.far && pass.far[i],
      evalBefore: pass.scalars && pass.scalars[i], evalAfter: pass.scalars && pass.scalars[i + 1],
    }, Chess);
  }
  function withMotifs(cands) {
    for (const c of cands) {
      if (!c) continue;
      const ref = c.ref || null;
      if ("ref" in c) delete c.ref;
      if (c.motif) continue;
      let m = ChessExplain.mistakeMotifOf({
        fen: c.fen, played: c.played, best: c.solution && c.solution[0], bestLine: c.pv || null, line: ref,
      }, Chess);
      if ((!m || MISTAKE_KINDS.includes(m)) && c.solution && c.solution[0]) {
        try { m = motifOf(c.fen, c.solution[0], Chess) || m; } catch (_) { /* the class stands */ }
      }
      if (m) c.motif = m;
    }
    return cands;
  }

  /**
   * Per-side average centipawn loss and an accuracy score derived from it.
   *
   * The arithmetic is review.js's — the clamp, the mean and the exponential
   * lived here as well until 1.25, identical in every respect except how each
   * copy decided whose move a ply was. review.js's own header says three
   * copies are how they start to drift; two was not better. 缺陷 6.
   *
   * What stays here is only the part that is genuinely this caller's: the side
   * rule. The analyser already holds the FEN of every position, so it reads
   * the side to move off that instead of deriving it from the first mover and
   * the parity of the ply. Both rules must give the same answer, and
   * scripts/test-chess.mjs now checks that on a real game.
   */
  function accuracyFrom(fens, scalars, sans = sanHistory()) {
    const loss = Review.lossesBySide(scalars, (i) => (fens[i].split(" ")[1] === "w" ? "w" : "b"));
    const w = Review.accuracyOf(loss.w);
    const b = Review.accuracyOf(loss.b);
    // 6.0: the accuracy figure is the win-percentage one — the same measure
    // the online platforms report, so the number is finally comparable
    // (缺陷 22); the average loss stays in centipawns, which is what it is
    const wp = Review.summarizeWinPct(scalars, sans, fens[0].split(" ")[1] === "b" ? "b" : "w");
    return { w: wp ? wp.acc.w : w.acc, b: wp ? wp.acc.b : b.acc, wAcpl: w.acpl, bAcpl: b.acpl };
  }

  /**
   * Attach the human's accuracy to the stats record of the game just analysed.
   *
   * Matched by the record's stored `sig`, never by "the most recent record":
   * analysing an imported or replayed game would otherwise stamp its accuracy
   * onto an unrelated game the user really did play.
   *
   * 27.0 §5.1: and `mx` — `[ply, motif]` for each of the player's own moves the
   * pass tagged ? or ?? (ply: 0-based half-move; motif: motif.js's key for the
   * drill's answer, as withMotifs names it, or null). Overwritten on every
   * analysis; a record from before 27.0 has none. See library-local.js for the
   * record's shape.
   * @param {Array<[number, string|null]>} [mx]
   */
  function recordAccuracy(own, mx, off) {
    const an = off ? off.an : store.session.analysis;
    if (!an || !an.acc) return;
    if (!off && !(naturalGameOver() || ruleTerminated())) return;
    const mine = own === "w" ? an.acc.w : an.acc.b;
    const acpl = own === "w" ? an.acc.wAcpl : an.acc.bAcpl;
    const s = loadStats();
    // 41.0: too short to have an accuracy is reviewed all the same: nothing is owed
    if (off && mine == null) { delete off.rec.due; saveStats(s); }
    if (mine == null) return;
    // By id. Until 1.25 the key was the PGN, so two games played the same way
    // were the same record, and this had to walk to the LAST unannotated match
    // and hope — a heuristic covering for a missing identity. With an id there
    // is nothing to guess: either this game was filed, or it was not.
    const rec = off ? off.rec : store.game.recordedId
      ? s.games.find((g) => g.id === store.game.recordedId) : null;
    if (!rec) return;
    // 34.0: 从这里续下 goes on under the same record, whose moves stay the first
    // ending's: the accuracy of other moves is not that game's
    const sans = String(rec.pgn || "").replace(/^\[[^\n]*\]\s*$/gm, "").replace(/\{[^}]*\}/g, " ").split(/\s+/)
      .filter((x) => x && !/^(\d+\.+|1-0|0-1|1\/2-1\/2|\*)$/.test(x));
    if (!off && sans.length && sans.join(" ") !== sanHistory().join(" ")) return;
    delete rec.due;
    rec.acc = mine;
    rec.acpl = acpl;
    // v8-0-plan B5: the game's best and worst moment from the player's chair,
    // for 化优为胜 / 逆境求生 on 我的 — two numbers, not the curve
    // 37.0: and, on a clock, how many moves were made short of time, and the ?? among them
    const f = factsOf({ side: own, outcome: rec.result, scalars: an.scalars, tags: an.tags, fen: off ? off.fen : baseGame().fen(), clk: (off ? [] : sanHistory()).map((_, i) => { const s = clockAt(i); return s == null ? null : Math.round(s); }) });
    if (f && f.hi != null) { rec.hi = f.hi; rec.lo = f.lo; }
    if (f && f.clocked) rec.ck = [f.press.n, f.press.b, f.calm.n, f.calm.b];
    if (Array.isArray(mx)) { rec.mx = mx; rec.mv = MX_RULE; }
    saveStats(s);
    renderStats();
  }

  /** 分析 (and its stop), 精析 and 持续分析. */
  function wire() {
    document.getElementById("an-run").onclick = () => {
      if (store.session.analyzing) {
        store.session.analyzeAbort = true;
        // 25.4: the pass's own searches too, at once (engine.js cancel)
        if (ChessEngine) ChessEngine.cancel(true);
        return;
      }
      analyzeGame(SCAN_BUDGET);
    };
    document.getElementById("an-deep").onclick = () => {
      const menu = document.getElementById("an-more");
      if (menu) menu.open = false;
      analyzeGame(400);
    };
    // 9.0 S2: 持续分析 is a setting (设置 · 高级), kept with the others
    document.getElementById("opt-live").onclick = () => {
      store.session.liveOn = !store.session.liveOn;
      if (store.session.liveOn && ChessEngine && !ChessEngine.isReady()) bootEngine();
      saveSettings();
      store.commit("session", "sync");
    };
  }

  return {
    evalScalar, analysisFor, SCAN_BUDGET, analyzeGame, chooseOne, refile: () => { const a = analysisFor(); if (a) fileAnalysis(baseGame().fen(), sanHistory(), a); }, autoReview, resumeReview, keyMoment, recallAnalysis, restoreAnalysis, plyLosses, withMotifs,
    recordAccuracy, clockAt, wire,
  };
}
