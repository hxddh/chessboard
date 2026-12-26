/**
 * 32.0: the course's small games (trainer/mini-game.js) — every one of them
 * is winnable on a first day, ends, and never leaves a king in the way.
 */
import { assert, ctx, loadModule } from "./harness.mjs";

export async function run() {
  loadModule(ctx, "src/web/js/trainer/mini-game.js");
  const { Chess, movesOf, reply, outcome, passed } = ctx;
  const lessons = ctx.CHESS_LESSONS;
  const minis = lessons.flatMap((L) => (L.tasks || []).filter((t) => t.type === "mini").map((t) => [L.id, t]));
  assert(minis.map((m) => m[0]).join() === "rook,queen,knight,pawn", "the small games are the pawn's, the rook's, the knight's and the queen's (" + minis.map((m) => m[0]).join() + ")");
  let s = 11;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const any = (xs) => xs[Math.floor(rnd() * xs.length)];
  /** a first-day player who pays attention: takes what is free, else goes at the pawn furthest on, and does not leave a man to be taken */
  const plain = (g, only) => {
    const look = movesOf(g, only).map((m) => {
      const n = new Chess(g.fen());
      n.move(m);
      const hits = movesOf(passed(Chess, n), only).filter((x) => x.captured).map((x) => 9 - x.to[1]);
      return { m, taken: movesOf(n, "p").some((x) => x.to === m.to), hit: Math.max(0, ...hits) };
    });
    const queen = look.find((x) => x.m.promotion === "q");
    if (queen) return queen.m;
    const free = look.filter((x) => !x.taken), takes = free.filter((x) => x.m.captured);
    if (takes.length) return takes.sort((a, b) => a.m.to[1] - b.m.to[1])[0].m;
    const from = free.length ? free : look, best = Math.max(...from.map((x) => x.hit));
    return any(from.filter((x) => x.hit === best)).m;
  };
  /** …and one who does so only half the time */
  const careless = (g, only) => (rnd() < 0.5 ? plain(g, only) : any(movesOf(g, only)));
  const play = (task, pick, ease) => {
    let g = new Chess(task.fen);
    for (let n = 0; n < 160; n++) {
      const white = g.turn() === "w";
      const ms = movesOf(g, task.only);
      const mv = white ? (ms.length ? pick(g, task.only) : null) : reply(Chess, g, task, ease, rnd);
      if (white && g.in_check()) return "check";
      if (mv) g.move(mv); else g = passed(Chess, g);
      const o = outcome(Chess, g, task, mv);
      if (o) return o;
    }
    return "long";
  };
  const rate = (task, pick, ease, N = 40) => {
    const c = {};
    for (let i = 0; i < N; i++) { const o = play(task, pick, ease); c[o] = (c[o] || 0) + 1; }
    return Object.assign(c, { win: Math.round(100 * (c.win || 0) / N) });
  };
  for (const [id, task] of minis) {
    s = 11; // each game its own draw: the course's order is not part of the question
    const a = rate(task, plain, 0), b = rate(task, careless, 3);
    assert(!a.check && !b.check, id + ": the student's king is never in check", JSON.stringify([a, b]));
    assert(!a.long, id + ": the game ends", JSON.stringify(a));
    assert(a.win >= 60, id + ": a player who pays attention wins most (" + a.win + "%)", JSON.stringify(a));
    assert(b.win >= 20, id + ": after three losses a careless one wins some (" + b.win + "%)", JSON.stringify(b));
  }
}
