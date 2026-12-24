/**
 * Node tests for the PGN parser/serializer and the game tree.
 * Run: node scripts/test-pgn.mjs
 *
 * The fixtures under scripts/fixtures/pgn are the acceptance corpus from
 * docs/v6-plan.md §Q2.2: every file must parse (chess.js checks each move),
 * and parse → serialize → parse must be semantically equal to the first parse.
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { compileModuleSync } from "./bundle.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const FIXTURES = path.join(root, "scripts/fixtures/pgn");

const ctx = { console, Date, performance, JSON, TextDecoder, Uint8Array };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of ["src/web/js/chess.js", "src/web/js/pgn-parser.js", "src/web/js/game-tree.js", "src/web/js/fide.js", "src/web/js/pgn.js", "src/web/js/host.js"]) {
  vm.runInContext(compileModuleSync(path.join(root, rel)), ctx, { filename: path.basename(rel) });
}
const { Chess, ChessPgnParser: P, ChessTree: T, ChessFide: Fide } = ctx;

let failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error("FAIL:", msg); }
  else console.log("ok:", msg);
}
function throwsWith(fn, re) {
  try { fn(); return null; } catch (e) { return re.test(e.message) ? e : (console.error("  threw: " + e.message), null); }
}

/** Header order is presentation, so compare the set of pairs. */
function canonHeaders(h) {
  return h.map(([k, v]) => k + "=" + v).sort();
}
function canonNode(n) {
  return {
    san: n.san, from: n.from, to: n.to, promotion: n.promotion, fen: n.fen, comment: n.comment,
    nags: n.nags, shapes: n.shapes, children: n.children.map(canonNode),
  };
}
function canonGame(g) {
  return JSON.stringify({ headers: canonHeaders(g.headers), result: g.result, root: canonNode(g.root) });
}
/**
 * Every san in the tree is legal from its parent's fen and lands on the
 * node's fen. A null move is the exception the parser makes: it is not a
 * move chess.js can play, so it and everything after it in that line keep
 * the position the line stopped at, and that is what is checked instead.
 */
function legal(node, stopped) {
  for (const c of node.children) {
    if (stopped || c.san === P.NULL_SAN) {
      if (c.fen !== node.fen || c.from !== null || c.to !== null) return false;
      if (!legal(c, true)) return false;
      continue;
    }
    const g = new Chess(node.fen);
    const mv = g.move(c.san);
    if (!mv || g.fen() !== c.fen) return false;
    if (!legal(c, false)) return false;
  }
  return true;
}

// --- the corpus -----------------------------------------------------------
{
  const files = fs.readdirSync(FIXTURES).filter((f) => f.endsWith(".pgn")).sort();
  assert(files.length >= 20, "at least 20 fixtures (" + files.length + ")");
  for (const f of files) {
    const text = fs.readFileSync(path.join(FIXTURES, f), "utf8");
    let parsed = null;
    try { parsed = P.parsePgn(text); } catch (e) { console.error("  " + f + ": " + e.message); }
    assert(parsed && parsed.games.length >= 1, f + " parses");
    if (!parsed) continue;
    for (const g of parsed.games) {
      assert(legal(g.root), f + ": every move is legal and every fen matches");
      const out = P.serializePgn(g);
      // tag pairs are one line each by definition; the width rule is for movetext
      const movetext = out.replace(/^(?:\[[^\n]*\]\n)*\n?/, "");
      assert(movetext.split("\n").every((l) => l.length <= 80), f + ": no exported movetext line exceeds 80 columns");
      const results = (movetext.match(/(?:^|\s)(1-0|0-1|1\/2-1\/2|\*)(?=\s|$)/g) || []).length;
      assert(results === 1, f + ": the result token appears exactly once in the movetext (" + results + ")");
      assert(movetext.trim().endsWith(g.result), f + ": ...and it is the last token");
      let again = null;
      try { again = P.parsePgn(out).games[0]; } catch (e) { console.error("  " + f + " re-parse: " + e.message + "\n" + out); }
      assert(again && canonGame(again) === canonGame(g), f + ": parse(serialize(parse(x))) == parse(x)");
      // and the export is a fixed point: serialize(parse(serialize(x))) == serialize(x)
      assert(again && P.serializePgn(again) === out, f + ": serialize is idempotent");
      // through the tree and back
      const tree = T.fromPgnGame(g);
      assert(T.mainlineSans(tree).join(" ") === mainlineSans(g.root).join(" "), f + ": tree keeps the mainline");
      const back = T.toPgnGame(tree, g.headers);
      assert(canonGame(back) === canonGame(g), f + ": tree → game is lossless (result included)");
      const copy = T.deserialize(T.serialize(tree));
      assert(JSON.stringify(copy) === JSON.stringify(tree), f + ": tree serialize → deserialize is identity");
    }
  }
}
function mainlineSans(root) {
  const out = [];
  let n = root.children[0];
  while (n) { out.push(n.san); n = n.children[0]; }
  return out;
}

