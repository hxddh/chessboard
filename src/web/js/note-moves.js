/**
 * 31.0 §4.3: the moves a classic's note names, made into things to press.
 *
 * The forty games' notes (classics.js and the thirty of classics-more.js, in
 * three languages) quote moves in plain numbered SAN — 「27.Nxc3 吃兵。到
 * 29.Rxc3 为止……」, 「17...Kxd8 18.Qxb8」. Measured over the Chinese notes:
 * 251 such runs, 235 of them the game's own moves and 16 a line the game did
 * not take, every one legal from the position its move number names
 * (scripts/test-classics.mjs holds that for all three languages). So a run
 * is either
 *   main — the game's moves: pressing it goes to the last of them;
 *   line — a variation: pressing it steps the line on the board (a pinned
 *          preview, the engine line's own mechanism) and 回到主线 lets go.
 * A run that is not legal from where its number says is left as text: the
 * note is still read, nothing pretends to be a move.
 *
 * Pure: text and the game's SAN in, segments out.
 * @module note-moves
 */

const SAN = "(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8]|O-O-O|O-O)(?:=[QRBN])?[+#]?[!?]*";
/** a numbered move, then any further moves (numbered or not) after a space */
const RUN = new RegExp("(\\d+)\\.(\\.\\.|…)?\\s?(" + SAN + ")((?:\\s+(?:\\d+\\.(?:\\.\\.|…)?\\s?)?" + SAN + ")*)", "g");
const TOKEN = new RegExp("(?:\\d+\\.(?:\\.\\.|…)?\\s?)?(" + SAN + ")", "g");
const bare = (s) => s.replace(/[!?]+$/, "");
const same = (a, b) => !!a && !!b && bare(a).replace(/[+#]$/, "") === bare(b).replace(/[+#]$/, "");

/**
 * @param {string} text the note
 * @param {string[]} main the game's moves, SAN
 * @param {Function} Chess the rules
 * @returns {Array<{text: string, ply0?: number, sans?: string[], fen?: string, main?: boolean}>}
 *   a run carries `ply0` (the plies before its first move), its `sans`, the
 *   `fen` it starts from, and whether it is the game's own (`main`)
 */
export function noteSegments(text, main, Chess) {
  const out = [];
  const src = String(text || "");
  let last = 0;
  for (const m of src.matchAll(RUN)) {
    const ply0 = (Number(m[1]) - 1) * 2 + (m[2] ? 1 : 0);
    if (ply0 < 0 || ply0 > main.length) continue;
    // the moves and where each ends in the run; a run is cut before the first
    // that is not legal (「13.hxg6 g6 のポーン」: g6 there is a square, not a move)
    const toks = [];
    for (const t of m[0].matchAll(TOKEN)) toks.push({ san: bare(t[1]), end: t.index + t[0].length });
    const g = new Chess();
    for (let i = 0; i < ply0; i++) g.move(main[i]);
    const fen = g.fen();
    const sans = [];
    let own = true, end = 0;
    for (const tk of toks) {
      const mv = g.move(tk.san, { sloppy: true });
      if (!mv) break;
      if (!same(main[ply0 + sans.length], mv.san)) own = false;
      sans.push(mv.san);
      end = tk.end;
    }
    if (!sans.length) continue;
    if (m.index > last) out.push({ text: src.slice(last, m.index) });
    out.push({ text: m[0].slice(0, end), ply0, sans, fen, main: own });
    last = m.index + end;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out;
}

export const ChessNoteMoves = { noteSegments };
