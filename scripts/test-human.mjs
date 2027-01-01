/**
 * The Maia layer (src/web/js/human/, src/human-net/) held to the published
 * model — its own answers in thirty positions — and the draw, the guard and
 * the slip that turn a distribution into a rung's move
 * (scripts/measure-human.mjs measures the rest).
 *
 *   node scripts/test-human.mjs
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";
import { netFiles, WASM, WEIGHTS } from "./lib/human-net.mjs";

let failed = 0;
const assert = (ok, msg) => { if (ok) console.log("ok   " + msg); else { failed++; console.error("FAIL " + msg); } };

const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/human/maia-net.js", "src/web/js/human/pick.js"]);
const { Chess, openNet, encode, movePolicy, maiaCore, pickHuman, guardMoves, guardPolicy, slipMoves, slipPolicy } = ctx;
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// --- 37.0: what is committed is what was built ------------------------------------
{
  const dir = path.join(ROOT, "src/human-net");
  const built = JSON.parse(fs.readFileSync(path.join(dir, "net.json"), "utf8"));
  assert(built.source === sha(path.join(dir, "net.c")) && built.wasm === sha(WASM),
    "net.wasm was built from this net.c (edit one: node scripts/build-human-net.mjs)");
  assert(fs.readFileSync(path.join(ROOT, "third_party/maia3/README.md"), "utf8").includes(sha(WEIGHTS)), "the weights are the ones third_party/maia3/README.md names");
}

// --- the input ----------------------------------------------------------------------
{
  const at = (fens) => { const on = []; encode(fens, (i) => on.push([Math.floor(i / 352), Math.floor((i % 352) / 12), (i % 352) % 12].join("."))); return on; };
  const c = new Chess();
  const fens = [c.fen()];
  const start = at(fens);
  assert(start.length === 8 * 32 && start.includes("0.0.3") && start.includes("0.7.3") && start.includes("60.7.11"),
    "a game with no past shows its first position eight times: our rook on a1, their king on e8");
  c.move("e4"); fens.push(c.fen());
  const black = at(fens);
  assert(black.includes("12.7.0") && black.includes("36.7.6") && !black.includes("52.7.6") && black.includes("12.6.0"),
    "Black to move: the board turned (e4 is e5 to Black), and the position before it as White saw it");
}

// --- the net against the published model ---------------------------------------------
const net = openNet(netFiles());
const legalOf = (c) => c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
const play = (moves, fen, elo) => {
  const c = fen ? new Chess(fen) : new Chess();
  const fens = [c.fen()];
  for (const u of moves.split(" ").filter(Boolean)) { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); fens.push(c.fen()); }
  return movePolicy(net, fens, legalOf(c), elo);
};
{
  const ref = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/maia3-reference.json"), "utf8"));
  let worst = 0, at = "", same = 0;
  for (const r of ref.cases) {
    const pol = play(r.moves, r.fen, r.elo);
    if (pol[0].uci === Object.keys(r.top)[0]) same++;
    for (const [u, p] of Object.entries(r.top)) {
      const d = Math.abs(pol.find((x) => x.uci === u).p - p);
      if (d > worst) { worst = d; at = r.name + " " + r.elo + " " + u; }
    }
  }
  // the weights are int8 here and float32 there: that is the whole difference
  assert(ref.cases.length === 30 && same === 30 && worst < 0.015,
    "30 positions × ratings: the published model's first move every time, its probabilities within 1.5 points (worst " + (worst * 100).toFixed(1) + " at " + at + ")");
}
{
  const pol = play("", null, 1100);
  assert(Math.abs(pol.reduce((s, r) => s + r.p, 0) - 1) < 1e-6 && pol.length === 20, "the legal moves' probabilities sum to one");
  const lunge = (elo) => play("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6", null, elo).find((r) => r.uci === "f3g5").p;
  assert(lunge(700) > lunge(2500) + 0.1, "the rating is heard: a 700 plays the Fried Liver lunge more than a 2500 (" + [lunge(700), lunge(2500)].map((p) => Math.round(p * 100) + "%").join(" / ") + ")");
  assert(movePolicy(net, ["7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"], [], 1500).length === 0, "no legal move, no answer");
}
{
  const { wasm, weights } = netFiles();
  let refused = "";
  try { openNet({ wasm, weights: weights.subarray(0, weights.length - 4) }); } catch (e) { refused = e.message; }
  assert(/not the 5M/.test(refused), "weights of another length are refused, not run (" + refused + ")");
}

// The worker carries maiaCore as source text (human/worker.js): it must
// refer to nothing outside itself, or the worker dies on its first message.
{
  const rebuilt = new Function("return (" + maiaCore.toString() + ")")()();
  const c = new Chess();
  const a = rebuilt.movePolicy(rebuilt.openNet(netFiles()), [c.fen()], legalOf(c), 1500), b = movePolicy(net, [c.fen()], legalOf(c), 1500);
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
  {
    // 42.1: against a bare king, or a king and pawns, the net's own odds: stalemate is the one way to give a won ending away
    const won = [{ uci: "f7g6", p: 0.9 }, { uci: "f7f6", p: 0.1 }], s = new Map([["f7g6", 900], ["f7f6", 0]]);
    const at = (fen) => slipPolicy(won, s, 0.062, fen).find((r) => r.uci === "f7f6").p;
    assert(at("7k/5Q2/4K3/8/8/8/8/8 w - - 0 1") === 0.1 && at("8/8/8/8/8/4k3/5q2/K6P b - - 0 1") === 0.1, "42.1: a slip rung keeps the net's odds against a king with nothing but pawns, either colour");
    assert(at("6nk/5Q2/4K3/8/8/8/8/8 w - - 0 1") > 0.5, "42.1: …and slips as before while a piece stands");
  }
  const { freeTakes } = ctx;
  const free = freeTakes("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", Chess);
  assert(pickHuman([{ uci: "e1e2", p: 0.9 }, { uci: "d1d5", p: 0.1 }], { slip: 0.1 }, () => 0, null, free) === "d1d5", "32.0: a slip rung takes a queen hung for nothing, as a hot one did");
  const eng = loadAppModules(["src/web/js/engine.js"]).ChessEngine.TIERS;
  const slips = Object.keys(eng).filter((id) => eng[id].slip).map((id) => eng[id].slip);
  assert(slips.length === 3 && slips.every((v, i) => !i || v < slips[i - 1]) && !Object.values(eng).some((r) => r.slip && (r.temp || r.guard)),
    "32.0 / 37.0: the lowest three slip, each less than the one below, and a rung has one way of being weak (" + slips.join(" ") + ")");
  // 37.0: every rung but the last is the net, asked at a rating that never falls, its guard only tightening
  const rows = Object.values(eng), maias = rows.slice(0, -1).map((r) => r.maia), guards = rows.map((r) => r.guard).filter(Boolean);
  assert(maias.length === 20 && maias.every((v, i) => v >= 600 && v <= 2600 && (!i || v >= maias[i - 1])) && !rows[20].maia, "37.0: twenty rungs are Maia-3, asked higher the higher they stand (" + maias.join(" ") + ")");
  assert(guards.length === 9 && guards.every((v, i) => !i || v < guards[i - 1]), "37.0: the guard only tightens up the ladder (" + guards.join(" ") + ")");
  assert(rows.slice(0, -1).every((r) => r.elo != null || r.nodes || r.skill != null), "37.0: every Maia rung keeps a Stockfish row to fall back on");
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
      engine: () => Promise.resolve({ policy: (b, fens) => { calls.push(fens); out.elo = b; return Promise.resolve({ pol: [] }); } }) });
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
    "25.4: the line keeps every position since the last pawn move or capture (" + (asked[0] || []).length + " positions), so a repetition ten plies back is counted");
  assert((await lineFor("8/8/8/4k3/8/8/8/K7 w - - 0 1", [])).length === 0, "25.4: no net run on a dead-drawn position (bare kings)");
  assert((await lineFor("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", [])).length === 0, "…nor on a stalemate");
  assert((await lineFor("8/8/8/4k3/8/8/8/KR6 w - - 0 1", [])).length === 1, "…but on a live one, yes");
  // 27.0 (review-26.0 W7): 「水平相近」 only when it is. 37.0: the net is asked
  // at your own rating — every level from 600 to 2600, not five bands
  // (38.0: a rating is kept on the ladder and asked about on Lichess's scale)
  const heads = {}, onLadder = loadAppModules(["src/web/js/scale.js"]).ladderOf;
  for (const [k, st] of [["low", { rating: { r: onLadder(797) } }], ["none", null], ["floor", { rating: { r: onLadder(420) } }], ["top", { rating: { r: onLadder(2430) } }]]) {
    const o = {};
    await lineFor(START_FEN, ["e4"], st, o);
    heads[k] = o.head + " " + o.elo;
  }
  assert(heads.low === "hl.head 800" && heads.top === "hl.head 2450" && heads.none === "hl.headBand 1500" && heads.floor === "hl.headBand 600",
    "37.0：按你的等级分问（797 → 800、2430 → 2450）；没有等级分按 1500、低于网络范围按 600，都不说「和你水平相近」（" + JSON.stringify(heads) + "）");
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
