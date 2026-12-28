/**
 * Why was this move a mistake? — one line, from facts only (v7-8-plan §3).
 *
 * The report used to say where a game turned and by how much, never why:
 * 「关键一步：第 9 回合 白方 走 a3，胜率掉了 16 个百分点」. What a learner
 * needs next is the reason — 9. a3 walks into …Nxc2+, a knight hitting king
 * and rook at once — and the analysis pass already holds every fact that
 * sentence is made of: the engine's line after the mistake (whose first move
 * is the refutation), the engine's own choice before it, and motif.js, which
 * names a tactic only when the geometry proves it.
 *
 * **Nothing here guesses.** Three facts, each checked on the board:
 *
 *   1. the refutation — the first move of the engine line after the mistake,
 *      with its motif when motif.js is sure of one;
 *   2. the material — played out along that line for an even number of plies
 *      (so a capture is always followed by the reply that could recapture
 *      it), what the mover is down net, and the most valuable man taken;
 *   3. the better move — the engine's best before the mistake, and whether
 *      its line mates (a checkmate on the board, not a score) or it is itself
 *      a motif.
 *
 * Where none of them says anything, 30.0 asks positional.js for a fact on
 * the board that separates the move played from the better one (a pawn's
 * square, the opposition, a passed pawn, castling, the king's pawns, an
 * outpost, an isolated or doubled pawn); only where there is none either is
 * the sentence 「更好的是 X」.
 * A motif name appears only when motif.js returned one — the 7.6 rule about
 * categories without a basis applies to reasons too.
 *
 * Pure: positions and lines in, a record and a sentence out. No DOM, no
 * engine, no dictionary of its own — the caller hands in `t` (key → template).
 *
 * @module explain
 */
import { lineMotif, mateMotif, threatOf, motifOf } from "./motif.js";

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * 32.0: positional.js, put here by the chunk that has it (review/retry.js) —
 * its facts only ever carry a review's sentence, and a review's sentence is
 * only ever written there. Out of the bundle, it paid for this version's room.
 */
export const facts = { positional: null, further: null, words: null };

/**
 * How many plies of the engine line the material count may walk. Four is
 * two full exchanges: enough for 「捉双，吃车，被吃回一个马」, short enough
 * that the tail of a 200 ms line — the least certain part — is not read.
 */
export const LOSS_PLIES = 4;

/**
 * v8-1-plan T6: motifs that are not named. B3's rule — a motif whose sampled
 * error rate is above 5% falls back to saying only what the line wins
 * (「对方 X 之后丢 Y」) or which move was better, exactly as when no motif is
 * proved. The rates, 22–25 real-game cases per motif judged against a
 * search 3.7 times deeper, are docs/measured.json `motifPrecision`
 * (scripts/sample-motifs.mjs); the cases are docs/motif-audit-8.1.md and,
 * for 长将 and 困子 since their re-sample, docs/motif-audit-8.2.md.
 *
 * Empty as of v8-2-plan T5. 8.1 had held back two, both at 3 of 25 wrong:
 * 长将 (the deep search's draw was not all checks, or no draw) and 困子
 * (queens pinned to their king). motif.js now proves the perpetual on the
 * board (dPerpetual: every king move runs into a check that repeats) and
 * leaves pinned men out of dTrapped; re-sampled, 0 of 25 wrong each.
 */
export const MATERIAL_ONLY = [];
/** A motif record the sentence may name, or null. */
const said = (m) => (m && m.motif && !MATERIAL_ONLY.includes(m.motif) ? m : null);

/** Material from `side`'s point of view: its men minus the other side's. */
function balance(g, side) {
  let s = 0;
  for (const row of g.board()) {
    for (const p of row) if (p) s += (p.color === side ? 1 : -1) * VALUE[p.type];
  }
  return s;
}

/** A SAN line as an array, whatever shape it came in. */
function sansOf(line) {
  if (Array.isArray(line)) return line.filter((s) => typeof s === "string" && s);
  if (typeof line === "string") return line.split(/\s+/).filter(Boolean);
  return [];
}

