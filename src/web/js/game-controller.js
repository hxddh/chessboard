/**
 * 对局流程：悔棋、新局、从这里续下、认输、提和与失着提醒。
 *
 * v8-1-plan F3: app.js's game-flow region, moved whole — taking a move back,
 * the new-game dialog (the settings page's own rows, hosted while it is
 * open) and the start it leads to, 从这里续下, resigning and the record an
 * app-level ending files, the blunder coach's quiet second look, draw offers
 * and FIDE claims, and the result token a file writes and the [Result] tag a
 * file brings. Moved, not rewritten: the bodies are the ones app.js had.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createGameController()`, createLibraryUI's shape; nothing here reaches
 * back into app.js. The pure modules are imported, not passed, because they
 * are the same objects app.js imports (patching ChessEngine through the test
 * seam patches this file's copy too).
 * @module game-controller
 */
import { ChessSound as ChessAudio } from "./audio-lazy.js";
import { Chess } from "./chess.js";
import { ChessDialog } from "./dialog.js";
import { ChessEco } from "./eco-lookup.js";
import { ChessEngine } from "./engine.js";
import { ChessExplain } from "./explain.js";
import { ChessReview } from "./review.js";
import { youSide } from "./app-state.js";
import { matchAfter, matchKey, nextSide } from "./play-from.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
/** 30.0: the coach's eval cache — how many positions, and how long a first game waits for the ECO table. */
const COACH_CACHE_MAX = 200;
const ECO_WAIT_MS = 1500;

/**
 * 30.0: a least-recently-used cache. Through 29.0 the coach's Map was
 * cleared whole on the 201st entry, so the position just judged and the one
 * about to be judged (the next move's "before") were thrown away together.
 * @param {number} max
 */
export function makeCoachCache(max) {
  const m = new Map();
  return {
    get(k) {
      if (!m.has(k)) return undefined;
      const v = m.get(k);
      m.delete(k);
      m.set(k, v);
      return v;
    },
    set(k, v) {
      m.delete(k);
      m.set(k, v);
      while (m.size > max) m.delete(m.keys().next().value);
    },
    get size() { return m.size; },
  };
}

