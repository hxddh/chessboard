/**
 * The opponents (v8-0-plan B4): the ladder's ratings, the named personas that
 * package a rung with a style, the engine's clock plan, when it resigns and
 * when it offers a draw, and the player's own rating against all of that.
 *
 * Pure — numbers and ids in, numbers and ids out. The app (app.js,
 * opponents-ui.js) and the calibration harness (scripts/test-ladder.mjs) both
 * read the rules from here, so a calibration game ends the way an app game
 * ends and the ratings the dialog shows are the ones the harness measured.
 * @module opponents
 */
import { shown } from "./scale.js";
import { ChessRating } from "./rating.js";

/** The rungs, weakest first. Every id has a row in engine.js TIERS. */
const LEVELS = ["beginner", "casual", "learner", "improver", "steady", "solid", "easy", "easyplus", "normalminus", "normal", "normalplus", "hardminus", "hard", "hardplus", "expert", "expertplus", "master", "masterplus", "strong", "strongplus", "extreme"];

/**
 * Each rung's rating, and how sure the fit is about it (±, one standard
 * error). From a round-robin of all rungs against each other in node
 * Stockfish, fitted as Bradley–Terry by maximum likelihood and put on the
 * familiar scale — through 12.0 by two anchors, 初级 = 1320 and 中级 = 1700
 * (the two UCI_Elo numbers the app shipped with); since 13.0, when those two
 * became Maia rungs, by a least-squares line through every rung whose
 * settings did not change, at its rating on record. docs/measured.json
 * `ladder` has the games and the fit; scripts/test-chess.mjs fails if these
 * stop agreeing with it.
 */
const RATING = {
  beginner: 605, casual: 738, learner: 874, improver: 972, steady: 1078, solid: 1181, easy: 1285,
  easyplus: 1378, normalminus: 1467, normal: 1599, normalplus: 1714, hardminus: 1843, hard: 2014,
  hardplus: 2116, expert: 2231, expertplus: 2337, master: 2448, masterplus: 2601, strong: 2773,
  strongplus: 2892, extreme: 3231,
};
const RATING_SE = {
  beginner: 0, casual: 29, learner: 39, improver: 46, steady: 52, solid: 63, easy: 73,
  easyplus: 81, normalminus: 88, normal: 95, normalplus: 102, hardminus: 109, hard: 116,
  hardplus: 121, expert: 126, expertplus: 131, master: 136, masterplus: 142, strong: 147,
  strongplus: 152, extreme: 174,
};

/**
 * v8-1-plan T1: which ladder a game was rated against. 8.1 re-stepped the
 * ladder and fitted every rung again, so the same id can stand for another
 * number now. A game is scored against the ratings of the ladder it was
 * played on: a record filed from 8.1 on carries `lad`, and one without it
 * is 8.0's and keeps 8.0's numbers — a profile replayed from its games
 * (rateHistory) comes out exactly where it stood.
 *
 * 13.0 H made seven rungs Maia and fitted the ladder again: ladder 3. A game
 * filed with `lad: 2` (8.1 … 12.0) keeps that ladder's numbers.
 *
 * 19.0 T5 made the five rungs below 1100 Maia too: ladder 4. A game filed
 * with `lad: 3` (13.0 … 18.0) keeps that ladder's numbers.
 *
 * 28.0 M3 gave `normal` (`sol`) the new `solid` style and fitted the ladder
 * again: ladder 5. A game filed with `lad: 4` (19.0 … 27.0) keeps ladder 4's.
 *
 * 31.0 §5.2 made `hard` and `hardplus` Maia-1900 rungs behind a MultiPV guard
 * and fitted the ladder again: ladder 6. A game filed with `lad: 5`
 * (28.0 … 30.0) keeps ladder 5's.
 *
 * 32.0 §5 gave the four rungs under `steady` another way of being weak (`slip`)
 * and fitted the ladder again: ladder 7. A game filed with `lad: 6` (31.0)
 * keeps ladder 6's.
 *
 * 37.0 gave every rung but the top one to Maia-3, set to stand where the rung
 * stood, and fitted the ladder again: ladder 8. A game filed with `lad: 7`
 * (32.0 … 36.0) keeps ladder 7's.
 */
