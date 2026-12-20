/**
 * 31.0 §6.1: the player, in one file — profile/player-summary.json.
 *
 * Everything in it the app already knows and shows; what is new is that it
 * is in one place a program (or the player's own script) can read without
 * parsing the app's stores: the ratings, what the latest twenty games say
 * (the motifs that cost, the phase that is weakest), where the player left
 * their own repertoire, the openings that score worst, what is due for
 * review, and the latest mistakes banked as drills — references, not games.
 *
 * Written through the host's appdata write (bridge.zig appdataCommit: tmp,
 * sync, rename, .bak), key `player-summary`, only by the desktop app —
 * nothing leaves the machine, and a browser has nowhere to put it. Coalesced:
 * at most once every SUMMARY_MS, and only when the content changed.
 *
 * The builder is chunk-player.js, fetched when a write is due; the writer
 * that decides when (summary-writer.js) is the first paint's.
 *
 * Shape (`format: "chessboard.player"`, `version: 1`): only fields with
 * something in them; a later version adds fields and never changes these.
 * @module player-summary
 */

export const SUMMARY_FORMAT = "chessboard.player";
/** the games the recent picture is drawn from */
export const RECENT = 20;
/** the latest banked mistakes the file names */
export const MISTAKES = 10;

const r1 = (x) => Math.round(x);
const rating = (r) => (r && Number.isFinite(r.r) ? { r: r1(r.r), rd: Number.isFinite(r.rd) ? r1(r.rd) : undefined } : null);

/**
 * @param {object} src {
 *   stats, puzzleState, library: object[], mines: object[], due: {puzzles, endgames, repertoire},
 *   diagnose: (games, floor) => object, playedAt: (g) => number,
 *   repertoire: {w: object[], b: object[]}|null, checkGame: Function|null, now: number }
 * @returns {object}
 */
export function playerSummary(src) {
  const out = { format: SUMMARY_FORMAT, version: 1, at: new Date(src.now || Date.now()).toISOString() };
  const play = rating(src.stats && src.stats.rating), puzzle = rating(src.puzzleState && src.puzzleState.rating);
  if (play || puzzle) out.rating = Object.assign({}, play && { play }, puzzle && { puzzle });
  // the latest twenty of the player's own games (side known), newest last
  const mine = (src.library || []).filter((g) => g && (g.side === "w" || g.side === "b"));
  const recent = mine.slice().sort((a, b) => src.playedAt(a) - src.playedAt(b)).slice(-RECENT);
  if (recent.length && src.diagnose) {
    const d = src.diagnose(recent, 1);
    const rec = { games: recent.length };
    if (d.motifs && d.motifs.length) rec.motifs = d.motifs.slice(0, 5).map((m) => ({ motif: m.motif, n: m.n }));
    const ph = {};
    for (const k of ["opening", "middle", "end"]) {
      const p = d.phase && d.phase[k];
      if (p && p.acpl != null) ph[k] = { acpl: p.acpl, badRate: Math.round((p.badRate || 0) * 1000) / 1000 };
    }
    if (Object.keys(ph).length) rec.phases = ph;
    if (d.weakestPhase) rec.weakestPhase = d.weakestPhase;
    const weak = (d.ecos || []).filter((e) => e.n >= 3 && (e.score || 0) < 0.5).sort((a, b) => a.score - b.score).slice(0, 5);
    if (weak.length) rec.weakOpenings = weak.map((e) => ({ eco: e.eco, n: e.n, score: Math.round(e.score * 100) / 100 }));
    out.recent = rec;
    // where the player's own move left their own book (repertoire.js checkGame `differs`)
    if (src.repertoire && src.checkGame) {
      const off = [];
      for (const g of recent) {
        const lines = src.repertoire[g.side];
        if (!lines || !lines.length || g.fen || typeof g.sans !== "string") continue;
        const sans = g.sans.split(" ").filter(Boolean);
        const c = src.checkGame(lines, sans, g.side);
        if (c && c.kind === "differs") off.push({ game: g.id, ply: c.ply + 1, played: sans[c.ply], book: c.book.slice(0, 3) });
      }
      if (off.length) out.offBook = off.slice(-10);
    }
  }
  const due = {};
  for (const k of ["puzzles", "endgames", "repertoire"]) if (src.due && src.due[k] > 0) due[k] = src.due[k];
  if (Object.keys(due).length) out.due = due;
  const banked = (src.mines || []).filter((m) => m && m.fen).slice(-MISTAKES);
  if (banked.length) {
    out.mistakes = banked.map((m) => Object.assign({ id: m.id, fen: m.fen, played: m.played, best: (m.solution || [])[0] },
      m.from ? { from: m.from } : {}));
  }
  return out;
}

export const ChessPlayerSummary = { playerSummary, SUMMARY_FORMAT, RECENT, MISTAKES };
