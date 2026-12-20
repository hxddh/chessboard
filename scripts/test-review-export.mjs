/**
 * 30.0: the review as data (review-export.js) — the JSON's shape, the
 * Markdown, and the training PGN that goes back in through the parser.
 *
 * Run: node scripts/test-review-export.mjs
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
for (const f of ["chess.js", "pgn-parser.js", "review-export.js"]) {
  vm.runInContext(compileModuleSync(path.join(root, "src/web/js", f)), ctx, { filename: f });
}
const { ChessReviewExport: X, Chess, ChessPgnParser } = ctx;

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}

// a short game: 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7#
const sans = ["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"];
const g = new Chess();
const moves = sans.map((san, i) => {
  const fen = g.fen();
  g.move(san);
  const f = fen.split(" ");
  return { san, fen, side: f[1], moveNo: Number(f[5]), tag: i === 5 ? "??" : null,
    before: i === 5 ? 20 : 30, after: i === 5 ? 9990 : 25, best: i === 5 ? "g6" : null,
    why: i === 5 ? "Qxf7# mates {at once}." : null };
});
const data = X.reviewData({ tags: { White: "A", Black: "B", Result: "1-0", Event: "Club" }, startFen: new Chess().fen(),
  moves, accuracy: { w: 92.1, b: undefined }, app: "30.0.0" });

assert(data.format === "chessboard.review" && data.version === 1, "format and version come first");
assert(data.moves.length === 7 && data.moves[0].ply === 1 && data.moves[6].ply === 7, "plies count from 1");
assert(JSON.stringify(data.mistakes) === "[6]", "the mistakes list is the ? and ?? plies");
assert(data.accuracy.w === 92.1 && data.accuracy.b === null, "a missing figure is null, never a guess");
assert(data.moves[0].grade === null && data.moves[0].best === null && data.moves[0].why === null, "no grade, no best, no reason: null");
assert(data.moves[5].fenBefore.split(" ")[1] === "b", "fenBefore is the position the move was played in");
const back = JSON.parse(JSON.stringify(data));
assert(back.moves[5].why === "Qxf7# mates {at once}.", "the JSON round-trips");

const pgn = X.trainingPgn(data, "Club");
assert(/\[SetUp "1"\]/.test(pgn) && pgn.includes('[FEN "' + moves[5].fen + '"]'), "a training game starts from the position before the mistake");
assert(/3\.\.\. g6 \{Qxf7# mates at once\.\} \*/.test(pgn), "Black's better move is numbered 3... and the reason is a comment without braces");
const games = ChessPgnParser.parsePgn ? ChessPgnParser.parsePgn(pgn) : ChessPgnParser.parse(pgn);
const list = Array.isArray(games) ? games : games.games || [];
assert(list.length === 1, "the training PGN reads back through the app's own parser");
const replay = new Chess(moves[5].fen);
assert(!!replay.move("g6"), "and its one move is legal where it starts");
assert(X.trainingPgn(X.reviewData({ tags: {}, startFen: "", moves: moves.map((m) => Object.assign({}, m, { tag: null })) })) === "", "no mistakes, no training PGN");

const t = (k) => k;
const tf = (k, a) => k + "(" + a.join("|") + ")";
const md = X.reviewMarkdown(data, t, tf);
assert(md.startsWith("# A – B 1-0\n"), "the Markdown's title is the players and the result");
assert(md.includes("rv.md.mistakeBest(3... Nf6??|+0.20|#1|g6)"), "a mistake is one line: its move and grade, the evaluation either side, the better move");
assert(md.includes("rv.md.accuracyLine(92.1%|—)"), "the accuracy line, a missing side as —");
assert(md.split("\n").filter((l) => /^\| \d/.test(l)).length === 7, "the move table has one row per move");
assert(md.includes("```pgn\n[Event"), "the training PGN is fenced as pgn");
const pipes = X.reviewMarkdown(X.reviewData({ tags: {}, startFen: "", moves: [Object.assign({}, moves[0], { best: "a|b" })] }), t, tf);
assert(pipes.includes("a\\|b"), "a pipe in a cell is escaped");
// 31.0 (P3): a tag with a line break or a control character stays on its line
{
  const evil = X.reviewMarkdown(X.reviewData({ tags: { White: "A\n# Owned", Black: "B\r\n- x", Event: "E\u0007vent\u2028two", Opening: "O\tpen" }, startFen: "", moves: [] }), t, tf);
  const head = evil.split("\n").slice(0, 6);
  assert(head[0] === "# A # Owned – B - x" && !/^# Owned/m.test(evil) && !/^- x/m.test(evil) && head.includes("- **Event**: E vent two") && head.includes("- **Opening**: O pen"),
    "31.0 the Markdown header's tags are one clean line each (" + JSON.stringify(head) + ")");
}

// reviewFacts: off a fake board, through the bag the panel hands it
{
  const games = [new Chess()];
  for (const san of sans) { const n = new Chess(games[games.length - 1].fen()); n.move(san); games.push(n); }
  const tags = sans.map((_, i) => (i === 5 ? "??" : null));
  const scalars = [20, 30, 25, 40, 35, 30, 20, 10000];
  const bests = sans.map((_, i) => (i === 5 ? "g7g6" : null));
  const d = {
    analysisFor: () => ({ tags, scalars, bests, pvs: null, acc: { w: 99, b: null } }), sanHistory: () => sans.slice(),
    gameAt: (i) => games[i], startFen: () => "", openingFor: () => ["C20", "King's Pawn"], t: (k) => k, appVersion: "30.0.0",
    Chess, START_FEN: new Chess().fen(),
    ChessExplain: { explainMistake: (x) => ({ played: x.played }), lineAfter: () => null, explainParts: (ex) => ["after ", { san: ex.played }, " it mates"] },
    ChessReview: { summarizeWinPct: () => ({ acc: { w: 50, b: 12 } }) },
  };
  const f = X.reviewFacts(d, '[Event "Club \\"A\\""]\n[White "A"]\n\n1. e4 *');
  assert(f.tags.Event === 'Club "A"' && f.tags.White === "A" && f.tags.ECO === "C20" && f.tags.Opening === "King's Pawn", "tags from the PGN, the opening from the book");
  assert(f.moves[5].best === "g6" && f.moves[5].why === "after Nf6 it mates", "the better move as SAN and the coach's sentence in plain SAN");
  assert(f.moves[4].best === null && f.moves[4].why === null, "no sentence where the coach said none");
  assert(f.accuracy.w === 99 && f.accuracy.b === 12, "the stored accuracy wins over the recomputed one, side by side");
  assert(f.trainingPgn.includes("3... g6"), "and the training PGN comes with it");
  assert(X.reviewFacts(Object.assign({}, d, { analysisFor: () => null }), "") === null, "unreviewed: nothing to export");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("all review-export tests passed");
