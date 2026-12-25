/**
 * The opponents, as an on-demand chunk (v8-0-plan B4, F5's budget).
 *
 * opponents.js, opponents-ui.js and persona.js are ~22 KB of code the first
 * frame does not need: the ladder's ratings, the persona cards, the rating
 * maths and the styles only matter once a dialog opens or the engine moves.
 * scripts/bundle.mjs builds this entry into js/chunk-opponents.js;
 * opponents-lazy.js (in the bundle) loads it at startup and forwards to it.
 * @module opponents-chunk
 */
import { Opponents } from "./opponents.js";
import { createOpponentsUI } from "./opponents-ui.js";
import { ChessPersona } from "./persona.js";
import { portraitSvg } from "./portraits.js";
import { thinkMs, quickMs } from "./think-time.js";

// 25.0 N13: the reply's hold rides with the styles engine.js already gets
// (opponents-lazy.js style()), so the bundle carries one call, not the module
export const CHESS_OPPONENTS = { Opponents, createOpponentsUI, portraitSvg, ChessPersona: Object.assign({}, ChessPersona, {
  thinkMs,
  // 27.0 (review-26.0 §5.4): a quick reply's hold, for a net's move drawn before Stockfish reads (engine.js)
  quick: (ms, fen, uci, p) => (uci ? quickMs(ms, fen, uci.slice(2, 4), p.Chess, p.fens) : 0),
}) };
