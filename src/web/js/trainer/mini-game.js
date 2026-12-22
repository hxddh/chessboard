/**
 * 小对局：学会一种子，马上用它下一小盘（32.0）。
 *
 * The first weeks of every over-the-board course are small games — 兵的小战争
 * after the pawn, a rook against pawns after the rook — because a beginner
 * who knows one piece can already play. The course had none: its first whole
 * game was lesson 50. A `mini` task is one of these on the lesson's board:
 *
 *   { type: "mini", fen, only: "p", goal: "promote" | "clear", prompt }
 *
 * White (the student) moves only `only` ("pn": pawns and knight); Black moves only pawns. The kings
 * are there because the rules want them, and stand out of the way: a king
 * moves only when it must answer a check. `promote`: the first pawn on the
 * last rank wins. `clear`: take every black pawn before one gets there.
 * A side with nothing to move passes; when neither can, it is a draw and
 * the board starts over.
 *
 * The opponent is a few lines, not the engine: it has to lose to somebody on
 * their first day. After each loss it plays a little more loosely (`ease`).
 * scripts/test/mini-games.mjs plays them: a player who pays
 * attention wins most of them, a careless one some after a few losses.
 *
 * Pure: a chess.js game in, moves out. No store, no DOM.
 * @module trainer/mini-game
 */

/** The moves the pieces of `kind` ("p", "pn") may make, for the side to move. */
export function movesOf(g, kind) {
  return g.moves({ verbose: true }).filter((m) => kind.includes(m.piece));
}

/** The same position with the other side to move (a pass). */
export function passed(Chess, g) {
  const f = g.fen().split(" ");
  f[1] = f[1] === "w" ? "b" : "w";
  f[3] = "-";
  return new Chess(f.join(" "));
}

const pawnsOf = (g, color) => g.board().flat().filter((p) => p && p.type === "p" && p.color === color).length;

/**
 * Is it over, after `mv`?
 * @returns {null|"win"|"queened"|"lost"|"stuck"} null while it goes on
 */
export function outcome(Chess, g, task, mv) {
  if (mv && mv.promotion) return mv.color === "w" ? "win" : "queened";
  if (!pawnsOf(g, "b")) return "win";
  if (!g.board().flat().some((p) => p && p.color === "w" && task.only.includes(p.type))) return "lost";
  // blocked on both sides: neither has a move of its own kind
  const me = g.turn(), next = movesOf(g, me === "w" ? task.only : "p").length;
  if (next || g.in_check()) return null;
  const other = movesOf(passed(Chess, g), me === "w" ? "p" : task.only).length;
  return other ? null : "stuck";
}

/** Can White take on `sq` at once? */
function hangs(Chess, g, mv, only) {
  const n = new Chess(g.fen());
  n.move(mv);
  return movesOf(n, only).some((m) => m.to === mv.to);
}

/**
 * Black's move, or null to pass.
 *
 * Every loss gives the student more time: with a growing chance the pawn that
 * moves is the one furthest back, not whichever, so the race is slower — and
 * captures and safe squares are looked for less often.
 * @param {number} ease how many times this one was lost already
 */
export function reply(Chess, g, task, ease, rnd = Math.random) {
  const own = movesOf(g, "p");
  const slack = ease || 0;
  // a check is answered by whatever can answer it
  const list = own.length ? own : g.in_check() ? g.moves({ verbose: true }) : [];
  if (!list.length) return null;
  const queen = list.find((m) => m.promotion === "q");
  if (queen) return queen;
  const sharp = Math.max(0, 0.55 - 0.2 * slack);
  const takes = list.filter((m) => m.captured);
  if (takes.length && rnd() < sharp) return takes[Math.floor(rnd() * takes.length)];
  const safe = rnd() < sharp ? list.filter((m) => !hangs(Chess, g, m, task.only)) : list;
  let from = safe.length ? safe : list;
  if (own.length && rnd() < 0.25 * slack) {
    const back = Math.max(...from.map((m) => +m.to[1]));
    from = from.filter((m) => +m.to[1] === back);
  }
  return from[Math.floor(rnd() * from.length)];
}
