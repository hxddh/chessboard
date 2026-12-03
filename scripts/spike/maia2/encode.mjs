/**
 * Maia-2 spike (docs/spike-maia2.md §4): what a `human/` backend would feed
 * the ONNX graph, in plain JS — the same steps as maia2/inference.py
 * `preprocessing` + utils.py `board_to_tensor`, without python-chess.
 *
 *   board    Float32Array 18×64: planes 0–5 White P N B R Q K, 6–11 Black,
 *            12 side to move (always 1 after the flip), 13–16 castling
 *            K Q k q, 17 the en-passant square. Square index a1 = 0, h8 = 63
 *            (plane*64 + rank*8 + file), no history, no move counters.
 *   flip     Black to move → the board is mirrored (ranks turned, colours
 *            swapped, castling rights swapped), so the side to move is
 *            always "White"; the moves read back are mirrored again.
 *   elo      11 buckets: <1100, 1100–1199 … 1900–1999, ≥2000 — for both
 *            the mover and the opponent.
 *   mask     the 1880-move vocabulary (moves.json; castling as e1g1, every
 *            promotion spelled out, White's 7→8 only); illegal logits are
 *            set to −∞ before the softmax.
 *
 * Nothing here is shipped; it is the adapter's encoding, checked against
 * the torch export in parity.mjs.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MOVES = JSON.parse(fs.readFileSync(path.join(HERE, "moves.json"), "utf8"));
export const MOVE_INDEX = new Map(MOVES.map((m, i) => [m, i]));

/** maia2 utils.map_to_category */
export const eloBucket = (elo) => (elo < 1100 ? 0 : elo >= 2000 ? 10 : 1 + Math.floor((elo - 1100) / 100));

const mirrorSq = (s) => s[0] + String(9 - Number(s[1]));
export const mirrorUci = (u) => mirrorSq(u.slice(0, 2)) + mirrorSq(u.slice(2, 4)) + u.slice(4);

/** python-chess Board.mirror() on a FEN: ranks turned, colours and rights swapped */
export function mirrorFen(fen) {
  const [board, turn, castle, ep, half, full] = fen.split(" ");
  const swap = (s) => s.replace(/[a-zA-Z]/g, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()));
  const b = swap(board.split("/").reverse().join("/"));
  const c = castle === "-" ? "-" : ["K", "Q", "k", "q"].filter((x) => swap(castle).includes(x)).join("") || "-";
  const e = ep === "-" ? "-" : mirrorSq(ep);
  return [b, turn === "w" ? "b" : "w", c, e, half, full].join(" ");
}

const PIECES = "PNBRQK";
/** utils.board_to_tensor on a White-to-move FEN */
export function boardTensor(fen, out = new Float32Array(18 * 64)) {
  out.fill(0);
  const [board, turn, castle, ep] = fen.split(" ");
  const rows = board.split("/");
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") { file += Number(ch); continue; }
      const white = ch === ch.toUpperCase();
      const plane = PIECES.indexOf(ch.toUpperCase()) + (white ? 0 : 6);
      out[plane * 64 + (7 - r) * 8 + file] = 1;
      file++;
    }
  }
  if (turn === "w") out.fill(1, 12 * 64, 13 * 64);
  ["K", "Q", "k", "q"].forEach((x, i) => { if (castle.includes(x)) out.fill(1, (13 + i) * 64, (14 + i) * 64); });
  if (ep !== "-") out[17 * 64 + (Number(ep[1]) - 1) * 8 + (ep.charCodeAt(0) - 97)] = 1;
  return out;
}

/**
 * One position → the graph's inputs and how to read its answer back.
 * @param fen the position (either side to move)
 * @param legal its legal moves in UCI (as the app's Chess lists them)
 */
export function encode(fen, legal) {
  const black = fen.split(" ")[1] === "b";
  const seen = black ? mirrorFen(fen) : fen;
  // python-chess drops an en-passant square no pawn can use; the app's
  // Chess keeps it in the FEN. Keep it only if a legal capture uses it.
  const parts = seen.split(" ");
  if (parts[3] !== "-") {
    const epReal = black ? mirrorSq(parts[3]) : parts[3];
    if (!legal.some((u) => u.slice(2, 4) === epReal && /^[a-h]/.test(u) && u[0] !== u[2] && isPawnAt(fen, u.slice(0, 2)))) parts[3] = "-";
  }
  const board = boardTensor(parts.join(" "));
  const idx = [], ucis = [];
  for (const u of legal) {
    const m = black ? mirrorUci(u) : u;
    const i = MOVE_INDEX.get(m);
    if (i === undefined) throw new Error("move outside the Maia-2 vocabulary: " + u + " in " + fen);
    idx.push(i); ucis.push(u);
  }
  return { board, idx, ucis };
}

function isPawnAt(fen, sq) {
  const rows = fen.split(" ")[0].split("/");
  const r = 8 - Number(sq[1]);
  let file = 0;
  for (const ch of rows[r]) {
    if (ch >= "1" && ch <= "8") { file += Number(ch); continue; }
    if (file === sq.charCodeAt(0) - 97) return ch === "P" || ch === "p";
    file++;
  }
  return false;
}

/** logits (1880) + the legal moves → [{uci, p}] sorted, like maia-net's movePolicy */
export function readPolicy(logits, enc) {
  let max = -Infinity;
  for (const i of enc.idx) max = Math.max(max, logits[i]);
  let sum = 0;
  const out = enc.idx.map((i, k) => { const e = Math.exp(logits[i] - max); sum += e; return { uci: enc.ucis[k], p: e }; });
  for (const r of out) r.p /= sum;
  return out.sort((a, b) => b.p - a.p);
}
