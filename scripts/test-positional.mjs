/**
 * 30.0: the coach's positional facts (positional.js), each on a position
 * built for it, and the sentence explain.js makes of them.
 *
 * Run: node scripts/test-positional.mjs
 */
import { loadAppModules } from "./lib/app-module.mjs";

const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/positional.js", "src/web/js/explain.js", "src/web/js/i18n.js", "src/web/js/game-misses.js"]);
const { Chess, ChessPositional: P, ChessExplain: X, ChessI18n, phaseLetter, phaseOf } = ctx;
X.facts.positional = P.positionalFact; // as review/retry.js does
const zh = (k) => ChessI18n.DICT["zh-CN"][k] || k;

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}
const fact = (fen, played, better) => P.positionalFact(fen, played, better, Chess);
const show = (f) => JSON.stringify(f);

// the rule of the square: the a-pawn needs three moves, the king must stay within three of a1
{
  const fen = "7k/8/8/8/p2K4/8/8/8 w - - 0 1";
  const f = fact(fen, "Ke5", "Kc3");
  assert(f && f.kind === "square" && f.file === "a", "square: Ke5 leaves the a-pawn's square, Kc3 stays in it (" + show(f) + ")");
  assert(fact(fen, "Kc4", "Kc3") === null, "…two moves that both stay in the square: nothing to say");
  assert(fact("7k/8/8/8/p2K4/8/8/1R6 w - - 0 1", "Ke5", "Kc3") === null, "…a rook on the board can stop the pawn: not a pawn ending, no square rule");
  const ex = X.explainMistake({ fen, played: "Ke5", best: "Kc3" }, Chess);
  assert(X.explainKey(ex) === "ex.posSquare" && /方格外/.test(X.explainText(ex, zh)) && /♔c3/.test(X.explainText(ex, zh)),
    "…and the coach says it: " + X.explainText(ex, zh));
}
// the opposition: Ke4 faces the king on e6 with Black to move; Kc4 does not
{
  const fen = "8/8/4k3/8/8/3K4/3P4/8 w - - 0 1";
  const f = fact(fen, "Kc4", "Ke4");
  assert(f && f.kind === "opposition", "opposition: Ke4 takes it, Kc4 gives it away (" + show(f) + ")");
  assert(fact(fen, "Ke4", "Ke3") === null, "…the played move holding it is not a loss of it");
}
// castling rights thrown away by a king walk
{
  const f = fact("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "Ke2", "Nf3");
  assert(f && f.kind === "castle", "castle: Ke2 gives up castling, Nf3 keeps it (" + show(f) + ")");
}
// the pawns in front of a castled king
{
  const f = fact("r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7", "g4", "Bg5");
  assert(f && f.kind === "shield", "shield: g4 pushes a pawn from in front of the king on g1 (" + show(f) + ")");
  // 31.0 (P2): a rook ending — h4 for luft weakens nothing a lone rook can reach
  // (31.0 §5.1: Ra7 is the seventh rank, which is what there is to say)
  assert((fact("1r4k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "h4", "Ra7") || {}).kind !== "shield",
    "31.0: …in a pure rook ending a pawn moved from the king's cover is not a weakened shield");
}
// 31.0 (P2): the endings' facts are behind the check guard — after c7+ Black
// must answer the check, and the h-pawn "outside the square" never moves
{
  assert(fact("3k4/8/2P5/8/7p/8/3K4/8 w - - 0 1", "c7+", "Ke2") === null,
    "31.0: c7+ leaves the king outside the h-pawn's square, but the check comes first: no square fact");
  assert(fact("3k4/8/2P5/8/7p/8/3K4/8 w - - 0 1", "Kc2", "Ke2").kind === "square",
    "31.0: …the same king walk without the check is still the square");
}
// a knight's outpost: d5, guarded by e4, and Black has no c-pawn to chase it
// (31.0: nor a piece on it — the knight went from f6 to h6)
{
  const fen = "r1bqkb1r/pp3ppp/2np3n/4p3/4P3/2N5/PPP1BPPP/R1BQK1NR w KQkq - 0 1";
  const f = fact(fen, "a3", "Nd5");
  assert(f && f.kind === "outpost" && f.sq === "d5", "outpost: Nd5 lands where no pawn and no piece can chase it (" + show(f) + ")");
  // 31.0 (P2): the f6 knight hits d5 — it takes or trades on the square, no outpost
  assert(fact("r1bqkb1r/pp3ppp/2np1n2/4p3/4P3/2N5/PPP1BPPP/R1BQK1NR w KQkq - 0 1", "a3", "Nd5") === null,
    "31.0: …a knight on f6 attacking d5: not an outpost");
  assert(fact("6k1/5bpp/8/8/4P3/2N5/P7/6K1 w - - 0 1", "Na4", "Nd5") === null,
    "31.0: …a bishop on f7 sweeping d5: not an outpost");
  const chased = "r1bqkb1r/pp3ppp/2np1n2/4p3/2p1P3/2N5/PP2BPPP/R1BQK1NR w KQkq - 0 1";
  assert(!fact(chased.replace("2p1P3", "4P3").replace("pp3ppp", "ppp2ppp"), "a3", "Nd5"), "…with a c7 pawn that can play …c6: no outpost");
}
// a passed pawn handed over: b4 steps level with the a4 pawn, which then has nothing in front of it
{
  const f = fact("4k3/8/8/8/p7/8/1P6/2K5 w - - 0 1", "b4", "Kb1");
  assert(f && f.kind === "passer" && f.file === "a", "passer: b4 steps past the a-pawn and leaves it passed (" + show(f) + ")");
}
// a capture that leaves a pawn isolated, beside a quiet better move
{
  const f = fact("4k3/8/8/8/2p5/2PP4/8/4K3 w - - 0 1", "dxc4", "Kd2");
  assert(f && f.kind === "isolated" && f.file === "c", "structure: dxc4 leaves c3–c4 alone on their file (" + show(f) + ")");
}
// quiet only: beside a capturing or checking better move a structure fact is not said
{
  assert(fact("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "Ke2", "Qh5") !== null, "castle beside a quiet queen move is said");
  assert(fact("rnbqkbnr/ppp2ppp/8/3pp3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3", "Ke2", "exd5") === null,
    "…but not beside a capture: the position is about the capture");
}
// the same move, or nonsense, says nothing
assert(fact("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e4", "e4") === null, "the same move: nothing");
assert(fact("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "Ke2", "e4") === null, "an illegal move: nothing, no throw");

// 31.0 §5.1: piece activity — development, open file, seventh, king to the centre
{
  // 2…g5 against 2…Nf6, two minors still at home (the coach corpus's own row)
  const dev = "rnbqkbnr/p1pppppp/8/1p6/8/5N1P/PPPPPPP1/RNBQKB1R b KQkq - 0 2";
  assert(show(fact(dev, "g5", "Nf6")) === '{"kind":"develop","sq":"f6"}', "develop: a wing pawn instead of a knight out");
  assert(fact(dev, "e6", "Nf6") === null, "…a centre pawn (it opens a bishop) is not called a missed development");
  assert(fact(dev, "Nc6", "Nf6") === null, "…developing another piece is development too");
  assert(fact("rnbqkbnr/p1pppppp/8/1p6/8/5N1P/PPPPPPP1/RNBQKB1R b KQkq - 0 13", "g5", "Nf6") === null, "…past move 12 it is not the opening any more");
  const ex = X.explainMistake({ fen: dev, played: "g5", best: "Nf6" }, Chess);
  assert(X.explainKey(ex) === "ex.posDevelop" && /没出子/.test(X.explainText(ex, zh)), "…and the coach says it: " + X.explainText(ex, zh));
  // Rad1 onto the open d-file (no pawn on it) against e5
  const of = "2rr2k1/1bb1qppp/p3pn2/1p6/1P2PP2/P1NB4/1B2Q1PP/R4RK1 w - - 1 19";
  assert(show(fact(of, "e5", "Rad1")) === '{"kind":"openFile","file":"d"}', "openFile: Rad1 takes the d-file, e5 does not");
  assert(fact(of, "Rfd1", "Rad1") === null, "…the other rook to the same open file: nothing between them");
  assert(fact("2r3k1/1bb1qppp/p3pn2/1p6/1P1PPP2/P1NB4/1B2Q1PP/R4RK1 w - - 1 19", "e5", "Rad1") === null, "…a d-pawn on the file: not open");
  // a rook to the seventh with the king on the back rank
  const sv = "6k1/pp3ppp/8/8/8/8/PP3PPP/3R2K1 w - - 0 25";
  assert(show(fact(sv, "a3", "Rd7")) === '{"kind":"seventh"}', "seventh: Rd7 with the king on g8 and pawns on the seventh");
  assert(fact(sv, "Rc1", "Rd7") === null || fact(sv, "Rc1", "Rd7").kind === "seventh", "…(a rook move elsewhere still misses the seventh)");
  // the king to the centre in a rook ending
  const kc = "3r2k1/6pp/8/8/8/8/6PP/3R2K1 w - - 0 30";
  assert(show(fact(kc, "h3", "Kf2")) === '{"kind":"kingCentre"}', "kingCentre: Kf2 in a rook ending, h3 leaves the king on g1");
  assert(fact("3q2k1/6pp/8/8/8/8/6PP/3Q2K1 w - - 0 30", "h3", "Kf2") === null, "…queens on: not an ending, no king walk");
  assert(fact(kc, "Kf1", "Kf2") === null, "…a king move against a king move: nothing to say");
}

// 30.0: phases by material — the end is what is left on the board, not the move number
{
  assert(phaseLetter("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1") === "o", "phase: the start is the opening");
  assert(phaseLetter("r1b1k2r/pp3ppp/2n2n2/8/8/2N2N2/PP3PPP/R1B1K2R w KQkq - 0 14") === "m", "…queens off, everything else on, move 14: the middle (npm 40)");
  assert(phaseLetter("4k2r/pp3ppp/2n5/8/8/5N2/PP3PPP/4K2R w - - 0 20") === "e", "…a rook and a knight each at move 20: the end (npm 16)");
  assert(phaseLetter("r1bqk2r/pp3ppp/2n2n2/8/8/2N2N2/PP3PPP/R1BQK2R w KQkq - 0 41") === "m", "…a full set of pieces at move 41 is still the middle");
  assert(phaseOf(40, "m") === "middle" && phaseOf(20, "e") === "end" && phaseOf(20, null) === "middle" && phaseOf(40) === "end",
    "phaseOf: the recorded letter wins; without one, the move number as before");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("positional: all passed");