/** Play `m` (SAN or UCI) on `g`; the move record or null. */
function play(g, m) {
  if (!m) return null;
  let mv = null;
  try { mv = g.move(m); } catch (_) { mv = null; }
  if (mv) return mv;
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) {
    try { mv = g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || "q" }); } catch (_) { mv = null; }
  }
  return mv;
}

/**
 * Plays `sans` from `g` (mutating it); the number of moves until checkmate
 * for the side that starts, or null when the line does not mate on the board.
 */
function mateAlong(g, sans) {
  for (let i = 0; i < sans.length; i++) {
    if (!play(g, sans[i])) return null;
    if (g.in_checkmate()) return i % 2 === 0 ? i / 2 + 1 : null;
  }
  return null;
}

/**
 * Walks `sans` from `fen` for exactly LOSS_PLIES plies — an even number, so
 * a capture is always followed by the move that could take back. Returns
 * the material balance at the end from `side`'s view, and the most valuable
 * of `side`'s men taken on the way — or null when the line is shorter than
 * that or does not play on this board.
 */
function along(Chess, fen, sans, side, plies) {
  // the whole window or nothing: 「♞xc2+ ♔d1」 alone says 「丢兵」 about a
  // move that wins a rook one ply later
  const n = plies || LOSS_PLIES;
  if (sans.length < n) return null;
  const g = new Chess(fen);
  const mine = [], theirs = [];
  for (let i = 0; i < n; i++) {
    const m = play(g, sans[i]);
    if (!m) return null;
    if (m.captured) (m.color !== side ? mine : theirs).push(m.captured);
  }
  // A trade is not a loss: 「♕xd6 ♛xd6 ♗xd6」 takes a queen each and a
  // bishop, and the man lost is the bishop — the 8.0 audit caught 「丢后」
  // there (v8-0-plan B3). Men of equal value taken on both sides cancel,
  // and what is named is the most valuable of the mover's men left over.
  for (const t of theirs) {
    const i = mine.findIndex((x) => VALUE[x] === VALUE[t]);
    if (i >= 0) mine.splice(i, 1);
  }
  const top = mine.sort((a, b) => VALUE[b] - VALUE[a])[0] || null;
  return { bal: balance(g, side), top };
}

/**
 * What the forking piece stands on: the mover's men it attacks that are worth
 * a fork (a minor piece or more), and the king when it gives check — the two
 * tests motif.js used to call it a fork, read back as names, most valuable
 * first. (A fork that checks is never a discovered one: motif.js answers
 * "discovered" before it asks about forks.)
 */
function forkHits(Chess, fenBefore, mv) {
  const g = new Chess(fenBefore);
  if (!play(g, mv.san)) return [];
  const parts = g.fen().split(" ");
  parts[1] = mv.color;               // ask the forker's moves from where it now stands
  parts[3] = "-";
  let moves = [];
  try { moves = new Chess(parts.join(" ")).moves({ square: mv.to, verbose: true }) || []; } catch (_) { return []; }
  const hits = g.in_check() ? ["k"] : [];
  for (const m of moves) {
    const p = g.get(m.to);
    if (p && p.color !== mv.color && p.type !== "k" && VALUE[p.type] >= 3 && !hits.includes(p.type)) hits.push(p.type);
  }
  const rank = (t) => (t === "k" ? 100 : VALUE[t]);
  return hits.sort((a, b) => rank(b) - rank(a));
}

