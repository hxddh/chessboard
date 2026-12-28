/**
 * 「看对方怎么走」：把失误的后果在棋盘上走出来（32.0）。
 *
 * The coach says a reason only when the board proves one, and for about four
 * mistakes in ten it had nothing but 「更好的是 X」 — a move, not a reason, and
 * useless to a player who cannot see why X. The consequence is still there,
 * in the engine's own line: this finds the stretch of it that shows the
 * damage, for the board to play move by move, and the one fact it ends on.
 *
 *   mated   the line ends in mate against the player
 *   loses   it ends with the player down men they had — net, trades cancelled
 *   missed  the mistake lost nothing, but the better move's line mates or
 *           wins men: that line, said as what was missed
 *
 * Nothing is said of a line that ends in the middle of an exchange: the count
 * stands only where it cannot be put right by the next capture. A line that
 * shows none of the three is not offered — an arrow on nothing teaches
 * nothing (docs/review-32.0.md has how often that is).
 *
 * Pure: positions and SAN in, a line and a fact out.
 * @module review/show-line
 */
/** The longest line shown, the mistake included: past this it is a variation to study, not a consequence to see. */
const MOST = 9;
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * What a line cost, in men: `gone` the ones `side` is short of since `from`,
 * `got` the ones the other side is — equal values cancelled, as explain.js
 * does it, the dearest first. A claim is made in these, never in points.
 */
function trade(Chess, from, to, side) {
  const count = (fen, c) => new Chess(fen).board().flat().filter((p) => p && p.color === c && p.type !== "k").map((p) => p.type);
  const short = (c) => { const now = count(to, c); return count(from, c).filter((x) => { const i = now.indexOf(x); if (i >= 0) now.splice(i, 1); return i < 0; }); };
  const gone = short(side), got = [];
  for (const x of short(side === "w" ? "b" : "w")) {
    const i = gone.findIndex((y) => VALUE[y] === VALUE[x]);
    if (i >= 0) gone.splice(i, 1); else got.push(x);
  }
  const by = (a, b) => VALUE[b] - VALUE[a];
  return { gone: gone.sort(by), got: got.sort(by) };
}

/** Men of `side` less the other's, in points. */
function lead(g, side) {
  let n = 0;
  for (const p of g.board().flat()) if (p) n += (p.color === side ? 1 : -1) * VALUE[p.type];
  return n;
}
/**
 * Is the count still moving? The side to move can take back where the last
 * man fell — or, when it is the side the count speaks against, win a man at
 * once somewhere else (undefended, or worth more than what takes it).
 */
function unsettled(g, last, against) {
  const caps = g.moves({ verbose: true }).filter((m) => m.captured);
  if (last && last.captured) {
    const on = VALUE[(g.get(last.to) || {}).type] || 0;
    if (caps.some((m) => m.to === last.to && VALUE[m.piece] <= Math.max(on, VALUE[last.captured]))) return true;
  }
  if (g.turn() !== against) return false;
  return caps.some((m) => {
    if (VALUE[m.captured] > VALUE[m.piece]) return true;
    g.move(m);
    const back = g.moves({ verbose: true }).some((r) => r.to === m.to);
    g.undo();
    return !back;
  });
}

/** Does showing it give the better move away? */
export const isMissed = (s) => s.kind === "missed" || s.kind === "chase" || s.kind === "better";

/**
 * Walk `sans` from `fen`: where it mates, or where `side` has first lost
 * (`sign` −1) or won (+1) the most and it stays so to the end of the line.
 */
function walk(Chess, fen, sans, side, sign, start) {
  const g = new Chess(fen), done = [], other = side === "w" ? "b" : "w";
  let best = null;
  for (const s of sans.slice(0, MOST)) {
    const m = g.move(s);
    if (!m) break;
    done.push(m.san);
    if (g.in_checkmate()) return (g.turn() === side) === (sign < 0) ? { sans: done, mate: true, n: 0 } : null;
    if (unsettled(g, m, sign < 0 ? side : other)) continue;
    const d = sign * (lead(g, side) - start);
    // it has to last: a later quiet point that gives it back takes the claim with it
    if (best && d < best.n) best = d >= 1 ? { sans: best.sans, n: d } : null;
    if (d >= 1 && (!best || d > best.n)) best = { sans: done.slice(), n: d };
  }
  return best;
}