// --- the known load_pgn failures (docs/v6-plan.md D1 / §1.2) ---------------
{
  const chess = new Chess();
  const semi = fs.readFileSync(path.join(FIXTURES, "semicolon-comment-question.pgn"), "utf8");
  assert(!chess.load_pgn(semi), "chess.js still rejects a ';' comment containing '?'");
  const g = P.parsePgn(semi).games[0];
  assert(mainlineSans(g.root).join(" ") === "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7", "...we parse it");
  assert(g.root.children[0].children[0].comment === "is this the best? probably ?!", "...and keep the comment text verbatim");
  assert(g.root.children[0].children[0].nags.length === 0, "...without turning '?!' inside it into a NAG");

  const nb = fs.readFileSync(path.join(FIXTURES, "no-blank-line.pgn"), "utf8");
  assert(mainlineSans(P.parsePgn(nb).games[0].root).length === 10, "headers with no blank line before the moves parse");
  assert(P.parsePgn(nb).games[0].headers.length === 7, "...with all seven tags");

  const zeros = fs.readFileSync(path.join(FIXTURES, "castling-zeros.pgn"), "utf8");
  assert(!chess.load_pgn(zeros), "chess.js still rejects 0-0 with digit zeros");
  const zg = P.parsePgn(zeros).games[0];
  const sans = mainlineSans(zg.root);
  assert(sans.includes("O-O-O") && sans.includes("O-O"), "0-0-0 and 0-0 become O-O-O and O-O");
  assert(!/0-0/.test(P.serializePgn(zg)), "...and are exported with letters");

  const esc = P.parsePgn(fs.readFileSync(path.join(FIXTURES, "escaped-quotes.pgn"), "utf8")).games[0];
  const h = Object.fromEntries(esc.headers);
  assert(h.Event === 'The "Immortal" Game (replayed)', "\\\" in a tag value is unescaped");
  assert(h.Site === "C:\\pgn\\files", "\\\\ in a tag value is unescaped");
  assert(h.White === 'O"Brien, Pat', "...also mid-word");
  const out = P.serializePgn(esc);
  assert(out.includes('[Event "The \\"Immortal\\" Game (replayed)"]'), "quotes are escaped again on export");
  assert(out.includes('[Site "C:\\\\pgn\\\\files"]'), "backslashes are escaped again on export");

  // D1: header says 1-0 and the movetext ends 1-0 — the export must not say it twice
  const one = P.parsePgn('[Event "x"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 1-0\n').games[0];
  assert(one.result === "1-0", "the result token is read");
  const s = P.serializePgn(one);
  assert(s.trim().endsWith("2. Nf3 1-0") && (s.match(/1-0/g) || []).length === 2,
    "export ends with the result exactly once (plus the tag)");
  const noTok = P.parsePgn('[Result "0-1"]\n\n1. e4 e5\n').games[0];
  assert(noTok.result === "0-1", "a missing result token falls back to the Result tag");
  assert(P.parsePgn("1. e4 e5").games[0].result === "*", "...and to * when there is neither");
}

// --- tokenizer / parser details --------------------------------------------
{
  const g = P.parsePgn("\uFEFF[Event \"bom\"]\r\n\r\n1. e4 e5 *\r\n").games[0];
  assert(g.headers[0][1] === "bom" && mainlineSans(g.root).length === 2, "BOM and CRLF are stripped");

  const v = P.parsePgn("1. e4 e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6) (1... e6) 2. Nf3 *").games[0];
  const e4 = v.root.children[0];
  assert(e4.children.map((c) => c.san).join(",") === "e5,c5,e6", "variations become siblings after the mainline move");
  assert(e4.children[1].children.map((c) => c.san).join(",") === "Nf3,c3", "nested variation attaches one level down");
  assert(e4.children[1].children[0].children[0].san === "d6", "and the outer variation continues after the inner one closes");

  const n = P.parsePgn("1. e4 $1 $14 e5?! 2. Nf3! Nc6?? 3. Bb5!? a6? 4. Ba4!! *").games[0];
  const line = [];
  for (let c = n.root.children[0]; c; c = c.children[0]) line.push(c.nags.join("+"));
  assert(line.join(" ") === "1+14 6 1 4 5 2 3", "numeric NAGs and every suffix map to the standard numbers");
  assert(P.serializePgn(n).includes("1. e4 $1 $14 e5 $6 2. Nf3 $1 Nc6 $4 3. Bb5 $5 a6 $2 4. Ba4 $3 *"),
    "NAGs are exported as $n");

  const sh = P.parsePgn("1. e4 { [%csl Gd4,Re4] [%cal Ge4d5,Rd1h5] centre } e5 *").games[0];
  const n1 = sh.root.children[0];
  assert(n1.comment === "centre", "shape commands are stripped from the comment text");
  assert(JSON.stringify(n1.shapes) === JSON.stringify({
    arrows: [{ from: "e4", to: "d5", color: "G" }, { from: "d1", to: "h5", color: "R" }],
    circles: [{ sq: "d4", color: "G" }, { sq: "e4", color: "R" }],
  }), "...and parsed into arrows and circles");
  assert(P.serializePgn(sh).includes("{ [%csl Gd4,Re4] [%cal Ge4d5,Rd1h5] centre }"), "shapes are written back as commands");
  const clk = P.parsePgn("1. e4 { [%clk 0:03:00] [%eval 0.2] } e5 *").games[0];
  assert(clk.root.children[0].comment === "[%clk 0:03:00] [%eval 0.2]", "%clk and %eval stay in the comment verbatim");

  const ml = P.parsePgn("1. e4 {a\nb\n  c} e5 {x} {y} *").games[0];
  assert(ml.root.children[0].comment === "a b c", "newlines inside a comment collapse to spaces");
  assert(ml.root.children[0].children[0].comment === "x y", "two comments on one move are joined");

  const fen = "4k3/8/8/8/8/8/8/4K2R w K - 0 1";
  const pos = P.parsePgn('[SetUp "1"]\n[FEN "' + fen + '"]\n\n*').games[0];
  assert(pos.root.fen === fen && pos.root.children.length === 0, "SetUp/FEN with no moves is a game");
  assert(P.serializePgn(pos).trim().endsWith("*"), "...and exports as its result alone");
  const bfirst = P.parsePgn('[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]\n\n1... e5 2. Nf3 *').games[0];
  assert(P.serializePgn(bfirst).includes("1... e5 2. Nf3 *"), "a black first move gets N... on export");
  const rc = P.parsePgn("{ before } 1. e4 e5 *").games[0];
  assert(rc.root.comment === "before" && P.serializePgn(rc).startsWith("{ before } 1. e4"), "a comment before move one is the game comment");
  const pre = P.parsePgn("1. e4 ( {alt} 1. d4 ) e5 *").games[0];
  assert(pre.root.children[1].san === "d4" && pre.root.children[1].comment === "alt" && rc.root.children[0].comment === null,
    "a comment between '(' and the variation's first move belongs to that move");
  assert(P.serializePgn(pre).includes("1. e4 ( 1. d4 { alt } ) 1... e5 *"), "...and black is renumbered after a variation");

  const dup = P.parsePgn("1. e4 (1. e4 e5) e5 *").games[0];
  assert(dup.root.children.length === 1, "a variation repeating the mainline move does not fork it");

  const wide = P.serializePgn(P.parsePgn(fs.readFileSync(path.join(FIXTURES, "long-comment-wrap.pgn"), "utf8")).games[0], { width: 40 });
  assert(wide.split("\n").every((l) => l.length <= 40), "width is honoured");
  assert(!/\S \n|\n /.test(wide), "lines break between tokens only, never inside one");

  const g2 = P.parsePgn('[White "a"]\n1. e4 *\n[White "b"]\n1. d4 *').games;
  assert(g2.length === 2 && g2[1].headers[0][1] === "b", "a tag after movetext starts the next game");
  assert(P.parsePgn(fs.readFileSync(path.join(FIXTURES, "multi-game.pgn"), "utf8")).games.map((g) => g.result).join(" ") ===
    "1-0 0-1 1/2-1/2", "multi-game file: three games, three results");
}

