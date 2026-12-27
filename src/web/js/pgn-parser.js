/**
 * PGN import/export — tokenizer, parser and serializer, no DOM.
 *
 * chess.js's `load_pgn` was the importer until now, and it drops everything a
 * study contains: variations, NAGs, `;` comments, and it fails outright on
 * shapes that real files have (`0-0` with zeros, a `;` comment containing
 * `?`, headers with no blank line before the moves — see docs/v6-plan.md
 * §1.2). chess.js stays the only judge of legality; this module owns the text.
 *
 * Text goes through one tokenizer with byte offsets, so an error can name
 * the line and column, and `splitGames` uses the same tokens instead of a
 * regex on `[Event` — a file whose games lack that tag still splits.
 *
 * Node shape (shared with game-tree.js):
 *   { san, from, to, promotion, fen, comment, nags, shapes, children }
 * `shapes` holds lichess `[%cal]` arrows and `[%csl]` circles parsed out of
 * the comment; `[%clk]` / `[%eval]` stay in the comment text verbatim.
 * @module pgn-parser
 */
import { Chess } from "./chess.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const RESULTS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);
/** Seven Tag Roster, in the order the standard says it is written. */
const STR = ["Event", "Site", "Date", "Round", "White", "Black", "Result"];
/** move suffix annotations → NAG number (PGN standard §10) */
const SUFFIX_NAG = { "!": 1, "?": 2, "!!": 3, "??": 4, "!?": 5, "?!": 6 };
/** a tag pair, sticky: matched at lastIndex in the whole text (30.0) */
const TAG_RE = /\[\s*([A-Za-z0-9_]+)\s*"((?:[^"\\]|\\.)*)"\s*\]/y;
/**
 * The SAN a null move is kept and exported as. Files write it as `--`
 * (standard §8.2.2) or `Z0` (ChessBase, Scid); both become this one.
 */
const NULL_SAN = "--";
/**
 * Figurine SAN piece glyphs → the letters SAN uses. The two pawn glyphs map
 * to nothing, because pawn SAN names no piece ("\u2659e4" is "e4").
 */
const FIGURINE = {
  "\u2654": "K", "\u2655": "Q", "\u2656": "R", "\u2657": "B", "\u2658": "N", "\u2659": "",
  "\u265A": "K", "\u265B": "Q", "\u265C": "R", "\u265D": "B", "\u265E": "N", "\u265F": "",
};

// ---------------------------------------------------------------------------
// tokenizer

/** Line/column of an offset, 1-based — computed only on the error path. */
function lineCol(text, offset) {
  let line = 1;
  let last = -1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) { line++; last = i; }
  }
  return { line, column: offset - last };
}

function fail(text, offset, token, what) {
  const { line, column } = lineCol(text, offset);
  const err = new Error(
    "PGN parse error at line " + line + ", column " + column + ": " + what +
    (token ? " (token: " + JSON.stringify(token) + ")" : ""));
  err.line = line;
  err.column = column;
  err.token = token;
  throw err;
}

/**
 * Strip BOM and CRLF, then cut the text into tokens.
 *
 * Token kinds: tag, comment, open, close, nag, result, san, suffix,
 * nullmove. Move
 * numbers and loose dots are consumed here and never reach the parser — the
 * board decides whose turn it is, not the file, and files disagree with
 * themselves often enough (`1. ...`, missing numbers, `1 e4`) that trusting
 * them costs more than ignoring them.
 * @param {string} text
 * @returns {{text: string, tokens: object[]}}
 */