const LADDER = 8;
// (8.0's twelve rungs as a string: a literal naming some of today's rungs
// would read as a partial copy of the ladder — test-chess holds every such
// literal to naming all of them)
const LEVELS_80 = "beginner casual learner improver steady solid easy easyplus normalminus normal hard extreme".split(" ");
const of80 = (xs) => Object.fromEntries(LEVELS_80.map((id, i) => [id, xs[i]]));
const RATING_80 = of80([70, 266, 409, 608, 752, 941, 1320, 1418, 1662, 1700, 1994, 2633]);
const RATING_SE_80 = of80([0, 23, 24, 26, 28, 31, 95, 106, 119, 126, 144, 238]);
// ladder 2 (8.1 … 12.0), every rung in LEVELS order
const ofLevels = (xs) => Object.fromEntries(LEVELS.map((id, i) => [id, xs[i]]));
const RATING_2 = ofLevels([514, 670, 785, 944, 1059, 1208, 1320, 1420, 1542, 1700, 1797, 1876, 1982, 2104, 2239, 2339, 2460, 2574, 2683, 2807, 2877]);
const RATING_SE_2 = ofLevels([0, 18, 19, 21, 22, 25, 38, 43, 47, 53, 57, 60, 63, 66, 70, 72, 75, 79, 82, 85, 91]);
const RATING_3 = ofLevels([517, 671, 781, 937, 1063, 1191, 1268, 1397, 1509, 1606, 1747, 1908, 1990, 2102, 2240, 2339, 2460, 2573, 2682, 2806, 2875]);
const RATING_SE_3 = ofLevels([0, 18, 19, 20, 23, 46, 53, 64, 73, 81, 89, 95, 100, 102, 104, 106, 108, 111, 113, 115, 119]);
const RATING_4 = ofLevels([692, 776, 852, 943, 1032, 1179, 1264, 1376, 1480, 1570, 1757, 1884, 2044, 2131, 2236, 2356, 2440, 2558, 2669, 2814, 2888]);
const RATING_SE_4 = ofLevels([0, 23, 29, 36, 41, 48, 55, 60, 64, 69, 74, 78, 82, 86, 89, 92, 95, 98, 101, 104, 107]);
const RATING_5 = ofLevels([693, 777, 853, 944, 1033, 1180, 1265, 1374, 1479, 1630, 1755, 1879, 2041, 2128, 2236, 2358, 2441, 2559, 2671, 2815, 2889]);
const RATING_SE_5 = ofLevels([0, 23, 29, 36, 41, 49, 55, 60, 65, 78, 85, 87, 91, 94, 97, 100, 103, 105, 108, 111, 114]);
const RATING_6 = ofLevels([694, 777, 853, 945, 1033, 1179, 1264, 1373, 1477, 1626, 1742, 1895, 2062, 2147, 2243, 2359, 2441, 2559, 2669, 2813, 2887]);
const RATING_SE_6 = ofLevels([0, 23, 29, 36, 41, 48, 55, 60, 65, 78, 85, 88, 97, 101, 106, 110, 112, 115, 117, 120, 123]);
const RATING_7 = ofLevels([654, 743, 850, 922, 1029, 1181, 1264, 1374, 1478, 1627, 1742, 1896, 2062, 2147, 2243, 2359, 2441, 2559, 2669, 2813, 2886]);
const RATING_SE_7 = ofLevels([0, 32, 46, 56, 65, 72, 76, 80, 84, 94, 100, 103, 110, 114, 119, 122, 124, 126, 129, 131, 134]);
/** The ladders before this one, by a game's `lad`: [ratings, their errors]. */
const PAST = { 0: [RATING_80, RATING_SE_80], 2: [RATING_2, RATING_SE_2], 3: [RATING_3, RATING_SE_3], 4: [RATING_4, RATING_SE_4],
  5: [RATING_5, RATING_SE_5], 6: [RATING_6, RATING_SE_6], 7: [RATING_7, RATING_SE_7] };

