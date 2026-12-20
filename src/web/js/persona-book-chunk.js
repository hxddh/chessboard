/**
 * 31.0 §5.3: the personas' openings — the entry of chunk-persona-book.js
 * (scripts/bundle.mjs CHUNKS), fetched by persona-book.js the first time a
 * game against a persona needs it.
 *
 * A persona's style is how it plays the opening too: 进攻型 (attacker) goes
 * for the King's Gambit, the Evans and the open Sicilian; 原则型
 * (principled) for the Ruy Lopez, the Queen's Gambit and the Caro-Kann;
 * 稳健型 (solid) for the London, the French and the closed lines. A persona with
 * no style (off) has no book: it is the rung as measured. Each line is the first eight
 * plies of a main line; the engine's own moves among plies 2–8 come from the
 * lines still matching the game, one of them at random, and the net and the
 * search take over from the first move no line has. scripts/test-persona-
 * book.mjs replays every line under chess.js.
 * @module persona-book-chunk
 */
export const CHESS_PERSONA_BOOK = {
  attacker: [
    "e4 e5 f4 exf4 Nf3 g5 h4 g4", "e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5",
    "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6",
    "d4 f5 c4 Nf6 Nc3 e6 Nf3 Be7", "c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5", "Nf3 d5 g3 Nf6 Bg2 c5 O-O Nc6",
    "e4 e6 d4 d5 Nc3 Bb4 e5 c5",
  ],
  principled: [
    "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6", "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7", "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4",
    "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5", "d4 Nf6 c4 e6 Nf3 d5 Nc3 Be7", "c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5",
    "Nf3 d5 d4 Nf6 c4 e6 Nc3 Be7", "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6",
  ],
  solid: [
    "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6", "d4 Nf6 Bf4 e6 e3 c5 c3 Nc6", "e4 c6 d4 d5 e5 Bf5 Nf3 e6",
    "e4 e6 d4 d5 Nd2 c5 Ngf3 Nc6", "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7", "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4",
    "c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5", "Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7", "e4 c5 Nf3 e6 c3 d5 exd5 exd5",
  ],
};
