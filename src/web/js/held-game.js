/**
 * 你的棋，和你在读的棋（42.0）。
 *
 * 名局 is read on the main board, with every replay and variation tool of a
 * finished game — so a classic is loaded where the game lives. Through 41.0
 * nothing kept the game it replaced: a look at 名局 in the middle of a game
 * left the classic's moves on 下棋, and the next save wrote the classic over
 * the game. Now the board's game is put aside as a classic opens and put back
 * as it is left, and while it is aside nothing writes the save.
 *
 * `store.session.held` is that game, or null: what a save would hold
 * (`s`, saveGame's payload), and the few things a save does not.
 * @module held-game
 */

/** What of the session belongs to the game on the board rather than to the player. */
const OWN = ["analysis", "goDismissed", "goAnnounced", "filed", "autoDone"];

/**
 * @param {object} d {store, payload, load, reset, save, clocks, open, resume}:
 *   what a save would hold; read one back onto the board; an empty board;
 *   write the save; fresh clocks; is there an unfinished game on the board;
 *   take up a review again
 */
export function createHeldGame(d) {
  const { store } = d;

  /** The game on the board, whole. */
  function take() {
    const own = {};
    for (const k of OWN) own[k] = store.session[k];
    // an old game out of the record is shown with the opponent it had (library-ui.js loadHistoryRecord)
    const shown = store.session.ownOpp ? { difficulty: store.session.difficulty, personaId: store.session.personaId } : null;
    return { s: d.payload(), view: store.game.viewIndex, rec: store.game.recordedId, tc: store.game.timeControl, open: d.open(), own, shown };
  }
  /** …and back onto it. The caller repaints. */
  function put(h) {
    const G = store.game;
    G._batch++;
    try {
      d.reset();
      Object.assign(G, { resigned: null, drawAgreed: false, drawClaimed: null, flagFall: null, clock: null, clockStarted: false, imported: false, selection: null, viewIndex: 0, timeControl: h.tc });
      d.load(h.s);
    } finally { G._batch--; }
    G.recordedId = h.rec;
    G.viewIndex = Math.max(0, Math.min(h.view, G.line.length - 1));
    Object.assign(store.session, h.own);
    if (h.shown) { store.session.ownOpp = { difficulty: store.session.difficulty, personaId: store.session.personaId }; Object.assign(store.session, h.shown); }
    if (G.timeControl !== "off" && !G.clock) d.clocks();
    store.commit("game", "action");
  }

  return {
    take, put,
    /** A classic is about to be read: `open()` loads it. A second one leaves the first game where it is. */
    during(open) {
      const kept = store.session.held;
      if (!kept) d.save();
      const h = kept || take();
      const ok = open();
      // (loading a game forgets the one put aside — see drop)
      if (ok) store.session.held = h; else put(h);
      return ok;
    },
    /** The classic is left. */
    back() {
      const h = store.session.held;
      if (!h) return;
      store.session.held = null;
      put(h);
      d.resume();
    },
    /** The classic is left for a question that may be answered no: what puts it back, over the player's game again. */
    pause() {
      if (!store.session.held) return null;
      const classic = take();
      return () => { const h = take(); put(classic); store.session.held = h; };
    },
    /** Another game took the board, and the save, for good. */
    drop() { store.session.held = null; },
    /** Whether replacing the board's game would lose one still being played: the player's, not the classic over it. */
    atStake: (here = d.open()) => (store.session.held ? store.session.held.open : here),
  };
}
