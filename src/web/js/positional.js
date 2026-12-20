/**
 * 30.0: what a quiet mistake changed on the board — the coach's reasons
 * beyond tactics and material.
 *
 * Through 29.0 a mistake with no tactic and no material in its line was
 * explained as 「更好的是 X」 and nothing else — 40% of the coach's sentences
 * on the measured corpus (docs/measured.json coachCoverage). Most such moves
 * lose something a player can see once it is named: the square of a pawn,
 * the opposition, a passed pawn, the right to castle, the pawns in front of
 * the king, an outpost, a pawn left isolated or doubled.
 *
 * **Nothing here guesses either** (explain.js's rule). A fact is said only
 * when it is true on the board after the move played and *false* after the
 * engine's better move from the same position — so it is a difference the
 * choice made, not a feature the position already had. Each is a plain
 * predicate on the squares (a pawn's square, a passed pawn, castling rights
 * in the FEN), not an evaluation; where no predicate separates the two moves
 * the sentence stays 「更好的是 X」. Middlegame structure is said only
 * between two quiet moves (no capture, no check): beside a capture, a pawn
 * fact is true and rarely the point. Rook-ending technique (Philidor, Lucena)
 * is left out on purpose: whether a defence is the drawing one depends on
 * more than any short predicate here could prove.
 *
 * Pure: FENs and SAN in, a record out; no DOM, no engine, no dictionary.
 * @module positional
 */

const FILES = "abcdefgh";

/** {type, color, f, r} for every man; f 0–7 = a–h, r 1–8 */
function men(g) {
  const out = [];
  g.board().forEach((row, i) => row.forEach((p, f) => { if (p) out.push({ type: p.type, color: p.color, f, r: 8 - i }); }));
  return out;
}

/** a rank counted from `c`'s own side: 1 is its back rank */
const rel = (c, r) => (c === "w" ? r : 9 - r);

/** Is the pawn `p` passed — no enemy pawn ahead of it on its own or a neighbouring file? */
function passed(p, all) {
  return !all.some((q) => q.type === "p" && q.color !== p.color && Math.abs(q.f - p.f) <= 1 && rel(p.color, q.r) > rel(p.color, p.r));
}

/** The pawn facts of one side: passed pawns' files, isolated and doubled files. */
function pawnFacts(all, c) {
  const ps = all.filter((m) => m.type === "p" && m.color === c);
  const files = new Set(ps.map((p) => p.f));
  const passers = ps.filter((p) => passed(p, all));
  const iso = [...files].filter((f) => !files.has(f - 1) && !files.has(f + 1));
  const dbl = [...files].filter((f) => ps.filter((p) => p.f === f).length > 1);
  return { passers, iso, dbl };
}

const kingOf = (all, c) => all.find((m) => m.type === "k" && m.color === c);
const cheb = (a, f, r) => Math.max(Math.abs(a.f - f), Math.abs(a.r - r));

/**
 * The enemy passed pawn `c`'s king cannot catch with the pawn's side to move
 * (the rule of the square), or null. Pure pawn endings only: a piece anywhere
 * can stop a pawn the king cannot.
 */
function outrun(all, c) {
  if (all.some((m) => m.type !== "k" && m.type !== "p")) return null;
  const k = kingOf(all, c);
  if (!k) return null;
  for (const p of pawnFacts(all, c === "w" ? "b" : "w").passers) {
    const pr = rel(p.color, p.r);
    const d = pr === 2 ? 5 : 8 - pr;
    const promo = p.color === "w" ? 8 : 1;
    // its own path clear: a pawn blocked by a man is not running anywhere
    const blocked = all.some((m) => m.f === p.f && (p.color === "w" ? m.r > p.r : m.r < p.r));
    if (!blocked && cheb(k, p.f, promo) > d) return p;
  }
  return null;
}