// --- the confirmed import/export defects, one block each --------------------
{
  // 1. castling with zeros and a check or mate suffix
  const ck = P.parsePgn('[FEN "5k2/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. 0-0+ *').games[0];
  assert(mainlineSans(ck.root).join(" ") === "O-O+", "0-0+ is castling with a check, not an unexpected character");
  const mate = P.parsePgn('[FEN "3k4/2p1p3/B4N2/8/8/8/8/R3K3 w Q - 0 1"]\n\n1. 0-0-0# 1-0').games[0];
  assert(mainlineSans(mate.root).join(" ") === "O-O-O#", "0-0-0# too");
  const ckn = P.parsePgn('[FEN "5k2/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. 0-0+! *').games[0];
  assert(ckn.root.children[0].nags.join() === "1", "...and a suffix annotation after it is still a NAG");

  // 2. null moves
  const nm = P.parsePgn("1. e4 e5 2. -- Nf6 *").games[0];
  assert(mainlineSans(nm.root).join(" ") === "e4 e5 -- Nf6", "'--' is a null move, not a tokenizer error");
  const e5 = nm.root.children[0].children[0];
  assert(e5.children[0].san === P.NULL_SAN && e5.children[0].fen === e5.fen && e5.children[0].from === null,
    "...it keeps the position before it rather than inventing one");
  assert(e5.children[0].children[0].fen === e5.fen, "...and the moves after it are recorded, not applied");
  assert(mainlineSans(P.parsePgn("1. e4 e5 2. Z0 Nf6 *").games[0].root).join(" ") === "e4 e5 -- Nf6", "Z0 is the same null move");
  const nmOut = P.serializePgn(nm);
  assert(/2\. -- Nf6/.test(nmOut), "...exported as '--', with no move number invented for the move after it");
  assert(canonGame(P.parsePgn(nmOut).games[0]) === canonGame(nm), "...and the round trip is exact");
  assert(P.splitGames("1. e4 e5 2. -- Nf6 *\n\n1. d4 d5 *").length === 2, "a null move no longer costs a whole file its games");

  // 3. a variation repeating the mainline move must not steal the mainline
  const st = P.parsePgn("1. e4 e5 (1... e5 2. d4) 2. Nf3 Nc6 *").games[0];
  assert(mainlineSans(st.root).join(" ") === "e4 e5 Nf3 Nc6", "the mainline continuation owns children[0], not the RAV's");
  const stE5 = st.root.children[0].children[0];
  assert(stE5.children.map((c) => c.san).join(",") === "Nf3,d4", "...and the RAV's continuation is the variation");
  assert(P.parsePgn("1. e4 (1. e4 e5) e5 *").games[0].root.children.length === 1, "...while the dedupe still does not fork");

  // 4. the result travels through the tree even with no Result tag
  const nores = P.parsePgn("1. e4 e5 2. Nf3 1-0").games[0];
  const ntree = T.fromPgnGame(nores);
  assert(ntree.result === "1-0", "fromPgnGame carries the result the movetext ended with");
  assert(T.toPgnGame(ntree, nores.headers).result === "1-0", "...and toPgnGame gives it back without a Result tag");
  assert(P.serializePgn(T.toPgnGame(ntree, nores.headers)).trim().endsWith("1-0"), "...so the export does not turn 1-0 into *");
  assert(T.deserialize(T.serialize(ntree)).result === "1-0", "...and it survives the persisted blob");
  assert(T.toPgnGame(T.createTree(), [["Result", "0-1"]]).result === "0-1", "a tree that carries nothing still reads the tag");

  // 5. a single token wider than the line
  const url = "https://example.org/a/" + "long-".repeat(20) + "path";
  const wide = P.parsePgn("1. e4 { see " + url + " } e5 *").games[0];
  const wideOut = P.serializePgn(wide);
  assert(wideOut.split("\n").every((l) => l.length <= 80), "a URL longer than the line is broken, not pushed past 80 columns");
  assert(canonGame(P.parsePgn(wideOut).games[0]) === canonGame(wide), "...losslessly: the comment comes back whole");
  const many = "[%cal " + ["e2e4", "d2d4", "g1f3", "b1c3", "f1c4", "c1f4", "d1d2", "e1g1", "a2a4", "h2h4"]
    .map((x) => "G" + x).join(",") + "]";
  const arr = P.parsePgn("1. e4 { " + many + " } e5 *").games[0];
  const arrOut = P.serializePgn(arr);
  assert(arrOut.split("\n").every((l) => l.length <= 80), "a long shape list is broken after a comma");
  assert(canonGame(P.parsePgn(arrOut).games[0]) === canonGame(arr), "...and every arrow comes back");

  // 6. "}" inside a comment is escaped, not rewritten. 7.0 changed the
  // spelling from "\\}" to "\\R": a private escape over a *literal brace*
  // forces the reader to decide, at the brace, whether the comment ends,
  // and 6.1's heuristic got our own files wrong. The old spelling still
  // decodes, so anything 6.0/6.1 wrote keeps opening.
  const brace = P.parsePgn("1. e4 { a brace \\R and a backslash \\\\ } e5 *").games[0];
  assert(brace.root.children[0].comment === "a brace } and a backslash \\", "'\\R' and '\\\\' decode to '}' and '\\'");
  const legacyBrace = P.parsePgn("1. e4 { a brace \\} and a backslash \\\\ } e5 *").games[0];
  assert(legacyBrace.root.children[0].comment === "a brace } and a backslash \\", "...and the 6.0/6.1 spelling still decodes");
  const braceOut = P.serializePgn(brace);
  assert(braceOut.includes("{ a brace \\R and a backslash \\\\ }"), "...and are written back escaped, never as ']' and never as a literal brace");
  assert(canonGame(P.parsePgn(braceOut).games[0]) === canonGame(brace), "...so the user's text survives the round trip");

  // 7. a comment in a moveless variation belongs to nobody
  const mv = P.parsePgn("1. e4 ( {alt} ) e5 2. Nf3 *").games[0];
  assert(mv.root.children[0].children[0].san === "e5" && mv.root.children[0].children[0].comment === null,
    "a comment in a variation with no move does not leak onto the next mainline move");
  assert(mv.root.children.length === 1 && mv.root.children[0].children.length === 1, "...and adds no phantom node");
  const two = P.parsePgn("1. e4 ( {a} {b} 1. d4 ) e5 *").games[0];
  assert(two.root.children[1].comment === "a b" && two.root.children[0].comment === null,
    "...while two comments before a variation's first move both belong to it");

  // 8. the "e.p." suffix
  const ep = P.parsePgn("1. e4 h6 2. e5 d5 3. exd6 e.p. Qxd6 *").games[0];
  assert(mainlineSans(ep.root).join(" ") === "e4 h6 e5 d5 exd6 Qxd6", "'e.p.' after a capture is ignored, not fatal");

  // 9. figurine SAN
  const fig = P.parsePgn("1. ♘f3 d5 2. ♙d4 ♞f6 *").games[0];
  assert(mainlineSans(fig.root).join(" ") === "Nf3 d5 d4 Nf6", "figurine pieces map to letters and the pawn glyph to nothing");
  const figErr = throwsWith(() => P.parsePgn("1. ♘z9 *"), /illegal move/);
  assert(!!figErr, "...and a figurine move that is illegal is an illegal move, not a character error");

  // 10. the cheap ones
  const lit = P.parsePgn("1. e4 { type \\[%cal Ge2e4] to draw } e5 *").games[0];
  assert(lit.root.children[0].comment === "type [%cal Ge2e4] to draw" && lit.root.children[0].shapes.arrows.length === 0,
    "an escaped '[%cal ...]' stays text and draws nothing");
  assert(canonGame(P.parsePgn(P.serializePgn(lit)).games[0]) === canonGame(lit), "...and stays text on the way out and back");
  const bad = P.parsePgn("1. e4 { [%cal Ge2e4,oops] } e5 *").games[0];
  assert(bad.root.children[0].shapes.arrows.length === 0 && bad.root.children[0].comment === "[%cal Ge2e4,oops]",
    "a shape list with a malformed entry is kept as text, not half-read and half-dropped");
  assert(canonGame(P.parsePgn(P.serializePgn(bad)).games[0]) === canonGame(bad), "...and survives the round trip");
  assert(P.parsePgn("1. e4 $12345678 e5 *").games[0].root.children[0].nags.join() === "12345678",
    "a long NAG number is read whole, not truncated to eight bytes");
  assert(!!throwsWith(() => P.parsePgn("1. e4 $ e5 *"), /malformed NAG/), "...and '$' with no digits is still an error");
}