/**
 * The facts about one mistake.
 *
 * @param {object} x
 * @param {string} x.fen        position before the mistake
 * @param {string} x.played     the move played (SAN)
 * @param {string} x.best       the engine's best move there (UCI or SAN)
 * @param {string|string[]} [x.bestLine] the engine line from `fen` (SAN), starting with `best`
 * @param {string|string[]} [x.line]     the engine line after the mistake (SAN)
 * @param {{l: string, b: string}} [x.far] the same two lines from a second, longer look (review/show-line.js farLines)
 * @param {number} [x.evalBefore] the pass's evaluation before the mistake (app evalScalar, White's view)
 * @param {number} [x.evalAfter]  … and after it — only a perpetual reads them
 * @param {Function} Chess      the rules engine (injected)
 * @returns {null|{side: string, played: string,
 *   refute: null|{san: string, motif: string|null, piece: string|null, shape: boolean,
 *     mate: number|null, mateMotif: string|null, hits: string[]},
 *   lost: null|{piece: string, net: number},
 *   better: null|{san: string, motif: string|null, piece: string|null, mate: number|null, mateMotif: string|null},
 *   threat?: {san: string, motif: string, piece: string|null}}}
 */
export function explainMistake(x, Chess) {
  if (!x || !x.fen || !x.played) return null;
  let g;
  try { g = new Chess(x.fen); } catch (_) { return null; }
  if (!g || !g.fen()) return null;
  const side = g.turn();
  const start = balance(g, side);
  const mv = play(g, x.played);
  if (!mv) return null;
  const afterPlayed = g.fen();
  const out = { side, played: mv.san, refute: null, lost: null, better: null };

  // --- 1 + 2: the refutation, and what the line after it wins ------------
  const line = sansOf(x.line);
  const after = along(Chess, afterPlayed, line, side);
  if (after && start - after.bal >= 1 && after.top) out.lost = { piece: after.top, net: start - after.bal };
  const first = line.length ? play(new Chess(afterPlayed), line[0]) : null;
  if (first) {
    // v8-0-plan B3: the motif is the one the line proves (motif.js
    // lineMotif), not the geometry of its first move alone
    const credit = (mv.captured ? VALUE[mv.captured] : 0) + (mv.promotion ? VALUE[mv.promotion] - 1 : 0);
    const lm = said(lineMotif(afterPlayed, line, Chess, { credit, played: mv, evalBefore: x.evalBefore, evalAfter: x.evalAfter }));
    const mate = mateAlong(new Chess(afterPlayed), line);
    const mm = mate ? said({ motif: mateMotif(afterPlayed, line, Chess) }) : null;
    out.refute = { san: first.san, motif: lm ? lm.motif : null, piece: (lm && lm.piece) || null,
      by: (lm && lm.by) || null, free: !!(lm && lm.free), shape: !!(lm && lm.shape), mate, mateMotif: mm ? mm.motif : null,
      hits: lm && lm.motif === "fork" ? lm.hits || forkHits(Chess, afterPlayed, first) : [] };
  }

  // --- 3: the better move ------------------------------------------------
  const b = x.best ? play(new Chess(x.fen), x.best) : null;
  if (b && b.san !== mv.san) {
    const bl = sansOf(x.bestLine);
    // the line has to start with the move it explains, or it is some other line
    const head = bl.length ? play(new Chess(x.fen), bl[0]) : null;
    const bLine = head && head.san === b.san ? bl : [b.san];
    const lm = said(lineMotif(x.fen, bLine, Chess));
    const mate = mateAlong(new Chess(x.fen), bLine);
    const mm = mate ? said({ motif: mateMotif(x.fen, bLine, Chess) }) : null;
    // 14.0 B: what the better line wins, played out the way a loss is (trades
    // cancelled) — over four plies, or two where the line is that short: the
    // reply is still in, so a man taken back is never counted as won
    const them = side === "w" ? "b" : "w", startThem = balance(new Chess(x.fen), them);
    const won = along(Chess, x.fen, bLine, them, bLine.length >= LOSS_PLIES ? LOSS_PLIES : 2);
    out.better = { san: b.san, motif: lm ? lm.motif : null, piece: (lm && lm.piece) || null,
      by: (lm && lm.by) || null, free: !!(lm && lm.free), mate, mateMotif: mm ? mm.motif : null,
      wins: won && startThem - won.bal >= 1 && won.top ? won.top : null,
      pos: facts.positional ? facts.positional(x.fen, mv.san, b.san, Chess) : null };
  }

  // --- 4: a threat the mistake ignored (v8-0-plan B3 §4) ------------------
  if (first && b && b.san !== mv.san) {
    const th = said(threatOf(x.fen, first, b.san, Chess));
    // the same reply has to be what actually happens after the mistake:
    // a mate it delivers, or the man it takes staying taken
    if (th && ((th.motif === "mateThreat" && out.refute.mate === 1) ||
      (th.motif === "hanging" && out.refute.motif === "hanging" && out.refute.piece === th.piece))) {
      out.threat = { san: first.san, motif: th.motif, piece: th.piece || null, by: th.by || null, free: !!th.free };
    }
  }

  // --- 5: what the lines come to further on (39.0; review/show-line.js further) --
  if (facts.further && x.far && out.better) facts.further(out, { fen: x.fen, line, bestLine: sansOf(x.bestLine), far: x.far }, Chess);
  return out;
}