/**
 * The personas: one per rung, each with a style from persona.js and an icon
 * from icons.js. The name and the opening line are opponents-lines.js's, the
 * end-of-game line end-lines.js's; 7.8's rule holds for all of them — they
 * state facts (the style, the last move), never a judgement of the player or
 * a feeling of the machine.
 *
 * Styles sit on the win-chance rungs only. There a style is a lean inside
 * the rung's own draw and the round-robin kept the rung's step; on a UCI_Elo
 * rung it has to overrule the engine's pick, and measured both ways it moved
 * the rung by hundreds of points (~+450 choosing near the best line, ~−500
 * held to moves no better than the engine's own). A persona's rating has to
 * be its rung's, so those personas play plain; every style is still one
 * 自定义 click away on any rung.
 */
const PERSONAS = [
  { id: "pip", level: "beginner", style: "off", icon: "puzzle" },
  { id: "tomo", level: "casual", style: "off", icon: "hourglass" },
  { id: "lina", level: "learner", style: "principled", icon: "book-open" },
  { id: "kai", level: "improver", style: "attacker", icon: "flame" },
  { id: "ada", level: "steady", style: "off", icon: "target" },
  { id: "remy", level: "solid", style: "principled", icon: "scale" },
  { id: "ben", level: "easy", style: "off", icon: "graduation-cap" },
  { id: "nico", level: "easyplus", style: "off", icon: "coins" },
  { id: "vera", level: "normalminus", style: "off", icon: "swords" },
  { id: "sol", level: "normal", style: "solid", icon: "star" },
  { id: "leo", level: "normalplus", style: "off", icon: "zap" },
  { id: "ivy", level: "hardminus", style: "off", icon: "user" },
  { id: "max", level: "hard", style: "principled", icon: "crown" },
  { id: "iris", level: "hardplus", style: "solid", icon: "eye" },
  { id: "otto", level: "expert", style: "off", icon: "medal" },
  { id: "hugo", level: "expertplus", style: "off", icon: "award" },
  { id: "zoe", level: "master", style: "off", icon: "trophy" },
  { id: "lars", level: "masterplus", style: "off", icon: "flag" },
  { id: "nora", level: "strong", style: "off", icon: "handshake" },
  { id: "kit", level: "strongplus", style: "off", icon: "chart-line" },
  { id: "fish", level: "extreme", style: "off", icon: "bot" },
];


/**
 * Names for the PGN tag, one per rung. This was a hand-written object that
 * predated the 1.19 "casual" rung and never grew one, so a casual game
 * exported as "Stockfish 19 (casual)" — the raw id leaking into a file other
 * programs read. The self-check requires an entry here for every rung.
 */
const EN_NAME = {
  beginner: "Beginner", casual: "Casual", learner: "Practice", improver: "Improving", steady: "Steady",
  solid: "Solid", easy: "Easy", easyplus: "Easy+", normalminus: "Normal-", normal: "Normal", normalplus: "Normal+",
  hardminus: "Hard-", hard: "Hard", hardplus: "Hard+", expert: "Expert", expertplus: "Expert+", master: "Master", masterplus: "Master+",
  strong: "Strong", strongplus: "Strong+", extreme: "Max",
};

function personaById(id) { return PERSONAS.find((p) => p.id === id) || null; }
/** The persona a (rung, style) pair is, or null for a combination of one's own. */
function personaFor(level, style) {
  return PERSONAS.find((p) => p.level === level && p.style === (style || "off")) || null;
}
function ratingOf(level) { return Number.isFinite(RATING[level]) ? RATING[level] : null; }
/** 38.0: …and as the page says it, on Lichess's scale (scale.js). */
function shownOf(level) { const r = ratingOf(level); return r == null ? null : Math.round(shown(r)); }

// --- the clock -----------------------------------------------------------

/** engine.js NODES_PER_MS (test-chess holds the two equal): node counts as time. */
const NODES_PER_MS = 450;
/** Share of the remaining clock one move may use, plus most of the increment. */
const MOVES_TO_GO = 40;
/**
 * The longest a reply may take by the wall clock in a timed game. A rung is
 * calibrated at its own movetime, so the search never runs past that (it
 * would be a stronger opponent than the rating says — the drift the plan
 * warns about); what grows with a long control is the pace, up to this.
 */
