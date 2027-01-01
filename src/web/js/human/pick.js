/**
 * Which move a Maia rung plays, from its net's distribution (13.0 H) —
 * shared by engine.js (through chunk-human.js) and the calibration
 * (scripts/lib/ladder-player.mjs), like pickCandidate: the scripts that
 * measure a rung call the rule, they do not carry a copy of it.
 * @module human/pick
 */

/**
 * The draw. Moves under 1% are never played (the long tail is noise, not
 * people) — under `floor` on a rung that sets one (19.0 T5: the rungs below
 * 1100, whose players do hang pieces); the rest are drawn with weights p^(1/temp), a temperature under
 * 1 being stronger than the band, over 1 weaker. A style (persona.js) then
 * chooses, among the moves at least half as likely as the one drawn (and 5%
 * at least), the one it likes best — the draw decides how good the move is,
 * the style only which of the likely ones, as pickByWinLoss.
 * @param {Array<{uci: string, p: number}>} pol most likely first
 * @param {{temp?: number, floor?: number}} tier
 * @param {() => number} rng
 * @param {((uci: string) => number|null)|null} styleOf
 * @param {string[]} [free] freeTakes() of the position: on a rung drawn
 *   hotter than its band (temp > 1, the low rungs), a free queen or rook
 *   (on a `freeMinor` rung, a free knight or bishop too) is taken whatever
 *   the draw said — see freeTakes
 * @returns {string|null}
 */
export function pickHuman(pol, tier, rng, styleOf, free, ply) {
  if (!pol || !pol.length) return null;
  // 25.4: the draw runs first either way, so the generator advances the same
  // and a game without a hung major piece is the game it always was
  const uci = draw(pol, tier, rng, styleOf, ply);
  if (!free || !free.length || !((tier.temp || 1) > 1 || tier.slip) || free.includes(uci)) return uci;
  return free.find((u) => pol.some((r) => r.uci === u)) || uci;
}

function draw(pol, tier, rng, styleOf, ply) {
  let rows = pol.filter((r) => r.p >= (tier.floor || 0.01));
  if (!rows.length) rows = pol.slice(0, 1);
  // 28.0 M3: natural opening diversity on low-temp Maia rungs during the first
  // 6 plies, restricted to mainstream human moves (p >= 0.12) so opponents
  // vary their openings without ever injecting blunders.
  let temp = tier.temp || 1;
  if (ply != null && ply >= 0 && ply < 6 && temp < 1.15) {
    const main = rows.filter((r) => r.p >= 0.12);
    if (main.length >= 2) { rows = main; temp = 1.15; }
  }
  const inv = 1 / Math.max(0.05, temp);
  const w = rows.map((r) => Math.pow(r.p, inv));
  let x = rng() * w.reduce((a, b) => a + b, 0), drawn = rows[rows.length - 1];
  for (let i = 0; i < rows.length; i++) { x -= w[i]; if (x <= 0) { drawn = rows[i]; break; } }
  if (!styleOf) return drawn.uci;
  let best = drawn, bestS = styleOf(drawn.uci);
  if (bestS == null) bestS = -Infinity;
  for (const r of rows) {
    if (r.p < Math.max(0.05, drawn.p / 2)) continue;
    const sc = styleOf(r.uci);
    if (sc != null && sc > bestS) { best = r; bestS = sc; }
  }
  return best.uci;
}

/**
 * 25.4: the captures of an enemy queen or rook that cost nothing — after the
 * capture nothing can take back on that square, and the opponent has no mate
 * in one. A hot draw (a low rung, temp 4–5) spreads its weight so wide that
 * it often walked past a queen hung for nothing — the one
 * blunder of the opponent's that every beginner sees, and the bot missing it
 * read as broken, not as weak. A defended piece, or a capture that loses to
 * mate, is left to the draw: that is where a beginner's misses are real.
 *
 * 27.0 (review-26.0 §5.4): `minor` — the two lowest rungs (`tier.freeMinor`)
 * take a knight or bishop hung for nothing too: a walkthrough had 皮普 walk
 * past two totally free bishops out of five pieces left hanging on purpose.
 * @param {boolean} [minor] knights and bishops as well
 * @returns {string[]} UCI, the most valuable piece first
 */