// --- errors name the spot ---------------------------------------------------
{
  const e = throwsWith(() => P.parsePgn('[Event "x"]\n\n1. e4 e5 2. Nf9 *'), /illegal move "Nf9"/);
  assert(!!e && e.line === 3 && e.column === 13 && e.token === "Nf9", "illegal move: line, column and token are reported");
  assert(!!e && /line 3, column 13/.test(e.message), "...in the message too");
  const e2 = throwsWith(() => P.parsePgn("1. e4 e5 (1... c5"), /unterminated variation/);
  assert(!!e2, "an unclosed '(' is an error");
  const e3 = throwsWith(() => P.parsePgn("1. e4 {never closed"), /unterminated comment/);
  assert(!!e3 && e3.line === 1 && e3.column === 7, "an unclosed '{' is an error at the brace");
  const e4 = throwsWith(() => P.parsePgn('[FEN "not a fen"]\n\n*'), /invalid FEN/);
  assert(!!e4, "a bad FEN tag is an error");
  const e5 = throwsWith(() => P.parsePgn("1. e4 e5 2. Nf3 )"), /unmatched/);
  assert(!!e5, "a stray ')' is an error");
}

// --- splitGames -------------------------------------------------------------
{
  const text = fs.readFileSync(path.join(FIXTURES, "games-without-event.pgn"), "utf8");
  const parts = P.splitGames(text);
  assert(parts.length === 2 && parts[1].startsWith('[White "Second"]'), "games without [Event] split at the tag after movetext");
  const bare = P.splitGames("1. e4 e5 1-0\n\n1. d4 d5 *\n");
  assert(bare.length === 2 && bare[1] === "1. d4 d5 *", "bare games split after the result, keeping the move number");
  assert(P.splitGames("1. e4 { [Event not a tag } e5 *").length === 1, "a '[' inside a comment is not a boundary");
  assert(P.splitGames("").length === 0 && P.splitGames("  \n").length === 0, "empty input yields no games");
  const multi = fs.readFileSync(path.join(FIXTURES, "multi-game.pgn"), "utf8");
  assert(P.splitGames(multi).length === 3, "three games in the multi-game fixture");
  assert(P.splitGames(multi).every((c) => P.parsePgn(c).games.length === 1), "...each chunk parses on its own");
}