const PACE_CAP_MS = 3000;

/**
 * How long the engine searches and how long its reply takes, on a clock.
 *
 * Through 7.9 the budget was `clock / 30` and it only ever shortened a search,
 * so the engine answered a 10-minute game as fast as a 3-minute one and
 * spent almost none of its clock. Now the allocation is the remaining time
 * over 40 plus three quarters of the increment; the search takes the
 * allocation up to the rung's calibrated movetime, and the reply is paced to
 * the allocation up to PACE_CAP_MS — so a long control is played at a human
 * tempo by an opponent exactly as strong as its rating.
 *
 * @param {object} tier   engine.js TIERS row
 * @param {number} clockMs the engine's remaining time
 * @param {number} incMs   increment per move
 * @returns {{search: number, pace: number, ceil: number, most: number}} milliseconds
 */
function thinkPlan(tier, clockMs, incMs) {
  const alloc = Math.max(0, clockMs) / MOVES_TO_GO + 0.75 * Math.max(0, incMs || 0);
  // (v8-1-plan T1: a node rung's calibrated search is its count, in engine.js's ms)
  const cap = tier && tier.movetime ? tier.movetime : tier && tier.nodes ? Math.round(tier.nodes / NODES_PER_MS) : 0;
  const search = cap ? Math.max(120, Math.min(cap, alloc)) : 0;
  // never pace a reply past what the clock can afford: under ten seconds the
  // allocation is already small, and a flag lost to a pause would be absurd
  const pace = Math.round(Math.max(tier && tier.depth ? 120 : 0, Math.min(PACE_CAP_MS, alloc / 2)));
  // M3 评审: a depth rung's search is not a movetime, but on a nearly flagged
  // clock even depth 10 (大师, ~100 ms in a middlegame here, more on a slow
  // machine) must not outlast what the clock allots it — `ceil` bounds it
  const ceil = tier && tier.depth ? Math.max(20, Math.round(alloc)) : 0;
  // 25.4: the longest the reply may be held — the cap, a 20th of the clock,
  // and on a depth rung its ceiling. Under 4.8 s of a game without increment
  // the depth rung's 120 ms floor used to sit above that ceiling. engine.js
  // lets the hold breathe with the position (think-time.js) around `pace`,
  // never past `most`.
  const most = Math.round(Math.min(PACE_CAP_MS, Math.max(0, clockMs / 20), ceil || Infinity));
  return { search: Math.round(search), pace: Math.min(pace, most), ceil, most };
}

// --- resigning and offering a draw ---------------------------------------

/** A position the engine's own search calls this lost, three moves running. */
const RESIGN_CP = 1000;
const RESIGN_RUN = 3;
/** A mate against it, found twice running. */
const MATED = 100000 - 200;
/** Not before this many of its own moves: an early swing is not a verdict. */
const RESIGN_AFTER = 10;

/**
 * Should the engine resign? `scores` are its own evaluations after its last
 * moves (engine.js bestMove `.score`, side-to-move = the engine), oldest
 * first. Sustained, not momentary: a shallow rung sees a phantom −1000 in a
 * tactic it half-reads and then finds the way out.
 */
function shouldResign(scores) {
  const s = (scores || []).filter((x) => Number.isFinite(x));
  if (s.length < RESIGN_AFTER) return false;
  const last = (n) => s.slice(-n);
  if (last(2).length === 2 && last(2).every((x) => x <= -MATED)) return true;
  return last(RESIGN_RUN).every((x) => x <= -RESIGN_CP);
}

/** Dead level: the engine's eval within this, this many moves running… */
const DRAW_CP = 20;
const DRAW_RUN = 8;
/** …late enough that it is an ending, not a quiet opening… */
const DRAW_AFTER_PLY = 60;
/** …and nothing has changed on the board for this many plies. */
const DRAW_QUIET_PLIES = 10;
/** After an offer is declined, not again for this many plies. */
const DRAW_AGAIN_PLIES = 20;