/** Does `c` hold the direct opposition, the other side to move? K+P endings with at most two pawns. */
function opposition(all, c) {
  if (all.some((m) => m.type !== "k" && m.type !== "p") || all.filter((m) => m.type === "p").length > 2) return false;
  const a = kingOf(all, c), b = kingOf(all, c === "w" ? "b" : "w");
  if (!a || !b) return false;
  return (a.f === b.f && Math.abs(a.r - b.r) === 2) || (a.r === b.r && Math.abs(a.f - b.f) === 2);
}

/**
 * 31.0: can `c`'s pieces go after a king at all? A queen, or two pieces one
 * of them a minor. A pawn moved in front of a king in a rook ending (h4 for
 * luft) weakens nothing anyone can reach — it was said as a weakened shield.
 */
function canAttackKing(all, c) {
  const pcs = all.filter((m) => m.color === c && m.type !== "k" && m.type !== "p");
  return pcs.some((m) => m.type === "q") || (pcs.length >= 2 && pcs.some((m) => m.type === "n" || m.type === "b"));
}

/** `c`'s pawns on the three files around its king, on its 2nd and 3rd ranks — when the king sits on a wing of its back rank. */
function shield(all, c) {
  if (!canAttackKing(all, c === "w" ? "b" : "w")) return -1;
  const k = kingOf(all, c);
  if (!k || rel(c, k.r) !== 1 || (k.f > 2 && k.f < 5)) return -1;
  return all.filter((m) => m.type === "p" && m.color === c && Math.abs(m.f - k.f) <= 1 && rel(c, m.r) >= 2 && rel(c, m.r) <= 3).length;
}

/** Does the piece `m` attack (f, r) on this board (sliders stop at the first man)? */
function hits(all, m, f, r) {
  const df = f - m.f, dr = r - m.r, adf = Math.abs(df), adr = Math.abs(dr);
  if (!adf && !adr) return false;
  if (m.type === "n") return adf * adr === 2;
  if (m.type === "k") return adf <= 1 && adr <= 1;
  if (m.type === "p") return adf === 1 && dr === (m.color === "w" ? 1 : -1);
  const line = adf === 0 || adr === 0, diag = adf === adr;
  if (!((m.type === "r" && line) || (m.type === "b" && diag) || (m.type === "q" && (line || diag)))) return false;
  const sf = Math.sign(df), sr = Math.sign(dr);
  for (let i = 1; i < Math.max(adf, adr); i++) if (all.some((x) => x.f === m.f + sf * i && x.r === m.r + sr * i)) return false;
  return true;
}

/**
 * Is the knight on (f, r) on an outpost: in the other half, guarded by a
 * pawn, out of reach of every enemy pawn — and (31.0) of every enemy piece:
 * none attacks the square, so none can take or trade itself for the knight
 * there. A d5 the knight on f6 already hits was called an outpost.
 */
function outpost(all, n) {
  const rr = rel(n.color, n.r);
  if (rr < 4 || rr > 6) return false;
  const back = n.color === "w" ? -1 : 1;
  const guarded = all.some((m) => m.type === "p" && m.color === n.color && Math.abs(m.f - n.f) === 1 && m.r === n.r + back);
  const chased = all.some((m) => m.type === "p" && m.color !== n.color && Math.abs(m.f - n.f) === 1 && rel(n.color, m.r) > rr);
  if (!guarded || chased) return false;
  return !all.some((m) => m.color !== n.color && m.type !== "p" && hits(all, m, n.f, n.r));
}

const rights = (fen, c) => { const s = fen.split(" ")[2] || "-"; return c === "w" ? /[KQ]/.test(s) : /[kq]/.test(s); };

/**
 * The positional fact that separates the move played from the better one.
 * @param {string} fen the position before the mistake
 * @param {string} played the move played (SAN)
 * @param {string} better the engine's better move (SAN)
 * @param {Function} Chess the rules engine
 * @returns {null|{kind: string, file?: string, sq?: string}}
 *   kind: square | opposition | passer | ownPasser | castle | shield | outpost | isolated | doubled
 *     | develop | openFile | seventh | kingCentre (31.0)
 */