/**
 * @param {object} x {fen, played, line, bestLine}: the position before the
 *   mistake, the move, and the two engine lines in SAN (arrays) — after the
 *   move, and from the position before it
 * @param {Function} Chess
 * @returns {null|{kind: "mated"|"loses"|"missed", mate: boolean, sans: string[], n: number, men: string[], back: string[]}}
 *   `sans` from `fen`; `men` lost or missed, `back` what came the other way for them
 */
export function showLine(x, Chess) {
  let g;
  try { g = new Chess(x.fen); } catch (_) { return null; }
  const side = g.turn(), start = lead(g, side);
  if (!g.move(x.played)) return null;
  const bad = (x.line || []).length ? walk(Chess, x.fen, [x.played].concat(x.line), side, -1, start) : null;
  // the men it names: a line that costs material without a man gone (a pawn
  // of theirs queens) has none, and is not one a sentence here can finish
  const men = (w) => { const p = new Chess(x.fen); for (const s of w.sans) p.move(s); return trade(Chess, x.fen, p.fen(), side); };
  if (bad && bad.sans.length > 1) {
    const { gone, got } = men(bad);
    if (bad.mate || gone.length) return { kind: bad.mate ? "mated" : "loses", mate: !!bad.mate, sans: bad.sans, n: bad.n, men: gone, back: got };
  }
  // the best move played is nothing missed, whatever its mark says
  const good = (x.bestLine || []).length && x.bestLine[0] !== x.played ? walk(Chess, x.fen, x.bestLine, side, 1, start) : null;
  if (!good) return null;
  const { gone, got } = men(good);
  return good.mate || got.length ? { kind: "missed", mate: !!good.mate, sans: good.sans, n: good.n, men: got, back: gone } : null;
}

/**
 * 36.0: where no man is lost and none was to be won — the smaller things a
 * line proves, each on the board move by move like the others:
 *
 *   uncastled  the king has to walk before it could castle, and in the better
 *              move's line it does not
 *   chased     the reply attacks a man with a cheaper one and it has to leave:
 *              the move gave the other side a move for nothing
 *   chase      the better move would have done that to them
 *
 * They are facts of the line, not the whole of what a move cost: they are
 * asked last, after the engine has been asked for a longer line to show.
 * @param {object} x as showLine's
 * @param {Function} Chess
 * @returns {null|{kind: "uncastled"|"chased"|"chase", mate: false, sans: string[], n: number, men: string[], back: string[]}}
 */
export function showSmall(x, Chess) {
  let g;
  try { g = new Chess(x.fen); } catch (_) { return null; }
  const side = g.turn(), best = x.bestLine || [], out = (kind, sans, men) => ({ kind, mate: false, sans, n: 0, men, back: [] });
  if (!g.move(x.played)) return null;
  const line = [x.played].concat(x.line || []);
  /** the ply (1-based) at which `side`'s king first walks with the right to castle still its own; 0 for never, −1 once it has castled */
  const walks = (sans) => {
    const p = new Chess(x.fen);
    for (let i = 0; i < Math.min(sans.length, MOST); i++) {
      const rights = p.fen().split(" ")[2], m = p.move(sans[i]);
      if (!m) return 0;
      if (m.color !== side || m.piece !== "k") continue;
      if (/[kq]/.test(m.flags)) return -1;
      return (side === "w" ? /[KQ]/ : /[kq]/).test(rights) ? i + 1 : 0;
    }
    return 0;
  };
  const at = walks(line);
  // the mistake a king's move itself needs no line to show it
  if (at > 1 && best.length >= 3 && walks(best) <= 0) return out("uncastled", line.slice(0, at), ["k"]);
  const away = chases(Chess, x.fen, line, 1);
  if (away) return out("chased", line.slice(0, 3), [away]);
  const theirs = best.length && best[0] !== x.played ? chases(Chess, x.fen, best, 0) : null;
  return theirs ? out("chase", best.slice(0, 2), [theirs]) : null;
}