/**
 * Should the engine offer a draw? Only in a dead-level position: its own
 * eval flat at 0 for eight moves, past move 30, and no capture or pawn move
 * for five moves (the halfmove clock) — shuffling, not playing.
 *
 * @param {number[]} scores its own evaluations, oldest first
 * @param {number} ply plies played
 * @param {number} halfmove the FEN's halfmove clock
 * @param {number|null} lastOfferPly when it last offered, or null
 */
function shouldOfferDraw(scores, ply, halfmove, lastOfferPly) {
  const s = (scores || []).filter((x) => Number.isFinite(x));
  if (ply < DRAW_AFTER_PLY || s.length < DRAW_RUN) return false;
  if (!(halfmove >= DRAW_QUIET_PLIES)) return false;
  if (lastOfferPly != null && ply - lastOfferPly < DRAW_AGAIN_PLIES) return false;
  return s.slice(-DRAW_RUN).every((x) => Math.abs(x) <= DRAW_CP);
}

/** The engine takes a draw the player offers unless it is ahead by this. */
const ACCEPT_CP = 60;
function acceptsDraw(engineCp) { return engineCp == null || engineCp < ACCEPT_CP; }

// --- your rating -----------------------------------------------------------

/**
 * The rung's rating as an opponent in Glicko-2: its point estimate, and a
 * deviation no smaller than 30 — the fit's own error, floored so one game is
 * never scored against an opponent the maths treats as exactly known.
 */
function opponentOf(level, lad) {
  // a game keeps the numbers of the ladder it was played on: 8.0's carries no
  // `lad`; 2 is 8.1 … 12.0, 3 to 18.0, 4 to 27.0, 5 to 30.0, 6 is 31.0
  const was = PAST[lad == null ? 0 : lad], past = was && Number.isFinite(was[0][level]) ? was : null;
  const r = past ? past[0][level] : ratingOf(level);
  if (r == null) return null;
  return { r, rd: Math.max(30, (past ? past[1] : RATING_SE)[level] || 0) };
}

const SCORE = { win: 1, draw: 0.5, loss: 0 };

/**
 * The player's engine-game rating after one more game. A separate rating
 * from the puzzle one: solving and playing are different skills, and a
 * number that mixed them would be neither. Idle time widens the deviation
 * the same way it does for puzzles (rating.js decayIdle).
 *
 * @param {{r,rd,vol,at?}|null} rating stored rating, or null for a newcomer
 * @param {string} level the rung played
 * @param {"win"|"draw"|"loss"} result
 * @param {number} now ms
 * @param {number} [lad] the record's ladder (none: 8.0's)
 * @returns {{r,rd,vol,at,n}|null} null when the game does not count
 */
function rateGame(rating, level, result, now, lad) {
  const opp = opponentOf(level, lad);
  if (!opp || !(result in SCORE)) return null;
  let cur = rating && Number.isFinite(rating.r) ? rating : ChessRating.newRating();
  const days = rating && rating.at ? (now - rating.at) / 86400000 : 0;
  if (days > 0) cur = ChessRating.decayIdle(cur, days);
  const next = ChessRating.update(cur, [{ r: opp.r, rd: opp.rd, score: SCORE[result] }]);
  return { r: next.r, rd: next.rd, vol: next.vol, at: now, n: ((rating && rating.n) || 0) + 1 };
}

/**
 * Performance rating over some games: the rating at which the expected
 * score against these opponents equals the score made (the FIDE definition,
 * solved rather than read off the table). Clamped 400 above the strongest
 * and below the weakest opponent, so 5/5 is a number and not infinity.
 *
 * @param {Array<{level: string, result: string, lad?: number}>} games
 * @returns {number|null}
 */
function performance(games) {
  const g = (games || []).filter((x) => opponentOf(x.level, x.lad) && x.result in SCORE);
  if (!g.length) return null;
  const opp = g.map((x) => opponentOf(x.level, x.lad).r);
  const score = g.reduce((a, x) => a + SCORE[x.result], 0);
  const lo = Math.min(...opp) - 400, hi = Math.max(...opp) + 400;
  const expected = (r) => opp.reduce((a, o) => a + 1 / (1 + Math.pow(10, (o - r) / 400)), 0);
  if (score <= expected(lo)) return Math.round(lo);
  if (score >= expected(hi)) return Math.round(hi);
  let a = lo, b = hi;
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    if (expected(m) < score) a = m; else b = m;
  }
  return Math.round((a + b) / 2);
}

