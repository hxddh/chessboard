/**
 * 闭环（37.0）：每一条都是「学到的东西该回来的地方」——
 * 重犯的错重新排期、丢掉的残局能重下、库里的棋认得你、连战与换边、时间紧的数。
 * The rules only, no screen: scripts/test-review-e2e.mjs and
 * test-library-e2e.mjs press the buttons.
 *
 * Run: node scripts/test-loops.mjs
 */
import { loadAppModules } from "./lib/app-module.mjs";

const moduleFrom = (f) => loadAppModules(["src/web/js/" + f]);
const { ChessMistakes: M } = moduleFrom("mistakes.js");
const { ChessSrs: Srs } = moduleFrom("srs.js");
const { thrownEnding } = moduleFrom("review/thrown.js");
const { youSide, ownSide } = moduleFrom("app-state.js");
const P = moduleFrom("play-from.js");
const { factsOf, crossGame } = moduleFrom("progress-metrics.js");

let failed = 0;
const assert = (c, msg, got) => { if (c) console.log("ok   " + msg); else { failed++; console.error("FAIL " + msg + (got === undefined ? "" : " — " + JSON.stringify(got))); } };
const DAY = 86400000, T0 = Date.UTC(2026, 11, 1, 12);

// --- 重犯的错 ---------------------------------------------------------------
{
  const drill = (from) => ({ id: "mine:x", cat: "mine", fen: "f", solution: ["Nf3"], played: "h4", from });
  const g = (id) => ({ kind: "game", id }), book = () => [Object.assign(drill(g("a")), { t: T0 })];
  // learned: solved twice, next asked 20 days on
  const learned = () => ({ missed: { "mine:x": { s: 3, n: 4, due: T0 + 30 * DAY, ivl: 20 } }, solved: { "mine:x": 1 } });
  const now = T0 + 15 * DAY, o = { now, onMiss: Srs.onMiss };
  let list = book(), ps = learned();
  let r = M.relapse(list, [drill(g("b"))], ps, o);
  assert(r.ids.length === 1 && ps.missed["mine:x"].s === 0 && ps.missed["mine:x"].due <= now && ps.missed["mine:x"].l === 1,
    "另一盘棋里重犯：这道题今天就回到复习（算一次遗忘）", ps.missed);
  assert(list[0].t === now && !M.learnedIds(ps, Srs.GRADUATE).has("mine:x"), "……错题本满了也不再先把它挤出去", list[0]);
  ps.missed["mine:x"] = { s: 2, n: 6, due: now + 7 * DAY, ivl: 7 };
  r = M.relapse(list, [drill(g("b"))], ps, Object.assign({}, o, { now: now + DAY }));
  assert(!r.ids.length && !r.marked && ps.missed["mine:x"].s === 2, "同一盘再复盘一次，什么都不变", r);
  r = M.relapse(list, [drill({ kind: "lib", id: "loc:b" })], ps, Object.assign({}, o, { now: now + DAY }));
  assert(!r.ids.length && !r.marked, "从棋谱库里打开的同一盘也还是同一盘", r);
  list = book(); ps = learned();
  assert(!M.relapse(list, [drill(g("a"))], ps, o).marked && ps.missed["mine:x"].s === 3, "出题的那一盘自己不算重犯");
  r = M.relapse(list, [drill({ kind: "lib", id: "old" })], ps, Object.assign({}, o, { playedAt: T0 }));
  assert(r.marked && !r.ids.length && ps.missed["mine:x"].s === 3, "导入一盘练会之前下的旧棋，不算重犯", r);
  list = book(); ps = { missed: {}, solved: { "mine:x": 1 } };
  r = M.relapse(list, [drill(g("b"))], ps, o);
  assert(r.ids.length === 1 && Srs.isDue(ps.missed["mine:x"], now), "已经练完、离开复习的题，重犯了也要回来", ps.missed);
}

// --- 丢掉的残局 -------------------------------------------------------------
{
  const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  const END = "8/5pk1/6p1/8/3R4/6P1/5PK1/8", MID = "r1bqkbnr/pppppppp/2n5/8/8/2N5/PPPPPPPP/R1BQKBNR";
  const at = (b, i) => b + (i % 2 ? " b" : " w") + " - - 0 " + (30 + (i >> 1));
  const run = (board, scalars, side, outcome) => thrownEnding({ scalars, fens: scalars.slice(1).map((_, i) => at(board, i)), side, outcome, winPct });
  const got = run(END, [500, 500, 520, 40, 0], "w", "draw");
  assert(got && got.ply === 2 && got.goal === "win", "赢的残局下成和棋：指到放跑它的那一步", got);
  assert(run(END, [500, 500, 520, 40, 0], "w", "win") === null, "赢了就没有「丢掉的残局」");
  assert(run(MID, [500, 500, 520, 40, 0], "w", "draw") === null, "中局不算残局");
  assert(run(END, [0, 0, -20, 300, 600], "b", "loss") === null || run(END, [0, 0, 0, 0, 0], "b", "loss") === null, "一直平着没有丢");
  const d = run(END, [0, 0, 0, -500, -600], "w", "loss");
  assert(d && d.goal === "draw" && d.ply === 2, "守得住的残局输掉：也指得到", d);
  const b = run(END, [-500, -500, -40, 0, 0], "b", "draw");
  assert(b && b.ply === 1 && b.goal === "win", "执黑也按自己的胜率看", b);
}

