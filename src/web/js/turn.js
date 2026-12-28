/**
 * Whose turn it is, and who is waiting for whom — the engine's turn in one place.
 *
 * 26.0 G (review-23.0, review-24.0 L6): the minimal slice of a turn state
 * machine. Through 25.4 the three facts that decide whether the opponent
 * moves were fields anyone could write — `store.session.engineThinking`
 * (17 readers, set and cleared in four places), the coach's `coachPending` /
 * `coachHold` (game-controller.js) — and the trigger that reads them,
 * `maybeEngineTurn()`, sat in app.js with its ~25 callers. Now this module
 * owns the three and the trigger; the store's fields are read-only getters
 * onto it, so a state changes only through here:
 *
 *   idle      nothing owed: the human's move, or not a game against the engine
 *   holding   the coach holds the reply — a warned move waits for a take-back
 *             (21.0 T2); maybeEngineTurn() does nothing while it stands
 *   thinking  the engine's search for its reply is under way
 *   over      the game is over
 *
 * `pending` is not a state: it is the coach's note of the move just made
 * ({before, after, san, len}), looked at once the reply is in.
 *
 * No behaviour moved with it: the boot, the retry and the reply are app.js's
 * code as it was (v8-0-plan F4's rule), handed what they read in `d`.
 * @module turn
 */