// --- the tree -----------------------------------------------------------------
{
  const t = T.createTree();
  assert(t.root.id === 0 && t.root.fen === P.START_FEN, "a new tree is the start position at id 0");
  const e4 = T.addMove(t, 0, "e4");
  const e5 = T.addMove(t, e4.id, { from: "e7", to: "e5" });
  const nf3 = T.addMove(t, e5.id, "Nf3");
  assert(e4.id === 1 && e5.id === 2 && nf3.id === 3, "ids increment");
  assert(T.mainlineSans(t).join(" ") === "e4 e5 Nf3", "mainline follows first children");
  const c5 = T.addMove(t, e4.id, "c5");
  assert(e4.children[1] === c5 && T.mainlineSans(t).join(" ") === "e4 e5 Nf3", "a second move from a node is a variation");
  assert(T.addMove(t, e4.id, "e5") === e5, "replaying an existing move returns that node, no fork");
  assert(T.addMove(t, e4.id, "e7e5") === e5, "...also from sloppy notation");
  const nc3 = T.addMove(t, c5.id, "Nc3");
  const nf3b = T.addMove(t, c5.id, "Nf3");
  assert(T.pathTo(t, nf3b.id).map((n) => n.san).join(" ") === "e4 c5 Nf3", "pathTo lists the moves down to the node");
  assert(T.fenAt(nf3b) === new Chess("rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2").fen() ||
    T.fenAt(nf3b).startsWith("rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b"), "fenAt is the position after the move");

  T.promote(t, nf3b.id);
  assert(c5.children[0] === nf3b && c5.children[1] === nc3, "promote makes the variation first at its own branch");
  assert(T.mainlineSans(t).join(" ") === "e4 e5 Nf3", "...without touching the mainline above");
  T.promoteToMain(t, nf3b.id);
  assert(T.mainlineSans(t).join(" ") === "e4 c5 Nf3", "promoteToMain lifts the whole line");
  assert(e4.children[1] === e5, "the old mainline is now the first variation");

  assert(T.deleteNode(t, e5.id) === e4, "deleteNode returns the parent");
  assert(T.nodeAt(t, e5.id) === null && T.nodeAt(t, nf3.id) === null, "...and the subtree is gone");
  assert(T.parentOf(t, nf3b.id) === c5 && T.parentOf(t, 0) === null, "parentOf");
  let threw = false;
  try { T.deleteNode(t, 0); } catch { threw = true; }
  assert(threw, "the root cannot be deleted");
  threw = false;
  try { T.addMove(t, 0, "Ke2"); } catch { threw = true; }
  assert(threw, "an illegal move throws");

  T.setComment(t, nf3b.id, "  Open   Sicilian\n next ");
  T.setNags(t, nf3b.id, [1, "14", 0, -2]);
  T.setShapes(t, nf3b.id, { arrows: [{ from: "f3", to: "d4", color: "G" }], circles: [{ sq: "d4", color: "R" }] });
  assert(nf3b.comment === "Open Sicilian next" && nf3b.nags.join() === "1,14", "setComment / setNags normalise");
  const game = T.toPgnGame(t, { Event: "Tree", Result: "1-0" });
  assert(game.result === "1-0" && game.root.id === undefined, "toPgnGame reads Result and strips ids");
  assert(P.serializePgn(game) ===
    '[Event "Tree"]\n[Result "1-0"]\n\n1. e4 c5 2. Nf3 $1 $14 { [%csl Rd4] [%cal Gf3d4] Open Sicilian next } ( 2. Nc3 )\n1-0\n',
    "the tree exports as expected PGN");

  const t2 = T.deserialize(T.serialize(t));
  assert(JSON.stringify(t2) === JSON.stringify(t), "serialize → deserialize is the identity");
  assert(T.addMove(t2, nf3b.id, "d6").id === t.nextId, "...and ids keep counting from where they were");
  threw = false;
  try { T.deserialize('{"root":{"fen":1}}'); } catch { threw = true; }
  assert(threw, "a malformed blob is refused");

  const fenTree = T.createTree("4k3/8/8/8/8/8/8/4K2R w K - 0 1");
  T.addMove(fenTree, 0, "O-O");
  const fg = T.toPgnGame(fenTree, [["Event", "pos"]]);
  assert(fg.headers.some(([k, v]) => k === "SetUp" && v === "1") && fg.headers.some(([k]) => k === "FEN"),
    "a non-standard start adds SetUp and FEN tags");
  assert(P.serializePgn(fg).includes("1. O-O *"), "...and exports from that position");
  const rt = T.fromPgnGame(P.parsePgn(P.serializePgn(fg)).games[0]);
  assert(rt.startFen === fenTree.startFen && T.mainlineSans(rt).join() === "O-O", "fromPgnGame keeps the start position");
}

// --- 6.1 (review): a foreign comment may end with a backslash ---------------
//
// PGN defines no escape inside a brace comment: the first "}" ends it, full
// stop. This module defines one anyway so that a "}" the user typed survives
// a round trip (escapeCommentText). Applied unconditionally, that private
// reading turns a perfectly valid foreign comment like "{C:\path\}" into
// either an unterminated-comment error or a comment that silently swallows
// the movetext up to some later brace. The private reading now only wins
// where it can be true: it has to terminate, and the span it claims past the
// standard's "}" must not contain a "{" — which our own output never does.
{
  const firstComment = (pgn) => {
    const g = P.parsePgn(pgn).games[0];
    const walk = (n) => { if (n.comment) return n.comment; for (const c of n.children) { const r = walk(c); if (r) return r; } return null; };
    return walk(g.root);
  };

  // 1. the case the review found: a trailing backslash with nothing after it
  assert(firstComment("1. e4 {C:\\path\\}") === "C:\\path\\",
    "a comment ending in a backslash ends at its own brace");

  // 2. the silent half — it must not eat the movetext up to the next brace
  {
    const g = P.parsePgn("1. e4 {C:\\path\\} e5 {fine} 2. Nf3").games[0];
    const sans = [];
    let n = g.root;
    while (n.children.length) { n = n.children[0]; sans.push(n.san); }
    assert(sans.join(" ") === "e4 e5 Nf3", "…and the moves after it are still moves (" + sans.join(" ") + ")");
  }

  // 3. our own round trip still carries a literal "}" and a backslash through
  {
    const g = P.parsePgn("1. e4").games[0];
    g.root.children[0].comment = "a } b \\ c";
    const out = P.serializePgn(g);
    assert(/\\R/.test(out) && !out.includes("\\}"), "the exporter escapes a brace and emits no literal one");
    assert(firstComment(out) === "a } b \\ c", "…and reading it back gives the text unchanged");
  }

  // 4. a comment with no closing brace anywhere is still an error
  assert(throwsWith(() => P.parsePgn("1. e4 {never closed"), /unterminated comment/),
    "a comment with no closing brace at all is still rejected");
}

