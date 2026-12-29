/**
 * 对局历史：每一盘都留着。
 *
 * 41.0. The games played here are the stats record (`chess.stats`), one
 * localStorage value written whole at every game. It kept the newest 500 and
 * dropped the rest without a word: the cache has ~5 MB, and the write is on
 * the main thread. Now nothing is dropped short of the library's own limit.
 * The newest RECENT stay in the stats record, as they were (and as an
 * earlier version reads them); an older one is held by its 本机 entry in the
 * library's store (library-page.js: the entry's `rec`), one database record a
 * game, with the native mirror and the backup that store has.
 *
 * Everybody else reads one list, `load().games`, oldest first. The older
 * games join it when the library's chunk has read them (`adopt`).
 *
 * A game leaves the stats record only once the database has it (`moved`,
 * after the commit). In both for a moment, it is one game: they are joined by id.
 * @module history
 */
/** The most games kept: the library's own limit (library.js MAX_GAMES). */
export const HISTORY_MAX = 10000;
/** How many stay in the stats record, and how many more before the oldest are moved. */
const RECENT = 500, SLACK = 20;
/** More than this many to write at once (an import) waits for the move instead of filling the cache. */
const HOLD = 1500;

/** @param {{Persist: object}} d */
export function createHistory(d) {
  const c = { v: null, up: false };
  /** id → record: the games the library's store holds for the stats record */
  const old = new Map();
  const live = (s) => (old.size ? s.games.filter((g) => !old.has(g.id)) : s.games);

  function read() {
    // the v1 → v2 unpacking of `sig` happens in persist.js, with the shape
    let s = d.Persist.read("stats").value;
    if (!s || s.v !== 2 || !Array.isArray(s.games)) s = { v: 2, games: [] };
    s.games = s.games.filter((g) => g && typeof g === "object" && Number.isFinite(g.t)); // 40.1: one broken record does not take the page with it
    if (old.size) {
      const has = new Set(s.games.map((g) => g.id));
      s.games = [...old.values()].filter((g) => !has.has(g.id)).concat(s.games).sort((a, b) => a.t - b.t);
    }
    return s;
  }
  function load() { return c.v || (c.v = read()); }
  function save(s) {
    c.v = s;
    if (s.games.length > HISTORY_MAX) s.games = s.games.slice(-HISTORY_MAX);
    const games = live(s);
    if (c.up && games.length > RECENT + HOLD) return true;
    return d.Persist.setJson("stats", Object.assign({}, s, { games }));
  }
  return {
    load, save,
    /** The library's store is there and takes games. */
    ready() { c.up = true; },
    /** Games the store held at launch. @returns {boolean} whether the history has more of them now */
    adopt(recs) {
      const has = new Set(load().games.map((g) => g.id)), more = recs.filter((r) => r && r.id && Number.isFinite(r.t) && !has.has(r.id));
      for (const r of more) old.set(r.id, r);
      if (more.length) c.v.games = more.concat(c.v.games).sort((a, b) => a.t - b.t);
      return more.length > 0;
    },
    /** The oldest games still in the stats record, beyond what stays there. */
    over() {
      const g = live(load()).filter((x) => x.id && typeof x.pgn === "string" && x.pgn.trim());
      return g.length > RECENT + SLACK ? g.slice(0, g.length - RECENT) : [];
    },
    /** These are in the store now: out of the stats record. */
    moved(recs) { for (const r of recs) old.set(r.id, r); return save(load()); },
    isOld: (id) => old.has(id),
    /** Gone from the history: the store lets them go too. */
    forget(ids) { for (const id of ids) old.delete(id); },
    clear() { old.clear(); c.v = null; d.Persist.remove("stats"); },
  };
}

/** What an analysis adds to a record afterwards: when this changes, its copy in the store is written again. */
export const markOf = (r) => [r.acc, r.acpl, r.hi, r.lo, r.mv, r.ra, r.sc, r.tc, (r.mx || []).length, (r.ck || []).join("/"), (r.pgn || "").length, r.due].join();
