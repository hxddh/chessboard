/**
 * 40.0 「知道错了，马上练会」: what a wrong puzzle move is told, which puzzles
 * practise which mistake, the class of a mistake with no pattern, what is said
 * of a line further on, and the rating of a hand-made puzzle. Pure modules;
 * the pages are walked in scripts/test-trainer-e2e.mjs and test-loops-e2e.mjs.
 */
import { Chess, assert, ctx, loadModule } from "./harness.mjs";

export async function run() {
  for (const f of ["trainer/themes.js", "trainer/refute-show.js", "trainer/again.js", "trainer/puzzle-rating.js", "review/show-line.js", "explain.js"]) loadModule(ctx, "src/web/js/" + f);

  // --- a wrong move, answered ---------------------------------------------------
  {
    const f = ctx.refuteFact, at = (fen, played, line, x) => f(Object.assign({ fen, played, line, to: null, mated: null, cat: "tac" }, x));
    const RACE = "8/5p1p/PK1p4/3b4/4k3/5p2/3R3P/8 w - - 1 47";
    assert(at(RACE, "a7", ["Ba8"], { to: 51 }).key === "holds" && at(RACE, "a7", ["d5a8"], { to: 51 }).san === "Ba8" && at(RACE, "a7", ["Ba8"], { to: 20 }).key === "turns" &&
      at(RACE, "a7", ["Ba8"], { to: 80 }).key === "less" && at(RACE, "a7", ["Ba8"]).key === "plain", "40.0: the answer is named with what it did to the win chance");
    assert(at("k7/8/8/8/8/8/6q1/4R2K w - - 0 1", "Kxg2", []) === null && at("7k/8/8/8/8/8/8/K6R w - - 0 1", "Rh2", []) === null, "40.0: with no line there is nothing to say");
    assert(at("7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", "Qf7", []).key === "stale", "40.0: a stalemate is said as one");
    // an even trade is not a lost man (39.0 said it was), a man given for nothing is
    assert(!/^lost/.test(at("4k3/8/3p4/4n3/8/3N4/4P3/4K3 w - - 0 1", "Nxe5", ["dxe5", "Kf2", "Ke7", "Ke3"], { to: 50 }).key), "40.0: an even trade is not a lost man");
    const hang = at("4k3/8/3p4/8/8/3N4/4P3/4K3 w - - 0 1", "Ne5", ["dxe5", "Kf2", "Ke7", "Ke3"], { to: 10 });
    assert(hang.key === "lost" && hang.piece === "n" && hang.san === "dxe5", "40.0: …and a knight given for nothing is");
    assert(at("3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "Rb1", ["Rd1+", "Rxd1"], { to: 50 }).key !== "mates" && at("3r2k1/5ppp/8/8/8/8/R4PPP/6K1 w - - 0 1", "Ra3", ["Rd1#"]).key === "mates", "40.0: a mate it runs into is said as one");
    assert(at("8/8/8/8/8/k7/7p/K7 w - - 0 1", "Kb1", ["h1=Q+"], { mated: 3 }).key === "soon", "40.0: …and one a few moves off as one a few moves off");
    const t = ctx.ChessI18n.DICT, keys = ["wait", "mates", "soon", "stale", "lost", "lostSoon", "turns", "holds", "less", "noMate", "plain", "drop"];
    assert(Object.keys(t).every((l) => keys.every((k) => typeof t[l]["pz.rf." + k] === "string")), "40.0: every one of them has its words in all three languages");
  }

  // --- which puzzles practise which mistake ----------------------------------------
  {
    const k = ctx.kindFor, W = ctx.AGAIN_WORDS, ids = new Set(ctx.THEME_IDS);
    const all = ["hanging", "fork", "pin", "skewer", "discovered", "discoveredAttack", "double", "backRank", "promotion", "xray", "missMate", "mateThreat", "win", "drop"];
    assert(all.every((m) => ids.has(k(m).theme) && Object.values(W).every((w) => w[k(m).theme])), "40.0: every kind of mistake that has practice names a theme of the bank, and its task in three languages");
    assert(k("missMate", { mate: 1 }).theme === "m1" && k("missMate", { mate: 4 }).theme === "m2" && k("win", { takes: true }).theme === "hanging" && k("win", {}).theme === "fork" && k("drop").via === "drop" && k("hanging").via === null,
      "40.0: a missed mate practises a mate, a man that was free one that is free");
    assert(["trapped", "zwischenzug", "perpetual", "deflection", "tempo", null, undefined].every((m) => k(m) === null), "40.0: a mistake with no such puzzles offers none");
    const zh = Object.keys(W["zh-CN"]).sort().join();
    assert(Object.values(W).every((w) => Object.keys(w).sort().join() === zh) && Object.values(W["zh-CN"]).every((s) => !/[,.:;!?]/.test(s)), "40.0: the page's words are the same set in each language");
  }

  // --- a mistake's class ---------------------------------------------------------
  {
    const E = ctx.ChessExplain;
    assert(E.mistakeClassOf(null) === null || E.mistakeClassOf(null) === undefined, "40.0: nothing known, no class");
    const lost = E.mistakeMotifOf({ fen: "4k3/8/3p4/8/8/3N4/4P3/4K3 w - - 0 1", played: "Ne5", best: "Nf4", line: ["dxe5", "Kf2", "Ke7", "Ke3"], evalBefore: 0, evalAfter: -500 }, Chess);
    assert(!!lost, "40.0: a man lost has a class (" + lost + ")");
    // the second look counts too: without it the same mistake has no class
    ctx.facts.further = ctx.further;
    const base = { fen: "4k3/8/8/8/3n4/8/3K4/8 b - - 0 1", played: "Kf8", best: "Kd7", bestLine: ["Kd7"], line: ["Kd3", "Ke8", "Ke4", "Kd7", "Kxd4", "Kd6"], evalBefore: 0, evalAfter: 500 };
    const with2 = E.mistakeMotifOf(Object.assign({ far: { l: base.line.join(" "), b: "" } }, base), Chess);
    ctx.facts.further = null;
    assert(with2 === "drop" && E.mistakeMotifOf(base, Chess) !== "drop", "40.0: a man lost a few moves on, where two looks agree, is a man lost (" + with2 + ")");
  }

  // --- what a line comes to further on --------------------------------------------
  {
    // the pawn falls on the last ply given; both looks show it
    const FEN = "4k3/8/8/8/8/p7/P7/4K2r b - - 0 1", x = (l) => { const out = { side: "b", played: "Rh2", lost: null, better: { san: "Rh3", wins: null } }; ctx.further(out, { fen: FEN, line: l, bestLine: [], far: { l: l.join(" "), b: "" } }, Chess); return out; };
    const far = x(["Kf1", "Rh7", "Kg2", "Kd8", "Kg3", "Kc8", "Kg4", "Kb8"]);
    assert(!far.show, "40.0: a line that comes to nothing says nothing");
    const HANG = "4k3/8/8/8/3n4/8/3K4/8 b - - 0 1", y = (l) => { const out = { side: "b", played: "Kf8", lost: null, better: { san: "Kd7", wins: null } }; ctx.further(out, { fen: HANG, line: l, bestLine: [], far: { l: l.join(" "), b: "" } }, Chess); return out; };
    const soon = y(["Kd3", "Ke8", "Kxd4", "Kd7", "Kd5"]), late = y(["Kc2", "Ke8", "Kd2", "Kf8", "Kd3", "Ke8", "Kxd4", "Kd7", "Kd5"]);
    assert(soon.show && soon.show.kind === "loses" && soon.say[0] === "ex.laterLoss" && !late.show && !(late.say && /later/.test(late.say[0])),
      "40.0: a man lost soon is said, one lost five moves on is not");
    // a piece within six plies, never one pawn
    const five = ["Kd3", "Ke8", "Ke4", "Kd7", "Kxd4", "Kd6"], pawn = { side: "b", played: "Kf8", lost: null, better: { san: "Kd7", wins: null } };
    ctx.further(pawn, { fen: HANG.replace("3n4", "3p4"), line: five, bestLine: [], far: { l: five.join(" "), b: "" } }, Chess);
    const kn = { side: "b", played: "Kf8", lost: null, better: { san: "Kd7", wins: null } };
    ctx.further(kn, { fen: HANG, line: five, bestLine: [], far: { l: five.join(" "), b: "" } }, Chess);
    assert(!pawn.show && kn.show && kn.show.men[0] === "n", "40.0: …nor a single pawn, where a knight in its place is");
  }

  // --- a hand-made puzzle's rating ---------------------------------------------------
  {
    const est = ctx.estimateRating, own = ctx.CHESS_PUZZLES.filter((p) => p.fen && /^(m[123]|win|tac)$/.test(p.cat)), v = own.map((p) => est(p)), n = new Set(v);
    assert(v.every((r) => r >= 600 && r <= 2200) && n.size > 30, "40.0: hand-made puzzles have ratings of their own, " + n.size + " of them, not three");
    const one = est(own.find((p) => p.id === "m1-backrank-r"));
    assert(one < 1100 && !own.some((p) => /^m1-/.test(p.id) && est(p) > 1350), "40.0: a first mate in one is far under 1500 (" + one + "): it was the nearest puzzle a 1500 player had");
  }
}