/** How many recent games against a rung the move-up advice looks at. */
const ADVICE_GAMES = 5;
/**
 * Move up, move down, or stay: a rung the player scores 70%+ against over
 * the last five games is too easy, 25% or less too hard. The rating agrees
 * or the advice is not given — a lucky streak against a rung the rating
 * says is well above the player is a streak, not a level.
 *
 * @param {Array<{level: string, result: string}>} recent games, oldest first
 * @param {string} level the current rung
 * @param {{r:number, rd:number}|null} rating the player's rating
 * @returns {"up"|"down"|null}
 */
function advice(recent, level, rating) {
  const i = LEVELS.indexOf(level);
  if (i < 0) return null;
  const mine = (recent || []).filter((x) => x.level === level && x.result in SCORE).slice(-ADVICE_GAMES);
  if (mine.length < ADVICE_GAMES) return null;
  const pct = mine.reduce((a, x) => a + SCORE[x.result], 0) / mine.length;
  const r = ratingOf(level);
  const mineR = rating && Number.isFinite(rating.r) ? rating.r : null;
  if (pct >= 0.7 && i < LEVELS.length - 1 && (mineR == null || mineR >= r)) return "up";
  if (pct <= 0.25 && i > 0 && (mineR == null || mineR <= r)) return "down";
  return null;
}

/**
 * The rating a history of engine games adds up to, oldest first — how a
 * profile that played before v8-0-plan B4 gets its number: its own games, replayed.
 * A stored rating is not derived again; this runs only when there is none.
 *
 * @param {Array<{t:number, diff:string, result:string}>} games stats records
 * @returns {{r,rd,vol,at,n}|null} null when none of them counts
 */
function rateHistory(games) {
  let r = null;
  for (const g of (games || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0))) {
    if (g.unrated) continue; // recorded, not rated (#89 review: opponents-lazy.js opponent)
    const next = rateGame(r, g.diff, g.result, g.t || 0, g.lad);
    if (next) r = next;
  }
  return r;
}

/**
 * File one finished game into the stats record's rating (v8-0-plan B4):
 * the rating before and after, what the last ten games perform at, and the
 * move-up / move-down advice for the rung just played. `stats` is changed
 * in place — its `rating` — and the game record gains `rb` (before),
 * `ra` (after) and `perf` (the shape the progress page reads).
 *
 * @param {?object} [seed] the rating a first game starts from (24.0: the placement's), else 1500
 * @returns {{before: ?object, after: object, perf: ?number, advice: ?string}|null}
 */
function fileRating(stats, rec, now, seed) {
  if (!stats || !rec) return null;
  // only the games before this one: a game filed late (the chunk was still
  // loading) may already have later games after it in the list (Codex #89)
  if (rec.unrated) return null; // recorded, not rated (#89 review)
  const games = stats.games || [];
  const at = games.indexOf(rec);
  // …and the unrated ones before it are no part of its performance or advice
  const prior = (at >= 0 ? games.slice(0, at) : games).filter((g) => !g.unrated);
  // 24.0: `seed` (the placement's rating) is where a first game starts from
  const before = validRating(stats.rating) ? stats.rating : rateHistory(prior) || (validRating(seed) ? seed : null);
  // filed now: against today's ladder, and it says so for any later replay
  if (rec.lad == null) rec.lad = LADDER;
  const after = rateGame(before, rec.diff, rec.result, now, rec.lad);
  if (!after) return null;
  stats.rating = after;
  // the rating series 「我的」 draws: each engine game carries the rating it
  // left the player on and the performance of the ten games up to it
  const recent = prior.slice(-(PERF_GAMES - 1)).concat([rec])
    .map((g) => ({ level: g.diff, result: g.result, lad: g.lad }));
  const perf = performance(recent);
  rec.rb = before ? Math.round(before.r) : null;
  rec.ra = Math.round(after.r);
  rec.perf = perf;
  rec.sc = 1; // 38.0: filed since the page says ratings on Lichess's scale (me-page.js)
  // the advice reads this rung's own last games, however many others came between (Codex #89)
  const rung = prior.filter((g) => g.diff === rec.diff).slice(-(ADVICE_GAMES - 1)).concat([rec])
    .map((g) => ({ level: g.diff, result: g.result }));
  return { before, after, perf, advice: advice(rung, rec.diff, after) };
}
/** How many recent games the performance rating is taken over. */
const PERF_GAMES = 10;

