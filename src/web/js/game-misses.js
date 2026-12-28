/**
 * One analysed game of the player's, read as the mistakes they made in it.
 *
 * 27.0 §5.3: the diagnosis (library.js diagnose) and the learner model
 * (learner.js) must count the same mistakes in the same games — 「诊断与今天
 * 同数」. Both read a game through this one routine, so there is no second
 * opinion on which moves were the player's, which of them were ? or ??, and
 * what motif caught them.
 *
 * Two shapes of evidence, the same answer:
 *   * a move-by-move pass (`an.tags`, an imported game's, or a 本机 game whose
 *     pass analysis-store.js still keeps): the player's plies are counted off
 *     the tags, the ? and ?? among them are the mistakes, and the motif is the
 *     library's `motifs[i]` or, for a 本机 game, the record's `mx`;
 *   * no pass on file, but the record's `mx` (27.0 §5.1, library-local.js
 *     localAnalysis hangs it on `an`): the mistakes are mx itself and the
 *     player's moves are counted off the game's length.
 * Neither (a record from before 27.0 that the store no longer keeps a pass
 * for): null — not "a clean game", just no evidence.
 *
 * Pure, like library.js, which it was carved from (startOf, phaseOf). First-paint
 * code: library.js imports it.
 * @module game-misses
 */

/**
 * 40.0: the rule a game's mistakes were classed by (`mv` beside `mx` and
 * `motifs`; none before 40.0, which had no class for what follows). A count
 * of one of NEW_KINDS over games classed by the old rule reads low, so
 * nothing compares or totals one across them.
 */
export const MX_RULE = 2;
export const NEW_KINDS = ["drop", "win", "missMate", "tempo", "mateThreat"];

/** Phase boundaries by full-move number, for the per-phase split (library.js's since 7.0). */
export const OPENING_UNTIL = 12;
export const MIDDLE_UNTIL = 32;

/**
 * 30.0: an ending is a material fact, not a move number — queens off and a
 * rook and minor piece each at move 20 is an ending; a full board at move 40
 * is not. Non-pawn material (Q 9, R 5, B/N 3, both sides) at or under this
 * is the end: two rooks and a minor piece each is 26.
 */
export const END_MATERIAL = 26;
const NPM = { q: 9, r: 5, b: 3, n: 3 };
const LETTER = { o: "opening", m: "middle", e: "end" };

/**
 * The phase of a position, as one letter (o / m / e): the end by material,
 * the opening by move number (OPENING_UNTIL), the middle otherwise. The
 * analysis pass writes one per ply (`an.ph`, library-ui.js libRecord).
 */
export function phaseLetter(fen) {
  const [board = "", , , , , no] = String(fen || "").split(" ");
  let npm = 0;
  for (const ch of board) npm += NPM[ch.toLowerCase()] || 0;
  if (npm <= END_MATERIAL) return "e";
  return (Number(no) || 1) <= OPENING_UNTIL ? "o" : "m";
}

/**
 * The phase a full-move number falls in — or, when the pass recorded it
 * (`letter`, from `an.ph`), the phase the position was in.
 */
export function phaseOf(moveNo, letter) {
  if (letter && LETTER[letter]) return LETTER[letter];
  if (moveNo <= OPENING_UNTIL) return "opening";
  if (moveNo <= MIDDLE_UNTIL) return "middle";
  return "end";
}

/**
 * Where a game's ply 0 sits: who played it, and what move number it was —
 * read off a `[SetUp]`/`[FEN]` start (library.js's own reasons: a study or an
 * endgame begins at Black's move 30 as often as at White's move 1).
 * @returns {{first: "w"|"b", moveNo: number}}
 */
export function startOf(g) {
  const fen = typeof (g && g.fen) === "string" ? g.fen.trim() : "";
  if (!fen) return { first: "w", moveNo: 1 };
  const parts = fen.split(/\s+/);
  const n = Number(parts[5]);
  return {
    first: parts[1] === "b" ? "b" : "w",
    moveNo: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1,
  };
}

/**
 * The player's moves in one analysed game, and the ? / ?? among them.
 * @param {object} g a library entry (imported, or 本机 with its `an`)
 * @returns {{moves: number, miss: Array<{ply: number, moveNo: number, motif: string|null}>}|null}
 */
export function missesOf(g) {
  const an = g && g.an;
  if (!an || !g.side) return null;
  const tags = Array.isArray(an.tags) ? an.tags : [];
  const mx = Array.isArray(an.mx) ? an.mx.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && x[0] >= 0) : null;
  const s = startOf(g), other = s.first === "w" ? "b" : "w";
  const mine = (i) => (i % 2 === 0 ? s.first : other) === g.side;
  // a move number advances on White's ply, so a game opening at "1…" puts
  // Black's ply 0 and White's ply 1 in the same move
  const moveNo = (i) => s.moveNo + Math.floor((i + (s.first === "b" ? 1 : 0)) / 2);
  const motifAt = new Map((mx || []).map((x) => [x[0], typeof x[1] === "string" && x[1] ? x[1] : null]));
  const out = { moves: 0, miss: [], kinds: an.mv >= MX_RULE };
  const plies = tags.length || (mx ? Number(g.plies) || 0 : 0);
  for (let i = 0; i < plies; i++) {
    if (!mine(i)) continue;
    out.moves++;
    if (tags.length ? tags[i] === "?" || tags[i] === "??" : motifAt.has(i)) {
      out.miss.push({ ply: i, moveNo: moveNo(i), ph: typeof an.ph === "string" ? an.ph[i] || null : null,
        motif: (g.motifs && g.motifs[i]) || motifAt.get(i) || null });
    }
  }
  return out.moves ? out : null;
}
