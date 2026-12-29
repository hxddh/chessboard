/**
 * 32.0: a player's first weeks — the road to a first whole game, the one
 * mistake a review is about, the line that shows it on the board, the week in
 * one sentence, and a move said aloud. Pure modules; the pages that use them
 * are walked in scripts/test-engine-flows-e2e.mjs.
 */
import { Chess, assert, ctx, loadModule } from "./harness.mjs";

export async function run() {
  for (const f of ["planner.js", "learner.js", "review-grade.js", "review/show-line.js", "explain.js", "speak.js"]) loadModule(ctx, "src/web/js/" + f);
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
      kinds({ first: { i: 3, left: 8 }, owed: 2 }) === "review,lesson" && kinds({ first: { i: 3, left: 8 }, repDue: 4, repDay: true, lessonNext: 3 }).startsWith("rep"), "32.0: its day is the next lesson, with how far the game is; at the end, the game — what is owed first either way, and an opening book is no beginner's");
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
    // 39.0: what a line comes to further on is said only where two looks both say
    // it — each on a position from people's games: [fen, played, best line, line; line and best line of the second look]
    const X = ctx.ChessExplain, F = X.facts, kept = Object.assign({}, F);
    F.further = ctx.further; F.words = (k) => ctx.furtherWords(k, "zh-CN");
    try {
      const facts = ([fen, played, best, line, l, b], far) => X.explainMistake({ fen, played, best: best.split(" ")[0], bestLine: best, line, far: far ? { l, b } : null }, Chess);
      const zh = (k) => ({ "piece.p": "兵", "piece.q": "后" })[k] || k;
      const win = ["rnbqkbnr/pp5p/4p1p1/3pNp1Q/8/8/PPPP1PPP/RNB1KB1R w KQkq - 0 7", "Qf3", "Nxg6 Nf6 Qh3 hxg6 Qxh8 Nc6 Qh4 e5 Bb5 Kf7 Bxc6 bxc6 d4 exd4 O-O Ba6 Rd1", "Nc6 d4 Qa5+ Qc3 Qxc3+ bxc3 Nxe5 dxe5 Bd7", "Nc6 Bb5 Ne7 d4 Bg7 c3 O-O Bxc6 Nxc6 Qg3 Qb6 f4 Nxe5 dxe5 d4 Kf2", "Nxg6 Nf6 Qh3 Rg8 Nxf8 Rxf8 d4 Nc6 Qh4 Qb6 c3 e5 Be2 Bd7 Bg5 O-O-O Nd2 Qxb2"];
      assert(X.explainKey(facts(win)) === "ex.better" && X.explainKey(facts(win, true)) === "ex.better", "39.0: one look says nothing about later on; 40.0: nor do two, of a single pawn (" + X.explainText(facts(win, true), zh) + ")");
      const chased = ["rnb1k2r/pp3pbp/1q1ppnp1/2p5/P1B1P3/1P1PBN2/2P2PPP/RN1Q1RK1 b kq - 0 8", "Na6", "Ng4 Bb5+ Nc6 Bxc6+ Qxc6 Ra2 Nxe3 fxe3 O-O Qe1 a6", "Nc3 O-O h3 d5 Bxa6 bxa6 e5 Nd7", "a5 Qc7 Nc3 O-O Nb5 Qe7 Nxd6 Qxd6 e5 Qc7 exf6 Bxf6 Bxa6 bxa6 Bh6 Rd8", "Ng4 c3 Nxe3 fxe3 O-O d4 Nc6 Na3 a6 Qe1 Qc7 b4 b6 h3 Bb7"];
      assert(X.explainText(facts(chased, true), zh) === "对方 a5 赶走你的后，白得一步", "39.0: …a smaller thing the line proves, where nothing is lost (" + X.explainText(facts(chased, true), zh) + ")");
      const shaky = ["rn2k2r/pbpp1pbp/1p2pnp1/3P4/4P3/2N1BN2/PqPQBPPP/R4RK1 b kq - 0 10", "Nxe4", "Nxd5 Nxd5 exd5 Nd4 O-O Rab1 Qa3 exd5 Na6 Bf3 Nc5 Nb5 Qxa2 Nxc7 Rab8", "Nxe4 O-O Rfb1 Qa3 c4 Bxa1 Rxa1 Qe7 Bh6 exd5", "Nxe4 O-O Rfb1 Qa3 Bd4 f6 Bb2 Qe7 d6 Qf7 dxc7 Bxe4 cxb8=R Rfxb8 a4 d5 Nd4", "O-O Rab1 Qa3 Rfe1 Na6 dxe6 dxe6 e5 Nd5 Rb3 Qa5 Nxd5 Qxd5"];
      assert(X.explainKey(facts(shaky)) === "ex.loss" && X.explainKey(facts(shaky, true)) === "ex.better", "39.0: …and a loss the second look does not find is not said");
      const plain = ["q3k2r/2p2p1p/bp2p3/p2pN3/3P2Pn/1P2b3/P3N2P/R2Q1K1R b k - 2 19", "Rg8", "Qd8 Ke1 O-O Qc2 c5 Rd1 Qf6", "b4 Bc4 Rb1 Qd8 Ke1 Qf6 Qc2", "b4 Bc4 Qa4+ b5 Qxa5 Qxa5 bxa5 Bxd4 Nxc4 Bxa1 Na3 Bf6 Nxb5 Kd7 Nc1 c6 g5 Bxg5 Nd3 cxb5 Ne5+ Kc7", "Qd8 Ke1 Ng2+ Kf1 Nf4 Nc4 Qf6 Nxe3 Bxe2+ Qxe2 Nxe2+ Kxe2 Qxd4 Rhf1 Qe5 Rac1 Ke7 h4"];
      assert(X.explainKey(facts(plain, true)) === "ex.better" && !facts(plain, true).say, "39.0: …with nothing in either there is no reason, and none is made up");
      assert(ctx.wantsFar("ex.better") && ctx.wantsFar("ex.loss") && !ctx.wantsFar("ex.hanging") && !ctx.wantsFar(null), "39.0: a second look is for no reason, or one that only counts men");
      const l = ctx.showBetter({ played: win[1], bestLine: win[2].split(" ") });
      assert(l.kind === "better" && ctx.isMissed(l) && l.sans[0] === "Nxg6" && l.sans.length <= 5, "39.0: …then the board plays the better move instead (" + JSON.stringify(l) + ")");
      const asked = [], E = { analyze: (f, ms) => { asked.push(ms); return Promise.resolve({ pv: f.split(" ")[1] === "w" ? ["e2e4", "e7e5"] : ["d7d5"] }); } };
      const two = await ctx.farLines(E, Chess, new Chess().fen(), "a3");
      assert(two.l === "d5" && two.b === "e4 e5" && asked.length === 2 && asked[0] >= 1000, "39.0: the second look is both lines, each searched far longer than a pass's (" + JSON.stringify(two) + ")");
    } finally { Object.assign(F, kept); }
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