/**
 * 39.0: what a mistake's lines come to further on, put into explain.js's record
 * (`show`, `small`) for its sentence.
 *
 * A pass's own line is not enough to say it: of 87 such sentences 22 did not
 * come back in a search many times longer; of the 58 a second look said as
 * well, three. So: both looks, or nothing — and the four-ply loss and win
 * explain.js counts are held to the same.
 * 40.0: and within SOON plies, and never of a single pawn. Checked against a
 * search many times longer, 9 of 79 of these sentences were wrong, all but one
 * of the nine about something seven plies on or more; and on games no rule was
 * chosen by, a pawn was where the rest went wrong (docs/v40-0-plan.md §4).
 * @param {object} out explainMistake()'s record, with `better`
 * @param {{fen: string, line: string[], bestLine: string[], far: {l: string, b: string}}} x
 */
const SOON = 6;
export function further(out, x, Chess) {
  const words = (s) => (s || "").split(" ").filter(Boolean), mine = (b) => (b[0] === out.better.san ? b : []);
  const at = (line, bestLine) => (line.length || bestLine.length ? showLine({ fen: x.fen, played: out.played, line, bestLine }, Chess) : null);
  const l2 = words(x.far.l), b1 = mine(x.bestLine), b2 = mine(words(x.far.b));
  // of the two, the one that claims less: men before a mate, fewer before more
  const less = (p, q) => (!p || !q ? null : p.mate !== q.mate ? (p.mate ? q : p) : q.n > p.n ? p : q);
  const ls = [at(x.line, []), at(l2, [])], bs = [at([], b1), at([], b2)], bad = less(...ls), good = less(...bs);
  if (!bad) out.lost = null;
  if (!good) out.better.wins = null;
  // a man counted within four plies has its sentence already; the rest is said only if it comes soon, and never of one pawn
  const near = (w) => w.sans.length <= SOON && (w.mate || w.n > 1);
  const soon = (s, two) => (s && (out.lost || out.better.wins || two.every(near)) ? s : null);
  out.show = soon(bad, ls) || soon(good, bs);
  if (!out.show) out.small = showSmall({ fen: x.fen, played: out.played, line: l2, bestLine: b2 }, Chess);
  out.say = sentence(out);
}
/** The record's own sentence for it, as explain.js's: a key and what goes in it. */
function sentence(out) {
  const me = out.side, them = me === "w" ? "b" : "w", s = out.show, q = out.small, man = (x) => ({ piece: x.men[0] });
  const his = (x) => ({ san: x.sans[1], color: them }), mine = (x) => ({ san: x.sans[0], color: me });
  if (s && s.kind === "mated") return ["ex.laterMated", [his(s)]];
  if (s && s.kind === "loses") return ["ex.laterLoss", [his(s), man(s)]];
  if (s && s.kind === "missed") return s.mate ? ["ex.laterMate", [mine(s)]] : ["ex.laterWin", [mine(s), man(s)]];
  if (q && q.kind === "uncastled") return ["ex.smallKing", [his(q)]];
  if (q && q.kind === "chased") return ["ex.smallChased", [his(q), man(q)]];
  if (q && q.kind === "chase") return ["ex.smallChase", [mine(q), man(q)]];
  return null;
}
/** Their words, here and not in i18n.js: no part of the first paint. */
const WORDS = {
  "zh-CN": { "ex.smallKing": "对方 {0} 之后，王只能走开，不能再易位", "ex.smallChased": "对方 {0} 赶走你的{1}，白得一步", "ex.smallChase": "更好的是 {0}，能赶走对方的{1}，白得一步", "ex.laterMated": "对方 {0} 之后，再过几步就能将死你", "ex.laterLoss": "对方 {0} 之后，再过几步丢{1}", "ex.laterMate": "更好的是 {0}，再过几步就能将死对方", "ex.laterWin": "更好的是 {0}，再过几步能赢{1}" },
  en: { "ex.smallKing": "After {0} your king has to move and can no longer castle", "ex.smallChased": "{0} chases your {1} away and gains a move", "ex.smallChase": "Better was {0}, chasing their {1} away and gaining a move", "ex.laterMated": "After {0} you are mated a few moves later", "ex.laterLoss": "After {0} the {1} is lost a few moves later", "ex.laterMate": "Better was {0}, which mates a few moves later", "ex.laterWin": "Better was {0}, which wins the {1} a few moves later" },
  ja: { "ex.smallKing": "{0} のあとキングが動くしかなく、もうキャスリングできない", "ex.smallChased": "{0} で{1}を追われ、相手が一手得した", "ex.smallChase": "{0} なら相手の{1}を追って一手得できた", "ex.laterMated": "{0} から数手で詰まされる", "ex.laterLoss": "{0} から数手で{1}を失う", "ex.laterMate": "{0} なら数手で詰みだった", "ex.laterWin": "{0} なら数手で{1}を取れた" },
};
/** @returns {string|undefined} the template of one of them in language `lang` */
export const furtherWords = (key, lang) => (WORDS[lang] || WORDS.en)[key];
/** The sentences a second look is had for: none, or one that only counts men at the end of a line. */
export const wantsFar = (key) => !!key && /^ex\.(better$|pos|loss$|betterWins$)/.test(key);