// --- 7.0: 注释里的 "}" 曾经能让文件再也打不开 ------------------------------
//
// 6.1 把私有转义写成 "\}"，也就是「一个字面右花括号，请别当成结束」。读的时候
// 就必须在那个花括号上猜：它是结束，还是被转义了？6.1 的启发式对我们自己写的
// 文件猜错了——注释里出现 "}" 再出现 "{"，要么静默截断，要么整份文件解析失败。
// 存档槽位存的就是 PGN 文本，所以那是永久丢档。
//
// 7.0 把花括号写成 "\R"，序列化后的注释体里一个字面 "}" 都没有，读的时候就不
// 用猜了：第一个 "}" 就是结束，也就是标准的规则。
{
  const firstComment = (pgn) => {
    const g = P.parsePgn(pgn).games[0];
    const walk = (n) => { if (n.comment) return n.comment; for (const c of n.children) { const r = walk(c); if (r) return r; } return null; };
    return walk(g.root);
  };
  const mainline = (pgn) => {
    const g = P.parsePgn(pgn).games[0];
    const s = []; let n = g.root;
    while (n.children.length) { n = n.children[0]; s.push(n.san); }
    return s.join(" ");
  };
  // 6.1 下这五条各自会截断或抛错
  for (const text of ["}{", "} x {", "a}b{c", "}}{{", "} [%cal Ge2e4] {", "}", "{", "\\R", "a\\Rb"]) {
    const g = P.parsePgn("1. e4").games[0];
    g.root.children[0].comment = text;
    const out = P.serializePgn(g);
    const back = firstComment(out);
    assert(back === text, "注释 " + JSON.stringify(text) + " 原样往返（得到 " + JSON.stringify(back) + "）");
  }
  // 而且后面的着法还是着法，不会被吞进注释
  {
    const g = P.parsePgn("1. e4 e5 2. Nf3").games[0];
    g.root.children[0].comment = "a}b{c";
    const out = P.serializePgn(g);
    assert(mainline(out) === "e4 e5 Nf3", "……且其后的着法一手不少");
  }
  // 外部文件以反斜杠结尾的注释仍然正确（6.1 修的那条不能回退）
  assert(firstComment("1. e4 {C:\\path\\}") === "C:\\path\\", "外部注释以反斜杠结尾，按标准在它自己的花括号处结束");
  assert(mainline("1. e4 {C:\\path\\} e5 {fine} 2. Nf3") === "e4 e5 Nf3", "……且不吞掉后面的着法");
  // 真正没有结束花括号的仍然报错
  assert(throwsWith(() => P.parsePgn("1. e4 {never closed"), /unterminated comment/), "全篇没有右花括号仍然报错");
}

// --- 7.0: 随机树往返模糊测试（固定种子，可复现）----------------------------
//
// 上面那条缺陷是随机往返测出来的，不是读代码读出来的：它只在「注释含 } 且其后
// 含 {」这个组合上现形，而手写的用例不会想到去构造它。所以把那台随机机器留在
// 这里，种子写死。它测的是一个性质，不是一组例子——任何往返不一致都会失败。
{
  let seed = 20260920;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const COMMENTS = [null, "简单", "a } b", "back\\slash", "path\\", "[%cal Gd1d4]",
    "line1\nline2", "a".repeat(120), "半角:; 分号", "{nested}", "%", "$5", "1-0",
    "((()))", "  spaced  ", "}{", "a}b{c", "}}{{", "\\R", "a\\Rb", "]", "[", "\\", "\\\\", "}{"];
  const NAGSETS = [[], [1], [2, 14], [123], [1, 2, 3, 4, 5], [255]];
  const SHAPES = [{ arrows: [], circles: [] },
    { arrows: [{ from: "e2", to: "e4", color: "G" }], circles: [] },
    { arrows: [], circles: [{ sq: "d4", color: "R" }] },
    { arrows: [{ from: "a1", to: "h8", color: "B" }], circles: [{ sq: "e5", color: "Y" }] }];
  const canonN = (n) => ({ san: n.san, comment: n.comment, nags: (n.nags || []).slice().sort((a, b) => a - b), shapes: n.shapes, children: n.children.map(canonN) });
  const canonT = (x) => JSON.stringify({ startFen: x.startFen, root: canonN(x.root) });

  let bad = 0, cases = 0;
  for (let iter = 0; iter < 250 && bad < 3; iter++) {
    const tr = T.createTree();
    let frontier = [0];
    for (let step = 0; step < 14; step++) {
      const id = pick(frontier);
      const g = new Chess(T.fenAt(tr, id));
      const ms = g.moves();
      if (!ms.length) continue;
      let nd;
      try { nd = T.addMove(tr, id, pick(ms)); } catch (_) { continue; }
      if (rnd() < 0.6) T.setComment(tr, nd.id, pick(COMMENTS));
      if (rnd() < 0.4) T.setNags(tr, nd.id, pick(NAGSETS));
      if (rnd() < 0.3) T.setShapes(tr, nd.id, pick(SHAPES));
      frontier.push(nd.id);
      if (frontier.length > 6) frontier.shift();
    }
    tr.result = pick(["1-0", "0-1", "1/2-1/2", "*"]);
    cases++;
    let out, back;
    try {
      out = P.serializePgn(T.toPgnGame(tr, { Event: "fuzz" }));
      back = T.fromPgnGame(P.parsePgn(out).games[0]);
    } catch (e) {
      bad++; console.error("  iter " + iter + " 抛错: " + e.message + "\n" + out); continue;
    }
    if (canonT(tr) !== canonT(back)) { bad++; console.error("  iter " + iter + " 往返不等\n" + out); }
  }
  assert(bad === 0, "随机树往返 " + cases + " 次，逐字段相等（不一致 " + bad + " 处）");
}