/** A stored rating that can be used as one (persist.js vets the same shape). */
function validRating(r) {
  return !!r && typeof r === "object" && [r.r, r.rd, r.vol].every((x) => Number.isFinite(x)) &&
    r.rd > 0 && r.vol > 0;
}

/**
 * The player's engine-game rating from a stats record: the stored one, or —
 * for a profile from before v8-0-plan B4 that has games and no rating yet — its games
 * replayed (remembered, so a repaint does not replay 500 games).
 */
let memo = { games: null, n: -1, r: null };
function ratingOfStats(stats) {
  if (!stats) return null;
  if (validRating(stats.rating)) return stats.rating;
  const g = Array.isArray(stats.games) ? stats.games : [];
  if (memo.games !== g || memo.n !== g.length) memo = { games: g, n: g.length, r: rateHistory(g) };
  return memo.r;
}

// --- 27.0 (review-26.0 §5.4): the opponent follows your level ---------------

/**
 * The score the matched rung leaves you expected to make: a little over
 * half — a game you can win, against an opponent who can still beat you.
 */
const AUTO_EXPECT = 0.55;
/**
 * The rung 「跟着我的水平」 matches a rating to: the one against which the
 * rating's expected score (the Elo curve) is nearest AUTO_EXPECT — about 35
 * below the rating. With the steps 60–75% apart that is one rung, never a
 * choice between two far ones.
 * @param {number} r the player's rating
 * @returns {string|null}
 */
function autoLevel(r) {
  if (!Number.isFinite(r)) return null;
  const off = (id) => Math.abs(1 / (1 + Math.pow(10, (RATING[id] - r) / 400)) - AUTO_EXPECT);
  return LEVELS.reduce((a, b) => (off(b) < off(a) ? b : a));
}

/**
 * After a rated game in 「跟着我的水平」: one rung up, one down, or stay — by
 * app.js recommendation()'s thresholds (three to six recent games at the
 * rung: all but one won → up, all lost → down), over the games played at
 * that rung since it was last changed to (the run at the end of the list), so
 * a rung reached a minute ago is not judged on games from a month back, and
 * it moves at most one rung per game.
 * @param {Array<{diff: string, result: string, unrated?: string}>} games oldest first, the game just played last
 * @param {string} level the rung it was played at
 * @returns {"up"|"down"|null}
 */
function autoStep(games, level) {
  const run = [];
  for (let i = (games || []).length - 1; i >= 0 && run.length < 6; i--) {
    const g = games[i];
    if (g.unrated) continue;
    if (g.diff !== level) break;
    run.push(g);
  }
  if (run.length < 3) return null;
  const wins = run.filter((g) => g.result === "win").length;
  const at = LEVELS.indexOf(level);
  if (wins >= run.length - 1 && at >= 0 && at < LEVELS.length - 1) return "up";
  if (run.every((g) => g.result === "loss") && at > 0) return "down";
  return null;
}

/** The persona one rung up or down from `level`. */
function neighbour(level, dir) {
  const i = LEVELS.indexOf(level) + (dir === "up" ? 1 : -1);
  if (i < 0 || i >= LEVELS.length) return null;
  return PERSONAS.find((p) => p.level === LEVELS[i]) || null;
}

export const Opponents = {
  LEVELS, RATING, RATING_SE, LADDER, RATING_80, PERSONAS, EN_NAME, PACE_CAP_MS, NODES_PER_MS,
  personaById, personaFor, ratingOf, thinkPlan, shouldResign, shouldOfferDraw, acceptsDraw,
  shownOf, opponentOf, rateGame, rateHistory, fileRating, validRating, ratingOfStats, performance, advice, neighbour,
  AUTO_EXPECT, autoLevel, autoStep,
};
