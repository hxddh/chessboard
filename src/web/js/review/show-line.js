/**
 * 「看对方怎么走」：把失误的后果在棋盘上走出来（32.0）。
 *
 * The coach says a reason only when the board proves one, and for about four
 * mistakes in ten it had nothing but 「更好的是 X」 — a move, not a reason, and
 * useless to a player who cannot see why X. The consequence is still there,
 * in the engine's own line: this finds the stretch of it that shows the
 * damage, for the board to play move by move, and the one fact it ends on.
 *
 *   mated   the line ends in mate against the player
 *   loses   it ends with the player down men they had — net, trades cancelled
 *   missed  the mistake lost nothing, but the better move's line mates or
 *           wins men: that line, said as what was missed
 *
 * Nothing is said of a line that ends in the middle of an exchange: the count
 * stands only where it cannot be put right by the next capture. A line that
 * shows none of the three is not offered — an arrow on nothing teaches
 * nothing (docs/review-32.0.md has how often that is).
 *
 * Pure: positions and SAN in, a line and a fact out.
 * @module review/show-line
 */
/** The longest line shown, the mistake included: past this it is a variation to study, not a consequence to see. */
const MOST = 9;
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * What a line cost, in men: `gone` the ones `side` is short of since `from`,
 * `got` the ones the other side is — equal values cancelled, as explain.js
 * does it, the dearest first. A claim is made in these, never in points.
 */
function trade(Chess, from, to, side) {
  const count = (fen, c) => new Chess(fen).board().flat().filter((p) => p && p.color === c && p.type !== "k").map((p) => p.type);
  const short = (c) => { const now = count(to, c); return count(from, c).filter((x) => { const i = now.indexOf(x); if (i >= 0) now.splice(i, 1); return i < 0; }); };
  const gone = short(side), got = [];
  for (const x of short(side === "w" ? "b" : "w")) {
    const i = gone.findIndex((y) => VALUE[y] === VALUE[x]);
    if (i >= 0) gone.splice(i, 1); else got.push(x);
  }
  const by = (a, b) => VALUE[b] - VALUE[a];
  return { gone: gone.sort(by), got: got.sort(by) };
}

/** Men of `side` less the other's, in points. */
function lead(g, side) {
  let n = 0;
  for (const p of g.board().flat()) if (p) n += (p.color === side ? 1 : -1) * VALUE[p.type];
  return n;
}
/**
 * Is the count still moving? The side to move can take back where the last
 * man fell — or, when it is the side the count speaks against, win a man at
 * once somewhere else (undefended, or worth more than what takes it).
 */
function unsettled(g, last, against) {
  const caps = g.moves({ verbose: true }).filter((m) => m.captured);
  if (last && last.captured) {
    const on = VALUE[(g.get(last.to) || {}).type] || 0;
    if (caps.some((m) => m.to === last.to && VALUE[m.piece] <= Math.max(on, VALUE[last.captured]))) return true;
  }
  if (g.turn() !== against) return false;
  return caps.some((m) => {
    if (VALUE[m.captured] > VALUE[m.piece]) return true;
    g.move(m);
    const back = g.moves({ verbose: true }).some((r) => r.to === m.to);
    g.undo();
    return !back;
  });
}

/** Does showing it give the better move away? */
export const isMissed = (s) => s.kind === "missed" || s.kind === "chase";

/**
 * Walk `sans` from `fen`: where it mates, or where `side` has first lost
 * (`sign` −1) or won (+1) the most and it stays so to the end of the line.
 */
function walk(Chess, fen, sans, side, sign, start) {
  const g = new Chess(fen), done = [], other = side === "w" ? "b" : "w";
  let best = null;
  for (const s of sans.slice(0, MOST)) {
    const m = g.move(s);
    if (!m) break;
    done.push(m.san);
    if (g.in_checkmate()) return (g.turn() === side) === (sign < 0) ? { sans: done, mate: true, n: 0 } : null;
    if (unsettled(g, m, sign < 0 ? side : other)) continue;
    const d = sign * (lead(g, side) - start);
    // it has to last: a later quiet point that gives it back takes the claim with it
    if (best && d < best.n) best = d >= 1 ? { sans: best.sans, n: d } : null;
    if (d >= 1 && (!best || d > best.n)) best = { sans: done.slice(), n: d };
  }
  return best;
}

/**
 * @param {object} x {fen, played, line, bestLine}: the position before the
 *   mistake, the move, and the two engine lines in SAN (arrays) — after the
 *   move, and from the position before it
 * @param {Function} Chess
 * @returns {null|{kind: "mated"|"loses"|"missed", mate: boolean, sans: string[], n: number, men: string[], back: string[]}}
 *   `sans` from `fen`; `men` lost or missed, `back` what came the other way for them
 */
