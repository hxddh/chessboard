/**
 * 学习者模型 — what the player's own games say they still miss, and whether
 * that is changing (27.0 §5.3).
 *
 * The diagnosis (library.js diagnose) adds every analysed game into one
 * total: a fork missed three months ago weighs what yesterday's does, so it
 * can say what catches the player, never whether it still does. This puts
 * the same games side by side in time — the most recent `HALF` analysed
 * games against the `HALF` before them — per motif and per phase, as
 * mistakes per 100 of the player's moves. Three readers:
 *
 *   今天的计划  the weakness step: a motif still missed lately and not getting
 *               better (weakest), ahead of the puzzle record;
 *   本周重点    the outcome: the focus motif missed at half the rate or less
 *               in the recent games (better), said in one sentence;
 *   复盘        a key moment of the focus motif: how often in the recent games.
 *
 * One source, the diagnosis's own: the player's analysed games, imported and
 * 本机 (25.4 一本账), each read through game-misses.js — so a motif counted
 * here is counted there, and 「诊断与今天同数」 holds by construction. A game
 * with no move-level evidence (a 本机 record from before 27.0 whose pass the
 * store no longer keeps) is left out, never read as a clean game.
 *
 * The sample rule is 25.4's: the diagnosis's twenty (library-ui.js
 * LIB_MIN_GAMES) are the floor for anything called a weakness, so the model
 * concludes nothing below `floor` games of evidence — two windows of ten — and
 * the callers say 样本尚少 or nothing at all.
 *
 * Pure: entries in, plain objects out. No store, no DOM, no clock, no i18n.
 * A chunk's (trainer/coach.js, me-page.js), not the first paint's.
 * @module learner
 */
import { missesOf, phaseOf, NEW_KINDS } from "./game-misses.js";

/**
 * When a game was played: its PGN `Date` (local noon — trainer/today.js
 * libPlayedAt's rule, a second copy so this module stays pure), else the
 * time it was filed. An imported archive is filed in one instant; its dates
 * are what put it in order.
 */
