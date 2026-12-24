/**
 * 32.0: a player's first weeks — the road to a first whole game, the one
 * mistake a review is about, the line that shows it on the board, the week in
 * one sentence, and a move said aloud. Pure modules; the pages that use them
 * are walked in scripts/test-engine-flows-e2e.mjs.
 */
import { Chess, assert, ctx, loadModule } from "./harness.mjs";

export async function run() {
  for (const f of ["planner.js", "learner.js", "review-grade.js", "review/show-line.js", "speak.js"]) loadModule(ctx, "src/web/js/" + f);
  const P = ctx.ChessPlanner, L = ctx.CHESS_LESSONS;

  // --- the road ---------------------------------------------------------------
  {
    const at = (id) => L.findIndex((x) => x.id === id), done = {}, walked = [];
    assert(P.FIRST_WEEK.every((id) => at(id) >= 0) && P.FIRST_WEEK.map(at).every((n, i, a) => !i || n > a[i - 1]),
      "32.0: the first week's lessons are all in the course, in its own order");
    for (let i; (i = P.nextLesson(L, { done, last: walked.length ? at(walked[walked.length - 1]) : 0 }, null, true)) >= 0 && P.firstWeek(L, done) >= 0;) { walked.push(L[i].id); done[L[i].id] = 1; }
    assert(walked.join() === P.FIRST_WEEK.join() && walked.length === 11, "32.0: a new player's next lesson walks it, eleven lessons (" + walked.join(" → ") + ")");
    assert(P.nextLesson(L, { done, last: at("mate") }, null, true) === L.findIndex((x) => !done[x.id]), "32.0: …and then the course is picked up at its first gap (" + L[P.nextLesson(L, { done, last: at("mate") }, null, true)].id + ")");
    const off = at("fork");
    assert(P.nextLesson(L, { done: {}, last: off }, null, true) === off, "32.0: a lesson opened off the road, and not finished, stays the next one");
    assert(L[P.nextLesson(L, { done: {} }, 900, false)].id === "values", "34.0: 会走子 is not sent to 棋盘与坐标");
    const sn = (reviewed, owed = 5) => ({ owed, reviewed, byCat: {} });
    assert(!P.stepDone({ kind: "review", n: 3 }, sn(4), sn(6)) && P.stepDone({ kind: "review", n: 3 }, sn(4), sn(7)), "34.0: three review answers are the 复习 step, a first answer or not");
    assert(P.nextLesson(L, { done: {}, last: at("knight") }, null, true) === at("knight"), "32.0: …and so does one on the road opened ahead of its turn");
    assert(P.isFirst({}, [], []) && !P.isFirst({ placed: { r: 900 } }, [], []) && !P.isFirst({}, [{}], []) && !P.isFirst({}, [], [{ side: "w" }]) && P.isFirst({}, [], [{}]) &&
      P.isFirst({}, [], [], { board: 1, mate: 1, fork: 1 }) && !P.isFirst({}, [], [], { fork: 1, pin: 1, skewer: 1 }) &&
      !P.isFirst({ solved: Object.fromEntries([...Array(20).keys()].map((i) => ["p" + i, 1])) }, [], []),
      "32.0: a first week is no placement, no game played, no game of one's own brought in, and little else done either");
    const sig = { first: { i: 3, left: 8 }, fresh: true };
    const kinds = (s) => P.plan(s).steps.map((x) => x.kind).join();
    assert(kinds(sig) === "lesson" && P.plan(sig).steps[0].i === 3 && P.plan(sig).steps[0].toGame === 8 && kinds({ first: { i: -1, left: 0 } }) === "game" &&
      kinds({ first: { i: 3, left: 8 }, owed: 2 }) === "review,lesson" && kinds({ first: { i: 3, left: 8 }, repDue: 4, lessonNext: 3 }).startsWith("rep"), "32.0: its day is the next lesson, with how far the game is; at the end, the game — what is owed first either way, and an opening book is no beginner's");
  }

  // --- the one thing ----------------------------------------------------------
  {
    const one = ctx.ChessReviewGrade.oneThing, m = (ply, tag, swing, good) => ({ ply, tag, swing, good });
    assert(one([m(4, "?", 12), m(20, "??", 60), m(9, "??", 31)]).ply === 20 && one([m(8, "?", 15), m(2, "?", 15)]).ply === 2 &&
      one([m(3, "!", 40, true), m(5, "?!", 8)]) === null && one([]) === null, "32.0: a review is about the costliest ? or ??, the earlier of two equals; a clean game has none");
  }

  // --- the line on the board ----------------------------------------------------
  {
    const show = (fen, played, line, best) => ctx.showLine({ fen, played, line: line.split(" ").filter(Boolean), bestLine: (best || "").split(" ").filter(Boolean) }, Chess);
    const start = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
    const mated = show("rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", "g4", "Qh4#");
    assert(mated.kind === "mated" && mated.mate && mated.sans.join(" ") === "g4 Qh4#", "32.0: …a mate allowed is played out to the mate");
    const missed = show(start, "d6", "h4", "Qh4#");
    assert(missed.kind === "missed" && missed.mate, "32.0: …a mate missed, on the line that had it");
    // 1.e4 e5 2.Qh5 Nf6 3.Qxe5+ : a queen hung for a pawn
    const q = "rnbqkb1r/pppp1ppp/5n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3";
    const lost = show(q, "a3", "Nxh5 b3 d6 c3");
    assert(lost.kind === "loses" && lost.men.join() === "q" && !lost.back.length && lost.sans[1] === "Nxh5", "32.0: …a man lost is named (" + JSON.stringify(lost) + ")");
    // 36.0: the smaller things, each on a position from people's games
    const small = (fen, played, line, best) => ctx.showSmall({ fen, played, line: line.split(" ").filter(Boolean), bestLine: (best || "").split(" ").filter(Boolean) }, Chess);
    const off = small("rnbq1rk1/pp3pbp/3ppnp1/2p3N1/2B1PB2/2NP4/PPP2PPP/R2QK2R w KQ - 4 8", "Qf3", "h6 Nh3 Nc6", "O-O h6");
    assert(off && off.kind === "chased" && off.men.join() === "n" && off.sans.join(" ") === "Qf3 h6 Nh3", "36.0: a man a pawn drives away is named, on the three moves that show it (" + JSON.stringify(off) + ")");
    const off2 = small("r1b1kb1r/ppp1nppp/2n5/1Bq1p3/2P5/5N2/PP1P1PPP/RNBQ1RK1 w kq - 1 7", "Na3", "Bg4 h3", "b4 Qd6");
    assert(off2 && off2.kind === "chase" && off2.men.join() === "q" && off2.sans.join(" ") === "b4 Qd6" && ctx.isMissed(off2) && !ctx.isMissed(off), "36.0: …and one of theirs that could have been, said as what was missed (" + JSON.stringify(off2) + ")");
    const stuck = small("rnb1kbnr/ppp2ppp/8/4N3/8/8/PPP2PPP/RNB1KB1R b KQkq - 0 7", "Na6", "Bb5+ Ke7", "f6 Nd3 Nc6 Be3 Be6 Nc3 O-O-O");
    assert(stuck && stuck.kind === "uncastled" && stuck.sans.join(" ") === "Na6 Bb5+ Ke7", "36.0: …a king checked out of its right to castle (" + JSON.stringify(stuck) + ")");
    assert(small("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e4", "e5 Nf3", "d4 d5") === null &&
      small("rnbq1rk1/pp3pbp/3ppnp1/2p3N1/2B1PB2/2NP4/PPP2PPP/R2QK2R w KQ - 4 8", "Qf3", "h6 Nxf7", "O-O h6") === null, "36.0: …and nothing where no man is driven off, or it leaves with a capture");
    // an even trade is nothing lost, and a line that stops inside one says nothing
    const t = "4k3/8/8/3r4/8/8/3R4/3RK3 w - - 0 1";
    assert(show(t, "Rxd5", "", "") === null && show("4k3/8/2p5/3p4/8/4N3/8/4K3 w - - 0 1", "Nxd5", "cxd5 Kd2").men.join() === "n",
      "32.0: …equal men cancel, and what came back for a man is said beside it");
    assert(show("3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1", "Rxd5", "Rxd5") === null, "32.0: …a line that ends where the last man can be taken back is not shown");
    const best = show("4k3/8/8/3r4/8/8/3R4/4K3 w - - 0 1", "Rxd5", "Kd7", "Rxd5");
    assert(best === null, "32.0: …and the best move, played, missed nothing");
  }

  // --- the week -----------------------------------------------------------------
  {
    const DAY = 86400000, now = new Date(2026, 11, 20, 18).getTime();
    // a 本机 game `days` ago, 30 moves of the player's, `n` of them marked
    const game = (days, n) => ({ id: "loc:" + days, src: "local", side: "w", plies: 60, fen: "", t: now - days * DAY,
      an: { acc: { w: 80 }, tags: [], losses: [], mx: Array.from({ length: n }, (_, i) => [i * 2, null]) } });
    const W = ctx.ChessLearner.weeks;
    const week = (...a) => a.map(([d, n]) => game(d, n));
    const better = W(week([8, 5], [9, 4], [10, 3], [1, 2], [2, 1], [3, 0]), now);
    assert(better.games === 3 && better.per === 1 && better.was === 4 && better.dir === "down", "32.0: three games a week each, one a game against four: fewer (" + JSON.stringify(better) + ")");
    assert(W(week([8, 1], [9, 1], [10, 1], [1, 4], [2, 4], [3, 4]), now).dir === "up" && W(week([8, 2], [9, 2], [10, 2], [1, 2], [2, 2], [3, 2]), now).dir === "same",
      "32.0: …more is said as plainly as fewer, and the same as the same");
    // three a game, then six games of two: 12 marks against 9, and still fewer a game
    const busy = W(week([8, 3], [9, 3], [10, 3], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2]), now);
    assert(busy.per === 2 && busy.was === 3 && busy.dir === "down", "32.0: …the word goes by the averages printed beside it, however many games each week had (" + JSON.stringify(busy) + ")");
    assert(W([], now) === null && W(week([8, 5], [9, 4], [10, 3], [1, 2], [2, 1]), now) === null && W(week([15, 5], [16, 4], [17, 3], [1, 2], [2, 1], [3, 1]), now) === null,
      "32.0: …and with fewer than three games in either week, nothing");
  }

  // --- a move, said ---------------------------------------------------------------
  {
    const t = (k) => ctx.ChessI18n.DICT["zh-CN"][k], tf = (k, v) => t(k).replace(/\{(\d)\}/g, (_, i) => v[i]);
    assert(ctx.spoken("漏看了 ♕xf7+ 捉双，丢车", t, tf) === "漏看了 后吃 f7 捉双，丢车" && ctx.spoken("更好的是 Nbd2", t, tf) === "更好的是 马到 d2" && ctx.spoken("exd5", t, tf) === "e吃 d5",
      "32.0: 朗读 says a move as a move (" + ctx.spoken("漏看了 ♕xf7+ 捉双，丢车", t, tf) + ")");
    const voices = [{ lang: "zh-CN", localService: false }, { lang: "en-US", localService: true }];
    const said = [], win = { speechSynthesis: { getVoices: () => voices, cancel() {}, speak: (u) => said.push(u) }, SpeechSynthesisUtterance: function (x) { this.text = x; } };
    let lang = "zh-CN";
    const S = ctx.createSpeak({ t, tf, lang: () => lang, onVoices() {}, win });
    assert(!S.can() && !S.say("王"), "32.0: a voice that is not the system's own is never used");
    lang = "en";
    assert(S.can() && S.say("Checkmate") && said.length === 1 && said[0].voice === voices[1], "32.0: …one that is, says it");
  }
}
