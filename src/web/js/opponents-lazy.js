/**
 * The bundle's side of the opponents (v8-0-plan B4): a stand-in with the
 * same methods as opponents-ui.js, which loads js/chunk-opponents.js at
 * startup and forwards to it once it is there.
 *
 * Why a chunk: F5's first-paint budget. The ladder, the persona cards, the
 * rating maths and the styles are ~22 KB the first frame does not use, and
 * the bundle had 10 KB left. Until the chunk lands (a local script, so
 * milliseconds) every method answers the way 7.9 did — the strip says
 * Stockfish, a move is not paced, nothing resigns — and a game filed before
 * it lands is rated when it does. When it lands, `onReady` repaints.
 * @module opponents-lazy
 */
import { loadChunk } from "./chunk.js";
import { tdot } from "./tdot.js";

const CHUNK = { file: "chunk-opponents.js", global: "CHESS_OPPONENTS" };


/** @param {object} d opponents-ui.js's bag, plus loadStats and onReady */
/** How sure a placement's six puzzles are about a game rating: provisional, but not a stranger's 350. */
const SEED_RD = 150; // 25.0 (review-24.0 P7, owner): 200 still took a first resignation ~160 below the placement

export function createOpponentsLazy(d) {
  let mod = null, ui = null;
  const late = []; // filings waiting for the chunk: {id, rec, done}
  // 24.0 (review-23.0 W3): a player's first game starts from where the
  // placement put them, not from 1500 — one loss took a 1375 placement to 1165
  const seed = () => { const p = d.placed && d.placed(); return p && Number.isFinite(p.r) ? { r: p.r, rd: SEED_RD, vol: 0.06 } : null; };
  // 27.0 (review-26.0 §5.4): …and 跟着我的水平 takes its step (opponents-ui.js filed)
  const filing = (stats, rec) => ui.filed(Object.assign({ id: rec.id, level: rec.diff }, mod.Opponents.fileRating(stats, rec, rec.t, seed())), stats, rec);
  /**
   * The chunk is here: rate the waiting games in the order they were played,
   * each on the saved record (it has the later games after it by now), on one
   * fresh copy of the stats, saved once — each caller's copy is stale (Codex #89).
   */
  function flushLate() {
    if (!late.length) return;
    const stats = d.loadStats();
    const done = late.splice(0).map((q) => {
      const rec = (stats.games || []).find((g) => g.id === q.id);
      return [q.done, rec ? filing(stats, rec) : null];
    });
    d.saveStats(stats);
    for (const [fn, f] of done) if (f) fn(f, true);
  }
  /**
   * The game's opponent, {diff, style[, unrated]} (#89 review): bound at the
   * engine's first search (or the filing), saved with the game, forgotten
   * with it (reset). Settings changed since → "changed"; a set-up position →
   * "setup": both recorded, not rated. In the bundle: a game can end first.
   */
  function opponent() {
    const g = d.store.game, s = d.store.session;
    const now = { diff: s.difficulty, style: s.personaId || "off" };
    if (!g.opp) g.opp = d.setUp() ? Object.assign(now, { unrated: "setup" }) : now;
    else if (!g.opp.unrated && (g.opp.diff !== now.diff || g.opp.style !== now.style)) g.opp.unrated = "changed";
    return g.opp;
  }
  const call = (name, dflt) => (...a) => (ui ? ui[name](...a) : dflt);
  const facade = {
    strip: (level, style) => (ui ? ui.strip(level, style) : { icon: "bot", portrait: "fish", name: "Stockfish", level: d.diffName(level) }),
    plan: (side) => { if (d.store.session.mode === "ai") opponent(); return ui ? ui.plan(side) : null; }, // an engine search binds it
    resigns: call("resigns", false), onOpen: call("onOpen", null),
    mount: call("mount"), paint: call("paint"), maybeOffer: call("maybeOffer"),
    reset: () => { d.store.game.opp = null; if (ui) ui.reset(); },
    opponent,
    /** v10-0-plan T1: the rung nearest a rating (null until the chunk is here) */
    levelNear: (r) => {
      if (!mod) return null;
      const O = mod.Opponents, gap = (lv) => Math.abs(O.ratingOf(lv) - r);
      return O.LEVELS.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    },
    /** a saved game's opponent, vetted (null: bound again at the next search) */
    savedOpponent: (o) => (o && typeof o.diff === "string" && typeof o.style === "string" ? o : null),
    syncOffer: call("syncOffer"), wireOffer: call("wireOffer"), paintHello: call("paintHello"),
    paintCard: call("paintCard"), applyAdvice: call("applyAdvice"),
    /** 19.0 S5: the style the rung's own persona plays — null until the chunk is in */
    styleOf: (level) => { const p = mod && mod.Opponents.PERSONAS.find((x) => x.level === level); return p ? p.style : null; },
    /** persona.js, for engine.js's styled pick — null until the chunk is in */
    style: () => (mod ? mod.ChessPersona : null),
    /**
     * Rate a filed game: `done(filing, late)`, now or when the chunk lands.
     * A late filing is saved here (d.saveStats), not by the caller.
     */
    file(stats, rec, done) {
      if (mod) done(filing(stats, rec), false); else late.push({ id: rec.id, rec, done });
    },
    ready: () => !!mod,
    /** the rung's name in a PGN tag (the raw id until the chunk is in) */
    enName: (id) => (mod && mod.Opponents.EN_NAME[id]) || id,
  };
  // after the first frame, not before it: F5's first paint fetches no chunk
  // but the boot one (test-board-e2e holds it to that)
  const later = (fn) => (typeof requestAnimationFrame === "function"
    ? requestAnimationFrame(() => setTimeout(fn, 0)) : setTimeout(fn, 0));
  later(() => loadChunk(CHUNK.file, CHUNK.global).then((m) => {
    mod = m;
    ui = m.createOpponentsUI(Object.assign({}, d, { tdot, rating: () => m.Opponents.ratingOfStats(d.loadStats()) }));
    ui.mount();
    ui.wireOffer();
    flushLate();
    d.onReady();
  }, () => { /* no chunk: the game plays on as 7.9 did */ }));
  return facade;
}
