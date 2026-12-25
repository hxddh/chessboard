/**
 * 丢掉的残局（37.0）：一盘里本来能赢（或守得住）、后来没有的残局，和重下它的地方。
 *
 * The review spoke of one move and went on; an ending won on the board and
 * not on the scoreboard was a number on a curve. An ending is the one part
 * of a game that can simply be played again from where it still stood: few
 * men, one plan. This finds that place — nothing here draws.
 * @module review/thrown
 */
import { phaseLetter } from "../game-misses.js";

/** Win chances (yours, 0–100): at or over WON it was yours to win; HELD to WON it was yours to hold. */
const WON = 80, HELD = 35, LET_GO = 62, LOST = 20;

/**
 * The last position of an ending, you to move, that was still won (or still
 * held) before the move that let it go — in a game that did not end that way.
 * @param {{scalars: number[], fens: string[], side: "w"|"b", outcome: "win"|"draw"|"loss", winPct: (cp: number) => number}} g
 *   `scalars` White's view in centipawns, one a position; `fens` likewise
 * @returns {{ply: number, goal: "win"|"draw", before: number, after: number}|null} `ply` the move that let it go
 */
export function thrownEnding(g) {
  if (!g || g.outcome === "win" || !Array.isArray(g.scalars)) return null;
  const mine = (x) => (x == null ? null : g.side === "w" ? g.winPct(x) : 100 - g.winPct(x));
  let win = null, draw = null;
  for (let i = 0; i + 1 < g.scalars.length && i < g.fens.length; i++) {
    const fen = g.fens[i];
    if (!fen || fen.split(" ")[1] !== g.side || phaseLetter(fen) !== "e") continue;
    const before = mine(g.scalars[i]), after = mine(g.scalars[i + 1]);
    if (before == null || after == null) continue;
    if (before >= WON && after <= LET_GO) win = { ply: i, goal: "win", before, after };
    else if (g.outcome === "loss" && before >= HELD && before < WON && after <= LOST) draw = { ply: i, goal: "draw", before, after };
  }
  // a won ending let go is the story, whatever happened to the draw after it
  return win || draw;
}