// --- 7.5: 大文件导入不再冻住窗口 ------------------------------------------
// 7.4 把一整份文件放在一个同步循环里逐局解析：每局几毫秒，几千局就是好几秒
// 画面不动。现在 parseGamesAsync 每跑 ~16ms 让一次线程；这里用插桩的 pause
// 量两次让出之间最长的一段同步时间（切分也算在第一段里），要求不超过 50ms。
{
  const game = (k) => `[Event "g${k}"]\n[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n` +
    (k % 97 === 13 ? "1. e4 e5 2. Ke3 Nc6 1-0" // illegal: this one must come back null
      : "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6 4. O-O) 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 1-0") + "\n\n";
  const big = (n) => Array.from({ length: n }, (_, k) => game(k)).join("");
  const N = 1000;
  const text = big(N);
  const now = () => performance.now();
  // best of three: on a busy CI runner one garbage-collection pause can push a
  // single slice past 50ms (a shared macOS runner measured 66ms once), while
  // the regression this guards — a parse that never yields — costs seconds
  // on every run, so the minimum still catches it
  let worst = Infinity, pauses = 0, chunks = [], games = [];
  for (let run = 0; run < 3 && worst >= 50; run++) {
    let last = now(), w = 0, p = 0;
    chunks = P.splitGames(text);
    games = await P.parseGamesAsync(chunks, {
      now,
      pause: async () => { w = Math.max(w, now() - last); p++; await null; last = now(); },
    });
    w = Math.max(w, now() - last);
    if (w < worst) { worst = w; pauses = p; }
  }
  const bad = Array.from({ length: N }, (_, k) => k).filter((k) => k % 97 === 13).length;
  assert(chunks.length === N && games.length === N, `${N} 局切出 ${chunks.length} 段、解析出 ${games.length} 个槽位`);
  assert(games.filter((g) => !g).length === bad, `坏的 ${bad} 局是 null，其余照常 —— 一局坏不连累别的`);
  assert(games[1] && games[1].headers.some(([k, v]) => k === "Event" && v === "g1"), "槽位按文件顺序");
  assert(pauses > 0 && worst < 50,
    `${N} 局：解析中让出线程 ${pauses} 次，最长一段同步 ${worst.toFixed(1)}ms（< 50ms）`);
  // splitting stays linear: it looked for the move number in all the text
  // before every boundary, so 4× the games cost ~16× the time (8000 局 9.4s)
  // Best of five on 3000 / 12000 games: at 1500 games the split took ~19ms on
  // a shared macOS runner, where one GC pause read the ratio as 8.1 (CI,
  // PR #98). A quadratic split still reads ~16× here; linear ~4×.
  const time = (n) => { const t = big(n); let best = Infinity;
    for (let r = 0; r < 5; r++) { const t0 = now(); P.splitGames(t); best = Math.min(best, now() - t0); } return best; };
  const s1 = time(3000), s4 = time(12000);
  assert(s4 / s1 < 8, `切分是线性的：3000 局 ${s1.toFixed(0)}ms，12000 局 ${s4.toFixed(0)}ms（比值 ${(s4 / s1).toFixed(1)} < 8）`);
}

// --- v8-0-plan F2: the index and the per-node facts ----------------------------
// The tree answers nodeAt / pathTo from an index now, and each node knows how
// many times its position has occurred along its line. Both must agree with
// the slow answers they replace — a walk of the tree and a replay of the SAN
// list — through every edit that changes the tree's shape.
{
  const walkFind = (tree, id) => {
    const out = [];
    const go = (n, path) => { if (n.id === id) out.push(path.concat(n)); n.children.forEach((c) => go(c, path.concat(n))); };
    go(tree.root, []);
    return out[0] || null;
  };
  const agrees = (tree) => {
    const ids = [];
    const go = (n) => { ids.push(n.id); n.children.forEach(go); };
    go(tree.root);
    return ids.every((id) => {
      const want = walkFind(tree, id);
      const got = [tree.root].concat(T.pathTo(tree, id));
      return T.nodeAt(tree, id) === want[want.length - 1] && got.length === want.length && got.every((n, k) => n === want[k]);
    });
  };
  const t = T.createTree();
  let at = 0;
  for (const san of ["e4", "e5", "Nf3", "Nc6", "Bb5"]) at = T.addMove(t, at, san).id;
  assert(agrees(t), "F2 index: nodeAt / pathTo agree with a walk after addMove");
  const e5 = T.mainline(t)[1].id;
  const alt = T.addMove(t, e5, "Bc4");
  T.addMove(t, alt.id, "Bc5");
  T.promote(t, alt.id);
  assert(agrees(t), "…after a variation and a promote");
  const gone = T.mainline(t)[2].id; // Bc4, promoted
  T.deleteNode(t, gone);
  assert(T.nodeAt(t, gone) === null && agrees(t), "…after deleteNode (the deleted id is gone from the index)");
  const back = T.deserialize(T.serialize(t));
  assert(agrees(back), "…on a deserialized tree");
  T.renumber(back);
  assert(agrees(back), "…and after renumber changed every id");
  assert(T.depthOf(t, at) === 5 && T.depthOf(t, 0) === 0, "depthOf counts plies from the root");

  // repetitions() against ChessFide.repetitionCount's replay, ply by ply
  const reps = (start, sans) => {
    const tree = T.createTree(start || undefined);
    let id = 0;
    const out = [];
    for (let k = 0; k < sans.length; k++) {
      id = T.addMove(tree, id, sans[k]).id;
      out.push([T.repetitions(tree, id), Fide.repetitionCount(start, sans.slice(0, k + 1), Chess)]);
    }
    return out;
  };
  const same = (rows) => rows.every(([a, b]) => a === b);
  const knights = "Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8".split(" ");
  const kr = reps(null, knights);
  assert(same(kr) && kr[kr.length - 1][0] === 5, "repetitions: knight shuffle counts to fivefold like the replay");
  // 1.e4: the ep square is written but no capture exists, so it is the same
  // position as reaching it without the double step (FIDE 9.2)
  assert(same(reps(null, "e4 Nf6 Nf3 Ng8 Ng1 Nf6 Nf3 Ng8 Ng1".split(" "))), "…with an unplayable ep square");
  // a playable ep right makes the first occurrence a different position
  assert(same(reps(null, "e4 Nf6 e5 d5 Nf3 Ng8 Ng1 Nf6 Nf3 Ng8 Ng1 Nf6".split(" "))), "…with a playable ep right");
  // castling rights lost: the start array without them is another position
  const kings = reps(null, "e4 e5 Ke2 Ke7 Ke1 Ke8 Ke2 Ke7 Ke1 Ke8".split(" "));
  assert(same(kings) && kings[5][0] === 1 && kings[9][0] === 2, "…when castling rights change the key");
  const fen = "4k3/8/8/8/8/8/8/R3K3 w Q - 0 1";
  assert(same(reps(fen, "Kd1 Kd8 Ke1 Ke8 Kd1 Kd8 Ke1 Ke8".split(" "))), "…from a FEN start (castling right lost on the first king step)");
  // a variation counts its own line only
  const vt = T.createTree();
  let v = 0;
  for (const san of knights.slice(0, 4)) v = T.addMove(vt, v, san).id;
  const side = T.addMove(vt, T.mainline(vt)[1].id, "Nc3");
  assert(T.repetitions(vt, v) === 2 && T.repetitions(vt, side.id) === 1, "…and a variation counts only the line it is on");
}

