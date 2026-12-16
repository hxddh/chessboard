/**
 * The entry of chunk-mined.js (scripts/bundle.mjs CHUNKS): the mined puzzles,
 * and the index of the imported Lichess puzzles with them.
 *
 * Both are read only by the puzzle trainer and the counts beside it, and
 * both arrive the same way (lazy-content.js: before the bundle when a
 * session starts in puzzle mode, right after the first paint otherwise). The
 * index is small, but the main bundle has no bytes to spare (v8-0-plan F5),
 * and a chunk already on its way costs no extra request. puzzle-db.js reads
 * LC_INDEX off the window once the chunk is here.
 *
 * 26.0 E: and the curated opening book (openings.js — 195 lines and their
 * Chinese names, 27 KB of first-paint code until 25.x). It rides here rather
 * than in a chunk of its own because what reads it is what reads the mined
 * set: the puzzle book joins its drills when this chunk joins (puzzle-book.js
 * joinMined), so every guard 8.0 wrote for "the mined set is not here yet" —
 * forgetRetired() waiting, owedNow() counting an id it cannot serve yet, the
 * badges not judged — covers the opening drills with no second arrival
 * state. The game's opening name (eco-lookup.js) asks for this chunk with
 * the ECO table; the repertoire's seed and the explorer ask for it too.
 * @module mined-chunk
 */
export { MINED_PUZZLES } from "./puzzles-mined.js";
export { LC_INDEX } from "./puzzles-lc-index.js";
export { CHESS_OPENINGS, CHESS_OPENING_NAMES } from "./openings.js";
export { CHESS_PUZZLES, HAND_MOTIF_KEY } from "./puzzles.js";
