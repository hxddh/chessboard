/**
 * 35.0: 这串子力最后落到多少 — a small material-only search for the live coach.
 *
 * play-coach.js says 「你丢了一个马」 only when nothing gets the man back, and
 * to know that somebody has to look: at the takes on the board, at a check
 * that wins something, at a move with two threats. chess.js can do it, a
 * position a millisecond, for it writes every move out in notation; this
 * keeps a bare board and does a few hundred. It counts men and sees mate, and
 * knows nothing else: no marks, no plans, no best move handed to anybody.
 *
 * Castling and en passant are left out: neither wins back a man within the
 * few plies looked at often enough to be worth its code.
 *
 * Part of chunk-playcoach.js. Pure: a FEN in, points out.
 * @module settle
 */
const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const VAL = [0, 1, 3, 3, 5, 9, 0], CODE = " pnbrqk";
const DIAG = [15, 17, -15, -17], LINE = [16, -16, 1, -1], JUMP = [14, 31, 33, 18, -14, -31, -33, -18], ALL = LINE.concat(DIAG);
const MATE = 99;
/** positions one question may look at: past it the answer is "not known" */
const MOST = 60000;

/** The bare board of a FEN: white men positive, black negative, on 0x88. */
function setUp(fen) {
  const [men, turn] = fen.split(" "), b = new Int8Array(128), kings = [0, 0];
  let sq = 0;
  for (const c of men) {
    if (c === "/") sq += 8;
    else if (c >= "1" && c <= "8") sq += Number(c);
    else {
      const t = CODE.indexOf(c.toLowerCase()), white = c !== c.toLowerCase();
      if (t === K) kings[white ? 0 : 1] = sq;
      b[sq++] = white ? t : -t;
    }
  }
  return { b, kings, side: turn === "b" ? -1 : 1, left: MOST };
}

/** Does `side` hit `sq`? */
function hit(b, sq, side) {
  // a white pawn stands a rank below what it takes: +15 / +17 on this board
  for (const d of side > 0 ? [15, 17] : [-15, -17]) if (!((sq + d) & 0x88) && b[sq + d] === side * P) return true;
  for (const d of JUMP) if (!((sq + d) & 0x88) && b[sq + d] === side * N) return true;
  for (let i = 0; i < 8; i++) {
    const d = ALL[i];
    for (let to = sq + d, n = 0; !(to & 0x88); to += d, n++) {
      const p = b[to] * side;
      if (!b[to]) continue;
      if (p === Q || p === (i < 4 ? R : B) || (p === K && !n)) return true;
      break;
    }
  }
  return false;
}

/** Moves of the side on move, [from, to, queens], before the king's own safety is asked. */
function movesOf(s, takesOnly) {
  const { b, side } = s, out = [];
  const add = (f, t, q) => out.push([f, t, q ? 1 : 0]);
  for (let f = 0; f < 120; f++) {
    if (f & 0x88) { f += 7; continue; }
    const p = b[f] * side;
    if (p <= 0) continue;
    if (p === P) {
      const up = -16 * side, last = side > 0 ? 0 : 7;
      for (const d of [up - 1, up + 1]) { const t = f + d; if (!(t & 0x88) && b[t] * side < 0) add(f, t, t >> 4 === last); }
      const t = f + up;
      if (!(t & 0x88) && !b[t]) {
        if (t >> 4 === last) add(f, t, true);
        else if (!takesOnly) { add(f, t); if (f >> 4 === (side > 0 ? 6 : 1) && !b[t + up]) add(f, t + up); }
      }
      continue;
    }
    for (const d of p === N ? JUMP : p === B ? DIAG : p === R ? LINE : ALL) {
      for (let t = f + d; !(t & 0x88); t += d) {
        const on = b[t] * side;
        if (on > 0) break;
        if (on < 0 || !takesOnly) add(f, t);
        if (on < 0 || p === N || p === K) break;
      }
    }
  }
  const gain = (m) => VAL[Math.abs(b[m[1]])] * 10 + m[2] * 80 - VAL[Math.abs(b[m[0]])] / 10;
  return out.map((m) => [gain(m), m]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
}

/** Play `m`, ask `then` for what the other side makes of it, take it back; null when it leaves the king to be taken. */
function after(s, m, then) {
  const { b, kings, side } = s, [f, t, q] = m, man = b[f], got = b[t], mine = side > 0 ? 0 : 1;
  b[t] = q ? side * Q : man; b[f] = 0;
  if (man === side * K) kings[mine] = t;
  let v = null;
  if (!hit(b, kings[mine], -side)) {
    s.side = -side;
    v = VAL[Math.abs(got)] + (q ? VAL[Q] - VAL[P] : 0) - then(VAL[Math.abs(got)] + (q ? VAL[Q] - VAL[P] : 0));
    s.side = side;
  }
  b[f] = man; b[t] = got;
  if (man === side * K) kings[mine] = f;
  return v;
}

/** Best the side on move can do, in points: `depth` plies of any move, then takes alone; every check is answered with any move. */
function look(s, depth, a, b, ply) {
  if (--s.left < 0) return 0;
  const check = hit(s.b, s.kings[s.side > 0 ? 0 : 1], -s.side);
  const full = depth > 0 || (check && ply < 12);
  // nobody has to take: the count as it stands is always there to be had
  let best = check ? -MATE + ply : full ? -MATE * 2 : 0, any = false;
  if (!check && !full && best >= b) return best;
  for (const m of movesOf(s, !full)) {
    const lo = Math.max(a, best);
    const v = after(s, m, (g) => look(s, check ? depth : depth - 1, g - b, g - lo, ply + 1));
    if (v === null) continue;
    any = true;
    if (v > best) best = v;
    if (best >= b || s.left < 0) return best;
  }
  return any || check || !full ? best : 0; // stalemate: nothing more is won
}

/**
 * Points the side on move is sure of from here, above what the board shows
 * now (negative: it is losing them); about ±99 for a mate.
 * @param {string} fen
 * @param {number} depth plies looked at in full before only takes are
 * @returns {number} NaN when there was too much to look at
 */
export function settle(fen, depth) {
  const s = setUp(fen), v = look(s, depth, -999, 999, 0);
  return s.left < 0 ? NaN : v;
}