const WORTH = { q: 9, r: 5, b: 3, n: 3 };
export function freeTakes(fen, Chess, minor) {
  const out = [];
  let g;
  try { g = new Chess(fen); } catch (_) { return out; }
  const caps = g.moves({ verbose: true }).filter((m) => m.captured === "q" || m.captured === "r" || (minor && (m.captured === "b" || m.captured === "n")))
    .sort((a, b) => WORTH[b.captured] - WORTH[a.captured]);
  for (const m of caps) {
    g.move(m);
    const replies = g.moves({ verbose: true });
    const safe = !replies.some((r) => r.to === m.to) && !replies.some((r) => { g.move(r); const mate = g.in_checkmate(); g.undo(); return mate; });
    g.undo();
    if (safe) out.push(m.from + m.to + (m.promotion || ""));
  }
  return out;
}

/** The moves a guarded rung asks Stockfish about: what the draw could play, at most eight. */
export function guardMoves(pol) {
  const rows = pol.filter((r) => r.p >= 0.01).slice(0, 8);
  return (rows.length ? rows : pol.slice(0, 1)).map((r) => r.uci);
}

/**
 * The guard (`tier.guard`, centipawns): since 37.0 the nine strongest rungs Maia plays
 * are stronger than any of its nets on its own (the 13.0 calibration: the
 * 1900 net drawn at temperature 0.35 measured ~1680 on the ladder), so they
 * drop, before the draw, the moves a shallow full-strength look scores more
 * than `guard` below the best of them — the person's move, without the
 * blunders a player of that rating would see. `scores`: uci → centipawns
 * from the side to move (a MultiPV search restricted to guardMoves).
 * @returns {Array<{uci: string, p: number}>} the moves kept, most likely first
 */
export function guardPolicy(pol, scores, guard) {
  let best = -Infinity;
  for (const s of scores.values()) if (s != null && s > best) best = s;
  if (!Number.isFinite(best)) return pol;
  const kept = pol.filter((r) => scores.has(r.uci) && scores.get(r.uci) != null && scores.get(r.uci) >= best - guard);
  return kept.length ? kept : pol;
}

/** 32.0: the moves a `slip` rung has scored: what a person might play here, at most fourteen. */
const SLIP_FLOOR = 0.002, SLIP_MOVES = 14;
export function slipMoves(pol) {
  const rows = pol.filter((r) => r.p >= SLIP_FLOOR).slice(0, SLIP_MOVES);
  return (rows.length ? rows : pol.slice(0, 1)).map((r) => r.uci);
}

/** win % of a score from its mover's side — review.js's curve, which a worker chunk does not carry */
const winOf = (cp) => 100 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp))));

/** Has the side not to move only its king, or its king and pawns? */
function noPieces(fen) {
  const [men, turn] = fen.split(" ");
  return !(turn === "w" ? /[qrbn]/ : /[QRBN]/).test(men);
}

/**
 * 32.0: weaker the way people are weaker.
 *
 * A rung under 1100 was the 1100 net with its distribution flattened
 * (`temp` 4–6): weak because it drew moves nobody plays. Here each move's
 * chance is the person's own, times e^(slip × what the move gives away in
 * win %): the mistakes 1100 players do make, made more often. Of all the ways
 * to give away that much a move, it is the one closest to the net's own
 * distribution (least relative entropy). Measured on 400 positions of the
 * 1100 band, as the rungs play: the person's own move 26–39% of the time
 * against 18–31% (docs/review-32.0.md §5).
 * @param {Array<{uci: string, p: number}>} pol
 * @param {Map<string, number|null>} scores uci → centipawns or mate score, from the side to move
 * @param {number} slip how strongly a loss is favoured, per win-% point
 * @param {string} [fen] the position: 42.1, against a bare king (or a king and
 *   pawns) the net's own odds stand. In a won ending the one way to give much
 *   away is stalemate — 100% to 50% — and at 皮普's slip that made it 22 times
 *   as likely: the lowest three rungs won queen against king 18–35% of the
 *   time. People of 400–650 win it 63% and stalemate 31% (docs/v42-1-plan.md);
 *   the net asked for that band, left alone, does the same.
 */
export function slipPolicy(pol, scores, slip, fen) {
  if (fen && noPieces(fen)) return pol;
  const rows = pol.filter((r) => scores.get(r.uci) != null);
  if (!rows.length) return pol;
  const best = Math.max(...rows.map((r) => winOf(scores.get(r.uci))));
  const out = rows.map((r) => ({ uci: r.uci, p: r.p * Math.exp(slip * (best - winOf(scores.get(r.uci)))) }));
  const sum = out.reduce((n, r) => n + r.p, 0);
  return out.map((r) => ({ uci: r.uci, p: r.p / sum })).sort((a, b) => b.p - a.p);
}
