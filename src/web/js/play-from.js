/**
 * 任意局面接着下，和连战（37.0）。
 *
 * Through 36.0 a position could be carried on from two buttons — a right
 * answer in the review, a finished opening drill — each against whatever the
 * settings held, and once: the next game started from move one, with the
 * colours as they were. This is the plain part of 「选对手接着下」: which
 * position the next game starts from, and the score of the games played
 * against one opponent from one start. No screen, no storage.
 *
 * `from` is {fen, pgn?, side?, open?}: the position; the moves that led to
 * it when they are the game's own opening (`open`: a book line, rated as any
 * game); whose side to offer first.
 * A match is {key, n, you, them, side, keep?, at}: the start and the opponent
 * (`key`), games, points, the side you had last, whether the player wants
 * the same side every time, and the record it was last counted for.
 * @module play-from
 */
const PTS = { win: 1, draw: 0.5, loss: 0 };
/** The position without its clocks: 从同一个局面 is the same men, turn and rights. */
const posOf = (from) => (from && from.fen ? String(from.fen).split(" ").slice(0, 4).join(" ") : "");
export const matchKey = (from, opp) => posOf(from) + "|" + (opp ? opp.diff + "/" + (opp.style || "off") : "");

/** The match after one more game: the same start and opponent, or a new one. */
export function matchAfter(m, key, side, result, at) {
  const p = PTS[result];
  if (p == null) return m || null;
  if (m && at && m.at === at) return m; // one record, one game
  const same = m && m.key === key ? m : null;
  return { key, n: (same ? same.n : 0) + 1, you: (same ? same.you : 0) + p, them: (same ? same.them : 0) + (1 - p),
    side, at, ...(same && same.keep ? { keep: true } : null) };
}
/** The side the next game of the match offers you: the other one, unless you asked to keep it. */
export const nextSide = (m) => (!m ? null : m.keep ? m.side : m.side === "w" ? "b" : "w");
/** 「1½」 */
export const points = (x) => (x % 1 ? (x > 1 ? Math.floor(x) : "") + "½" : String(x));

const FEN = /^[1-8pnbrqkPNBRQK]+(\/[1-8pnbrqkPNBRQK]+){7} [wb] (-|K?Q?k?q?) (-|[a-h][36]) \d+ \d+$/;
const side = (s) => (s === "w" || s === "b" ? s : undefined);
/** What a save may carry back: a whole match, or nothing. */
export function savedMatch(m) {
  if (!m || typeof m.key !== "string" || !side(m.side)) return null;
  if (![m.n, m.you, m.them].every((x) => Number.isFinite(x) && x >= 0) || m.you + m.them !== m.n) return null;
  return { key: m.key, n: m.n, you: m.you, them: m.them, side: m.side, at: typeof m.at === "string" ? m.at : undefined, ...(m.keep === true ? { keep: true } : null) };
}
export function savedFrom(f) {
  if (!f || typeof f.fen !== "string" || !FEN.test(f.fen)) return null;
  return { fen: f.fen, side: side(f.side), ...(typeof f.pgn === "string" ? { pgn: f.pgn } : null), ...(f.open === true ? { open: true } : null) };
}

/** Into a save (saveGame) and out of one (tryLoadSave): optional fields, each vetted on the way back. */
export function carry(store, payload) {
  if (store.game.side || store.game.side === "") payload.side = store.game.side; // 39.0: "" — asked, and neither player is you
  if (store.game.from) payload.from = store.game.from;
  if (store.session.match) payload.match = store.session.match;
}
export function restore(store, s) {
  store.game.side = s.side === "" ? "" : side(s.side) || null;
  store.game.from = savedFrom(s.from);
  store.session.match = savedMatch(s.match);
}