/** The second look's own length: about eight times a pass's scan of a position (engine.js nodesFor). */
const FAR_MS = 1200;
/**
 * 39.0: the second look at a mistake — the line after it and the line it should
 * have been, each searched longer than the pass did.
 * @param {object} Engine engine.js
 * @returns {Promise<{l: string, b: string}|null>} SAN lines, spaced; null when a search did not come back
 */
export async function farLines(Engine, Chess, fen, played) {
  const g = new Chess(fen);
  if (!g.move(played)) return null;
  const look = async (f) => {
    const e = await Engine.analyze(f, FAR_MS, { bg: true, wide: true }), p = new Chess(f), out = [];
    for (const u of (e && e.pv) || []) { const m = p.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }); if (!m) break; out.push(m.san); }
    return out.join(" ");
  };
  const [l, b] = await Promise.all([look(g.fen()), look(fen)]);
  return l || b ? { l, b } : null;
}

/**
 * 39.0: nothing was lost, missed or driven off, in the pass's lines or the
 * longer ones — then that is what is said, and what the board can still show
 * is the better move and what it leads to. No claim goes with it.
 * @param {object} x as showLine's
 * @returns {null|{kind: "better", mate: false, sans: string[], n: number, men: string[], back: string[]}}
 */
export function showBetter(x) {
  const best = x.bestLine || [];
  return best.length >= 3 && best[0] !== x.played ? { kind: "better", mate: false, sans: best.slice(0, 5), n: 0, men: [], back: [] } : null;
}

/** Does move `i` of the line attack a man with a cheaper one, and the next move take that man away without a capture? The man, or null. */
function chases(Chess, fen, sans, i) {
  if (sans.length < i + 2) return null;
  const g = new Chess(fen);
  for (let k = 0; k < i; k++) if (!g.move(sans[k])) return null;
  const m = g.move(sans[i]);
  if (!m || m.captured) return null;
  const off = g.move(sans[i + 1]);
  if (!off || off.captured || off.piece === "k" || off.piece === "p" || VALUE[off.piece] <= VALUE[m.piece]) return null;
  g.undo();
  // that very man, by the one that has just moved
  const f = g.fen().split(" ");
  f[1] = m.color; f[3] = "-";
  try { return new Chess(f.join(" ")).moves({ verbose: true }).some((t) => t.from === m.to && t.to === off.from) ? off.piece : null; } catch (_) { return null; }
}