export function createGameController(d) {
  const {
    t, tf, sideName, game, store, gameUndo, gameReset, gameLoadPgn, switchLine, sanHistory, isLive, baseGame,
    clearPreview, toast, confirmNative, saveSettings, saveGame, OppUI, invalidateEngine, retryEngine,
    engineOut, engineDownToast, maybeEngineTurn, tcTag, resetClocks, learnUndo, evalScalar, newRecordId,
    saveStats, loadStats, renderStats, checkNewAchievements, timeoutIsDraw, ruleTerminated,
    claimableDrawReason, naturalGameOver, appGameOver, el, playEnding, sync, syncSettingsUI, syncAutoFlip,
    goLive, stopEditor, refusePgnEdit, Shell, switchMode, Turn, autoReview, said,
  } = d;
  const Audio2 = ChessAudio;
  const Dlg = ChessDialog;

  /**
   * v8-0-plan §5: 悔棋 is for a game being played here. A game that is over
   * (mate, stalemate, a flag, a resignation, a draw) has nothing to take back
   * into — 重下 / 再来一盘 are the ways on — and a game opened from the
   * library or a file is somebody's record, not a move of yours. The key and
   * the menu stop at the same rule the button is drawn by.
   */
  function canTakeBack() {
    return sanHistory().length > 0 && isLive() && !appGameOver() && !store.game.imported;
  }

  function undo() {
    if (store.session.mode === "learn" && store.session.learn) { learnUndo(); return; }
    if (!sanHistory().length || appGameOver() || store.game.imported) return;
    if (!isLive()) { goLive(); return; }
    if (refusePgnEdit()) return;
    invalidateEngine();
    Turn.hold(null); // 21.0 T2: a held reply is not owed any more
    // 32.0: a game with a take-back in it is not rated — said the first time
    if (OppUI.helped()) toast(t("go.helped"));
    gameUndo();
    // in AI mode take back the engine reply too, so it's the human's turn again
    if (store.session.mode === "ai") {
      while (sanHistory().length && game.turn() !== store.session.humanColor) gameUndo();
    }
    store.game.selection = null;
    store.game.viewIndex = sanHistory().length;
    syncAutoFlip();
    store.commit("game", "action");
    saveGame();
    maybeEngineTurn();
  }

  /**
   * 新局 / N / 再来一盘 / 换个对手 (v7-8-plan §4).
   *
   * In the two playing modes this is one dialog: the opponent, the side and
   * the clock, then 开始. It used to be a bare 「清空当前对局？」 that restarted
   * with whatever the settings page held, so changing opponent meant three
   * places — the settings tab, the fold, back to 新局. The question the
   * confirm asked is now one line at the top of the dialog, and only when
   * there is something to lose: moves on the board and the game not over
   * (7.7's 再来一盘 already skipped it for a finished game; that is now the
   * rule for every entry). One step, not two.
   *
   * The teaching modes have no opponent to choose and keep the confirm.
   */
  async function requestNewGame(opts) {
    stopEditor(t("msg.editor.exited"));
    const mode = store.session.mode;
    if (mode === "ai" || mode === "pvp") { openNewGame(opts); return; }
    if (d.atStake(sanHistory().length && !appGameOver()) &&
        !(await confirmNative(t("dlg.newGame"), t("chrome.new"), { ok: t("chrome.new"), cancel: t("act.cancel") }))) {
      return;
    }
    startNewGame();
  }

  /**
   * v11-0-plan U2: 今天 · 下一盘 starts the game — the last opponent, side and
   * clock, as 开始 on an untouched dialog would — instead of opening the
   * dialog to ask again. Two clicks from launch to a move (今天 is the first
   * page; this is the second), not three. A game still being played keeps the
   * dialog and its 「会结束当前这盘」 line: that one has something to lose.
   */
  function playNext() {
    const live = ["ai", "pvp"].includes(store.session.mode);
    if (d.atStake(sanHistory().length && !appGameOver() && !store.game.imported)) {
      if (!live) switchMode(store.ui.playMode === "pvp" ? "pvp" : "ai"); // 42.0: asked for from 训练, it threw the game behind it away unasked
      Shell.toBoard(); openNewGame(); return;
    }
    stopEditor(t("msg.editor.exited"));
    // the draft an untouched dialog would hold, started as 开始 starts it
    const pvp = store.session.mode === "pvp", own = store.session.ownOpp || store.session;
    store.ui.newGame = {
      mode: pvp ? "pvp" : "ai", difficulty: own.difficulty, personaId: own.personaId,
      color: store.session.colorRandom ? "random" : pvp ? (store.game.flipped ? "b" : "w") : store.session.humanColor,
      timeControl: store.game.timeControl,
    };
    startFromDialog();
  }

  function openNewGame(opts) {
    const modal = el("newgame-modal");
    if (!modal) { startNewGame(); return; }
    const pvp = store.session.mode === "pvp", own = store.session.ownOpp || store.session; // own: app.js loadHistoryRecord
    const side = pvp ? (store.game.flipped ? "b" : "w") : store.session.humanColor;
    // the last choices, so Enter alone is 「再来一盘同样的」
    store.ui.newGame = {
      mode: pvp ? "pvp" : "ai", difficulty: own.difficulty, personaId: own.personaId,
      color: store.session.colorRandom ? "random" : side, timeControl: store.game.timeControl,
    };
    // 37.0: a position to start from (play-from.js), and the match it is part
    // of — 再来一盘 stays at that position and offers the other side
    const m = opts && opts.again && !pvp ? store.session.match : null, ng = store.ui.newGame;
    ng.from = (opts && opts.from) || (m ? store.game.from : null) || null;
    if (opts && opts.from) { ng.mode = "ai"; ng.color = opts.from.side || opts.from.fen.split(" ")[1]; } else if (m && ng.color !== "random") { ng.color = nextSide(m); ng.offered = ng.color; }
    ng.match = m;
    const warn = el("ng-warn");
    if (warn) warn.hidden = !(sanHistory().length && !appGameOver() && !store.game.imported);
    if (opts && (opts.switchOpponent || opts.again)) OppUI.applyAdvice();
    syncSettingsUI();
    // 换个对手 lands on the opponent (its persona card); everything else on 开始
    const card = OppUI.onOpen();
    const first = (opts && opts.switchOpponent && !pvp && card) || el("ng-start");
    Dlg.open(modal, first || undefined);
  }

  function closeNewGame() {
    const modal = el("newgame-modal");
    store.ui.newGame = null;
    Dlg.close(modal);
    // the seg rows read the store again
    syncSettingsUI();
  }

  /** 开始: the draft becomes the settings, then the game starts. */
  function startFromDialog() {
    const d = store.ui.newGame;
    if (!d) return;
    const pvp = d.mode === "pvp";
    store.session.analysisBoard = false; // a new game is a game (v10-0-plan A1)
    const side = d.color === "random" ? (Math.random() < 0.5 ? "w" : "b") : d.color;
    store.session.colorRandom = d.color === "random";
    if (!pvp) {
      store.session.ownOpp = null;
      store.session.difficulty = d.difficulty;
      store.session.personaId = d.personaId;
      if (d.auto != null) store.session.oppAuto = d.auto; // 27.0: 跟着我的水平, or the persona picked (opponents-ui.js)
      if (d.coach) store.session.coachSay = d.coach;
      store.session.humanColor = side;
    }
    store.game.flipped = side === "b";
    store.game.timeControl = d.timeControl;
    closeNewGame();
    switchMode(d.mode);
    Shell.toBoard();
    // the other side was offered and the player took their own again: leave it be
    if (d.match && d.offered && d.color !== "random") d.match.keep = d.color !== d.offered ? !d.match.keep : !!d.match.keep;
    saveSettings();
    startNewGame(d.from);
  }

  /** …from the position on the board: the review, a library game, the explorer (`line`: with the moves that led to it, while that is still the opening). */
  function playFromView(line) {
    const g = d.viewGame(), n = store.game.viewIndex, h = line && !d.startFen() && n <= 24 ? new Chess() : null;
    if (h) for (const s of sanHistory().slice(0, n)) h.move(s);
    playFrom({ fen: g.fen(), side: youSide(store) || g.turn(), ...(h ? { pgn: h.pgn() } : null) });
  }
  /** 37.0: 选对手接着下 — the new-game dialog, starting from `from` (play-from.js). */
  function playFrom(from) { stopEditor(); openNewGame({ from }); }

  function startNewGame(from) {
    // 7.5: a new game is also the natural moment to try a dead engine again —
    // once, through retryEngine(), so a second failure is the same notice
    // again and not a toast per press
    const wasDown = engineOut();
    invalidateEngine();
    if (ChessEngine) ChessEngine.newGame();
    store.session.sideWait = null;
    gameReset();
    if (from && gameLoadPgn(from.pgn || '[SetUp "1"]\n[FEN "' + from.fen + '"]\n\n*', { sloppy: true })) {
      store.game.from = from;
      // a position someone else reached is practice, however it was got to
      if (!from.open && store.session.mode === "ai") OppUI.opponent().unrated = "setup";
    }
    store.game.selection = null;
    store.game.viewIndex = sanHistory().length;
    store.game.imported = false;
    clearEndingFlags();
    // Both of these key off the PGN, and a PGN does not identify a game — play
    // the same seven moves twice in one session and the second game carried
    // the first one's signature. It was then read as "already recorded" and
    // never reached the stats, and the first game's analysis would have been
    // filed against it. A new game is a new game.
    store.session.analysis = null;
    store.session.sparBook = null;
    store.session.sparOut = false;
    store.session.retry = null;
    store.game.recordedId = null;
    resetClocks();
    syncAutoFlip();
    sync();
    saveGame();
    Audio2.playStart();
    if (wasDown) retryEngine();
    else maybeEngineTurn();
  }

  /** Stop the automatic review, if one is running; false when a pass the player started holds the game. */
  async function autoYields() {
    if (store.session.autoPass) invalidateEngine();
    for (let i = 0; i < 100 && store.session.autoPass; i++) await new Promise((r) => setTimeout(r, 30));
    return !refusePgnEdit();
  }
  /** Truncate the game to the replay cursor and continue playing from there. */
  async function retryFromHere() {
    // 32.0: the review that runs itself gives way — it held the very game the
    // player asked to go on with (「复盘进行中…先停止复盘」, for a pass nobody started)
    if (isLive() || !(await autoYields())) return;
    const keep = store.game.viewIndex;
    const drop = sanHistory().length - keep;
    if (!(await confirmNative(tf("dlg.retryHere", [keep, drop]), t("act.retryHere"),
        { ok: t("act.retryHere"), cancel: t("act.cancel") }))) {
      return;
    }
    if (!(await autoYields())) return; // it may have started under the question
    // the line is cut at the cursor, not the tree: what was played from here
    // stays as a variation, and the next move played becomes the mainline at
    // this node (treeFollow) — 重下 keeps the game it replaces (Q2.3)
    if (store.ui.preview) clearPreview();
    if (!switchLine(store.game.line.slice(0, keep + 1))) return;
    store.game.selection = null;
    store.game.viewIndex = keep;
    // 34.0: a take-back of any length is a take-back (undo has said so since 32.0)
    if (drop && OppUI.helped()) toast(t("go.helped"));
    // continuing a finished game (flag / resignation) gets fresh clocks
    if (ruleTerminated()) resetClocks();
    clearEndingFlags();
    // the continuation is the same game under the same record (recordedId),
    // filed once, at its first ending: its own ending is not filed, and the
    // card must not show the first one's rating line and advice (#89 review)
    store.session.filed = null;
    syncAutoFlip();
    store.commit("game", "action");
    saveGame();
    toast(tf("mm.backToMove", [keep]));
    maybeEngineTurn();
  }

  // --- resignation (terminal, like mate; AI games count as a loss) ---
  async function doResign() {
    if (store.session.mode === "learn" || !isLive() || !sanHistory().length || naturalGameOver() || ruleTerminated()) return;
    let side;
    if (store.session.mode === "ai") {
      side = store.session.humanColor;
      if (!(await confirmNative(tf("dlg.resign", [sideName(side)]),
        t("act.resign"), { ok: t("act.resign"), cancel: t("act.cancel"), destructive: true }))) return;
    } else {
      // pvp: either player may resign at any time (FIDE) — pick the side
      const pick = await confirmNative(t("dlg.whoResigns"), t("act.resign"),
        { ok: t("dlg.whiteResigns"), alt: t("dlg.blackResigns"), cancel: t("act.cancel"), destructive: true });
      if (!pick) return;
      side = pick === "alt" ? "b" : "w";
    }
    invalidateEngine();
    store.game.resigned = side;
    forgetFileResult();
    // resigning is losing, whatever the previous six years of this file said
    playEnding(side === "w" ? "b" : "w");
    if (store.session.mode === "ai") recordResign();
    saveGame();
    store.commit("game", "action");
  }

  /** Record an AI-game outcome decided by an app-level rule (not by mate). */
  function recordOutcome(result, ending) {
    if (store.game.recordedId) return; // this game is already filed
    if (store.session.analysisBoard) return; // v10-0-plan A1: not a game
    const s = loadStats();
    // the id ties the record to the exact game it came from, so a later
    // analysis can only annotate the game it actually measured
    const id = newRecordId();
    store.game.recordedId = id;
    // #89 review: diff and style are the game's own opponent; an `unrated` one is recorded, not rated
    // the record's shape; analysis adds acc / acpl / hi / lo and 27.0's mx (review/analysis.js recordAccuracy)
    const rec = Object.assign({ id, t: Date.now(), color: store.session.humanColor, result, moves: sanHistory().length, pgn: game.pgn(), ending, tc: tcTag() }, OppUI.opponent());
    store.session.match = matchAfter(store.session.match, matchKey(store.game.from, store.game.opp), rec.color, result, id); // 37.0
    // v8-0-plan B4: every rated game moves the rating (a late one is saved by OppUI); the card repaints after this task
    if (!rec.unrated) OppUI.file(s, rec, (f, late) => { store.session.filed = f; if (late) store.commit("game", "action"); else queueMicrotask(() => store.commit("game", "action")); });
    if (store.ui.autoReview !== false) rec.due = 1; // 41.0: a review is owed, until it has run (review/analysis.js resumeReview)
    s.games.push(rec);
    saveStats(s);
    renderStats();
    checkNewAchievements();
    autoReview(); // 27.0 §5.1
  }

  function recordResign() { recordOutcome("loss", "resigned"); }

  // --- blunder coach (AI mode): after the engine replies, quietly evaluate
  // the human's last move; a ??-level swing earns a "consider undoing" nudge.
// {before, after, san, len}

  function coachRemember(mv) {
    Turn.note(null);
    if (store.session.mode !== "ai" || !store.session.coachOn || !ChessEngine) return;
    const h = sanHistory();
    const g = baseGame();
    for (let i = 0; i < h.length - 1; i++) g.move(h[i]);
    Turn.note({ before: g.fen(), after: game.fen(), san: mv.san, len: h.length });
  }

  const coachCache = makeCoachCache(COACH_CACHE_MAX);
  function coachEval(fen) {
    const hit = coachCache.get(fen);
    if (hit) return Promise.resolve(hit);
    return ChessEngine.analyze(fen, 120).then((r) => {
      if (r && evalScalar(r) != null) coachCache.set(fen, r);
      return r;
    });
  }

  /**
   * 30.0: is `fen` an ECO book position — waiting a moment for the table when
   * it has not arrived. Through 29.0 an unloaded chunk-eco read as "not book",
   * so a first game's 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 could be judged by a 120 ms
   * search and the guard fired on a theory move.
   */
  async function isBookPosition(fen) {
    if (!ChessEco || !ChessEco.loaded) return false;
    if (!ChessEco.loaded() && ChessEco.ready) {
      await Promise.race([ChessEco.ready().catch(() => {}), new Promise((r) => setTimeout(r, ECO_WAIT_MS))]);
    }
    if (!ChessEco.loaded()) return false;
    try { return !!ChessEco.lookupPosition(new Chess(fen)); } catch (_) { return false; }
  }

  /**
   * 28.0 M1 / 29.0 M2: judge a played move on the review's win-rate scale
   * (Review.WIN_BLUNDER, 20%), skipping known ECO book positions (<= ply 16)
   * and reusing cached pre-move evals to halve live latency.
   */
  async function coachJudge(p) {
    if (p.len <= 16 && await isBookPosition(p.after)) return { blunder: false, drop: 0, book: true };
    let a = null, b = null;
    try {
      a = await coachEval(p.before);
      b = await coachEval(p.after);
    } catch (_) { return null; }
    const sa = evalScalar(a), sb = evalScalar(b);
    if (sa == null || sb == null) return null;
    const mover = p.before.split(" ")[1];
    const drop = ChessReview.winPctDrop(sa, sb, mover);
    if (drop < ChessReview.WIN_BLUNDER) return { blunder: false, drop };
    const line = b && b.pv && b.pv.length ? b.pv : (b && b.best ? [b.best] : []);
    const ex = ChessExplain.explainMistake({ fen: p.before, played: p.san, best: null, line, evalBefore: sa, evalAfter: sb }, Chess);
    const why = ex ? ChessExplain.explainText(ex, t) : "";
    const shapes = ex ? ChessExplain.causeShapes(ex, p.before, Chess) : { arrows: [], circles: [] };
    return { blunder: true, drop, why, shapes };
  }

  async function coachAfterEngineReply() {
    const p = Turn.takeNote();
    if (!p || !store.session.coachOn || store.session.mode !== "ai" || appGameOver()) return;
    const v = await coachJudge(p);
    if (!v || !v.blunder) return;
    // the move must still be part of the live game (no undo / new game since)
    const h = sanHistory();
    if (h.length < p.len || h[p.len - 1] !== p.san) return;
    // "fix", not the default "ok": it is a warning that asks for Z, and 2.2 s
    // of success-green was gone before it could be read (7.5)
    if (v.why && said) said(v.why);
    if (v.why) toast(tf("mm.blunderWhy", [p.san, v.why]), "fix");
    else toast(tf("mm.blunder", [p.san]), "fix");
  }

  /** 21.0 T2: how long the opponent waits after a warned move before it answers. */
  const COACH_HOLD_MS = 4000;

  /**
   * 21.0 T2 / 28.0 M1: the warning comes before the reply. Through 19.x the
   * coach looked at your move only after the engine had answered it, so 「可按 Z
   * 悔棋」 took back the reply too, and the warning arrived when the opponent's
   * move had already drawn your eye. Now, in an untimed game, every move is
   * judged on the review's win-rate scale; if it drops Review.WIN_BLUNDER (20%)
   * or more the opponent waits COACH_HOLD_MS with the refutation reason and
   * red threat shapes up — Z (or the toast's 悔棋) takes back just your move —
   * and then plays as usual. A timed game keeps the old order: holding the
   * reply would run the engine's clock.
   * @param {object} mv the move just made (chess.js verbose)
   */
  async function replyAfterCoach(mv) {
    coachRemember(mv);
    const p = Turn.pending;
    // a timed game keeps the note for after the reply (coachAfterEngineReply)
    if (!p || store.game.clock || appGameOver()) { maybeEngineTurn(); return; }
    Turn.takeNote();
    const hold = { fen: game.fen(), san: p.san, shapes: null };
    Turn.hold(hold); // maybeEngineTurn() waits while this stands (turn.js: holding)
    const v = await coachJudge(p);
    if (store.session.coachHold !== hold) return; // taken back, or a new game, meanwhile
    if (!v || !v.blunder || game.fen() !== hold.fen) { Turn.hold(null); maybeEngineTurn(); return; }
    // 28.0 M1: paint the opponent's refutation arrow & threatened squares during the hold
    if (v.shapes && (v.shapes.arrows.length || v.shapes.circles.length)) {
      hold.shapes = v.shapes;
      sync();
    }
    // 22.0 F1: the warning lives exactly as long as the wait. Through 21.0 the
    // toast kept its own clock (16.8 s) and nobody closed it, so 「对手先等一下」
    // and a dead 悔棋 button sat over moves the opponent had long since made —
    // and over the end of the game. One owned timer now ends both together,
    // whichever way the wait ends: time, a take-back, a new game, the result.
    const msg = v.why ? tf("mm.blunderHoldWhy", [p.san, v.why]) : tf("mm.blunderHold", [p.san]);
    if (said) said(msg);
    const close = toast(msg, "fix", { label: t("chrome.undo"), onClick: () => { if (store.session.coachHold === hold) undo(); } });
    const since = Date.now();
    const tick = setInterval(() => {
      const stands = store.session.coachHold === hold && game.fen() === hold.fen && store.session.mode === "ai" && !appGameOver();
      if (stands && Date.now() - since < COACH_HOLD_MS) return;
      clearInterval(tick);
      close();
      if (store.session.coachHold === hold) { Turn.hold(null); sync(); }
      if (stands) maybeEngineTurn();
    }, 100);
  }


  // --- draw offer: pvp = both agree on the spot; ai = engine judges the eval ---
  async function doOfferDraw() {
    if (store.session.mode === "learn" || store.session.mode === "puzzle" || !isLive() || !sanHistory().length ||
        appGameOver() || store.session.drawOfferPending) return;
    if (store.session.mode === "pvp") {
      if (!(await confirmNative(t("dlg.drawBoth"), t("act.offerDraw"),
        { ok: t("dlg.drawAgree"), cancel: t("dlg.drawPlayOn") }))) return;
      acceptDraw();
      return;
    }
    // ai mode: offer on your own turn; the engine accepts unless it is winning
    if (store.session.engineThinking || game.turn() !== store.session.humanColor) { toast(t("msg.draw.offerOnYourTurn"), "fix"); return; }
    if (sanHistory().length < 20) { toast(t("msg.draw.offerTooEarly"), "fix"); return; }
    if (!ChessEngine) { toast(t("msg.engine.unavailable"), "fault"); return; }
    if (engineOut()) { engineDownToast(); return; }
    store.session.drawOfferPending = true;
    toast(t("msg.draw.offerSent"));
    let e = null;
    const sig = game.fen();
    try { e = await ChessEngine.analyze(sig, 300); } catch (_) {}
    store.session.drawOfferPending = false;
    if (game.fen() !== sig || appGameOver()) return;
    // e.cp is from the side to move (the human here); engine eval = -cp
    const engineCp = e && e.cp != null ? -e.cp : e && e.mate != null ? (e.mate > 0 ? -10000 : 10000) : null;
    if (engineCp != null && engineCp < 60) {
      // 19.0 T5: well ahead (+5), a draw gives the win away — ask first
      if (e && (e.mate > 0 || (e.cp != null && e.cp >= 500))) {
        if (!(await confirmNative(t("dlg.drawAhead"), t("act.offerDraw"), { ok: t("dlg.drawAgree"), cancel: t("dlg.drawPlayOn") }))) return;
        if (game.fen() !== sig || appGameOver()) return;
      }
      acceptDraw();
    } else {
      store.commit("session", "sync");
      toast(t("msg.draw.offerDeclined"));
    }
  }

  function acceptDraw() {
    invalidateEngine();
    store.game.drawAgreed = true;
    forgetFileResult();
    Audio2.playDraw();
    if (store.session.mode === "ai") recordAgreedDraw();
    saveGame();
    store.commit("game", "action");
  }

  function recordAgreedDraw() { recordOutcome("draw", "drawAgreed"); }

  /** FIDE arts. 9.2/9.3: claim the draw at threefold repetition / 50 moves. */
  function doClaimDraw() {
    if (store.session.mode === "learn" || store.session.mode === "puzzle" || !isLive() || appGameOver()) return;
    const reason = claimableDrawReason();
    if (!reason) { toast(t("msg.draw.claimUnavailable"), "fix"); return; }
    invalidateEngine();
    store.game.drawClaimed = reason;
    Audio2.playDraw();
    if (store.session.mode === "ai") recordOutcome("draw", "claimed");
    saveGame();
    store.commit("game", "action");
  }

  // --- the result: the token a file writes, and the tag a file brings ---
  // (the reading and writing around it live in io.js, v8-1-plan F3)
  function gameResultToken() {
    if (game.in_checkmate()) return game.turn() === "w" ? "0-1" : "1-0";
    if (store.game.resigned) return store.game.resigned === "w" ? "0-1" : "1-0";
    if (store.game.drawAgreed || store.game.drawClaimed) return "1/2-1/2";
    if (store.game.flagFall) {
      if (timeoutIsDraw()) return "1/2-1/2";
      return store.game.flagFall === "w" ? "0-1" : "1-0";
    }
    if (naturalGameOver()) return "1/2-1/2"; // stalemate + the auto draw rules
    return "*";
  }

  /**
   * Is the ending on the board the one adoptHeaderResult() read off the
   * file's [Result] tag, rather than something played out here? An imported
   * game's tag names a result and no reason. A resignation or an agreed draw
   * played here clears the tag (forgetFileResult), so it is never mistaken
   * for one read off the file.
   */
  function resultFromFile() {
    if (!store.game.imported || !(store.game.resigned || store.game.drawAgreed)) return false;
    const r = (game.header() || {}).Result;
    return (r === "1-0" || r === "0-1" || r === "1/2-1/2") && r === gameResultToken();
  }

  /** None of the three app-level endings: resigned, agreed, claimed. */
  function clearEndingFlags() { store.game.resigned = null; store.game.drawAgreed = false; store.game.drawClaimed = null; }

  /** An ending played out here replaces whatever the file's tag said. */
  function forgetFileResult() {
    const r = (game.header() || {}).Result;
    if (r && r !== "*") game.header("Result", "*");
  }

  /** Read the [Result] tag of the loaded game into the terminal flags. */
  function adoptHeaderResult() {
    const r = (game.header() || {}).Result;
    if (!r || r === "*" || naturalGameOver()) return;
    if (r === "1-0" || r === "0-1") store.game.resigned = r === "1-0" ? "b" : "w";
    else if (r === "1/2-1/2") store.game.drawAgreed = true;
  }

  /**
   * 28.0 M3: carry a review retry position (unrated via `[SetUp]`) or a
   * repertoire opening line straight into an AI game on the board.
   */
  async function playOnFrom(opts) {
    if (!opts || (!opts.fen && !opts.pgn && !opts.spar)) return;
    if (d.atStake() &&
        !(await confirmNative(t("dlg.newGame"), t("act.playOn"), { ok: t("act.playOn"), cancel: t("act.cancel") }))) {
      return;
    }
    invalidateEngine();
    if (ChessEngine) ChessEngine.newGame();
    store.session.retry = null;
    if (store.session.mode !== "ai") switchMode("ai");
    invalidateEngine();
    store.session.analysisBoard = false;
    Shell.toBoard();
    const black = opts.side === "b";
    store.session.humanColor = black ? "b" : "w";
    clearEndingFlags();
    store.session.analysis = null;
    store.session.sparBook = opts.spar || null;
    store.session.sparOut = false;
    store.game.recordedId = null;
    store.game.imported = false;
    OppUI.reset();
    gameReset();
    if (opts.pgn || opts.fen) {
      const pgn = opts.pgn || ('[SetUp "1"]\n[FEN "' + opts.fen + '"]\n\n*');
      if (!gameLoadPgn(pgn, { sloppy: true })) return;
    }
    store.game.selection = null;
    store.session.hintMove = null;
    store.game.viewIndex = sanHistory().length;
    resetClocks();
    syncAutoFlip();
    saveSettings();
    saveGame();
    sync();
    if (opts.note) toast(opts.note);
    maybeEngineTurn();
  }

  return {
    canTakeBack, undo, requestNewGame, playNext, openNewGame, closeNewGame, startFromDialog, retryFromHere, playFrom, playFromView, playOnFrom, doResign,
    recordOutcome, coachRemember, coachAfterEngineReply, replyAfterCoach, doOfferDraw, acceptDraw, doClaimDraw,
    gameResultToken, resultFromFile, clearEndingFlags, forgetFileResult, adoptHeaderResult,
  };
}