/**
 * The template key that says the most certain thing, and its arguments.
 *
 * Order (v8-0-plan B3): a mate on the board; a threat the mistake ignored
 * (the same reply already worked before it); a perpetual; a man left
 * hanging; any other motif the line proves, with what it wins; the loss
 * alone; the better move, with its motif when its own line proves one; what
 * either line comes to further on; the smaller things a line proves (39.0);
 * a positional fact.
 */
function pick(ex) {
  const them = ex.side === "w" ? "b" : "w";
  const me = ex.side;
  const b = ex.better, r = ex.refute, l = ex.lost, th = ex.threat;
  const san = (s, c) => ({ san: s, color: c });
  const mm = (x) => (x.mateMotif ? { motif: x.mateMotif } : null);
  if (b && b.mate === 1) return b.mateMotif ? ["ex.mate1Motif", [san(b.san, me), mm(b)]] : ["ex.mate1", [san(b.san, me)]];
  if (b && b.mate) {
    return b.mateMotif ? ["ex.mateNMotif", [san(b.san, me), String(b.mate), mm(b)]] : ["ex.mateN", [san(b.san, me), String(b.mate)]];
  }
  if (th && th.motif === "mateThreat") return ["ex.threatMate", [san(th.san, them)]];
  if (r && r.mate === 1) return r.mateMotif ? ["ex.allowsMate1Motif", [san(r.san, them), mm(r)]] : ["ex.allowsMate1", [san(r.san, them)]];
  if (r && r.mate) {
    return r.mateMotif ? ["ex.allowsMateMotif", [san(r.san, them), String(r.mate), mm(r)]]
      : ["ex.allowsMate", [san(r.san, them), String(r.mate)]];
  }
  // a man taken for nothing, or taken by a cheaper one: two sentences, since
  // 「没有保护住」 is false of a man that was guarded and still lost
  const took = (x, free, cheap, key) => (x.free ? [free, [san(x.san, key), { piece: x.piece }]]
    : [cheap, [san(x.san, key), { piece: x.piece }, { piece: x.by }]]);
  if (th && th.motif === "hanging") return took(th, "ex.threatHanging", "ex.threatCheap", them);
  if (r && r.motif === "perpetual") return ["ex.perpetual", [san(r.san, them)]];
  if (r && r.motif === "hanging") return took(r, "ex.hanging", "ex.hangingCheap", them);
  if (r && r.motif && !r.shape && l) return ["ex.motifLoss", [san(r.san, them), { motif: r.motif }, { piece: l.piece }]];
  // no loss inside the line, but a fork is a fact about what it attacks: the
  // engine may well answer 10…Nd4 rather than take the rook, and still the
  // knight on c2 stood on king and rook at once
  if (r && r.motif === "fork" && r.hits.length >= 2) {
    return ["ex.forkHits", [san(r.san, them), { motif: r.motif }, { piece: r.hits[0] }, { piece: r.hits[1] }]];
  }
  if (r && r.motif && !r.shape) return ["ex.motif", [san(r.san, them), { motif: r.motif }]];
  if (r && l) return ["ex.loss", [san(r.san, them), { piece: l.piece }]];
  if (b && b.motif === "hanging") return took(b, "ex.betterHanging", "ex.betterCheap", me);
  if (b && b.motif) return ["ex.betterMotif", [san(b.san, me), { motif: b.motif }]];
  if (b && b.wins) return ["ex.betterWins", [san(b.san, me), { piece: b.wins }]];
  if (ex.say) return ex.say;
  // 30.0: a positional fact the better move keeps and the played one gives up
  const pf = b && b.pos;
  if (pf) {
    const P = san(ex.played, me), Bm = san(b.san, me);
    if (pf.kind === "opposition") return ["ex.posOpposition", [Bm]];
    if (pf.kind === "outpost") return ["ex.posOutpost", [Bm, pf.sq]];
    if (pf.kind === "ownPasser") return ["ex.posOwnPasser", [Bm, pf.file]];
    if (pf.kind === "castle") return ["ex.posCastle", [P, Bm]];
    if (pf.kind === "shield") return ["ex.posShield", [P, Bm]];
    // 31.0 §5.1: piece activity
    if (pf.kind === "develop") return ["ex.posDevelop", [P, Bm]];
    if (pf.kind === "openFile") return ["ex.posOpenFile", [Bm, pf.file]];
    if (pf.kind === "seventh") return ["ex.posSeventh", [Bm]];
    if (pf.kind === "kingCentre") return ["ex.posKingCentre", [Bm]];
    const key = { square: "ex.posSquare", passer: "ex.posPasser", isolated: "ex.posIsolated", doubled: "ex.posDoubled" }[pf.kind];
    if (key) return [key, [P, pf.file, Bm]];
  }
  if (b) return ["ex.better", [san(b.san, me)]];
  return null;
}

