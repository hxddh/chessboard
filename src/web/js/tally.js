/**
 * 一本账 — every count a screen shows about the player's work, from one place.
 *
 * 26.0 F (review-24.0 L1). Through 25.4 the same save was counted six ways:
 * the puzzle panel, its 这一类 card, 今天's rings and plan, 我的 and the
 * badges each filtered `solved`, summed `tally` or walked `rhist` on their
 * own — and a placement solved from the Lichess bank was 已解 on one screen
 * and nothing on the next (review-24.0 N7). Now each count has one
 * definition here, and the screens only read it:
 *
 *   已解      solvedIn(st, list): the puzzles of `list` with `st.solved[id]`.
 *             solvedTotal(st, book): the built-in book's and the bank's
 *             (`lc-`) — a placement answered right counts; a mined drill
 *             is its own shelf (it retires, the badge's count must not).
 *   首答      first(st, cat): `st.tally`, written once per puzzle — a clean
 *             solve or its first miss (puzzle-rating.js markMissed's guard),
 *             so a miss and then the answer shown is 错 1, not 错 2.
 *   今天      today(...): lessons and endgames finished today, first answers
 *             today (the rating history's stamps; a placement's entry counts
 *             the answers it took), games filed today — against TODAY_GOALS.
 *   定级      placement(st): the rating the placement set, while it is the
 *             only thing the puzzle rating stands on.
 *   成就      achSummary(...): the badges' counters, from the counts above.
 *
 * Pure: the save's pieces in, numbers out. No store, no DOM, no i18n.
 * scripts/test/trainer.mjs feeds one save through every reader and wants
 * the same numbers back.
 * @module tally
 */

/** Today's goals: one lesson, five puzzles, one game — a sitting, not a quota. */
export const TODAY_GOALS = { lesson: 1, puzzle: 5, game: 1 };

const solvedOf = (st) => (st && st.solved) || {};

/** How many puzzles of `list` are solved. */
function solvedIn(st, list) {
  const s = solvedOf(st);
  let n = 0;
  for (const p of list || []) if (p && s[p.id]) n++;
  return n;
}
/**
 * 27.0 (R3): solved opening lines — of one ECO family ("B2"), or all — read
 * off the ids (drills.js drillId: "op-B20-…", the second chair ":b"), so the
 * count is right before chunk-mined.js has brought the lines themselves.
 */
function opSolved(st, family) {
  const s = solvedOf(st);
  let n = 0;
  for (const id in s) if (s[id] && /^op-[A-E]\d\d-/.test(id) && (!family || id.slice(3, 5) === family)) n++;
  return n;
}
/** [solved, all] for a shelf — 这一类已解 N/M. */
const progressIn = (st, list) => [solvedIn(st, list), (list || []).length];

/** 已解 in all: the book's (`book` — the built-in puzzles and drills) and the bank's. */
function solvedTotal(st, book) {
  const s = solvedOf(st);
  let lc = 0;
  for (const id in s) if (s[id] && id.startsWith("lc-")) lc++;
  return solvedIn(st, book) + lc;
}

/** 首答 of one category, or of all of them: {solve, miss}. */
function first(st, cat) {
  const tl = (st && st.tally) || {};
  const one = (r) => ({ solve: (r && Number(r.solve)) || 0, miss: (r && Number(r.miss)) || 0 });
  if (cat) return one(tl[cat]);
  const out = { solve: 0, miss: 0 };
  for (const k in tl) { const o = one(tl[k]); out.solve += o.solve; out.miss += o.miss; }
  return out;
}
/** First answers per key of a tally table (`st.tally` or `st.mtally`): {key: n}. */
function attempts(table) {
  const out = {};
  for (const [k, r] of Object.entries(table || {})) out[k] = ((r && r.miss) || 0) + ((r && r.solve) || 0);
  return out;
}

/**
 * …per motif, the theme sets included: the motifs no banked puzzle carries
 * are drilled there. 34.0: one count for this week's focus (coach.js) and
 * today's step — counted off `mtally` alone, a 「悬子」 step never ended.
 */
function motifAttempts(st) {
  const out = attempts((st && st.mtally) || {}), th = attempts((st && st.themes) || {});
  for (const [m, k] of [["hanging", "hanging"], ["backRank", "backRank"], ["discoveredAttack", "discoveredAttack"],
    ["promotion", "promotion"], ["mateThreat", "def"], ["drop", "fork"], ["win", "hanging"], ["missMate", "m2"]]) if (th[k]) out[m] = (out[m] || 0) + th[k];
  return out;
}

