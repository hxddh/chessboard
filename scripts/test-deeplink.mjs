/**
 * 30.0: chessboard: links (deeplink.js) — what a link may ask for, what is
 * refused, and the PGN it becomes, read back through the app's own parser.
 *
 * Run: node scripts/test-deeplink.mjs
 */
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { compileModuleSync } from "./bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["chess.js", "pgn-parser.js", "game-tree.js", "deeplink.js"]) {
  vm.runInContext(compileModuleSync(path.join(root, "src/web/js", f)), ctx, { filename: f });
}
const { ChessDeepLink: L, Chess, ChessPgnParser, ChessTree } = ctx;

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}
const P = (s) => L.parseLink(s, Chess);
const enc = encodeURIComponent;

// --- what a link may ask for ---------------------------------------------
let r = P("chessboard://open?moves=e4%20e5%20Nf3%20Nc6%20Bb5");
assert(r.ok && r.sans.join(" ") === "e4 e5 Nf3 Nc6 Bb5" && r.ply === 5 && r.fen === null && r.view === "board", "moves from the start, shown at the end");
r = P("chessboard://open?moves=e2e4,e7e5,g1f3&ply=2");
assert(r.ok && r.sans.join(" ") === "e4 e5 Nf3" && r.ply === 2, "UCI and commas read as well; ply picks the position");
r = P("chessboard://open?moves=e4+e5+Qh5+Nc6+Bc4+Nf6+Qxf7%23");
assert(!r.ok && r.field === "moves", "+ is SAN's check, not a space: e4+ is not a move from the start");
r = P("chessboard://open?moves=" + enc("e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#"));
assert(r.ok && r.sans[6] === "Qxf7#", "a mate keeps its #");
r = P("chessboard://open?moves=" + enc("e4 f5 Qh5+"));
assert(r.ok && r.sans[2] === "Qh5+", "a check keeps its +");
const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
r = P("chessboard://open?fen=" + enc(fen) + "&moves=Bb5%20a6&arrows=b5c6:r,e1g1&view=review");
assert(r.ok && r.fen === fen && r.sans.join(" ") === "Bb5 a6" && r.view === "review", "a FEN, moves from it, and the review view");
assert(r.ok && r.arrows.length === 2 && r.arrows[0].color === "R" && r.arrows[1].color === "G", "arrows, coloured or green");
r = P("chessboard:open?fen=" + enc(fen));
assert(r.ok && r.sans.length === 0 && r.ply === 0, "chessboard:open without slashes, a position with no moves");
assert(P("CHESSBOARD://open/?ply=end").ok, "the scheme in any case, a trailing slash, ply=end");
assert(P("chessboard://open").ok, "a bare open is the start position");

// --- what is refused, and which field said so -----------------------------
const no = (s, field, why) => { const x = P(s); assert(!x.ok && x.field === field, why + " → " + field); };
no("https://example.com/?moves=e4", "link", "another scheme");
no("chessboard://delete?all=1", "link", "another verb");
no("chessboard://open?moves=e4%20e4", "moves", "an illegal move");
no("chessboard://open?moves=e4%20Ke7%20Ke2%20Kd6%20Kf3%20Kxe4", "moves", "a capture that is not there");
no("chessboard://open?fen=" + enc("8/8/8/8/8/8/8/8 w - - 0 1"), "fen", "a board with no kings");
no("chessboard://open?fen=" + enc("not a fen"), "fen", "a FEN that is not one");
no("chessboard://open?moves=e4&ply=2", "ply", "a ply past the moves");
no("chessboard://open?moves=e4&ply=-1", "ply", "a negative ply");
no("chessboard://open?arrows=e2e9", "arrows", "an arrow off the board");
no("chessboard://open?arrows=e2e2", "arrows", "an arrow to its own square");
no("chessboard://open?arrows=e2e4:x", "arrows", "an unknown colour");
no("chessboard://open?arrows=" + Array.from({ length: 17 }, () => "e2e4").join(","), "arrows", "more than 16 arrows");
no("chessboard://open?view=settings", "view", "a view a link may not open");
no("chessboard://open?run=rm", "run", "a field it does not know");
no("chessboard://open?ply=1&ply=2", "link", "a field twice");
no("chessboard://open?fen=%E0%A4%A", "link", "broken percent-encoding");
no("chessboard://open?moves=" + "e4%20".repeat(500), "link", "longer than 2048");
r = P("chessboard://open?moves=" + Array.from({ length: 100 }, () => "g1f3,g8f6,f3g1,f6g8").join(","));
assert(r.ok && r.sans.length === 400 && r.sans[399] === "Ng8", "400 moves in UCI fit a link, and every one is played");

// --- the PGN it becomes ----------------------------------------------------
function treeOf(p) {
  return ChessTree.fromPgnGame(ChessPgnParser.parsePgn(L.linkPgn(p)).games[0]);
}
r = P("chessboard://open?fen=" + enc(fen) + "&moves=Bb5%20a6%20Ba4&ply=2&arrows=b5c6:r");
let pgn = L.linkPgn(r);
assert(pgn.includes('[FEN "' + fen + '"]') && pgn.includes("3. Bb5 a6 {[%cal Rb5c6]} 4. Ba4 *"), "the PGN starts from the FEN, the arrows on the position shown");
let tree = treeOf(r);
const line = ChessTree.mainline(tree);
const n = line[1];
assert(ChessTree.mainlineSans(tree).join(" ") === "Bb5 a6 Ba4" && n.shapes && n.shapes.arrows.length === 1 && n.shapes.arrows[0].from === "b5", "and it reads back with the arrow on that move");
r = P("chessboard://open?fen=" + enc("4k3/8/8/8/8/8/4P3/4K3 b - - 0 40") + "&moves=Kd7%20e4&arrows=e4e5");
pgn = L.linkPgn(r);
assert(pgn.includes("40... Kd7 41. e4 {[%cal Ge4e5]} *"), "Black to move first: 40... and the count goes on");
r = P("chessboard://open?arrows=e2e4&ply=0&moves=e4");
pgn = L.linkPgn(r);
assert(/\n\n\{\[%cal Ge2e4\]\} 1\. e4 \*/.test(pgn), "ply 0: the arrows come before the first move");
tree = treeOf(r);
assert(tree.root.shapes && tree.root.shapes.arrows.length === 1, "…and the parser puts them on the start position");

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("all deeplink tests passed");
