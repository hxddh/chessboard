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
no("chessboard://open?moves=" + "e4%20".repeat(1700), "link", "longer than 8192 (LINK_MAX)");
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
// 31.0 (P3): the [FEN] tag is the rules engine's spelling, not the link's
r = P("chessboard://open?fen=" + enc("4k3/8/8/8/8/8/4P3/4K3 w - - +0 01") + "&moves=e4");
assert(r.ok && r.fen === "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1" && L.linkPgn(r).includes('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]'),
  "31.0 a link's FEN is normalised before it reaches the PGN (" + r.fen + ")");

// --- 31.0 (P2): io.js openLinks — a review belongs to the game its link opened ---
// The review pass is waited for, tied to the game it was asked for (its tree),
// caught, and not asked for at all with no moves; a later link or game meanwhile
// is left alone.
{
  for (const f of ["pgn.js", "learning.js", "io.js"]) vm.runInContext(compileModuleSync(path.join(root, "src/web/js", f)), ctx, { filename: f });
  const stubEl = () => ({ addEventListener() {}, setAttribute() {}, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [] });
  const stubDoc = { getElementById: stubEl, querySelector: () => null, querySelectorAll: () => [], createElement: stubEl, addEventListener() {} };
  const store = { game: {}, session: {}, ui: {}, commit: () => {} };
  let cur = new Chess();
  const views = [], toasts = [], analysed = [];
  let cleared = 0;
  const passes = [];
  const io = ctx.createIO({
    Chess, ChessPgnParser, ChessPgn: ctx.ChessPgn, ChessLibrary: { sideOf: () => null }, ChessTree, ChessEditor: null, ChessHost: {}, ChessDialog: {}, tdot: (...a) => a.join(" "),
    doc: stubDoc, t: (k) => k, tf: (k, a) => k + ":" + (a || []).join(","), Persist: {}, store,
    game: { header: () => {}, pgn: () => cur.pgn() },
    gameLoad: (fen) => { cur = new Chess(fen); store.game.tree = {}; },
    gameLoadPgn: (text) => { cur = new Chess(); cur.load_pgn(text, { sloppy: true }); store.game.tree = {}; return true; },
    sanHistory: () => cur.history(), toast: (m) => toasts.push(m), dismissToast: () => { cleared++; }, appGameOver: () => true, atStake: () => false,
    invalidateEngine: () => {}, stopEditor: () => {}, clearEndingFlags: () => {}, adoptHeaderResult: () => {}, restoreAnalysis: () => {},
    resetClocks: () => {}, syncAutoFlip: () => {}, switchMode: () => {}, Shell: { toBoard: () => {} }, saveGame: () => {},
    moveCount: (n) => String(n), maybeEngineTurn: () => {},
    setViewIndex: (i) => views.push(i),
    // a pass the test settles by hand, in any order
    analyzeGame: () => { analysed.push(cur.history().join(" ")); return new Promise((res, rej) => passes.push({ res, rej })); },
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  // two review links in a row: the first one's pass ends after the second link opened
  const first = io.openLinks(["chessboard://open?moves=e4%20e5&view=review"]);
  await flush(); await flush();
  const second = io.openLinks(["chessboard://open?moves=d4&ply=1&view=review"]);
  await flush(); await flush();
  passes[0].res();
  await first;
  assert(!store.ui.reviewOpen, "31.0 an older link's review, finished after a newer link opened, does not open the review");
  passes[1].res();
  await second;
  assert(store.ui.reviewOpen === true && views[views.length - 1] === 1, "31.0 …the newer link's review opens, on its own ply (" + views.join(",") + ")");
  assert(!toasts.length && cleared === 2, "42.1 a link's game goes to its review with no toast over it, and what the last one said is put away (" + toasts.join() + "; " + cleared + ")");
  // a failed pass is caught, not thrown out of openLinks
  store.ui.reviewOpen = false;
  const third = io.openLinks(["chessboard://open?moves=c4&view=review"]);
  await flush(); await flush();
  passes[2].rej(new Error("engine gone"));
  let threw = false;
  try { await third; } catch (_) { threw = true; }
  assert(!threw && !store.ui.reviewOpen, "31.0 a review pass that fails is caught: no unhandled rejection, no review opened");
  // a link with no moves asks for no pass
  const n = analysed.length;
  await io.openLinks(["chessboard://open?fen=" + enc("8/8/8/4k3/8/8/8/4K3 w - - 0 1") + "&view=review"]);
  assert(analysed.length === n && !store.ui.reviewOpen, "31.0 a position with no moves is not sent to the review pass");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("all deeplink tests passed");