function tokenize(input, opts) {
  const legacyBraces = !!(opts && opts.legacyBraces);
  const text = String(input || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const tokens = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === " " || c === "\t" || c === "\n") { i++; continue; }
    const start = i;
    // "%" in column 1 is an escape line for other programs (§6); skip it
    if (c === "%" && (i === 0 || text[i - 1] === "\n")) {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (c === ";") {
      let j = i + 1;
      while (j < n && text[j] !== "\n") j++;
      tokens.push({ type: "comment", text: text.slice(i + 1, j), pos: start });
      i = j;
      continue;
    }
    if (c === "{") {
      // PGN has no escape inside a brace comment: the first "}" ends it, full
      // stop. So that is what this scans for, and every valid foreign file
      // imports intact — a comment may legitimately end in a backslash
      // ("{C:\\path\\}") without the reader running off the end of the file or
      // swallowing movetext up to some later brace.
      //
      // Our own "}" survives a round trip because escapeCommentText writes it
      // as "\\R", never as a literal brace, so a serialized comment body holds
      // no "}" at all and nothing has to be read *past* one. 6.0 and 6.1 wrote
      // "\\}" instead; those files need the old scan, which parsePgn retries
      // with after the standard reading fails (`legacyBraces`).
      let j = i + 1;
      if (legacyBraces) {
        while (j < n && text[j] !== "}") j += text[j] === "\\" ? 2 : 1;
      } else {
        const end = text.indexOf("}", i + 1);
        j = end < 0 ? n : end;
      }
      if (j >= n) fail(text, start, "{", "unterminated comment");
      tokens.push({ type: "comment", text: text.slice(i + 1, j), pos: start });
      i = j + 1;
      continue;
    }
    if (c === "[") {
      // 30.0: anchored at i on the whole text — a fixed 4096-byte window cut
      // a long legal tag (an [Annotator] essay, a [FEN] of a variant setup
      // with a comment) into "malformed tag pair"
      TAG_RE.lastIndex = i;
      const m = TAG_RE.exec(text);
      if (!m) fail(text, start, "[", "malformed tag pair");
      tokens.push({ type: "tag", name: m[1], value: m[2].replace(/\\(["\\])/g, "$1"), pos: start });
      i += m[0].length;
      continue;
    }
    if (c === "(") { tokens.push({ type: "open", pos: start }); i++; continue; }
    if (c === ")") { tokens.push({ type: "close", pos: start }); i++; continue; }
    if (c === "$") {
      // the whole digit run, not a fixed eight-byte window: "$12345678" used
      // to come out as $1234567, a different annotation, with no complaint
      let j = i + 1;
      while (j < n && text[j] >= "0" && text[j] <= "9") j++;
      if (j === i + 1) fail(text, start, "$", "malformed NAG");
      tokens.push({ type: "nag", n: Number(text.slice(i + 1, j)), pos: start });
      i = j;
      continue;
    }
    // 31.0 (P3): sticky regexes on the whole text at `i`, not a 64-character
    // slice — a token longer than the slice (a 70-digit move number, a long
    // run of dashes) was cut in two and the second half misread
    const at = (re, from) => { re.lastIndex = from == null ? i : from; return re.exec(text); };
    let m;
    // results before move numbers: "1-0" also starts with a digit
    // 34.0: and as word processors write them — 1–0, ½–½
    if ((m = at(/(1[-\u2013\u2014]0|0[-\u2013\u2014]1|(?:1\/2|\u00bd)[-\u2013\u2014](?:1\/2|\u00bd)|\*)(?![\w/\u2013\u2014-])/y))) {
      tokens.push({ type: "result", text: m[1].replace(/\u00bd/g, "1/2").replace(/[\u2013\u2014]/, "-"), pos: start });
      i += m[0].length;
      continue;
    }
    // castling with digit zeros — before move numbers, or "0" would eat it.
    // "+"/"#" has to come along in the same token: the SAN the letters form
    // is handed to chess.js whole, and a "+" left behind is not a token
    if ((m = at(/(0-0-0|0-0)([+#]?)(?![\w/-])([!?]{0,2})/y))) {
      tokens.push({ type: "san", text: (m[1] === "0-0" ? "O-O" : "O-O-O") + m[2], pos: start });
      if (m[3]) tokens.push({ type: "suffix", text: m[3], pos: start + m[1].length + m[2].length });
      i += m[0].length;
      continue;
    }
    if ((m = at(/\d+\.*/y))) { i += m[0].length; continue; }
    if ((m = at(/\.+/y))) { i += m[0].length; continue; }
    // a null move: chess.js has none, so it is a token of its own and the
    // parser decides what to do with it
    if ((m = at(/(--+|Z0)(?![\w-])/y))) {
      tokens.push({ type: "nullmove", pos: start });
      i += m[0].length;
      continue;
    }
    // "e.p." after an en-passant capture is decoration, not a move; without
    // this the "." rule and the SAN rule tore it into an illegal move "p"
    if ((m = at(/e\.p\.?(?![A-Za-z0-9])/y))) { i += m[0].length; continue; }
    // figurine SAN: the piece is a glyph, the rest is ordinary SAN. Offsets
    // stay right because one glyph is one UTF-16 unit, like the letter it
    // replaces (the pawn glyphs replace nothing and shift by one)
    if (FIGURINE[c] !== undefined) {
      const letter = FIGURINE[c];
      const fm = /^([A-Za-z][A-Za-z0-9=+#:-]*)([!?]{0,2})/.exec(letter + at(/[A-Za-z0-9=+#:-]*[!?]{0,2}/y, i + 1)[0]);
      if (!fm) fail(text, start, c, "unexpected character");
      tokens.push({ type: "san", text: fm[1], pos: start });
      if (fm[2]) tokens.push({ type: "suffix", text: fm[2], pos: start + 1 + fm[1].length - letter.length });
      i += 1 + fm[0].length - letter.length;
      continue;
    }
    if ((m = at(/[!?]{1,2}/y))) {
      // a suffix separated from its move by a space still belongs to it
      tokens.push({ type: "suffix", text: m[0], pos: start });
      i += m[0].length;
      continue;
    }
    if ((m = at(/([A-Za-z][A-Za-z0-9=+#:-]*)([!?]{0,2})/y))) {
      tokens.push({ type: "san", text: m[1], pos: start });
      if (m[2]) tokens.push({ type: "suffix", text: m[2], pos: start + m[1].length });
      i += m[0].length;
      continue;
    }
    fail(text, start, c, "unexpected character");
  }
  return { text, tokens };
}

// ---------------------------------------------------------------------------
// comments and shapes

/**
 * Pull `[%cal ...]` / `[%csl ...]` out of a comment. Everything else —
 * including `[%clk]` and `[%eval]` — stays as text, so an unknown command
 * survives a round trip untouched.
 */
function parseComment(raw, shapes) {
  // escapes first and in one pass, so "\\[" cannot be produced by decoding
  // "\\\\" and then be read as a command; the sentinels are characters no
  // comment contains, put back after the commands are pulled out
  // "\\R" is this module's brace (see escapeCommentText); "\\}" is the 6.0/6.1
  // spelling and stays readable. Any other "\\x" is left exactly as it came —
  // a foreign comment must never be altered by a decoder guessing at escapes.
  const text0 = String(raw).replace(/\\([\s\S])/g, (all, ch) => (
    ch === "\n" ? "" : ch === "\\" ? "\u0001" : (ch === "R" || ch === "}") ? "\u0002" : ch === "[" ? "\u0003" : all));
  const text = text0
    .replace(/\[%cal\s+([^\]]*)\]/g, (all, list) => {
      const arrows = parseShapeList(list, /^\s*([A-Za-z])([a-h][1-8])([a-h][1-8])\s*$/,
        (m) => ({ from: m[2], to: m[3], color: m[1].toUpperCase() }));
      if (!arrows) return all;
      for (const a of arrows) shapes.arrows.push(a);
      return " ";
    })
    .replace(/\[%csl\s+([^\]]*)\]/g, (all, list) => {
      const circles = parseShapeList(list, /^\s*([A-Za-z])([a-h][1-8])\s*$/,
        (m) => ({ sq: m[2], color: m[1].toUpperCase() }));
      if (!circles) return all;
      for (const c of circles) shapes.circles.push(c);
      return " ";
    });
  // newlines inside a comment are formatting, not content: the serializer
  // re-wraps at 80 columns, so only collapsed whitespace round-trips
  return text.replace(/\s+/g, " ").trim()
    .replace(/\u0001/g, "\\").replace(/\u0002/g, "}").replace(/\u0003/g, "[");
}

/**
 * All the entries of a `[%cal]` / `[%csl]` list, or null if any one of them
 * is malformed. Half a list used to be taken and the rest thrown away
 * without a word; a list this module cannot read in full is left in the
 * comment text instead, where it survives the round trip.
 */
function parseShapeList(list, re, make) {
  const out = [];
  for (const s of list.split(",")) {
    const m = re.exec(s);
    if (!m) return null;
    out.push(make(m));
  }
  return out.length ? out : null;
}

function emptyShapes() {
  return { arrows: [], circles: [] };
}

function hasShapes(shapes) {
  return !!shapes && ((shapes.arrows && shapes.arrows.length) || (shapes.circles && shapes.circles.length));
}

/** Comment body for export: shapes first, then the text; null when nothing. */
function formatComment(node) {
  const parts = [];
  if (hasShapes(node.shapes)) {
    if (node.shapes.circles && node.shapes.circles.length) {
      parts.push("[%csl " + node.shapes.circles.map((c) => c.color + c.sq).join(",") + "]");
    }
    if (node.shapes.arrows && node.shapes.arrows.length) {
      parts.push("[%cal " + node.shapes.arrows.map((a) => a.color + a.from + a.to).join(",") + "]");
    }
  }
  if (node.comment) parts.push(escapeCommentText(String(node.comment)));
  return parts.length ? parts.join(" ") : null;
}

/**
 * PGN has no escape inside a brace comment, so this module defines one:
 *   "\\\\" a backslash, "\\R" a brace, "\\[" a bracket that begins text rather
 *   than a "[%cal]" command the reader would swallow, and "\\" before a
 *   newline a break the wrapper inserted.
 *
 * "\\R" and not "\\}" — which is what 6.0 and 6.1 wrote, and the reason this
 * was rewritten. A private escape *over a literal brace* forces the reader to
 * decide, at the brace, whether it ends the comment; there is no rule that
 * answers correctly for both our files and foreign ones, and 6.1's heuristic
 * got our own wrong: a comment holding "}" and then "{" came back truncated,
 * or failed the whole file. Save slots hold PGN text, so that lost games.
 *
 * Writing the brace as "\\R" removes the decision. A serialized comment body
 * contains no "}" at all, so the reader takes the first one as the end — the
 * standard's rule, which is also the right one for every foreign file. The
 * price is one bounded ambiguity in the other direction: a foreign comment
 * that happens to contain "\\R" reads back as "}". That is one comment looking
 * wrong, against a file that would not open.
 */
function escapeCommentText(s) {
  return s.replace(/\\/g, "\\\\").replace(/\}/g, "\\R").replace(/\[%(cal|csl)/g, "\\[%$1");
}

// ---------------------------------------------------------------------------
// parser

function makeNode(fen) {
  return { san: null, from: null, to: null, promotion: null, fen, comment: null, nags: [], shapes: emptyShapes(), children: [] };
}

function appendComment(node, text) {
  if (!text) return;
  node.comment = node.comment ? node.comment + " " + text : text;
}

/** Start position of a game from its tags, validated. */
function startFenOf(headers, text, pos) {
  let fen = null;
  for (const [k, v] of headers) if (k === "FEN") fen = v.trim();
  if (!fen) return START_FEN;
  const chess = new Chess();
  if (!chess.load(fen)) fail(text, pos, fen, "invalid FEN tag: " + (chess.validate_fen(fen).error || "cannot load"));
  return chess.fen();
}

/**
 * Parse one game from `tokens[i]` onward. Returns the game and the index of
 * the first token that belongs to the next one.
 *
 * Variations do not nest by recursion here but by a stack of the node each
 * `(` left off at: a `(` rewinds the cursor to the parent of the move just
 * written (the variation is an *alternative* to it), `)` restores it.
 */
function parseGameAt(text, tokens, i, chess) {
  const headers = [];
  while (i < tokens.length && tokens[i].type === "tag") {
    headers.push([tokens[i].name, tokens[i].value]);
    i++;
  }
  const startFen = startFenOf(headers, text, i < tokens.length ? tokens[i].pos : 0);
  const root = makeNode(startFen);
  const parents = new Map();
  const stack = [];
  let cur = root;
  let result = null;
  let done = false;
  // a comment between "(" and the variation's first move belongs to that
  // move, which does not exist yet
  let pending = null;
  // true from "(" until that variation's first move: every comment before it
  // is the pending one, not a second comment on the node "(" rewound to
  let justOpened = false;
  // the depth of the line that wrote children[0] of a node. A RAV is parsed
  // before the mainline continuation it interrupts, so without this the
  // deeper line kept the slot and became the mainline
  const lineDepth = new Map();
  // nodes no position can be computed after: a null move and everything that
  // follows it in that line (see the "nullmove" case)
  const unplayable = new Set();

  /**
   * The child of `cur` for `san`, created if it is new. The move already
   * being there is the same move, not a fork (a RAV that repeats the
   * mainline move must not double it), but the shallower line owns
   * children[0]: the mainline takes the slot back from a variation.
   */
  const linkChild = (san, fill) => {
    let idx = cur.children.findIndex((c) => c.san === san);
    if (idx < 0) {
      const node = makeNode(cur.fen);
      node.san = san;
      if (fill) fill(node);
      cur.children.push(node);
      parents.set(node, cur);
      idx = cur.children.length - 1;
    }
    const node = cur.children[idx];
    const owner = lineDepth.has(cur) ? lineDepth.get(cur) : Infinity;
    if (stack.length < owner) {
      if (idx > 0) { cur.children.splice(idx, 1); cur.children.unshift(node); }
      lineDepth.set(cur, stack.length);
    }
    return node;
  };

  while (i < tokens.length && !done) {
    const t = tokens[i];
    switch (t.type) {
      case "tag":
        // a tag after movetext opens the next game
        done = true;
        continue;
      case "comment":
        if (justOpened) pending = (pending ? pending + " " : "") + t.text;
        else appendComment(cur, parseComment(t.text, cur.shapes));
        break;
      case "nag":
        cur.nags.push(t.n);
        break;
      case "suffix":
        if (cur === root) fail(text, t.pos, t.text, "annotation before any move");
        cur.nags.push(SUFFIX_NAG[t.text]);
        break;
      case "open": {
        if (cur === root || !parents.has(cur)) fail(text, t.pos, "(", "variation before any move");
        stack.push(cur);
        cur = parents.get(cur);
        justOpened = true;
        break;
      }
      case "close":
        if (!stack.length) fail(text, t.pos, ")", "unmatched ')'");
        cur = stack.pop();
        // a moveless variation, "( {alt} )", has nothing to hang its comment
        // on; dropping it here keeps it off the next move of the outer line
        pending = null;
        justOpened = false;
        break;
      case "result":
        if (stack.length) break; // a result inside a variation is noise
        result = t.text;
        done = true;
        break;
      case "nullmove": {
        // chess.js cannot make a null move, and inventing a position for it
        // would falsify every FEN after it. So the node keeps the position
        // it was played from, its SAN is "--" (which is what export writes,
        // so the round trip is exact), and the rest of the line is recorded
        // move by move without being played — see the "san" case.
        const node = linkChild(NULL_SAN);
        unplayable.add(node);
        if (pending !== null) { appendComment(node, parseComment(pending, node.shapes)); pending = null; }
        justOpened = false;
        cur = node;
        break;
      }
      case "san": {
        let node;
        if (unplayable.has(cur)) {
          // downstream of a null move: the SAN is kept verbatim at the last
          // position this module can vouch for, with no from/to
          node = linkChild(t.text);
          unplayable.add(node);
        } else {
          if (!chess.load(cur.fen)) fail(text, t.pos, t.text, "cannot load position");
          const mv = chess.move(t.text, { sloppy: true });
          if (!mv) {
            try { fail(text, t.pos, t.text, "illegal move " + JSON.stringify(t.text)); } catch (err) {
              // 39.0: …and which move it was, for whoever has to find it in the file
              const f = cur.fen.split(" ");
              err.move = { no: Number(f[5]) || 1, side: f[1], san: t.text };
              throw err;
            }
          }
          const fen = chess.fen();
          node = linkChild(mv.san, (fresh) => {
            fresh.fen = fen;
            fresh.from = mv.from;
            fresh.to = mv.to;
            fresh.promotion = mv.promotion || null;
          });
        }
        if (pending !== null) { appendComment(node, parseComment(pending, node.shapes)); pending = null; }
        justOpened = false;
        cur = node;
        break;
      }
      default:
        fail(text, t.pos, "", "unexpected token");
    }
    i++;
  }
  if (stack.length) fail(text, tokens[Math.min(i, tokens.length - 1)].pos, ")", "unterminated variation");
  if (result === null) {
    const h = headers.find(([k]) => k === "Result");
    result = h && RESULTS.has(h[1]) ? h[1] : "*";
  }
  return { game: { headers, root, result }, next: i };
}

/**
 * Parse a PGN file into games. Throws on the first illegal move or
 * malformed token, naming line and column.
 * @param {string} text
 * @returns {{games: Array<{headers: Array<[string,string]>, root: object, result: string}>}}
 */
function parsePgn(input) {
  return withLegacyRetry(input, (opts) => {
    const { text, tokens } = tokenize(input, opts);
    const games = [];
    const chess = new Chess();
    let i = 0;
    while (i < tokens.length) {
      const { game, next } = parseGameAt(text, tokens, i, chess);
      if (next === i) fail(text, tokens[i].pos, "", "no progress");
      games.push(game);
      i = next;
    }
    return { games };
  });
}

/**
 * Read `input` the standard way; if that fails, read it once more with the
 * 6.0/6.1 brace escape honoured.
 *
 * Only files this app wrote before 7.0 need the second pass: they spell a
 * literal "}" inside a comment as "\\}", which the standard reading ends the
 * comment at, leaving the rest of that comment as movetext. That reliably
 * throws, which is exactly what makes a retry safe — the fallback is reached
 * only where the standard reading already refused the file, so no foreign
 * file is ever re-interpreted. The error surfaced is the *first* one: if
 * neither reading works, the message names the real problem rather than a
 * confusing one from the legacy attempt.
 */
function withLegacyRetry(input, run) {
  try {
    return run(undefined);
  } catch (first) {
    if (!/\\\}/.test(String(input))) throw first;
    try {
      return run({ legacyBraces: true });
    } catch (_) {
      throw first;
    }
  }
}

/**
 * Cut a file into per-game text chunks, in file order.
 *
 * Boundaries come from the token stream: a tag after movetext, or a move
 * after a result. So a file whose games have no `[Event` tag still splits,
 * and a `[` inside a comment does not. Bad movetext is not a problem here —
 * legality is parsePgn's job — but an unterminated comment or a malformed
 * tag still throws.
 * @param {string} text
 * @returns {string[]}
 */
function splitGames(input) {
  return withLegacyRetry(input, (opts) => splitGamesWith(input, opts));
}

function splitGamesWith(input, opts) {
  const { text, tokens } = tokenize(input, opts);
  if (!tokens.length) return text.trim() ? [text.trim()] : [];
  const starts = [tokens[0].pos];
  let inMoves = false;
  let afterResult = false;
  let depth = 0;
  for (let k = 1; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type === "open") depth++;
    else if (t.type === "close") depth = Math.max(0, depth - 1);
    const boundary = (t.type === "tag" && inMoves) || (t.type !== "tag" && t.type !== "comment" && t.type !== "nag" && afterResult); // 34.0: `1-0 {White resigned}` is the end of its game, not another one
    if (boundary) {
      // the tokenizer dropped the move number before a first move; the chunk
      // should still begin with it. 7.5: looked for in a short window before
      // the token, not in everything before it — an unanchored `$` search over
      // text.slice(0, pos) at every boundary made splitting quadratic (8000
      // games: 9.4 s, before a single one was parsed)
      const from = Math.max(0, t.pos - 64);
      const num = /\d+\.+\s*$/.exec(text.slice(from, t.pos));
      starts.push(num ? from + num.index : t.pos);
      inMoves = false; afterResult = false; depth = 0;
    }
    if (t.type !== "tag") inMoves = true;
    if (t.type === "result" && depth === 0) afterResult = true;
  }
  const out = [];
  for (let k = 0; k < starts.length; k++) {
    const chunk = text.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : undefined).trim();
    if (chunk) out.push(chunk);
  }
  return out;
}

/**
 * Parse per-game chunks (from splitGames) without holding the main thread.
 *
 * 7.5: an import read every game in one synchronous loop — a few milliseconds
 * a game, so a big archive froze the window for seconds with nothing on
 * screen. Now the loop hands the thread back (a macrotask) whenever it has
 * run for `budgetMs`, so the page keeps painting and answering input. A game
 * that does not parse is null in its slot: one bad game never costs the rest
 * (7.4 D2). A single enormous game is still one synchronous parse — this
 * bounds the time between games, not inside one.
 * @param {string[]} chunks
 * @param {{budgetMs?: number, pause?: () => Promise<void>, now?: () => number,
 *          onProgress?: (done: number, total: number) => void}} [opts]
 *   `pause` and `now` are for tests: a fake yield and a fake clock
 * @returns {Promise<Array<object|null>>}
 */
async function parseGamesAsync(chunks, opts) {
  const o = opts || {};
  const budget = o.budgetMs > 0 ? o.budgetMs : 16;
  const pause = o.pause || (() => new Promise((r) => {
    if (typeof globalThis.setTimeout === "function") globalThis.setTimeout(r); else r();
  }));
  const now = o.now || (() => Date.now());
  const out = [];
  let t0 = now();
  for (let i = 0; i < chunks.length; i++) {
    let g = null;
    try { g = parsePgn(chunks[i]).games[0] || null; } catch (_) { g = null; }
    out.push(g);
    if (i + 1 < chunks.length && now() - t0 >= budget) {
      if (o.onProgress) o.onProgress(i + 1, chunks.length);
      await pause();
      t0 = now();
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// serializer

function escapeTag(v) {
  return String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** "N." for white, "N..." for black, read off the position the move is played from. */
function numberPrefix(fenBefore) {
  const f = fenBefore.split(" ");
  return f[1] === "b" ? f[5] + "..." : f[5] + ".";
}

/**
 * Movetext tokens for `first` and everything after it on its line, with the
 * alternatives to each move written as `( ... )` right after the move they
 * replace. `numbered` forces a number on the first move (variation starts,
 * and any black move that follows a comment or a variation).
 */
function emitLine(out, parent, first, numbered) {
  let prev = parent;
  let node = first;
  let force = numbered;
  while (node) {
    const white = prev.fen.split(" ")[1] === "w";
    // a null move does not advance the clock, so the number of the position
    // before it would be written twice; the move after it goes bare
    if ((white || force) && prev.san !== NULL_SAN) out.push(numberPrefix(prev.fen));
    out.push(node.san);
    for (const n of node.nags || []) out.push("$" + n);
    force = false;
    const c = formatComment(node);
    if (c) { out.push("{", ...c.split(" "), "}"); force = true; }
    // alternatives hang off the mainline move only; inside a variation the
    // first node is itself one of them and must not list its siblings again
    if (node === prev.children[0]) {
      for (const alt of prev.children.slice(1)) {
        out.push("(");
        emitLine(out, prev, alt, true);
        out.push(")");
        force = true;
      }
    }
    prev = node;
    node = node.children[0] || null;
  }
}

/**
 * Pieces of a token too long to fit a line of its own. Breaking between
 * tokens is not always enough: one `[%cal]` with a dozen arrows, or a URL
 * in a comment, is a single token wider than 80 columns, and pushing it
 * onto its own line still broke the limit the format asks for.
 *
 * A shape list breaks after a comma, which the reader joins again on its
 * own. Anything else is comment text and breaks anywhere, with a trailing
 * "\" that parseComment swallows whole — a bare newline there would come
 * back as a space inside the word.
 */
function trailingBackslashes(s) {
  const m = /\\+$/.exec(s);
  return m ? m[0].length : 0;
}

function breakToken(t, width) {
  const shapeList = /^\[%(cal|csl)\s/.test(t);
  const pieces = [];
  let rest = t;
  while (rest.length > width) {
    const comma = shapeList ? rest.lastIndexOf(",", width - 1) : -1;
    if (comma > 0) { pieces.push(rest.slice(0, comma + 1)); rest = rest.slice(comma + 1); continue; }
    // never cut between a backslash and the character it escapes
    let cut = width - 1;
    while (cut > 1 && trailingBackslashes(rest.slice(0, cut)) % 2 === 1) cut--;
    pieces.push(rest.slice(0, cut) + "\\");
    rest = rest.slice(cut);
  }
  pieces.push(rest);
  return pieces;
}

/** Join tokens into lines no longer than `width`, breaking only between tokens. */
function wrap(tokens, width) {
  const lines = [];
  let line = "";
  for (const t of tokens) {
    const pieces = t.length > width ? breakToken(t, width) : [t];
    for (let k = 0; k < pieces.length; k++) {
      const p = pieces[k];
      // the pieces of one token are never joined by a space: that space
      // would be read back as part of the comment
      if (k > 0) { if (line) lines.push(line); line = p; }
      else if (!line) line = p;
      else if (line.length + 1 + p.length <= width) line += " " + p;
      else { lines.push(line); line = p; }
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

/**
 * Export a game as PGN text: Seven Tag Roster first, other tags in the order
 * given, movetext wrapped at `width` columns and the result token exactly
 * once at the end. `headers` may be an array of pairs or a plain object.
 * @param {{headers: Array<[string,string]>|object, root: object, result?: string}} game
 * @param {{width?: number}} [opts]
 * @returns {string}
 */
function serializePgn(game, opts) {
  const width = (opts && opts.width) || 80;
  const pairs = Array.isArray(game.headers) ? game.headers : Object.entries(game.headers || {});
  const byName = new Map(pairs.map(([k, v]) => [k, v]));
  const ordered = STR.filter((k) => byName.has(k)).map((k) => [k, byName.get(k)])
    .concat(pairs.filter(([k]) => !STR.includes(k)));
  const result = RESULTS.has(game.result) ? game.result : "*";
  const lines = ordered.map(([k, v]) => "[" + k + ' "' + escapeTag(v) + '"]');
  const out = [];
  const rootComment = formatComment(game.root);
  if (rootComment) out.push("{", ...rootComment.split(" "), "}");
  if (game.root.children.length) emitLine(out, game.root, game.root.children[0], true);
  out.push(result);
  return (lines.length ? lines.join("\n") + "\n\n" : "") + wrap(out, width) + "\n";
}

/** Parse a Lichess `[%eval ...]` tag into White-view cp (mate ±10000), or null. */
function parseEvalTag(text) {
  if (typeof text !== "string" || !text.includes("[%eval")) return null;
  const m = /\[%eval\s+([+-]?)(#?)([+-]?\d+(?:\.\d+)?)\s*\]/.exec(text);
  if (!m) return null;
  const neg = m[1] === "-" || m[3].startsWith("-");
  const v = Math.abs(Number(m[3]));
  if (!Number.isFinite(v)) return null;
  if (m[2] === "#") {
    const mag = 10000 - Math.min(Math.round(v), 50) * 10;
    return neg ? -mag : mag;
  }
  const cp = Math.round(v * 100);
  return cp === 0 ? 0 : (neg ? -cp : cp);
}

/** Mainline `[%eval ...]` array aligned with fens ([0]=root, [k]=after ply k-1), or null if none. */
function evalsOf(root) {
  if (!root) return null;
  const out = [parseEvalTag(root.comment)];
  let has = out[0] != null, cur = root;
  while (cur.children && cur.children.length) {
    cur = cur.children[0];
    const v = parseEvalTag(cur.comment);
    if (v != null) has = true;
    out.push(v);
  }
  return has ? out : null;
}

/**
 * 31.0 §3.1: a comment as a reader sees it — the embedded commands
 * (`[%clk …]`, `[%eval …]`, `[%emt …]`, any `[%word …]`) are data for the
 * app, not words; what is left, spaces tidied, or "" when nothing is.
 */
function visibleComment(text) {
  return String(text || "").replace(/\[%[A-Za-z]\w*[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}

export const ChessPgnParser = {
  START_FEN, STR, SUFFIX_NAG, NULL_SAN, tokenize, parsePgn, splitGames, parseGamesAsync, serializePgn, parseComment, formatComment, parseEvalTag, evalsOf, visibleComment,
};
export { START_FEN, STR, SUFFIX_NAG, NULL_SAN, tokenize, parsePgn, splitGames, parseGamesAsync, serializePgn, parseComment, formatComment, parseEvalTag, evalsOf, visibleComment };