/** Midnight of `now`'s day, local time. */
function dayStart(now) {
  const x = new Date(now);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
}

/**
 * What was done today, and whether the day's goals are met.
 * @param {object} st puzzle state  @param {object} ls learn state
 * @param {Array<{t:number}>} games the filed games  @param {number} now
 */
function today(st, ls, games, now) {
  const from = dayStart(now);
  const at = (v) => typeof v === "number" && v >= from;
  ls = ls || {};
  const lesson = Object.values(ls.done || {}).filter(at).length + Object.values((ls.eg && ls.eg.done) || {}).filter(at).length;
  // 24.0 W6: the placement's answers count — its entry carries how many it took
  const puzzle = ((st && Array.isArray(st.rhist)) ? st.rhist : []).filter((h) => Number(h.t) >= from)
    .reduce((n, h) => n + (h.place ? Number(h.n) || 0 : 1), 0)
    // 34.0: and the reviews — three done from 「先清复习 3 题」 read 题 0/5
    + (st && st.rvd && Number(st.rvd.t) >= from ? Number(st.rvd.n) || 0 : 0);
  const game = (games || []).filter((g) => Number(g.t) >= from).length;
  const c = { lesson, puzzle, game };
  c.done = Object.keys(TODAY_GOALS).every((k) => c[k] >= TODAY_GOALS[k]);
  return c;
}

/**
 * The placement, if the player took one: {r, at}; `rated` once it has moved the puzzle rating's history.
 * 27.0: `soft` carried through — 会走子's 900 is a guess, not a placement, and readers must be able to tell
 */
function placement(st) {
  const p = st && st.placed;
  if (!p) return null;
  return { r: p.r, at: p.at, soft: !!p.soft, rated: Array.isArray(st.rhist) && st.rhist.length > 0 };
}

/**
 * The badges' counters (achievements.js reads these names). The per-kind
 * totals keep reading the built-in book: a badge's total must not drift
 * with a set that grows (the mined drills, a repertoire).
 */
export function achSummary(st, ls, games, book, lessons) {
  let wins = 0, losses = 0, draws = 0, extremeWins = 0;
  for (const g of games || []) {
    if (g.result === "win") { wins++; if (g.diff === "extreme") extremeWins++; }
    else if (g.result === "loss") losses++;
    else draws++;
  }
  const of = (f) => (book || []).filter(f);
  const kind = (cats) => of((p) => cats.includes(p.cat));
  // White-side only, on purpose: the badge predates the Black-side drills
  // and its meaning must not silently double for everyone who earned it
  const ops = of((p) => p.cat === "op" && p.side !== "b");
  const done = (ls && ls.done) || {};
  return {
    lessonsDone: (lessons || []).filter((l) => done[l.id]).length, lessonsTotal: (lessons || []).length,
    puzzleSolvedCount: solvedTotal(st, book),
    matesSolved: solvedIn(st, kind(["m1", "m2", "m3"])), matesTotal: kind(["m1", "m2", "m3"]).length,
    tacSolved: solvedIn(st, kind(["tac"])), tacTotal: kind(["tac"]).length,
    realSolved: solvedIn(st, kind(["real"])), realTotal: kind(["real"]).length,
    opSolved: solvedIn(st, ops), opTotal: ops.length,
    wins, losses, draws, games: (games || []).length, extremeWins,
  };
}

/**
 * [{ach, unlocked}] with the meta "completionist" resolved in a 2nd pass.
 * Once earned, a badge stays earned (`seen`): otherwise adding lessons or
 * puzzles in an update would silently revoke a veteran's 全部完成 badges.
 */
export function badges(list, s, seen) {
  const base = list.filter((a) => a.id !== "completionist");
  const baseRes = base.map((a) => ({ ach: a, unlocked: !!a.test(s) || seen.has(a.id) }));
  s.otherUnlocked = baseRes.filter((r) => r.unlocked).length;
  s.otherTotal = base.length;
  const out = list.map((a) => a.id === "completionist" ? { ach: a, unlocked: !!a.test(s) || seen.has(a.id) }
    : baseRes.find((r) => r.ach.id === a.id));
  // the badges' progress() reads the same summary the tests ran against
  out.summary = s;
  return out;
}

export const ChessTally = { TODAY_GOALS, solvedIn, opSolved, progressIn, solvedTotal, first, attempts, motifAttempts, dayStart, today, placement };