// --- 库里的棋认得你 ---------------------------------------------------------
{
  const st = (s, g) => ({ session: Object.assign({ humanColor: "w", analysisBoard: false }, s), game: Object.assign({ imported: true, recordedId: null }, g) });
  assert(youSide(st({ mode: "pvp" }, { side: "b" })) === "b", "库里认领过的一盘，复盘知道你执黑");
  assert(youSide(st({ mode: "pvp" }, { side: null })) === null, "没认领的、两人对下的，还是没有「你」");
  assert(youSide(st({ mode: "pvp", analysisBoard: true }, { side: "b", imported: false })) === null && youSide(st({ mode: "pvp", analysisBoard: true }, { side: null })) === null
    && youSide(st({ mode: "pvp", analysisBoard: true }, { side: "b" })) === "b", "分析盘上没有「你」；39.0：导入的棋认领了哪一方，就有");
  assert(ownSide(st({ mode: "pvp" }, { side: "b" })) === null, "引擎不会在库里的棋上替对方走棋");
  assert(ownSide(st({ mode: "ai" }, { imported: false, side: null })) === "w", "人机对局照旧");
}

// --- 连战与换边 -------------------------------------------------------------
{
  const opp = { diff: "easy", style: "off" }, k = P.matchKey(null, opp);
  let m = P.matchAfter(null, k, "w", "win", "g1");
  assert(P.nextSide(m) === "b", "执白下完，再来一盘换执黑", m);
  m = P.matchAfter(m, k, "b", "draw", "g2");
  assert(m.n === 2 && P.points(m.you) === "1½" && P.points(m.them) === "½", "两盘：1½ : ½", m);
  assert(P.matchAfter(m, k, "b", "draw", "g2") === m, "同一条记录只算一次");
  m.keep = true;
  assert(P.nextSide(P.matchAfter(m, k, "w", "loss", "g3")) === "w", "你说过不换边，就不再换");
  assert(P.matchAfter(m, P.matchKey(null, { diff: "hard", style: "off" }), "w", "loss", "g4").n === 1, "换了对手，从头记");
  const fen = "8/5pk1/6p1/8/3R4/6P1/5PK1/8 w - - 0 40";
  assert(P.matchKey({ fen }, opp) !== k && P.matchKey({ fen }, opp) === P.matchKey({ fen: fen.replace("0 40", "3 44") }, opp), "从同一个局面开的几盘是一场，和从头下的分开");
  const back = P.savedMatch(JSON.parse(JSON.stringify(m)));
  assert(back && back.n === m.n && back.keep === true && back.you === m.you, "连战随存档带回", back);
  assert(P.savedMatch({ key: "x", n: 2, you: 5, them: 1, side: "w" }) === null && P.savedMatch({ n: 1 }) === null, "存档里不成立的比分不收");
  assert(P.savedFrom({ fen: "nonsense" }) === null && P.savedFrom({ fen, side: "x" }).side === undefined, "存档里不成立的局面不收");
}

// --- 时间紧 -----------------------------------------------------------------
{
  const f = factsOf({ side: "w", outcome: "win", hi: 300, lo: -20, ck: [6, 2, 30, 1] });
  assert(f.clocked && f.press.n === 6 && f.press.b === 2 && f.calm.n === 30, "本机对局记下的时间账能算进「我的」", f);
  assert(!factsOf({ side: "w", outcome: "win", hi: 300, lo: 0, ck: [1, "x", 2, 3] }).clocked, "坏掉的时间账不算");
  const m = crossGame(Array.from({ length: 10 }, () => f));
  assert(Math.abs(m.clock.rate - 1 / 3) < 1e-9 && m.convert.rate === 1, "十盘：时间紧时失误率 33%，优势全赢下", m);
}

// --- 终局那句话 -------------------------------------------------------------
{
  const { endLine } = moduleFrom("end-lines.js");
  const at = (f) => endLine("zh-CN", Object.assign({ you: "w", fen: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 31" }, f));
  assert(at({ why: "mate", loser: "b", last: { piece: "r", to: "h8", san: "Rh8#" } }) === "你的车到 h8，我的王没有格子可走了。", "你将死对手：说出那一步");
  assert(at({ why: "mate", loser: "w", last: { piece: "q", to: "f2", captured: "p", san: "Qxf2#" } }) === "我的后在 f2 吃掉兵，将杀。", "你被将死：吃子的那一步");
  assert(at({ why: "mate", loser: "b", last: { piece: "p", promotion: "n", to: "e8", san: "e8=N#" } }) === "你的兵在 e8 变成了马，将杀。", "升变将杀");
  assert(at({ why: "mate", loser: "b", last: { piece: "k", to: "g1", san: "O-O#" } }) === null && at({ why: "mate", loser: "b" }) === null, "说不准的就不说");
  assert(at({ why: "resign", loser: "b" }) === "我少了 1 分的子力，这盘认输。" && at({ why: "resign", loser: "w" }) === "你认输的时候，子力还是你多 1 分。", "认输：说的是盘上的子力，从你这边算");
  assert(at({ why: "resign", loser: "b", you: "w", fen: "4k3/8/8/8/8/8/8/4K3 w - - 0 31" }) === "这盘我认输。", "子力不差时，不编理由");
  assert(at({ why: "resign", loser: "b", you: "b" }) === "你认输的时候，少了 1 分的子力。", "执黑认输");
  assert(at({ why: "agreed" }) === "第 31 回合，我们说好和棋。" && at({ why: "file" }) === null, "和棋写第几回合；棋谱里的结果不评说");
  for (const l of ["en", "ja"]) assert(!/\{\d\}|undefined/.test(endLine(l, { why: "mate", loser: "b", you: "w", last: { piece: "q", to: "f7", captured: "p", san: "Qxf7#" }, fen: "4k3/8/8/8/8/8/8/4K3 b - - 0 4" })), l + "：没有漏填的空");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("all loop tests passed");