export function showLine(x, Chess) {
  let g;
  try { g = new Chess(x.fen); } catch (_) { return null; }
  const side = g.turn(), start = lead(g, side);
  if (!g.move(x.played)) return null;
  const bad = (x.line || []).length ? walk(Chess, x.fen, [x.played].concat(x.line), side, -1, start) : null;
  // the men it names: a line that costs material without a man gone (a pawn
  // of theirs queens) has none, and is not one a sentence here can finish
  const men = (w) => { const p = new Chess(x.fen); for (const s of w.sans) p.move(s); return trade(Chess, x.fen, p.fen(), side); };
  if (bad && bad.sans.length > 1) {
    const { gone, got } = men(bad);
    if (bad.mate || gone.length) return { kind: bad.mate ? "mated" : "loses", mate: !!bad.mate, sans: bad.sans, n: bad.n, men: gone, back: got };
  }
  // the best move played is nothing missed, whatever its mark says
  const good = (x.bestLine || []).length && x.bestLine[0] !== x.played ? walk(Chess, x.fen, x.bestLine, side, 1, start) : null;
  if (!good) return null;
  const { gone, got } = men(good);
  return good.mate || got.length ? { kind: "missed", mate: !!good.mate, sans: good.sans, n: good.n, men: got, back: gone } : null;
}

/**
 * 36.0: where no man is lost and none was to be won — the smaller things a
 * line proves, each on the board move by move like the others:
 *
 *   uncastled  the king has to walk before it could castle, and in the better
 *              move's line it does not
 *   chased     the reply attacks a man with a cheaper one and it has to leave:
 *              the move gave the other side a move for nothing
 *   chase      the better move would have done that to them
 *
 * They are facts of the line, not the whole of what a move cost: they are
 * asked last, after the engine has been asked for a longer line to show.
 * @param {object} x as showLine's
 * @param {Function} Chess
 * @returns {null|{kind: "uncastled"|"chased"|"chase", mate: false, sans: string[], n: number, men: string[], back: string[]}}
 */
export function showSmall(x, Chess) {
  let g;
  try { g = new Chess(x.fen); } catch (_) { return null; }
  const side = g.turn(), best = x.bestLine || [], out = (kind, sans, men) => ({ kind, mate: false, sans, n: 0, men, back: [] });
  if (!g.move(x.played)) return null;
  const line = [x.played].concat(x.line || []);
  /** the ply (1-based) at which `side`'s king first walks with the right to castle still its own; 0 for never, −1 once it has castled */
  const walks = (sans) => {
    const p = new Chess(x.fen);
    for (let i = 0; i < Math.min(sans.length, MOST); i++) {
      const rights = p.fen().split(" ")[2], m = p.move(sans[i]);
      if (!m) return 0;
      if (m.color !== side || m.piece !== "k") continue;
      if (/[kq]/.test(m.flags)) return -1;
      return (side === "w" ? /[KQ]/ : /[kq]/).test(rights) ? i + 1 : 0;
    }
    return 0;
  };
  const at = walks(line);
  // the mistake a king's move itself needs no line to show it
  if (at > 1 && best.length >= 3 && walks(best) <= 0) return out("uncastled", line.slice(0, at), ["k"]);
  const away = chases(Chess, x.fen, line, 1);
  if (away) return out("chased", line.slice(0, 3), [away]);
  const theirs = best.length && best[0] !== x.played ? chases(Chess, x.fen, best, 0) : null;
  return theirs ? out("chase", best.slice(0, 2), [theirs]) : null;
}

/** Does move `i` of the line attack a man with a cheaper one, and the next move take that man away without a capture? The man, or null. */
function chases(Chess, fen, sans, i) {
  if (sans.length < i + 2) return null;
  const g = new Chess(fen);
  for (let k = 0; k < i; k++) if (!g.move(sans[k])) return null;
  const m = g.move(sans[i]);
  if (!m || m.captured) return null;
  const off = g.move(sans[i + 1]);
  if (!off || off.captured || off.piece === "k" || off.piece === "p" || VALUE[off.piece] <= VALUE[m.piece]) return null;
  g.undo();
  // that very man, by the one that has just moved
  const f = g.fen().split(" ");
  f[1] = m.color; f[3] = "-";
  try { return new Chess(f.join(" ")).moves({ verbose: true }).some((t) => t.from === m.to && t.to === off.from) ? off.piece : null; } catch (_) { return null; }
}