/**
 * The sentence, as parts: strings, and `{san, color}` for each move so the
 * caller can draw it the way the move list draws moves.
 *
 * @param {object} ex        what explainMistake() returned
 * @param {function(string): string} t  key → template (`{0}`, `{1}`…)
 * @returns {Array<string|{san: string, color: string}>}
 */
export function explainParts(ex, t) {
  const p = ex && pick(ex);
  if (!p) return [];
  const [key, args] = p;
  const tpl = (ex.say && facts.words && facts.words(key)) || t(key);
  const out = [];
  const push = (s) => {
    if (!s) return;
    if (typeof s === "string" && typeof out[out.length - 1] === "string") out[out.length - 1] += s;
    else out.push(s);
  };
  const re = /\{(\d)\}/g;
  let at = 0, m;
  while ((m = re.exec(tpl))) {
    push(tpl.slice(at, m.index));
    const a = args[Number(m[1])];
    if (a && a.san) push(a);
    else if (a && a.motif) push(t("motif." + a.motif));
    else if (a && a.piece) push(t("piece." + a.piece));
    else if (a != null) push(String(a));
    at = m.index + m[0].length;
  }
  push(tpl.slice(at));
  return out;
}

/** Figurines, hollow for White and solid for Black. */
const FIG = {
  w: { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" },
  b: { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞" },
};

/** A move as text: `Nxc2+` by Black is 「♞xc2+」. */
export function figurine(san, color) {
  const f = FIG[color] && FIG[color][san[0]];
  return f ? f + san.slice(1) : san;
}

/** The sentence as plain text — for a title, a toast, a test. */
export function explainText(ex, t) {
  return explainParts(ex, t).map((p) => (typeof p === "string" ? p : figurine(p.san, p.color))).join("");
}

/**
 * The key the sentence is built from — for a caller (or a test) that needs to
 * know which fact carried it without parsing a translation.
 */
export function explainKey(ex) {
  const p = ex && pick(ex);
  return p ? p[0] : null;
}

/**
 * The motif the sentence names, or null — what the coverage measurement
 * (scripts/test-coach.mjs) counts: a motif the record holds but the
 * sentence does not say (a mate outranked it) is not one the learner read.
 */
export function explainMotif(ex) {
  const p = ex && pick(ex);
  if (!p) return null;
  if (p[0] === "ex.threatMate") return "mateThreat";
  if (/^ex\.(threat|better)?(Hanging|Cheap|hanging|hangingCheap)$/.test(p[0])) return "hanging";
  if (p[0] === "ex.perpetual") return "perpetual";
  const m = p[1].find((a) => a && a.motif);
  return m ? m.motif : null;
}

/**
 * The engine line after ply `i`, as long as the analysis can make it.
 *
 * A quick pass keeps short lines — the walk-through game's line after 9. a3
 * came back as 「♞xc2+ ♔d1」, two plies, which stops one move before the
 * rook goes. But where the game itself went down that line, the pass also
 * searched the positions it reached: `pvs[j + 1]` is the engine's line after
 * the game's ply j. So while the game's moves agree with the line, the line
 * is continued by the engine's own line from the next position. Every move
 * in the result is either the engine's or the game's and the engine's at
 * once — nothing is extended by guessing.
 *
 * @param {Array<string|null>} pvs  the pass's lines, SAN, one per position
 * @param {string[]} sans           the game's moves
 * @param {number} i                the mistake's ply
 * @param {number} [want]           stop once the line is this long
 * @returns {string[]}
 */
export function lineAfter(pvs, sans, i, want = LOSS_PLIES) {
  let line = sansOf(pvs && pvs[i + 1]);
  for (let k = 0; line.length < want && k < line.length; k++) {
    const j = i + 1 + k;              // the game's ply this move of the line is
    if (sans[j] !== line[k]) break;   // the game left the line: stop here
    const next = sansOf(pvs[j + 1]);
    if (next.length > line.length - k - 1) line = sans.slice(i + 1, j + 1).concat(next);
  }
  return line;
}

/**
 * 再试一次, the part that needs no engine: the mistake again is wrong, the
 * engine's own choice is right, anything else is "ask the engine" (null) —
 * and the engine's answer is judged by Mistakes.judgeAlt, the rule the
 * personal drills already use.
 *
 * @param {string} san      the move tried (SAN)
 * @param {{played: string, better: ?{san: string}}} ex
 * @returns {"right"|"wrong"|null}
 */
export function retryQuick(san, ex) {
  if (!ex || !san) return null;
  if (san === ex.played) return "wrong";
  if (ex.better && san === ex.better.san) return "right";
  return null;
}

/**
 * 40.0: the classes a mistake falls in when no tactic is proved by name — a
 * man lost a few moves on, a man that could have been won, a mate missed, a move
 * given away by a man chased (docs/v40-0-plan.md §3 has the shares).
 */
export const MISTAKE_KINDS = ["drop", "win", "missMate", "tempo"];
function kindOfKey(key) {
  if (/^ex\.(l|laterL)oss$/.test(key || "")) return "drop"; // later: said only where two looks agree (show-line.js)
  if (/^ex\.(betterWins|laterWin)$/.test(key || "")) return "win";
  if (/^ex\.(mate|laterMate$)/.test(key || "")) return "missMate";
  if (/^ex\.smallChase/.test(key || "")) return "tempo";
  return /^ex\.(allowsMate|laterMated$)/.test(key || "") ? "mateThreat" : null;
}

/** A mistake's class from its worked-out facts: the pattern it names, else what happened. */
export const mistakeClassOf = (ex) => explainMotif(ex) || kindOfKey(explainKey(ex));

/**
 * 28.0 M0: the single motif rule for every mistake — review, 本机 `mx`,
 * library diagnosis, learner model and weekly focus. Reads the same verified
 * `explainMistake` + `explainMotif` (opponent refutation first: hanging,
 * backRank, mateThreat, fork, pin, trapped, …; then missed tactic on bestLine)
 * instead of 1-ply offensive `motifOf(fen, best)`. Falls back to 1-ply
 * `motifOf` only when no refutation line was available (legacy callers).
 */
export function mistakeMotifOf(x, Chess) {
  if (!x || !x.fen || !x.played) return null;
  let m = null;
  try { m = mistakeClassOf(explainMistake(x, Chess)); } catch (_) { m = null; } // 40.0: no pattern proved, but what happened is a class too
  if (m) return m;
  const hasLine = Array.isArray(x.line) ? x.line.length > 0 : typeof x.line === "string" && !!x.line.trim();
  if (!hasLine && x.best) {
    try {
      const b = play(new Chess(x.fen), x.best);
      if (b) return motifOf(x.fen, b.san, Chess);
    } catch (_) { /* ignore */ }
  }
  return null;
}

/** Squares attacked by the forking piece after `mv` (king + pieces worth >= 3). */
function forkSquares(Chess, fenBefore, mv) {
  const g = new Chess(fenBefore);
  if (!play(g, mv.san)) return [];
  const parts = g.fen().split(" ");
  parts[1] = mv.color;
  parts[3] = "-";
  let moves = [];
  try { moves = new Chess(parts.join(" ")).moves({ square: mv.to, verbose: true }) || []; } catch (_) { return []; }
  const out = [];
  if (g.in_check()) {
    const k = kingSquareOf(g, mv.color === "w" ? "b" : "w");
    if (k) out.push(k);
  }
  for (const m of moves) {
    const p = g.get(m.to);
    if (p && p.color !== mv.color && p.type !== "k" && VALUE[p.type] >= 3 && !out.includes(m.to)) out.push(m.to);
  }
  return out;
}
function kingSquareOf(g, color) {
  const b = g.board();
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c];
    if (p && p.type === "k" && p.color === color) return "abcdefgh"[c] + (8 - r);
  }
  return null;
}

