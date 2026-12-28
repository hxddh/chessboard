/**
 * 一个水平：开局问答、定级、谜题和对局共用的那一个起点（32.0）。
 *
 * Through 31.0 a player's level had three origins. The opponent a placement
 * picked was the puzzle rating less 300; the first game's rating started from
 * the puzzle rating itself; and a player who said 没下过棋 — the one the whole
 * course is for — had no origin at all, so their first game was rated from
 * Glicko's 1500, and the win over the weakest persona offered them a 1477
 * next. Simulated on the shipped ladder, a true 600–900 player met someone
 * 400 or more above them in the second game 37–77% of the time.
 *
 * Here is the one rule: a puzzle rating runs PUZZLE_AHEAD above a whole
 * game's, and every start is on the game's scale, with how sure it is.
 * @module level
 */
import { ChessRating } from "./rating.js";
import { ladderOf, shown } from "./scale.js";

/** How far a puzzle rating runs ahead of a game rating (v10-0-plan T1's 300). */
export const PUZZLE_AHEAD = 300;
/** Where a player starts, on the game scale: 没下过棋 (its puzzles start at 800), and one who has
 *  not said — at 休闲, not the rung above it (opponents.js autoLevel, ladder 7). */
const NEW = { r: 500, rd: 200 }, UNKNOWN = { r: 830, rd: 350 };
/** A placement's six puzzles; 会走子 is only what they said of themselves. */
const PLACED_RD = 150, SAID_RD = 200;

/**
 * A placement's puzzle rating as a game rating, on the ladder games are rated
 * on. The puzzles are Lichess's and so were the 300 points: 38.0 takes them
 * off there and then crosses over (scale.js). What a player only said of
 * themselves is no measurement, and starts as low as it did.
 */
/** …and the puzzle level a game rating on the ladder speaks of (40.0, trainer/again.js) */
export const puzzleOf = (r) => shown(r) + PUZZLE_AHEAD;
export const gameOf = (puzzleR, soft) => (soft ? puzzleR - PUZZLE_AHEAD : ladderOf(puzzleR - PUZZLE_AHEAD));

/**
 * The rating a player's first game starts from — and, before it, their level.
 * @param {{r: number, soft?: boolean}|null} placed puzzleState.placed
 * @param {boolean} isNew they answered 没下过棋
 */
export function seedOf(placed, isNew) {
  if (placed && Number.isFinite(placed.r)) return { r: gameOf(placed.r, placed.soft), rd: placed.soft ? SAID_RD : PLACED_RD, vol: 0.06 };
  return Object.assign({ vol: 0.06 }, isNew ? NEW : UNKNOWN);
}

/** `r` on the ladder; said on Lichess's scale (38.0, scale.js). 「1402」 once it is settled; 「900–1200」 while it is not — one deviation either way, to the fifty. */
export function levelText(r, tf) {
  // (a point off the curve, of a file with games and no rating kept: no error bar to say)
  if (r.rd == null || !ChessRating.isProvisional(r)) return String(Math.round(shown(r.r)));
  const to50 = (x) => Math.max(100, Math.round(x / 50) * 50);
  return tf("rating.range", [to50(shown(r.r - r.rd)), to50(shown(r.r + r.rd))]);
}