import { inTrainer } from "./app-state.js";
import { ChessEngine } from "./engine.js";
import { ChessRepertoire } from "./repertoire.js";
import { createPersonaBook } from "./persona-book.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createTurn(d) {
  const {
    store, game, Chess, t, toast, sync, showEngineFault, ownSide, appGameOver, naturalGameOver, stopLiveAnalysis,
    learnEngineReply, curTask, OppUI, gameFens, gameMove, sanHistory, applyIncrement, animateReply, moveSound,
    playEnding, saveGame, recordGameIfOver, coachAfterEngineReply, runPremove,
  } = d;
  // 30.0: the book by position, when the opening book's chunk is in (RepUI.bookAt)
  const bookAt = d.bookAt || (() => null);
  const posKey = d.posKey || null;
  const s = { thinking: false, hold: null, pending: null };
  const PBook = createPersonaBook();
  const think = (on) => { s.thinking = on; };
  // the store keeps its names, read-only: every write goes through the doors below
  for (const [k, f] of [["engineThinking", "thinking"], ["coachHold", "hold"], ["coachPending", "pending"]]) {
    Object.defineProperty(store.session, k, { get: () => s[f], enumerable: true, configurable: true });
  }

  /** idle | holding | thinking | over (see the module's head). */
  function state() {
    if (appGameOver()) return "over";
    if (s.thinking) return "thinking";
    return busy() ? "holding" : "idle";
  }
  /** 21.0 T2: is the reply being held for a take-back? A hold left behind by another position is dropped. */
  function holds() {
    if (s.hold && s.hold.fen === game.fen()) return true;
    s.hold = null;
    return false;
  }
  /** 22.0 F4: is the reply owed but not started — the coach looking, or waiting for a take-back? A click then is a premove. */
  const busy = () => !!s.hold && s.hold.fen === game.fen();
  /** The coach holds the reply (`h` = {fen, san}) — or, with null, lets go of whatever it held. */
  const hold = (h) => { s.hold = h || null; };
  /** The coach's note of the move just made, or null. */
  const note = (p) => { s.pending = p || null; };
  /** …taken once: the note, and none left. */
  const takeNote = () => { const p = s.pending; s.pending = null; return p; };

  /**
   * Drop any in-flight engine search; call before every game mutation.
   * 40.1: 训练 has a board of its own. Going there (`keepPass`), and anything
   * done there, leaves the game alone, so its automatic review runs on —
   * behind every search the trainer asks for (it is a `bg` pass). Through
   * 40.0 it was stopped, and the game's mistakes were never collected.
   */
  function invalidateEngine(keepPass) {
    store.game.engineToken++;
    think(false);
    store.session.hintMove = store.session.hintPiece = null; // 21.0 T3: a first press's ring goes with any mutation (Codex on #133)
    store.session.premove = null;
    // 27.0 §5.1: the automatic review steps aside for whatever mutates the game
    // or needs the engine — its searches cut now, not after the next position
    const auto = store.session.autoPass && keepPass !== true && !inTrainer(store);
    if (auto) store.session.analyzeAbort = true;
    if (ChessEngine) ChessEngine.cancel(auto);
  }

  /**
   * 7.4: every boot the app asks for goes through here, so a failed one is
   * said exactly once (the notice) and then stays failed: `engineDown` stops
   * the game from booting again on every move. Only an explicit 重试 — the
   * notice's, or the one the hint button offers — clears it. Before this the
   * app booted three workers in a row per failure and said nothing.
   * Resolves true / false; never rejects.
   */
  function bootEngine() {
    if (!ChessEngine) return Promise.resolve(false);
    if (store.session.engineBoot) return store.session.engineBoot;
    const mine = store.session.engineBoot = ChessEngine.init().then(() => {
      store.session.engineDown = false;
      const el = document.getElementById("engine-fault");
      if (el) el.hidden = true;
      return true;
    }, () => false); // the failure is reported once, by engineBootFailed()
    mine.then(() => { if (store.session.engineBoot === mine) store.session.engineBoot = null; });
    return mine;
  }
  /**
   * Whoever booted the engine — bootEngine(), or a hint / analysis / library
   * pass that called ChessEngine directly and so booted it lazily — a failed
   * boot lands here, once (engine.js makes it sticky until retry()).
   */
  function engineBootFailed(err) {
    store.session.engineDown = true;
    showEngineFault(err);
    sync();
  }
  function retryEngine() {
    if (ChessEngine && ChessEngine.retry) ChessEngine.retry();
    store.session.engineDown = false;
    const el = document.getElementById("engine-fault");
    if (el) el.hidden = true;
    if (store.session.mode === "ai" && !appGameOver() && game.turn() !== store.session.humanColor) maybeEngineTurn();
    else if (learnReplyOwed()) {
      // a lesson drill whose sparring reply was the call that failed: the
      // student's move is on the board and only White may move, so a retry
      // that only boots would leave the drill stuck (Codex review on #77)
      const token = store.session.learn.token;
      bootEngine().then((up) => {
        if (up && learnReplyOwed() && store.session.learn.token === token) learnEngineReply();
        else sync();
      });
    } else bootEngine().then(() => sync());
  }
  /** A lesson drill is waiting on the engine's move and nothing is fetching it. */
  function learnReplyOwed() {
    const l = store.session.learn;
    return store.session.mode === "learn" && !!l && !l.done && !l.engineBusy && !l.demoing &&
      curTask().type === "drill" && l.g.turn() !== "w" && !l.g.game_over();
  }
  /** Down, and still down: a worker that did come up since (a later boot
      elsewhere) outranks the flag. */
  function engineOut() {
    return !!store.session.engineDown && !(ChessEngine && ChessEngine.isReady());
  }
  /** What a button that needs the engine says while it is down. */
  function engineDownToast() {
    toast(t("msg.engine.bootFailed"), "fault", { label: t("act.retry"), onClick: retryEngine });
  }

  /** If it's the engine's turn in AI mode, think and play its reply. */
  async function maybeEngineTurn() {
    // v10-0-plan A1: on the analysis board nobody is playing the engine — nor
    // in a file opened mid-game (25.1, review-25.0 §3: ownSide, app-state.js)
    if (!ownSide(store) || !ChessEngine) return;
    if (sanHistory().length) store.session.sideWait = null;
    if (appGameOver() || game.turn() === store.session.humanColor) return;
    if (store.session.sideWait) return; // 38.0: chosen on the untouched board, 开始 not pressed yet (idle-card.js)
    if (holds()) return; // 21.0 T2: the coach is holding the reply for a take-back
    // a failed boot is not retried by moving: the pill says so instead
    if (engineOut()) { sync(); return; }
    const token = ++store.game.engineToken;
    think(true);
    // one worker: a running infinite search must let go before the game move
    await stopLiveAnalysis();
    if (token !== store.game.engineToken) return;
    store.commit("session", "sync");
    let mv = null;
    if (store.session.sparBook && store.session.sparBook === store.session.humanColor && !store.game.imported) {
      const side = store.session.sparBook;
      const book = (store.session.repertoire || {})[side];
      // 30.0: by position — a transposition stays in the book, and a reply
      // the player keeps missing comes up more often (repertoire.js sparWeight)
      const by = posKey && bookAt(side);
      const key = by ? posKey(game.fen()) : null;
      const repSan = ChessRepertoire.pickSparReply(book, sanHistory(), null,
        by ? { key, movesAt: by.movesAt, weightOf: by.weightOf(key) } : null);
      if (repSan) {
        const legal = new Chess(game.fen()).move(repSan, { sloppy: true });
        if (legal) {
          await new Promise((r) => setTimeout(r, 240));
          if (token !== store.game.engineToken) return;
          mv = { from: legal.from, to: legal.to, promotion: legal.promotion || "" };
        }
      }
      // 30.0: out of the book the engine plays on, and the sparring stays
      // armed — take back into the book and the book answers again. Each
      // crossing is said once, not every move.
      if (!mv && !store.session.sparOut) { store.session.sparOut = true; toast(t("rep.sparOut")); }
      else if (mv && store.session.sparOut) { store.session.sparOut = false; toast(t("rep.sparBack")); }
    }
    // 31.0 §5.3: a persona plays its own openings, plies 2–8 from the start
    // (the persona's style is store.session.personaId, as engine.js reads it)
    if (!mv && !store.game.imported) {
      const fens = gameFens();
      const san = fens.length && fens[0] === START_FEN ? PBook.pick(store.session.personaId || "off", sanHistory()) : null;
      const legal = san ? new Chess(game.fen()).move(san) : null;
      if (legal) {
        await new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 500)));
        if (token !== store.game.engineToken) return;
        mv = { from: legal.from, to: legal.to, promotion: legal.promotion || "" };
      }
    }
    if (!mv) {
      const up = ChessEngine.isReady() || await bootEngine();
      if (token !== store.game.engineToken) return;
      if (!up) {
        think(false);
        store.commit("session", "sync");
        return;
      }
      // clocked AI games: the engine budgets its think time from its clock
      const engineSide = store.session.humanColor === "w" ? "b" : "w";
      const budget = OppUI.plan(engineSide); // v8-0-plan B4: scales with the clock, capped at the rung's own
      // Twice, because an engine that fails once has usually just lost its
      // worker, and the second ask is free. Measured on the shipped 2.1.5: one
      // failure left the game stopped on the engine's turn forever — the human
      // could not move, nothing retried, and the three exits the panel offered
      // were take back your move, start a new game, and resign. The toast named
      // the problem and stopped there.
      for (let attempt = 0; attempt < 2 && !mv; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 250));
        // the personality only ever colours a real game against the engine; the
        // lesson drills need the engine defending honestly or the drill is a lie
        try { mv = await ChessEngine.bestMove(game.fen(), store.session.difficulty, budget, { id: store.session.personaId, Chess, style: OppUI.style(), fens: gameFens() }); }
        catch (_) { mv = null; }
        if (token !== store.game.engineToken) return; // game changed while thinking
      }
    }
    think(false);
    if (!mv) {
      store.commit("session", "sync");
      // maybeEngineTurn() is its own guard: if the player has since taken the
      // move back, started a new game or the game has ended, it returns without
      // doing anything, so this stays safe however long the toast sits there.
      toast(t("msg.engine.noMove"), "fault",
        { label: t("act.retry"), onClick: () => maybeEngineTurn() });
      return;
    }
    if (OppUI.resigns(mv)) return; // v8-0-plan B4: lost for three moves running
    const played = gameMove({ from: mv.from, to: mv.to, promotion: mv.promotion || "q" });
    if (played) {
      store.game.viewIndex = sanHistory().length;
      store.game.selection = null;
      store.session.hintMove = null;
      applyIncrement(played.color);
      animateReply(played);
      moveSound(played, game);
      if (game.in_checkmate()) playEnding(game.turn() === "w" ? "b" : "w");
      else if (naturalGameOver()) playEnding(null);
      saveGame();
      recordGameIfOver();
      if (!appGameOver()) OppUI.maybeOffer();
      coachAfterEngineReply();
      runPremove();
    }
    sync();
  }

  return {
    state, holds, busy, hold, note, takeNote, get thinking() { return s.thinking; }, get pending() { return s.pending; },
    invalidateEngine, bootEngine, engineBootFailed, retryEngine, engineOut, engineDownToast, maybeEngineTurn,
  };
}