/**
 * 28.0 M1/M2: visual cause shapes on the board AFTER `ex.played` — the
 * opponent's refutation arrow in red, plus red circles on the threatened
 * squares (hanging piece, forked targets, or king under mate threat). Never
 * reveals the player's own best move, so both the live blunder guard and the
 * review's 「为什么」 share one pure visual grammar.
 * @returns {{arrows: Array<{from:string,to:string,color:string}>, circles: Array<{sq:string,color:string}>}}
 */
export function causeShapes(ex, fenBefore, Chess) {
  const out = { arrows: [], circles: [] };
  if (!ex || !fenBefore || !ex.played || !ex.refute || !ex.refute.san) return out;
  let g;
  try { g = new Chess(fenBefore); } catch (_) { return out; }
  if (!play(g, ex.played)) return out;
  const afterPlayed = g.fen();
  const rm = play(g, ex.refute.san);
  if (!rm) return out;
  out.arrows.push({ from: rm.from, to: rm.to, color: "R" });
  const addC = (sq) => { if (sq && !out.circles.some((c) => c.sq === sq)) out.circles.push({ sq, color: "R" }); };
  const r = ex.refute, th = ex.threat;
  if (r.mate != null || (th && th.motif === "mateThreat")) {
    addC(kingSquareOf(g, ex.side));
  } else if (r.motif === "fork") {
    for (const sq of forkSquares(Chess, afterPlayed, rm)) addC(sq);
  } else if (r.motif === "hanging" || (th && th.motif === "hanging") || rm.captured) {
    addC(rm.to);
  }
  return out;
}

/** 35.0: is there a reason for the mistake at ply `i` of a pass — more than 「更好的是 X」? */
function hasReason(p, i, Chess) {
  const key = explainKey(explainMistake({ far: p.far && p.far[i], fen: p.fens[i], played: p.sans[i], best: p.bests[i], bestLine: p.pvs[i],
    line: lineAfter(p.pvs, p.sans, i), evalBefore: p.scalars[i], evalAfter: p.scalars[i + 1] }, Chess));
  return !!key && !/^ex\.(better$|pos)/.test(key);
}

export const ChessExplain = {
  facts,
  MATERIAL_ONLY, explainMistake, explainParts, explainText, explainKey, hasReason, explainMotif,
  mistakeMotifOf, mistakeClassOf, causeShapes, figurine, retryQuick, lineAfter, LOSS_PLIES,
};