export function playedAt(g) {
  const m = /^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/.exec(String((g && g.date) || "").trim());
  if (m) {
    const ms = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return Number(g && g.t) || 0;
}

/**
 * The player's analysed games with move-level evidence, oldest first.
 * Within one day the filing time decides (a 本机 record's is its end), then
 * the order they came in.
 * @param {object[]} list the diagnosis's games (LibraryUI.diagAll / diagView)
 * @returns {Array<{t: number, moves: number, miss: object[]}>}
 */
export function series(list) {
  const out = [];
  (list || []).forEach((g, i) => {
    const r = g && g.an && g.side ? missesOf(g) : null;
    if (r) out.push({ t: playedAt(g), t2: Number(g.t) || 0, i, moves: r.moves, miss: r.miss, kinds: r.kinds });
  });
  return out.sort((a, b) => a.t - b.t || a.t2 - b.t2 || a.i - b.i);
}

/** One window's totals: games, the player's moves, mistakes by motif and by phase. */
function windowOf(games) {
  const w = { games: games.length, moves: 0, motif: {}, phase: { opening: 0, middle: 0, end: 0 } };
  w.kinds = games.every((g) => g.kinds);
  for (const g of games) {
    w.moves += g.moves;
    for (const m of g.miss) {
      w.phase[phaseOf(m.moveNo, m.ph)]++;
      if (m.motif) w.motif[m.motif] = (w.motif[m.motif] || 0) + 1;
    }
  }
  return w;
}

/** 40.0: may `motif` be counted over these windows — were all their games classed with it (game-misses.js MX_RULE)? */
const counts = (motif, ...ws) => !NEW_KINDS.includes(motif) || ws.every((w) => w && w.kinds);

/** Mistakes per 100 of the player's moves. */
const per100 = (n, moves) => (moves ? (n * 100) / moves : 0);

/**
 * Has `motif` gone down to half or less — per move and per game alike, so the
 * sentence's own numbers (盘里几次) never contradict the verdict — from a
 * prior window where it caught the player at least twice (25.4's 「同一母题
 * 至少两道」)?
 */
function wentDown(p, r, pn, rn) {
  if (pn < 2 || !p.games || !r.games) return false;
  return per100(rn, r.moves) * 2 <= per100(pn, p.moves) && (rn / r.games) * 2 <= pn / p.games;
}

/**
 * The model.
 * @param {object[]} list the diagnosis's games
 * @param {number} floor the diagnosis's floor (LIB_MIN_GAMES); the windows are half of it
 * @returns {{enough: boolean, have: number, need: number, half: number,
 *   recent: object, prior: object|null,
 *   motifs: Array<{motif: string, recent: number, prior: number, rate: number, better: boolean, still: boolean}>}}
 *   `recent` is the latest `half` games (or all, when fewer) even below the
 *   floor — the review's line reads it once there are `half` of them;
 *   `prior` and the verdicts exist only from the floor up.
 */
export function model(list, floor) {
  const all = series(list);
  const need = Number.isFinite(floor) && floor >= 2 ? Math.floor(floor) : 20;
  const half = Math.floor(need / 2);
  const recent = windowOf(all.slice(-half));
  const enough = all.length >= need;
  const out = { enough, have: all.length, need, half, recent, prior: null, motifs: [] };
  if (!enough) return out;
  const prior = windowOf(all.slice(-2 * half, -half));
  out.prior = prior;
  const keys = [...new Set(Object.keys(recent.motif).concat(Object.keys(prior.motif)))];
  out.motifs = keys.map((k) => {
    const rn = recent.motif[k] || 0, pn = prior.motif[k] || 0;
    const better = counts(k, prior, recent) && wentDown(prior, recent, pn, rn);
    return { motif: k, recent: rn, prior: pn, rate: per100(rn, recent.moves), better, still: rn >= 2 && !better };
  }).sort((a, b) => b.recent - a.recent || b.prior - a.prior || (a.motif < b.motif ? -1 : 1));
  return out;
}

/**
 * 今天的计划's weakness: the motif missed most in the recent games, at least
 * twice there, and not going down. Null below the floor, or when nothing
 * qualifies (everything that caught the player is getting better).
 * @returns {{motif: string, games: number, n: number}|null}
 */
export function weakest(m) {
  const top = m && m.enough ? m.motifs.find((x) => x.still) : null;
  return top ? { motif: top.motif, games: m.recent.games, n: top.recent } : null;
}

/**
 * 本周重点's outcome: the two windows for `motif` when it went down to half
 * or less, else null (below the floor, or not down).
 * @returns {{motif: string, before: [number, number], after: [number, number]}|null}
 *   `[games, mistakes]` each — 「10 盘里 6 次 → 10 盘里 1 次」
 */
export function better(m, motif) {
  const x = m && m.enough ? m.motifs.find((r) => r.motif === motif) : null;
  return x && x.better ? { motif, before: [m.prior.games, x.prior], after: [m.recent.games, x.recent] } : null;
}

/**
 * Both windows for `motif`, whatever the verdict — the diagnosis's line.
 * @returns {{before: [number, number], after: [number, number]}|null} null below the floor
 */
export function trend(m, motif) {
  if (!m || !m.enough || !counts(motif, m.prior, m.recent)) return null;
  return { before: [m.prior.games, m.prior.motif[motif] || 0], after: [m.recent.games, m.recent.motif[motif] || 0] };
}

/** 31.0 §3.2: how far a rate must move, both ways, before the trend says it moved */
export const TREND_SHIFT = 0.25;

/**
 * 31.0 §3.2: one trend, the two windows of `trend()` with a direction —
 * continuous where better() is a verdict: "down" when the recent rate (per
 * 100 of the player's moves) is at least TREND_SHIFT under the prior one
 * *and* there is at least one fewer, "up" the same the other way, else
 * "same". Counts this small move by chance; a direction is said only past
 * both bars, never from a single mistake's difference.
 * @param {[number, number, number]} before [games, mistakes, moves]
 * @param {[number, number, number]} after [games, mistakes, moves]
 */
export function direction(before, after) {
  const rb = per100(before[1], before[2]), ra = per100(after[1], after[2]);
  if (after[1] <= before[1] - 1 && ra <= rb * (1 - TREND_SHIFT)) return "down";
  if (after[1] >= before[1] + 1 && ra >= rb * (1 + TREND_SHIFT)) return "up";
  return "same";
}

/**
 * 31.0 §3.2: the trends 今天 shows under 本周重点 — each motif asked for,
 * then the opening and the endgame (the phases the diagnosis splits): the
 * prior ten games against the latest ten, whatever they say. Through 30.0
 * the card said one sentence when a motif had halved on both counts and
 * nothing otherwise — progress short of half, or a phase, was never told.
 * Empty below the floor; a row with no mistakes in either window is left out.
 * @param {object} m model()
 * @param {string[]} motifs the week's motifs
 * @returns {Array<{kind: "motif"|"phase", key: string, before: [number, number], after: [number, number], dir: string}>}
 */
export function trends(m, motifs) {
  if (!m || !m.enough) return [];
  const p = m.prior, r = m.recent, out = [];
  const add = (kind, key, pn, rn) => {
    if (!pn && !rn) return;
    out.push({ kind, key, before: [p.games, pn], after: [r.games, rn], dir: direction([p.games, pn, p.moves], [r.games, rn, r.moves]) });
  };
  for (const k of motifs || []) if (counts(k, p, r)) add("motif", k, p.motif[k] || 0, r.motif[k] || 0);
  for (const k of ["opening", "end"]) add("phase", k, p.phase[k], r.phase[k]);
  return out;
}

/**
 * The review's line: how often `motif` caught the player in the recent games
 * — only once there are `half` of them (a smaller window is not "最近 10 盘").
 * @returns {{games: number, n: number}|null}
 */
export function recentOf(m, motif) {
  if (!m || m.recent.games < m.half || !counts(motif, m.recent)) return null;
  return { games: m.recent.games, n: m.recent.motif[motif] || 0 };
}

/** 32.0: games a week needs before it is compared with the one before it */
export const WEEK_GAMES = 3;
/**
 * 32.0: this week against the last — the analysed games of the past seven
 * days and of the seven before them, and which way the marked moves a game went
 * — on the two averages the sentence prints, so it cannot contradict them:
 * past TREND_SHIFT, and by a whole mistake over the week's games. Null while
 * either week has fewer than WEEK_GAMES: two games say nothing about a week.
 * @param {object[]} list the diagnosis's games
 * @param {number} now ms
 * @returns {{games: number, per: number, was: number, dir: string}|null} `per`, `was`: ? and ?? a game
 */
export function weeks(list, now) {
  const at = [[0, 0], [0, 0]], DAY = 86400000;
  for (const g of series(list)) {
    // (a game dated today is at noon: in the morning, that is still to come)
    const w = at[Math.max(0, Math.floor((now - g.t) / (7 * DAY)))];
    if (w) { w[0]++; w[1] += g.miss.length; }
  }
  const [a, b] = at;
  if (a[0] < WEEK_GAMES || b[0] < WEEK_GAMES) return null;
  const per = a[1] / a[0], was = b[1] / b[0], moved = Math.abs(per - was) * a[0] >= 1;
  const dir = moved && per <= was * (1 - TREND_SHIFT) ? "down" : moved && per >= was * (1 + TREND_SHIFT) ? "up" : "same";
  return { games: a[0], per, was, dir };
}

export const ChessLearner = { weeks, playedAt, series, model, weakest, better, trend, recentOf, direction, trends, TREND_SHIFT };