// 30.0: a tag longer than the old 4096-byte window is still one tag pair
{
  const essay = "x".repeat(6000) + " \\\"q\\\" " + "y".repeat(100);
  const src = '[Event "Long"]\n[Annotator "' + essay + '"]\n[Result "*"]\n\n1. e4 e5 *\n';
  let g = null;
  try { g = P.parsePgn(src).games[0]; } catch (e) { console.error("  threw: " + e.message); }
  const ann = g && (g.headers.find ? (g.headers.find(([k]) => k === "Annotator") || [])[1] : g.headers.Annotator);
  assert(ann && ann.length === 6000 + 5 + 100 && ann.includes(' "q" '), "30.0 tag pair longer than 4096 bytes parses whole (" + (ann ? ann.length : "throw") + ")");
  assert(P.splitGames(src + "\n" + src).length === 2, "30.0 splitGames with a long tag still finds both games");
}

// 31.0 (P3): a token longer than 64 characters is one token — the tokenizer
// used to read a 64-character slice, and a 70-dash null move came out as two
{
  const T = (x) => P.tokenize(x).tokens.map((k) => k.type + ":" + (k.text || "").length).join(" ");
  assert(T("1. e4 " + "-".repeat(70) + " 2. Nf3 *") === "san:2 nullmove:0 san:3 result:1", "31.0 a 70-dash null move is one token (" + T("1. e4 " + "-".repeat(70) + " 2. Nf3 *") + ")");
  assert(T("1. e4 Q" + "a".repeat(70) + " *") === "san:2 san:71 result:1", "31.0 a 71-character word is one token, read and refused whole");
  assert(T("1. e4 e5 2. \u2658" + "f".repeat(70)) === "san:2 san:2 san:71", "31.0 …a figurine word too");
}

// 31.0 §3.1: what the move list shows of a comment — the commands are data
assert(P.visibleComment("[%clk 0:03:00]") === "" && P.visibleComment("Good [%clk 0:01:02] move [%eval 0.3]") === "Good move" && P.visibleComment("{x} [%emt 0:00:04]") === "{x}" && P.visibleComment(null) === "",
  "31.0 visibleComment drops [%clk] / [%eval] / any [%cmd …] and keeps the words");

// 34.0: results as word processors write them; a comment after the result; a
// file with one bad game whose tags open with [White; and older encodings
{
  const res = (r) => { try { return P.parsePgn("1. e4 e5 " + r).games.map((g) => g.result).join(); } catch (e) { return "threw"; } };
  assert(["1\u20130", "0\u20131", "\u00bd-\u00bd", "1/2\u20131/2"].map(res).join(" ") === "1-0 0-1 1/2-1/2 1/2-1/2", "34.0 1\u20130 and \u00bd-\u00bd are results");
  const two = '[White "A"]\n\n1. e4 1-0 {White resigned} $1\n\n[White "B"]\n\n1. d4 0-1\n';
  assert(P.splitGames(two).length === 2, "34.0 a comment after the result is not a game (" + P.splitGames(two).length + ")");
  const bad = '[White "A"]\n[Black "B"]\n\n1. e4 { never closed\n\n[White "C"]\n\n1. d4 d5 *\n\n[Event "E"]\n[White "D"]\n\n1. c4 *\n';
  assert(ctx.ChessPgn.splitGames(bad).length === 3, "34.0 one unreadable game does not take the file with it (" + ctx.ChessPgn.splitGames(bad).length + ")");
  const D = (...b) => ctx.ChessHost.decodeText(new Uint8Array(b));
  assert(D(0xcd, 0xf5, 0xd4, 0xc2) === "\u738b\u6708" && D(0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72) === "M\u00fcller" && D(0xe7, 0x8e, 0x8b) === "\u738b" && D(0xff, 0xfe, 0x41, 0) === "A",
    "34.0 GB18030, Windows-1252, UTF-8 and UTF-16 files all read");
}

if (failed) {
  console.error(failed + " test(s) failed");
  process.exit(1);
}
console.log("all passed");