export function positionalFact(fen, played, better, Chess) {
  if (!fen || !played || !better || played === better) return null;
  let gp, gb, mp, mb;
  try {
    gp = new Chess(fen); gb = new Chess(fen);
    mp = gp.move(played); mb = gb.move(better);
  } catch (_) { return null; }
  if (!mp || !mb) return null;
  const me = mp.color, them = me === "w" ? "b" : "w";
  const P = men(gp), B = men(gb);
  const file = (p) => FILES[p.f];

  // a capture or a check makes the position about something else (measured:
  // every structure fact said beside a capturing better move was true and not
  // the point) — so the better move is quiet and neither move checks.
  // 31.0: the endings' facts too: the square and the opposition assume the
  // other side simply moves next — after c7+ it must answer the check, and
  // the pawn the king "cannot catch" never gets its move
  if (mb.captured || /[+#]/.test(mb.san) || /[+#]/.test(mp.san)) return null;

  // endings first: a king outside the square, the opposition given away
  // (the opposition only between two quiet moves: a capture changes the count)
  const lost = outrun(P, me);
  if (lost && !outrun(B, me)) return { kind: "square", file: file(lost) };
  if (!mp.captured && opposition(B, me) && !opposition(P, me)) return { kind: "opposition" };

  // the rest are middlegame structure, on quiet moves on both sides only —
  // except that a pawn's file changes only by a capture, so an isolated or
  // doubled pawn is said of a played capture beside a quiet better move
  const structure = () => {
    const mpf = pawnFacts(P, me), mbf = pawnFacts(B, me);
    const isoNew = mpf.iso.find((f) => !mbf.iso.includes(f));
    if (isoNew != null && mpf.iso.length > mbf.iso.length) return { kind: "isolated", file: FILES[isoNew] };
    const dblNew = mpf.dbl.find((f) => !mbf.dbl.includes(f));
    if (dblNew != null && mpf.dbl.length > mbf.dbl.length) return { kind: "doubled", file: FILES[dblNew] };
    return null;
  };
  if (mp.captured) return structure();

  // passed pawns: one given to the opponent, one not made for yourself
  const tp = pawnFacts(P, them), tb = pawnFacts(B, them);
  const given = tp.passers.find((p) => !tb.passers.some((q) => q.f === p.f && q.r === p.r));
  if (given && tp.passers.length > tb.passers.length) return { kind: "passer", file: file(given) };
  const mpf = pawnFacts(P, me), mbf = pawnFacts(B, me);
  const made = mbf.passers.find((p) => !mpf.passers.some((q) => q.f === p.f));
  if (made && mbf.passers.length > mpf.passers.length && mb.piece === "p") return { kind: "ownPasser", file: file(made) };

  // the king: castling rights thrown away, its pawn cover pushed
  if (rights(fen, me) && !rights(gp.fen(), me) && rights(gb.fen(), me) && !/O-O/.test(mp.san)) return { kind: "castle" };
  const sp = shield(P, me), sb = shield(B, me);
  if (mp.piece === "p" && sp >= 0 && sb >= 0 && sp < sb) return { kind: "shield" };

  // a knight's outpost the better move takes and the played one does not
  const nb = mb.piece === "n" && B.find((m) => m.type === "n" && m.color === me && FILES[m.f] + m.r === mb.to);
  const np = mp.piece === "n" && P.find((m) => m.type === "n" && m.color === me && FILES[m.f] + m.r === mp.to);
  if (nb && outpost(B, nb) && !(np && outpost(P, np))) return { kind: "outpost", sq: mb.to };

  // 31.0 §5.1: three quiet-only facts, each a predicate on the squares
  return activity(fen, gp, mp, mb, P, B, me);
}

/** a minor piece still on the square it started on */
const HOME = { w: { b1: "n", g1: "n", c1: "b", f1: "b" }, b: { b8: "n", g8: "n", c8: "b", f8: "b" } };
const homeMinors = (all, c) => all.filter((m) => m.color === c && HOME[c][FILES[m.f] + m.r] === m.type).length;
/** non-pawn material, both sides (game-misses.js's ending is 26 and under) */
const npm = (all) => all.reduce((n, m) => n + ({ q: 9, r: 5, b: 3, n: 3 }[m.type] || 0), 0);
/** a file with no pawn of either colour on it */
const openFile = (all, f) => !all.some((m) => m.type === "p" && m.f === f);
/** the king's distance from the four centre squares */
const fromCentre = (k) => Math.max(Math.min(Math.abs(k.f - 3), Math.abs(k.f - 4)), Math.min(Math.abs(k.r - 4), Math.abs(k.r - 5)));

/**
 * 31.0 §5.1: piece activity, said only when the predicate holds after the
 * better move and not after the played one, both quiet:
 *   develop   — in the opening (move ≤ 12), the better move brings a knight
 *               or bishop off its starting square, the played one moves a
 *               piece already out, the queen, the king's rook or a wing pawn
 *               while two or more minor pieces still stand at home
 *   openFile  — the better move puts a rook on a file with no pawns, where
 *               no rook of the player stood; the played move is not a rook
 *               move to an open file
 *   seventh   — the better move puts a rook on the 7th (the 2nd for Black)
 *               with the enemy king on the back rank or an enemy pawn on
 *               the 7th; the played one does not
 *   kingCentre — an ending (queens off, non-pawn material ≤ 16): the better
 *               move is the king's, nearer the centre, the king two or more
 *               squares from it; the played move is not a king move
 * Measured on the coach corpus before it was kept (docs/review-31.0-*.md).
 */
function activity(fen, gp, mp, mb, P, B, me) {
  const them = me === "w" ? "b" : "w";
  const no = Number(fen.split(" ")[5]) || 1;
  const fromHome = (m) => HOME[me][m.from] === m.piece;
  if (no <= 12 && fromHome(mb) && !fromHome(mp) && mp.san.indexOf("O-O") < 0 && homeMinors(P, me) >= 2
    && (mp.piece === "q" || mp.piece === "r" || mp.piece === "k" || (mp.piece === "p" && /^[abgh]/.test(mp.from))
      || ((mp.piece === "n" || mp.piece === "b") && !HOME[me][mp.from]))) {
    return { kind: "develop", sq: mb.to };
  }
  const myRooks = (all) => all.filter((m) => m.type === "r" && m.color === me);
  const rel7 = me === "w" ? 7 : 2, back = me === "w" ? 8 : 1;
  if (mb.piece === "r") {
    const f = FILES.indexOf(mb.to[0]), r = Number(mb.to[1]);
    const before = new Set(myRooks(P).filter((m) => !(mp.piece === "r" && FILES[m.f] + m.r === mp.to)).map((m) => m.f));
    const playedOpen = mp.piece === "r" && openFile(P, FILES.indexOf(mp.to[0]));
    if (mb.from[0] !== mb.to[0] && openFile(B, f) && !before.has(f) && !playedOpen && npm(B) > 16) return { kind: "openFile", file: FILES[f] };
    const ek = kingOf(B, them);
    const target = (ek && ek.r === back) || B.some((m) => m.type === "p" && m.color === them && m.r === rel7);
    const playedSeventh = mp.piece === "r" && Number(mp.to[1]) === rel7;
    if (r === rel7 && Number(mb.from[1]) !== rel7 && target && !playedSeventh) return { kind: "seventh" };
  }
  if (mb.piece === "k" && mp.piece !== "k" && !P.some((m) => m.type === "q") && npm(P) <= 16) {
    const kp = kingOf(P, me), kb = kingOf(B, me);
    if (kp && kb && fromCentre(kp) >= 2 && fromCentre(kb) < fromCentre(kp)) return { kind: "kingCentre" };
  }
  return null;
}

export const ChessPositional = { positionalFact };
