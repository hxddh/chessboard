/**
 * 31.0 §5.3: the personas' openings, as the bundle keeps them — the loader
 * and the rule; the lines are js/chunk-persona-book.js (persona-book-chunk.js).
 *
 * Plies 2–8 of a game from the start position, against a persona with a
 * style (one without is the rung as the ladder measured it, and has none): the engine's move, when the
 * game so far is a prefix of some line of the persona's style, is the next
 * move of one of those lines, at random. Anything else — a set-up position,
 * a game no line follows, the chunk not here yet (a load is started and the
 * engine plays this move) — and the rung plays as it always did. Ply 1, the
 * engine's first move as White, stays the rung's own: a book first move
 * would make every persona open the same three ways.
 * @module persona-book
 */
import { loadChunk } from "./chunk.js";

export const PERSONA_BOOK_CHUNK = { file: "chunk-persona-book.js", global: "CHESS_PERSONA_BOOK" };
/** the plies (1-based) the book may play */
export const BOOK_FROM = 2, BOOK_TO = 8;

/**
 * The book's move, or null.
 * @param {object|null} book CHESS_PERSONA_BOOK
 * @param {string} style the persona's style ("off" when none)
 * @param {string[]} sans the game's moves so far, from the start position
 * @param {() => number} rnd
 * @returns {string|null}
 */
export function bookMove(book, style, sans, rnd) {
  const ply = sans.length + 1;
  if (!book || ply < BOOK_FROM || ply > BOOK_TO) return null;
  const lines = book[style] || [];
  const next = [];
  for (const l of lines) {
    const m = l.split(" ");
    if (m.length > sans.length && sans.every((s, i) => m[i] === s)) next.push(m[sans.length]);
  }
  return next.length ? next[Math.floor((rnd || Math.random)() * next.length) % next.length] : null;
}

export function createPersonaBook() {
  let asked = null;
  const have = () => (typeof window !== "undefined" && window.CHESS_PERSONA_BOOK) || null;
  function ensure() {
    if (have() || asked) return;
    asked = loadChunk(PERSONA_BOOK_CHUNK.file, PERSONA_BOOK_CHUNK.global).catch(() => { asked = null; });
  }
  /** the move for this game, or null (and the chunk asked for, once) */
  function pick(style, sans) {
    if (!style || style === "off") return null;
    const b = have();
    if (!b) { ensure(); return null; }
    return bookMove(b, style || "off", sans, Math.random);
  }
  return { ensure, pick };
}
