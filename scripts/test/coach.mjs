/**
 * 34.0: the coach — what it may say beside a game, the one thing a review is
 * about, and what a finished review came to. Pure functions; the pages are
 * walked in scripts/test-walk-e2e.mjs and scripts/test-engine-flows-e2e.mjs.
 */
import { Chess, assert, ctx, loadModule } from "./harness.mjs";

export async function run() {
  for (const f of ["tally.js", "planner.js", "settle.js", "play-coach.js", "review/lesson.js", "trainer/review-end.js"]) loadModule(ctx, "src/web/js/" + f);

  // --- beside the game ----------------------------------------------------------
  {
    const said = (moves, side) => {
      const g = new Chess();
      for (const m of moves.split(" ")) if (!g.move(m)) throw new Error("bad move " + m);
      return ctx.happened(Chess, g.fen(), g.history({ verbose: true }), side);
    };
    const lost = said("e4 e5 Nf3 d6 Nxe5 dxe5", "w");
    assert(lost === null || lost.kind === "less", "34.0 教练: a knight given for a pawn is 「换」, not 「丢」 (" + JSON.stringify(lost) + ")");
    const hung = said("e4 e5 Nh3 d5 a3 Bxh3", "w");
    assert(hung === null, "34.0 教练: a man that can be taken back is not lost yet");
    const gone = said("e4 e5 Bb5 c6 a3 cxb5", "w");
    assert(gone && gone.kind === "lost" && gone.lost === "b" && gone.sq === "b5" && gone.guards === 0 && gone.attackers === 1,
      "34.0 教练: a bishop taken for nothing — which, where, attackers and guards (" + JSON.stringify(gone) + ")");
    assert(said("e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6", "w").kind === "trade", "34.0 教练: knight for bishop is an even trade");
    assert(said("e4 e5 Nf3 Nc6", "w") === null, "34.0 教练: nothing taken, nothing said");
    const g = new Chess();
    for (const m of "e4 e5 Bb5 c6".split(" ")) g.move(m);
    const d = ctx.danger(Chess, g.fen());
    assert(d && d.man === "b" && d.sq === "b5" && d.by === "p", "34.0 教练: 走之前提醒 names the man that can be lost (" + JSON.stringify(d) + ")");
    assert(ctx.danger(Chess, new Chess().fen()) === null, "34.0 教练: …and is silent when none can");

    // 35.0: a run of takes is one exchange, and what can be won back decides what is said
    // (positions from the players' games in fixtures/coach-human.json)
    const long = said("e4 e6 d4 b6 Bc4 Bb7 d5 Nf6 dxe6 fxe6 e5 Bxg2 Nf3 Bxh1 exf6 Qxf6", "w");
    assert(long && long.kind === "run" && long.men.join() === "r,p" && long.got.join() === "n" && long.net === -3, "35.0 教练: several men taken in a row are one exchange, dearest first (" + JSON.stringify(long) + ")");
    const even = said("d4 d5 Nc3 Nf6 f3 e6 e4 Bb4 Bb5+ c6 Bd3 O-O Ne2 c5 Bg5 dxe4 fxe4 cxd4 Nxd4 Qxd4", "w");
    assert(even && even.men.join() === "n" && !even.got.length, "35.0 教练: …with the men that cancel left out (" + JSON.stringify(even) + ")");
    // 34.0 called this knight lost: it is taken back at once, by the bishop or the queen
    assert(said("e4 e5 Qh5 Nf6 Qf5 d6 Qf3 Nc6 Bc4 g6 d3 Bg7 Bg5 O-O Bxf6", "b") === null, "35.0 教练: a man you are about to take back is not lost");
    for (const l of ["zh-CN", "en", "ja"]) {
      const w = ctx.factWords(long, "w", l), v = ctx.factWords(even, "w", l);
      assert([w, v].every((x) => x.head && x.text && !/undefined|\{\d\}/.test(x.head + x.text)) && w.text !== v.text, "35.0 教练: …said in " + l + ", with what came back where something did (" + w.text + ")");
    }
    // the search itself: a mate on the back rank, a man that is only bait, and a position too big to finish
    assert(ctx.settle("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", 3) > 90 && ctx.settle("4k3/8/2p5/3p4/8/4N3/8/4K3 w - - 0 1", 3) === 0 && ctx.settle("4k3/8/8/3p4/8/4N3/8/4K3 w - - 0 1", 3) === 1,
      "35.0 settle: a mate, a guarded pawn left alone, a loose one taken");
  }

  // --- the review's one thing ---------------------------------------------------
  {
    const heads = ["hanging", "ex.threatCheap", "allowsMate1", "motifLoss", "loss", "betterHanging", "quiet", null].map((k) => ctx.kindOf(k).head);
    assert(heads.join() === "hanging,cheap,mated,motif,lost,free,plain,plain", "34.0 短课: every reason has a headline, an unknown one the plain one (" + heads.join() + ")");
    const W = ctx.LESSON_WORDS, R = ctx.REVIEW_END_WORDS;
    for (const [name, D] of [["短课", W], ["复习收尾", R]]) {
      const zh = Object.keys(D["zh-CN"]).sort().join();
      assert(["en", "ja"].every((l) => Object.keys(D[l]).sort().join() === zh), "34.0 " + name + ": the three languages say the same things");
      const holes = (s) => [...new Set(String(s).match(/\{\d\}/g) || [])].sort().join();
      const off = Object.keys(D["zh-CN"]).filter((k) => ["en", "ja"].some((l) => holes(D[l][k]) !== holes(D["zh-CN"][k])));
      assert(off.length === 0, "34.0 " + name + ": …with the same places to fill in (" + (off.join() || "all") + ")");
    }
  }

  // --- a finished review, and the one ledger it is counted in ---------------------
  {
    const now = new Date(2026, 11, 24, 20, 5).getTime(), day = (n) => new Date(2026, 11, 24 + n).getTime();
    const s = ctx.sum({ a: { ok: true, motif: "fork" }, b: { ok: true, motif: "fork" }, c: { ok: false, again: true }, d: { ok: false } }, { a: { due: day(1) }, b: { due: day(3) }, c: { due: day(1) }, d: { due: 0 } }, now);
    assert(s.n === 4 && s.ok === 2 && s.bad === 1 && s.motif.join() === "fork,2" && JSON.stringify(s.rows) === JSON.stringify([{ k: "ok", n: 2, days: 1 }, { k: "fixed", n: 1, days: 1 }, { k: "bad", n: 1, days: 0 }]),
      "34.0 复习收尾: right at once, right in the end, still wrong — and when each comes back (" + JSON.stringify(s) + ")");
    assert(ctx.sum({ a: { ok: true } }, {}, now).rows[0].days === null, "34.0 复习收尾: a puzzle that left the queue is not asked again");
    const T = ctx.ChessTally, at = new Date(2026, 11, 24).getTime();
    assert(T.today({ rhist: [{ t: now }], rvd: { t: at, n: 3 } }, {}, [], now).puzzle === 4 && T.today({ rvd: { t: at - 864e5, n: 3 } }, {}, [], now).puzzle === 0,
      "34.0: 今天's 题 counts today's reviews beside the rated first answers, and only today's");
    // a drill's first clean solve is in both counts: one answer, not two
    const P = ctx.ChessPlanner, sn = (rv, solve) => ({ owed: 5, reviewed: rv, byCat: { mine: solve } });
    assert(!P.stepDone({ kind: "review", n: 3 }, sn(0, 0), sn(2, 2)) && P.stepDone({ kind: "review", n: 3 }, sn(0, 0), sn(3, 2)), "34.0: a review that is also a first answer counts once towards the step");
  }
}
