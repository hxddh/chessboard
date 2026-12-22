/**
 * 13.0 H: the Maia layer (src/web/js/human/) held to lc0's rules — the
 * tables, the move indices, the 112 input planes, the net's shape — and the
 * 1100 net's answers in a few positions held to what they were when they
 * were checked by hand (scripts/measure-human.mjs measures the rest).
 *
 *   node scripts/test-human.mjs
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";

let failed = 0;
const assert = (ok, msg) => { if (ok) console.log("ok   " + msg); else { failed++; console.error("FAIL " + msg); } };

const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/human/lc0-tables.js", "src/web/js/human/maia-net.js", "src/web/js/human/pick.js"]);
const { Chess, IDX_TO_MOVE, CONV_POLICY_MAP, parseNet, encodePlanes, moveIndex, movePolicy, maiaCore, pickHuman, guardMoves, guardPolicy, slipMoves, slipPolicy } = ctx;

// --- the tables -------------------------------------------------------------------
assert(IDX_TO_MOVE.length === 1858 && new Set(IDX_TO_MOVE).size === 1858, "1858 policy moves, none twice");
const mapped = [...CONV_POLICY_MAP].filter((j) => j >= 0);
assert(CONV_POLICY_MAP.length === 73 * 64 && mapped.length === 1858 && new Set(mapped).size === 1858,
  "the convolutional map: 73 planes × 64 squares, every one of the 1858 moves exactly once");
assert(IDX_TO_MOVE.includes("e1h1") && IDX_TO_MOVE.includes("e1a1") && !IDX_TO_MOVE.includes("a7a8n") && IDX_TO_MOVE.includes("a7a8q"),
  "castling is king-takes-rook, a knight promotion is the bare move");

// --- move indices ---------------------------------------------------------------------
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const idx = (m) => IDX_TO_MOVE.indexOf(m);
assert(moveIndex("e2e4", START) === idx("e2e4"), "White's e2e4 is e2e4");
assert(moveIndex("e7e5", AFTER_E4) === idx("e2e4"), "Black's e7e5 is seen from Black's side: e2e4");
const CASTLE = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
assert(moveIndex("e1g1", CASTLE) === idx("e1h1") && moveIndex("e1c1", CASTLE) === idx("e1a1"), "White castles as the king takes its rook");
const CASTLE_B = "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1";
assert(moveIndex("e8g8", CASTLE_B) === idx("e1h1") && moveIndex("e8c8", CASTLE_B) === idx("e1a1"), "…and Black, turned");
const KING_STEP = "8/8/8/8/8/8/8/4K2k w - - 0 1";
assert(moveIndex("e1f1", KING_STEP) === idx("e1f1"), "a king's ordinary step from e1 is not castling");
const PROMO = "8/4P1k1/8/8/8/8/5K2/8 w - - 0 1";
assert(moveIndex("e7e8q", PROMO) === idx("e7e8q") && moveIndex("e7e8n", PROMO) === idx("e7e8") && moveIndex("e7e8r", PROMO) === idx("e7e8r"),
  "promotions: q/r/b by suffix, a knight as the bare move");

// --- the input planes ---------------------------------------------------------------
const P = (x, plane) => [...x.subarray(plane * 64, plane * 64 + 64)];
const ones = (a) => a.reduce((s, v, i) => (v ? s.concat(i) : s), []);
{
  const x = encodePlanes([START]);
  assert(x.length === 112 * 64, "112 planes of 64");
  assert(ones(P(x, 0)).join() === "8,9,10,11,12,13,14,15" && ones(P(x, 11)).join() === "60", "start: our pawns on the second rank, their king on e8");
  assert(P(x, 13).every((v) => v === 0), "start: the positions before the first are empty");
  assert(P(x, 104).every((v) => v === 1) && P(x, 107).every((v) => v === 1) && P(x, 108).every((v) => v === 0) && P(x, 111).every((v) => v === 1),
    "start: castling both ways for both, White to move, the plane of ones");
}
{
  const c = new Chess();
  const fens = [c.fen()];
  c.move("e4"); fens.push(c.fen());
  const x = encodePlanes(fens);
  assert(ones(P(x, 0)).join() === "8,9,10,11,12,13,14,15", "after 1.e4, Black to move: Black's pawns on the second rank, turned");
  assert(ones(P(x, 6)).includes(36) && !ones(P(x, 6)).includes(52), "…and White's e4 pawn on e5 as Black sees it (e2 is empty)");
  assert(ones(P(x, 13)).join() === "8,9,10,11,12,13,14,15" && ones(P(x, 19)).includes(52), "…and the position before it, from Black's side too (White's e-pawn still home)");
  assert(P(x, 108).every((v) => v === 1), "…with the Black-to-move plane on");
}
{
  const c = new Chess();
  const fens = [c.fen()];
  for (const m of ["Nf3", "Nf6", "Ng1", "Ng8"]) { c.move(m); fens.push(c.fen()); }
  const x = encodePlanes(fens);
  assert(P(x, 12).every((v) => v === 1), "a position seen before carries the repetition plane");
  assert(P(x, 109).every((v) => v === 4), "the 50-move plane carries the half-move count as is (4)");
}
{
  const fen = "8/8/8/8/8/8/5k2/4K3 w - - 7 60";
  const x = encodePlanes([fen]);
  assert(ones(P(x, 13 + 5)).join() === ones(P(x, 5)).join() && ones(P(x, 13 * 7 + 5)).length === 1,
    "a game from a FEN fills the missing history with that position (lc0's fen_only)");
}

// --- the net --------------------------------------------------------------------------
const net = parseNet(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-1100.pb.gz"))));
assert(net.input.ins === 112 && net.input.outs === 64 && net.residual.length === 6 && net.residual.every((r) => !!r.se) &&
  net.policy1.outs === 64 && net.policy.outs === 80, "maia-1100: 112 → 64, six SE residual blocks, a 64 → 80 policy head");
for (const band of [1300, 1500, 1700, 1900]) {
  const n = parseNet(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-" + band + ".pb.gz"))));
  assert(n.residual.length === 6 && n.policy.outs === 80, "maia-" + band + " has the same shape");
}
{
  let refused = "";
  try { parseNet(new Uint8Array([0x22, 0x02, 0x12, 0x00])); } catch (e) { refused = e.message; }
  assert(/input format 0/.test(refused), "a file of another shape is refused by name, not run (" + refused + ")");
}

// The answers, checked by hand when this was written (13.0): plausible
// human moves — 1.e4 and 1.d4 first; the Fried Liver lunge 4.Ng5, which a
// 1100 plays more than a 1900; castling and both promotions by colour.
const play = (sans, fen) => {
  const c = fen ? new Chess(fen) : new Chess();
  const fens = [c.fen()];
  for (const m of sans) { c.move(m); fens.push(c.fen()); }
  const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
  return movePolicy(net, fens, legal);
};
const top = (pol, k = 2) => pol.slice(0, k).map((r) => r.uci).join(" ");
const near = (pol, uci, want) => { const r = pol.find((x) => x.uci === uci); return !!r && Math.abs(r.p * 100 - want) < 0.5; };
{
  const pol = play([]);
  assert(top(pol) === "e2e4 d2d4" && near(pol, "e2e4", 66.1) && near(pol, "d2d4", 21.0), "1100 at the start: e4 66.1%, d4 21.0%");
  assert(Math.abs(pol.reduce((s, r) => s + r.p, 0) - 1) < 1e-6, "…the legal moves' probabilities sum to one");
}
{
  const pol = play(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"]);
  assert(top(pol, 1) === "f3g5" && near(pol, "f3g5", 40.2), "1100 after 3…Nf6: Ng5 40.2%");
}
assert(top(play(["e4"]), 1) === "e7e5", "1100 answers 1.e4 with …e5");
assert(top(play([], "8/4P1k1/8/8/8/8/5K2/8 w - - 0 1"), 1) === "e7e8q" && top(play([], "8/5k2/8/8/8/8/4p1K1/8 b - - 0 1"), 1) === "e2e1q",
  "a pawn on the seventh promotes to a queen, for either side");

// The worker carries maiaCore as source text (human/worker.js): it must
// refer to nothing outside itself, or the worker dies on its first message.
{
  const rebuilt = new Function("return (" + maiaCore.toString() + ")")()(Array.from(IDX_TO_MOVE), Int16Array.from(CONV_POLICY_MAP));
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-1100.pb.gz")));
  const n2 = rebuilt.parseNet(new Uint8Array(raw));
  const c = new Chess();
  const legal = c.moves({ verbose: true }).map((m) => m.from + m.to);
  const a = rebuilt.movePolicy(n2, [c.fen()], legal), b = movePolicy(net, [c.fen()], legal);
  assert(a.length === b.length && a.every((r, i) => r.uci === b[i].uci && Math.abs(r.p - b[i].p) < 1e-6),
    "maiaCore rebuilt from its own text (as the worker builds it) answers exactly as the module does");
}

// --- the draw and the guard (human/pick.js) ---------------------------------------
{
  const pol = [{ uci: "e2e4", p: 0.6 }, { uci: "d2d4", p: 0.3 }, { uci: "g1f3", p: 0.095 }, { uci: "a2a3", p: 0.005 }];
  const seq = (xs) => { let i = 0; return () => xs[i++ % xs.length]; };
  const draws = (temp) => { const n = {}; const rng = seq([...Array(200).keys()].map((k) => (k + 0.5) / 200)); for (let k = 0; k < 200; k++) { const u = pickHuman(pol, { temp }, rng, null); n[u] = (n[u] || 0) + 1; } return n; };
  const warm = draws(1), cold = draws(0.5);
  assert(!warm.a2a3 && !cold.a2a3, "a move under 1% is never drawn");
  assert(Math.abs(warm.e2e4 - 120) <= 2 && cold.e2e4 > warm.e2e4, "temp 1 draws by the net's odds (e4 120 of 200); a colder draw takes the likely move more (" + warm.e2e4 + " → " + cold.e2e4 + ")");
  const styled = pickHuman(pol, { temp: 1 }, () => 0, (u) => (u === "d2d4" ? 5 : u === "g1f3" ? 9 : 0));
  assert(styled === "d2d4", "a style picks among the moves at least half as likely as the one drawn (d4 for e4; Nf3 is too rare)");
  assert(guardMoves(pol).join() === "e2e4,d2d4,g1f3", "the guard asks about the moves the draw could play");
  const sc = new Map([["e2e4", -250], ["d2d4", 20], ["g1f3", -100]]);
  assert(guardPolicy(pol, sc, 150).map((r) => r.uci).join() === "d2d4,g1f3", "the guard drops a move more than `guard` below the best (e4 at −270)");
  assert(guardPolicy(pol, new Map(), 150) === pol, "…and keeps them all when nothing was scored");
}

// --- 25.4: a queen or rook hung for nothing is taken on the low rungs ------------
{
  const { freeTakes } = ctx;
  assert(freeTakes("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", Chess).join() === "d1d5", "25.4: an undefended queen is a free take");
  assert(freeTakes("4k3/8/4p3/3q4/8/8/8/3RK3 w - - 0 1", Chess).length === 0, "…a defended one is not");
  assert(freeTakes("4r1k1/5ppp/8/q7/8/8/5PPP/R5K1 w - - 0 1", Chess).length === 0, "…nor one whose capture walks into mate in one (Rxa5 Re1#)");
  const pol = [{ uci: "e1e2", p: 0.5 }, { uci: "e1f2", p: 0.3 }, { uci: "d1d5", p: 0.2 }];
  const seq = () => { let i = 0; return () => [0.1, 0.6, 0.3][i++ % 3]; };
  const hot = { temp: 4.6 }, cold = { temp: 0.7 };
  const r1 = seq(), r2 = seq();
  const plain = [0, 1, 2].map(() => pickHuman(pol, hot, r1, null));
  const guarded = [0, 1, 2].map(() => pickHuman(pol, hot, r2, null, ["d1d5"]));
  assert(plain.some((u) => u !== "d1d5") && guarded.every((u) => u === "d1d5"), "25.4: a hot rung takes the free queen whatever it drew (" + plain.join(",") + " → " + guarded.join(",") + ")");
  const r3 = seq(), r4 = seq();
  assert([0, 1, 2].map(() => pickHuman(pol, cold, r3, null)).join() === [0, 1, 2].map(() => pickHuman(pol, cold, r4, null, ["d1d5"])).join(),
    "…a rung at or below its band's temperature draws as before");
  const r5 = seq(), r6 = seq();
  assert([0, 1, 2].map(() => pickHuman(pol, hot, r5, null)).join() === [0, 1, 2].map(() => pickHuman(pol, hot, r6, null, [])).join(),
    "…and without a free take the draw, and the generator, are untouched");
}

// --- 27.0 (review-26.0 §5.4): the lowest two rungs take a free minor piece too -----
// a walkthrough had 皮普 take 2 of 5 pieces hung on purpose — two free bishops walked past
{
  const { freeTakes } = ctx;
  const bishop = "4k3/8/8/3b4/8/8/8/3RK3 w - - 0 1"; // Rxd5, nothing takes back
  assert(freeTakes(bishop, Chess).length === 0 && freeTakes(bishop, Chess, true).join() === "d1d5",
    "27.0: a hung bishop is a free take only where minors count (" + freeTakes(bishop, Chess, true).join() + ")");
  assert(freeTakes("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", Chess, true).join() === "d1d5", "…a hung knight too");
  assert(freeTakes("4k3/8/4p3/3b4/8/8/8/3RK3 w - - 0 1", Chess, true).length === 0, "…a defended bishop is not");
  assert(freeTakes("4r1k1/5ppp/8/b7/8/8/5PPP/R5K1 w - - 0 1", Chess, true).length === 0, "…nor one whose capture walks into mate in one (Rxa5 Re1#)");
  assert(freeTakes("4k3/7q/8/3b4/8/8/8/3RK2R w K - 0 1", Chess, true).join() === "h1h7,d1d5",
    "…and the most valuable free piece comes first (the queen before the bishop)");
  const pol = [{ uci: "e1e2", p: 0.5 }, { uci: "e1f2", p: 0.3 }, { uci: "d1d5", p: 0.2 }];
  const seq = () => { let i = 0; return () => [0.1, 0.6, 0.3][i++ % 3]; };
  const pip = { temp: 5.5, freeMinor: true }, r1 = seq();
  assert([0, 1, 2].map(() => pickHuman(pol, pip, r1, null, freeTakes(bishop, Chess, pip.freeMinor))).every((u) => u === "d1d5"),
    "27.0: a freeMinor rung takes the free bishop whatever it drew");
  const eng = fs.readFileSync(path.join(ROOT, "src/web/js/engine.js"), "utf8");
  const lad = fs.readFileSync(path.join(ROOT, "scripts/lib/ladder-player.mjs"), "utf8");
  const rows = [...eng.matchAll(/^\s+(\w+): \{ (?:maia|elo|nodes|movetime|skill)[^\n]*\}/gm)];
  const minor = rows.filter((m) => /freeMinor: true/.test(m[0])).map((m) => m[1]);
  assert(minor.join() === "beginner,casual", "27.0: freeMinor is set on the lowest two rungs and no other (" + minor.join() + ")");
  assert(/human\.H\.freeTakes\(fen, persona\.Chess, base\.freeMinor\)/.test(eng) && /Pick\.freeTakes\(fen, Chess, row\.freeMinor\)/.test(lad),
    "27.0: the app and the ladder both ask freeTakes for minors on a freeMinor rung — the rung measured is the rung that plays");
}

// --- 32.0: the rungs under 1100 slip the way people do ---------------------------
{
  const pol = [{ uci: "e2e4", p: 0.5 }, { uci: "g1f3", p: 0.3 }, { uci: "d1h5", p: 0.19 }, { uci: "h2h4", p: 0.009 }, { uci: "a2a3", p: 0.001 }];
  assert(slipMoves(pol).join() === "e2e4,g1f3,d1h5,h2h4", "32.0: a slip rung has scored what a person might play here — not the one in a thousand");
  const sc = new Map([["e2e4", 40], ["g1f3", 40], ["d1h5", -500], ["h2h4", -500]]);
  const of = (slip) => Object.fromEntries(slipPolicy(pol, sc, slip).map((r) => [r.uci, r.p]));
  const none = of(0), some = of(0.05);
  const total = Object.values(some).reduce((a, b) => a + b, 0);
  assert(Math.abs(total - 1) < 1e-9 && Math.abs(none.e2e4 / none.g1f3 - 5 / 3) < 1e-9 && Math.abs(some.e2e4 / some.g1f3 - 5 / 3) < 1e-9,
    "32.0: two moves equally good keep the odds a person gives them, however much the rung slips");
  assert(some.d1h5 > none.d1h5 * 2 && some.d1h5 > some.h2h4 * 15,
    "32.0: a mistake is likelier — the one people make, not the one they do not (Qh5 " + none.d1h5.toFixed(2) + " → " + some.d1h5.toFixed(2) + ", h4 " + some.h2h4.toFixed(2) + ")");
  assert(slipPolicy(pol, new Map(), 0.05) === pol, "…and with nothing scored the net's own odds stand");
  const { freeTakes } = ctx;
  const free = freeTakes("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", Chess);
  assert(pickHuman([{ uci: "e1e2", p: 0.9 }, { uci: "d1d5", p: 0.1 }], { slip: 0.1 }, () => 0, null, free) === "d1d5", "32.0: a slip rung takes a queen hung for nothing, as a hot one did");
  const eng = loadAppModules(["src/web/js/engine.js"]).ChessEngine.TIERS;
  const slips = Object.keys(eng).filter((id) => eng[id].slip).map((id) => eng[id].slip);
  assert(slips.length === 4 && slips.every((v, i) => !i || v < slips[i - 1]) && !Object.values(eng).some((r) => r.slip && (r.temp || r.guard)),
    "32.0: four rungs slip, each less than the one below, and a rung has one way of being weak (" + slips.join(" ") + ")");
}

// --- 25.4: 「人会怎么走」 gives the net the history a repetition needs ---------------
// and does not run it on a position the game cannot go on from
{
  const hl = loadAppModules(["src/web/js/chess.js", "src/web/js/review/human-line.js"]);
  const fakeEl = () => ({ hidden: false, dataset: {}, children: [], previousElementSibling: null, textContent: "",
    replaceChildren() { this.children = []; }, appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); },
    setAttribute() {}, removeAttribute() {}, after() {} });
  const lineFor = async (start, sans, stats = null, out = {}) => {
    const calls = [];
    const box = fakeEl();
    const doc = { getElementById: (id) => (id === "human-line" ? box : null), createElement: fakeEl, createTextNode: (x) => x };
    const store = { ui: { humanLine: true, langId: "en" }, session: { mode: "ai", analysisBoard: true }, game: { viewIndex: sans.length } };
    const gameAt = (n) => { const g = new hl.Chess(start); for (let i = 0; i < n; i++) g.move(sans[i]); return g; };
    const line = hl.createHumanLine({ doc, store, t: (k) => k, tf: (k) => k, viewGame: () => gameAt(store.game.viewIndex), gameAt,
      sanHistory: () => sans, analysisFor: () => null, inModal: () => false, loadStats: () => stats, writeSan: () => {}, setText: () => {},
      Chess: hl.Chess, youSide: () => null,
      engine: () => Promise.resolve({ policy: (b, fens) => { calls.push(fens); return Promise.resolve({ pol: [] }); } }) });
    line.sync();
    await new Promise((r) => setTimeout(r, 0));
    out.head = box.children[0] && box.children[0].textContent;
    return calls;
  };
  const START_FEN = new hl.Chess().fen();
  // 1.Nf3 back to 5.Nf3: the position after 1.Nf3 comes back nine plies on
  const shuffle = ["Nf3", "Nf6", "Ng1", "Ng8", "Nc3", "Nc6", "Nb1", "Nb8", "Nf3"];
  const asked = await lineFor(START_FEN, shuffle);
  const g1 = new hl.Chess(); g1.move("Nf3");
  assert(asked.length === 1 && asked[0].length === 10 && asked[0][1] === g1.fen() && asked[0][0] === START_FEN,
    "25.4: the line hands the net every position since the last pawn move or capture (" + (asked[0] || []).length + " positions), so a repetition ten plies back is seen");
  const plane = encodePlanes(asked[0]);
  assert(P(plane, 12).every((v) => v === 1), "…and the net marks the position as repeated");
  assert((await lineFor("8/8/8/4k3/8/8/8/K7 w - - 0 1", [])).length === 0, "25.4: no net run on a dead-drawn position (bare kings)");
  assert((await lineFor("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", [])).length === 0, "…nor on a stalemate");
  assert((await lineFor("8/8/8/4k3/8/8/8/KR6 w - - 0 1", [])).length === 1, "…but on a live one, yes");
  // 27.0 (review-26.0 W7): 「水平相近（约 1100 分）」 said to a 797 was false — the
  // lowest net is a band, named as one; a rating near a band keeps 「水平相近」
  const heads = {};
  for (const [k, st] of [["low", { rating: { r: 797 } }], ["none", null], ["near", { rating: { r: 1140 } }]]) {
    const o = {};
    await lineFor(START_FEN, ["e4"], st, o);
    heads[k] = o.head;
  }
  assert(heads.low === "hl.headBand" && heads.none === "hl.headBand" && heads.near === "hl.head",
    "27.0 W7：离最近的一档超过 100 分（或没有等级分）时说「{0} 分段的人」，不说「和你水平相近」（" + JSON.stringify(heads) + "）");
}

// …and nothing in the worker is eval'd: the page's CSP has no 'unsafe-eval'
// and a blob worker inherits it (the 13.0 e2e found the worker dead on that)
{
  const src = fs.readFileSync(path.join(ROOT, "src/web/js/human/worker.js"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert(!/new Function|\beval\(/.test(src), "the Maia worker is built from source text, nothing eval'd");
}

// --- 28.0 M3: opening diversity in the first 6 plies on low-temp Maia rungs -----
{
  const pol = [{ uci: "e7e5", p: 0.45 }, { uci: "c7c5", p: 0.30 }, { uci: "e7e6", p: 0.15 }, { uci: "a7a6", p: 0.05 }, { uci: "h7h5", p: 0.05 }];
  const seq = (xs) => { let i = 0; return () => xs[i++ % xs.length]; };
  const sample = (ply) => {
    const n = {};
    const rng = seq([...Array(200).keys()].map((k) => (k + 0.5) / 200));
    for (let k = 0; k < 200; k++) { const u = pickHuman(pol, { temp: 0.55 }, rng, null, null, ply); n[u] = (n[u] || 0) + 1; }
    return n;
  };
  const open = sample(1), mid = sample(10), legacy = sample(undefined);
  assert(!open.a7a6 && !open.h7h5, "28.0 M3: opening diversity only widens over mainstream moves (p >= 0.12), never sidelines");
  assert(open.c7c5 > mid.c7c5 && open.e7e6 > mid.e7e6, "28.0 M3: first 6 plies sample Sicilian/French more often than cold middlegame (" + mid.c7c5 + "→" + open.c7c5 + ", " + mid.e7e6 + "→" + open.e7e6 + ")");
  assert(JSON.stringify(mid) === JSON.stringify(legacy), "28.0 M3: ply >= 6 matches legacy sampling exactly");
}

if (failed) { console.error(failed + " test(s) failed"); process.exit(1); }
console.log("human: all tests passed");
