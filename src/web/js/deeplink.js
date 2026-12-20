/**
 * 30.0: chessboard: links — what another program (a script, a browser, an
 * agent, the command line) may ask this app to show, and the check that
 * nothing it shows was not asked for and legal.
 *
 *   chessboard://open?fen=<FEN>&moves=<moves>&ply=<n>&arrows=<list>&view=<view>
 *
 *   fen     the start position (FEN, percent-encoded); the standard start without it
 *   moves   SAN or UCI, separated by spaces or commas, played in order from it
 *   ply     the position to show: 0 is the start, the default is the last
 *   arrows  e2e4,g1f3:r — from-to squares, a colour after a colon (g r y b;
 *           green without one), drawn on the position shown
 *   view    board (the default: the game on the board) or review (the board,
 *           with the review run on the moves)
 *
 * The launch flags --fen= --moves= --ply= --arrows= --view= are the same
 * fields (main.zig makes them into one of these links), and --pgn=<file>
 * opens a file the way a double-click does.
 *
 * Every move is played before anything is shown: one that is illegal,
 * unreadable, or past the limits refuses the whole link, with the field that
 * failed, and the board is left as it was. `+` is a character (SAN's check),
 * never a space: the query is read by hand, not by URLSearchParams.
 *
 * Pure: the page turns the result into a PGN (linkPgn) and opens it through
 * the same import as a file, so a link is undone, saved and reviewed like one.
 * @module deeplink
 */

export const LINK_MAX = 8192;
export const MOVES_MAX = 600;
export const ARROWS_MAX = 16;
export const VIEWS = ["board", "review"];
const COLOURS = { g: "G", r: "R", y: "Y", b: "B" };
const UCI = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;
const ARROW = /^([a-h][1-8])([a-h][1-8])(?::([gryb]))?$/i;

/** The query's fields, decoded; null when it is not one. */
function fields(query) {
  const out = {};
  for (const part of query.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const k = eq < 0 ? part : part.slice(0, eq);
    let v;
    try { v = decodeURIComponent(eq < 0 ? "" : part.slice(eq + 1)); } catch (_) { return null; }
    if (Object.prototype.hasOwnProperty.call(out, k)) return null;
    out[k] = v;
  }
  return out;
}

/**
 * Read and check a link.
 * @param {string} link
 * @param {Function} Chess the chess.js constructor
 * @returns {{ok: true, fen: string|null, sans: string[], ply: number,
 *   arrows: Array<{from: string, to: string, color: string}>, view: string}
 *   | {ok: false, field: string}}
 */
export function parseLink(link, Chess) {
  const bad = (field) => ({ ok: false, field });
  if (typeof link !== "string" || link.length > LINK_MAX) return bad("link");
  const m = /^chessboard:(?:\/\/)?\/?open\/?(?:\?(.*))?$/i.exec(link.trim());
  if (!m) return bad("link");
  const f = fields(m[1] || "");
  if (!f) return bad("link");
  for (const k of Object.keys(f)) if (!["fen", "moves", "ply", "arrows", "view"].includes(k)) return bad(k);

  let g;
  const fen = f.fen ? f.fen.trim().replace(/\s+/g, " ") : null;
  // chess.js takes a board without kings; a game cannot start from one
  const board = fen ? fen.split(" ")[0] : "";
  if (fen && (board.split("K").length !== 2 || board.split("k").length !== 2)) return bad("fen");
  try { g = fen ? new Chess(fen) : new Chess(); } catch (_) { return bad("fen"); }
  if (!g || (fen && g.fen().split(" ").slice(0, 4).join(" ") !== fen.split(" ").slice(0, 4).join(" "))) return bad("fen");
  // 31.0 (P3): the position as the rules engine writes it — the move counters
  // a link carried ("x", "-3", missing) never reach the PGN's [FEN] tag
  const start = fen ? g.fen() : null;

  const words = (f.moves || "").split(/[\s,]+/).filter(Boolean);
  if (words.length > MOVES_MAX) return bad("moves");
  const sans = [];
  for (const w of words) {
    let mv = null;
    const u = UCI.exec(w);
    try { mv = u ? g.move({ from: u[1], to: u[2], promotion: u[3] }) : g.move(w); } catch (_) { mv = null; }
    if (!mv) return bad("moves");
    sans.push(mv.san);
  }

  let ply = sans.length;
  if (f.ply != null && f.ply !== "" && f.ply !== "end") {
    if (!/^\d{1,4}$/.test(f.ply) || Number(f.ply) > sans.length) return bad("ply");
    ply = Number(f.ply);
  }

  const arrows = [];
  for (const a of (f.arrows || "").split(",").filter(Boolean)) {
    const x = ARROW.exec(a.trim());
    if (!x || x[1] === x[2] || arrows.length >= ARROWS_MAX) return bad("arrows");
    arrows.push({ from: x[1].toLowerCase(), to: x[2].toLowerCase(), color: COLOURS[(x[3] || "g").toLowerCase()] });
  }

  const view = f.view ? f.view.toLowerCase() : "board";
  if (!VIEWS.includes(view)) return bad("view");
  return { ok: true, fen: start, sans, ply, arrows, view };
}

/**
 * The link as a PGN the app's own import reads: [SetUp]/[FEN] when it starts
 * elsewhere, the moves, and the arrows as a `[%cal]` on the position shown.
 * @param {object} p what parseLink returned (ok)
 */
export function linkPgn(p) {
  const tags = [["Event", "Link"], ["Site", "chessboard:"], ["Result", "*"]];
  if (p.fen) tags.push(["SetUp", "1"], ["FEN", p.fen]);
  const cal = p.arrows.length ? "{[%cal " + p.arrows.map((a) => a.color + a.from + a.to).join(",") + "]}" : "";
  const black = p.fen ? p.fen.split(" ")[1] === "b" : false;
  let no = p.fen ? Number(p.fen.split(" ")[5]) || 1 : 1;
  const parts = [];
  if (p.ply === 0 && cal) parts.push(cal);
  p.sans.forEach((san, i) => {
    const whiteToMove = (i % 2 === 0) !== black;
    if (whiteToMove) parts.push(no + ". " + san);
    else parts.push(i === 0 ? no + "... " + san : san);
    if (!whiteToMove) no++;
    if (i + 1 === p.ply && cal) parts.push(cal);
  });
  parts.push("*");
  return tags.map(([k, v]) => "[" + k + ' "' + v + '"]').join("\n") + "\n\n" + parts.join(" ") + "\n";
}

export const ChessDeepLink = { LINK_MAX, MOVES_MAX, ARROWS_MAX, VIEWS, parseLink, linkPgn };
