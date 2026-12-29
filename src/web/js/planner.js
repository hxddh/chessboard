/**
 * 今天的训练 — the coach's lesson plan for one sitting.
 *
 * Every signal this reads already existed: the review queue knows what is
 * owed, the personal book (mistakes.js) knows what was blundered, the tally
 * knows the weak category, the course knows the next lesson, the stats know
 * whether a game was played today. What did not exist was anyone reading
 * them *together*: each surface answered its own question and "what should
 * these fifteen minutes be" stayed the player's homework. This module is
 * that reading, in a fixed and explainable order:
 *
 *   1. review — debts first, always: most of what is due (reviewDose).
 *   2. one step forward: the next lesson (an opening line when the course is
 *      done), or the weakness — your own unsolved blunders, else this week's
 *      focus, else the motif the games or the puzzles still miss, else the
 *      weakest kind. They take turns by the day the last lesson was finished;
 *      over DEBT_HIGH it is the lesson. Every third day a repertoire with
 *      moves due comes first; the library's unread games come after both.
 *   3. game   — always the last of the three, if today has had none (35.0).
 *
 * v10-0-plan T5: the sitting is at most `MAX_STEPS` of these, and a
 * brand-new profile (`fresh`: nothing played, solved or learnt yet) is
 * given the first lesson alone, not a list of things it has no reason to
 * know about yet. 41.0: the sitting is the day's goal too (trainer/today.js
 * dayPlan) — one list, not a plan beside a different set of numbers.
 *
 * A step only exists when its source has something to serve (P3 in time:
 * an inapplicable step is not listed). The plan never grabs the wheel —
 * the caller renders it as an invitation, exactly like 为你出一题.
 *
 * Pure: signals in, steps out; completion is judged on before/after
 * snapshots the caller takes. No store, no DOM, no i18n, no clock.
 * @module planner
 */

/** How much of each thing one sitting asks for. */
const DOSE = { review: 3, mine: 2, weak: 2, rep: 5, focusOne: 1 };
/** 41.0: the most reviews one sitting asks for, and the debt over which nothing new is added to it. */
const REVIEW_MAX = 15, DEBT_HIGH = 8;
/**
 * 41.0: most of what is owed, within reason. It was three whatever the debt,
 * and three a day is less than a game and a few puzzles add: the debt only grew.
 */
const reviewDose = (owed) => Math.min(owed, Math.max(DOSE.review, Math.min(REVIEW_MAX, Math.ceil(owed * 0.8))));

/** v10-0-plan T5: a sitting is a short list — three things, each one line. */
const MAX_STEPS = 3;

/**
 * 32.0: the road to a first whole game — the board, the six pieces, check and
 * mate: the course's first part, eleven lessons. The course is right to go
 * deeper into each part, but a player who has never played was taught
 * interference and decoys (lessons 25 and 26) before check (27), and met
 * their first whole game at lesson 50. The rest of the course follows the game.
 * 38.0: a piece is moved in the first minute. The road was the board's
 * coordinates, sixteen men set up and three paragraphs on how to click before
 * anything moved (some 390 characters and eight squares to tap); now it is
 * the course's first part, in this order, and the names of the squares close it.
 */
const FIRST_WEEK = ["howtomove", "rook", "bishop", "queen", "king", "knight", "pawn", "check", "mate", "setup", "board"];
/** The next lesson on that road, or −1 when it is walked. */
function firstWeek(lessons, done) {
  return lessons.findIndex((L) => FIRST_WEEK.includes(L.id) && !(done || {})[L.id]);
}
/**
 * Nobody has said how well they play, and no game of theirs is here yet — nor
 * enough else to say they are past it: twenty puzzles solved, or three
 * lessons off the road. (Somebody who only ever solves puzzles kept the whole
 * page through 31.0, and keeps it.)
 */
function isFirst(puzzleState, games, library, done) {
  const st = puzzleState || {};
  return !st.placed && !(games || []).length && !(library || []).some((g) => g.side) &&
    Object.keys(st.solved || {}).length < 20 && Object.keys(done || {}).filter((id) => done[id] && !FIRST_WEEK.includes(id)).length < 3;
}

/**
 * Compose the sitting from the signals.
 *
 * @param {object} sig {
 *   owed: number,          // review queue length
 *   mineUnsolved: number,  // unsolved personal drills
 *   weakCat: string|null,  // Picker.weakest().cat, if any
 *   weakMotif: string|null,// Picker.weakestMotif().motif, if any (5.2)
 *   gameMotif: object|null,// {motif, games, n}: missed lately, not going down (27.0 §5.3, learner.js weakest)
 *   libMotif: string|null, // what the library diagnosis says catches you (7.1), while the model has too few games
 *   libQueued: number,     // imported games still waiting to be analysed (7.1)
 *   lessonNext: number,    // index of first unfinished lesson, or -1
 *   opUnsolved: boolean,   // any unsolved opening line (either chair)
 *   lessonDue: boolean,    // no lesson finished today or yesterday (41.0)
 *   repDay: boolean,       // the repertoire's day of three (41.0)
 *   playedToday: boolean,  // a game was played today, here or elsewhere
 *   repDue: number,        // repertoire moves due today (T5)
 *   fresh: boolean,        // nothing played, solved or learnt yet (T5)
 *   first: {i: number, left: number}|null, // no level, no game: the road to the first one (32.0, FIRST_WEEK)
 *   placed: boolean,       // placed on first run and no game played yet (T1)
 *   focus: object|null,    // this week's first unfinished focus item, with `at` (T3)
 * }
 * @returns {{steps: Array<{kind: string, cat?: string, n?: number, i?: number}>}}
 */
function plan(sig) {
  // v10-0-plan T1: someone the placement just matched with an opponent is
  // asked to play them first — what they said they came for
  if (sig.placed) return { steps: [{ kind: "game" }].concat(plan(Object.assign({}, sig, { placed: false, fresh: false, playedToday: true })).steps).slice(0, MAX_STEPS) };
  // 32.0: a first week is one road — its next lesson, and how many more to the
  // game it leads to (`toGame`); at its end the game itself. What is owed still comes first, here too,
  // and somebody with an opening book of their own is no beginner
  if (sig.first && !sig.repDue) {
    return { steps: (sig.owed > 0 ? [{ kind: "review", n: Math.min(sig.owed, DOSE.review) }] : [])
      .concat(sig.first.i >= 0 ? { kind: "lesson", i: sig.first.i, toGame: sig.first.left } : { kind: "game", first: true }) };
  }
  if (sig.fresh && sig.lessonNext >= 0) return { steps: [{ kind: "lesson", i: sig.lessonNext }] };
  const debt = sig.owed > 0 ? [{ kind: "review", n: reviewDose(sig.owed), of: sig.owed }] : [];
  // one thing about weakness, whichever says it best
  const weak = [];
  if (sig.mineUnsolved > 0) weak.push({ kind: "mine", n: Math.min(sig.mineUnsolved, DOSE.mine) });
  // v10-0-plan T3: this week's focus is the sharpest statement of all — what
  // the player's own games say, made into a week's work; a sitting does a dose
  // of it, not the whole week, and (41.0) says the dose
  else if (sig.focus) weak.push({ kind: "focus", item: sig.focus, n: Math.min(DOSE[sig.focus.kind === "motif" ? "weak" : "focusOne"], sig.focus.n - (sig.focus.at || 0)) });
  // 27.0 §5.3: first what the player's recent games still miss and are not
  // missing less (learner.js weakest) — a fork missed three months ago no
  // longer weighs what yesterday's does; the puzzle record and the all-time
  // diagnosis below speak only while the games are too few to say it
  else if (sig.gameMotif) weak.push({ kind: "motif", motif: sig.gameMotif.motif, n: DOSE.weak, from: "games", seen: [sig.gameMotif.games, sig.gameMotif.n] });
  // 5.2: a motif the player keeps missing is the sharper statement of the same weakness
  else if (sig.weakMotif) weak.push({ kind: "motif", motif: sig.weakMotif, n: DOSE.weak });
  // 7.1: failing that, what the player's OWN GAMES say catches them (the
  // library's diagnosis: somebody who imported an archive and has answered nothing yet)
  else if (sig.libMotif) weak.push({ kind: "motif", motif: sig.libMotif, n: DOSE.weak, from: "lib" });
  else if (sig.weakCat && sig.weakCat !== "mine") weak.push({ kind: "weak", cat: sig.weakCat, n: DOSE.weak });
  // the course, or the openings once it is done
  const course = sig.lessonNext >= 0 ? [{ kind: "lesson", i: sig.lessonNext }] : sig.opUnsolved ? [{ kind: "op" }] : [];
  // 41.0: the two take turns. In the order this list had until then (debt,
  // weakness, … the lesson last) somebody who did all three things every day
  // was given 4 lessons in 60 days, under a goal of one a day. And over
  // DEBT_HIGH the course goes first: a lesson adds nothing to what is owed
  const forward = sig.lessonDue || sig.owed > DEBT_HIGH ? course.concat(weak) : weak.concat(course);
  // one's own opening book: every third day it comes before both
  const book = sig.repDue > 0 ? [{ kind: "repdue", n: Math.min(sig.repDue, DOSE.rep) }] : [];
  const lib = sig.libQueued > 0 ? [{ kind: "lib", n: sig.libQueued }] : [];
  const steps = debt.concat(sig.repDay ? book.concat(forward) : forward.slice(0, 1).concat(book, forward.slice(1)), lib);
  // 35.0: a day without a game has one in it
  if (!sig.playedToday) return { steps: steps.slice(0, MAX_STEPS - 1).concat({ kind: "game" }) };
  return { steps: steps.slice(0, MAX_STEPS) };
}

/**
 * Snapshot the completion-relevant counters. The caller takes one of these
 * when a step starts and again when asked "is it done"; the judgement below
 * compares the two. Counters, not events — no wiring into every solve path.
 *
 * @param {object} src {
 *   owed: number,               // review queue length
 *   byCat: {cat: attempts},     // lifetime tally attempts per category
 *   byMotif: {motif: attempts}, // lifetime motif tally attempts (5.2)
 *   lessonsDone: number,
 *   opSolved: number,           // solved opening drills, both chairs
 *   games: number,              // games filed today
 * }
 */
function snap(src) {
  return {
    owed: src.owed, reviewed: src.reviewed || 0,
    byCat: Object.assign({}, src.byCat || {}),
    byMotif: Object.assign({}, src.byMotif || {}),
    lessonsDone: src.lessonsDone,
    opSolved: src.opSolved,
    repDue: src.repDue || 0,
    focus: Object.assign({}, src.focus || {}),
    games: src.games,
    libAnalysed: src.libAnalysed || 0,
  };
}

/**
 * How much of a step has been done since `before`, out of `step.n` (1 where a
 * step has no count). Every rule is a counter delta, so abandoning a step
 * midway costs nothing and fakes nothing — and, since 41.0, `before` is the
 * day's own start, so what was done without pressing 开始 counts too.
 */
function stepAt(step, before, after) {
  const d = (x, y) => Math.max(0, (Number(y) || 0) - (Number(x) || 0)), of = (o, k) => (o || {})[k];
  switch (step.kind) {
    // one clean solve does not graduate a puzzle (SRS wants two), so `owed`
    // barely moves during honest work: the dose is counted in answers. 34.0:
    // in review answers of their own (puzzleState.rv) — the tallies take a
    // puzzle's first answer only, which a review never is. 41.0: and in
    // nothing else — a new puzzle solved is not a review
    case "review": return d(before.reviewed, after.reviewed);
    case "mine": return d(of(before.byCat, "mine"), of(after.byCat, "mine"));
    case "weak": return d(of(before.byCat, step.cat), of(after.byCat, step.cat));
    case "motif": return d(of(before.byMotif, step.motif), of(after.byMotif, step.motif));
    case "lesson": return d(before.lessonsDone, after.lessonsDone);
    case "op": return d(before.opSolved, after.opSolved);
    case "focus": { const k = focusKey(step.item); return d(of(before.focus, k), of(after.focus, k)); }
    // the due moves are graded one by one; the step is done when the dose
    // has gone out of the queue, or the queue is empty
    case "repdue": return d(after.repDue, before.repDue);
    case "game": return d(before.games, after.games);
    // one analysed game completes it: the pass runs for as long as the player
    // leaves it running, and a step that only ticks when the whole queue is
    // empty would stay unfinished for an hour
    case "lib": return d(before.libAnalysed, after.libAnalysed);
    default: return 0;
  }
}
/** The steps that ask for a number of things; the others ask for one. */
const COUNTED = ["review", "mine", "weak", "motif", "focus", "repdue"];
/**
 * Has this step been earned since `before`? Generous where the sources move
 * on their own: a queue that is empty completes its step however it emptied.
 */
function stepDone(step, before, after) {
  if (step.kind === "review" && after.owed === 0) return true;
  if (step.kind === "repdue" && !after.repDue) return true;
  return stepAt(step, before, after) >= (COUNTED.includes(step.kind) ? step.n || 1 : 1);
}

/**
 * 31.0 §3.3: about how long the steps take, in whole minutes — said next to
 * the plan so "今天的训练" is a sitting with a size. Per item, the time a
 * club player spends on it here: a puzzle answered about a minute, a banked
 * blunder of one's own two (it is the hard one), a due repertoire move half
 * a minute, a lesson five, an opening line three, a library pass five (the
 * step is one analysed game), a game ten. An estimate, rounded up; 0 for
 * nothing to do.
 * @param {Array<object>} steps plan().steps, or what is left of them
 */
const PER = { review: 1, weak: 1, motif: 1, mine: 2, repdue: 0.5 };
const FLAT = { lesson: 5, op: 3, lib: 5, game: 10 };
function minutes(steps) {
  let m = 0;
  for (const s of steps || []) {
    if (s.kind in PER) m += PER[s.kind] * (s.n || 1);
    else if (s.kind === "focus") m += (s.item && s.item.kind === "motif" ? 1 : 3) * (s.n || 1);
    else m += FLAT[s.kind] || 0;
  }
  return Math.ceil(m);
}

/** A focus item's key in snap().focus — the counters' progress on it. */
function focusKey(it) { return it.kind + ":" + (it.motif || it.family || ""); }

/**
 * 18.0 R3: where the course picks up for a placed player. Through 17.0 the
 * next lesson was the first unfinished one, so a player the placement had
 * just put at 1775 was offered 「第 1 课 · 棋盘与坐标」. A placement of 1100
 * or more says the rules are known (the course's parts 1–4, to 杀型积木);
 * 1500 or more, the openings and mates too (to 中局思路). Below 1100, and
 * with no placement, the course starts at the start.
 * @param {Array<{id: string}>} lessons the course, in order
 * @param {object} done lesson id → finished
 * @param {number|null} placedR the placement's rating, or null
 * @returns {number} the next lesson's index, or -1 when all are done
 */
function lessonFrom(lessons, done, placedR) {
  const at = Math.max(0, lessons.findIndex((L) => L.id === (placedR >= 1500 ? "mg-plan" : placedR >= 1100 ? "ladder" : placedR ? "values" : 0))); // 34.0: any level said is somebody who can move the pieces
  const i = lessons.findIndex((L, j) => j >= at && !done[L.id]);
  return i < 0 ? lessons.findIndex((L) => !done[L.id]) : i;
}

/**
 * 26.0 F (review-24.0 L5 / N16): THE next lesson — 今天's plan, its 继续
 * card and the course page all open this one. Through 25.4 they were three
 * rules (the plan from the placement, the card from the bookmark, the
 * course the bookmark as it was, finished or not): 今天 recommended 第 51 课
 * while 课程 opened 第 1 课. In order:
 *   1. a profile that has touched no lesson (the bookmark still its default,
 *      nothing finished, no step done): where the placement starts the
 *      course (lessonFrom), else the first;
 *   2. the bookmark (`ls.last`, the lesson last opened), while unfinished;
 *   3. the first unfinished after it; else the first unfinished.
 * @param {Array<{id: string}>} lessons  @param {object} ls the learn state
 * 32.0: before all three, a first week's road (firstWeek) — unless a lesson off
 * it was opened and is still unfinished. Walked, the course is picked up at
 * its first gap: the road skipped 子力价值 and 捉双 to get to the game.
 * @param {number|null} placedR the placement's rating, or null
 * @param {boolean} [first] isFirst(): no level said, no game played
 * @returns {number} an index, or -1 when every lesson is done
 */
function nextLesson(lessons, ls, placedR, first) {
  const done = (ls && ls.done) || {}, n = lessons.length;
  const b = Math.max(0, Math.min(Number(ls && ls.last) || 0, n - 1));
  const here = lessons[b] || {}, road = FIRST_WEEK.includes(here.id);
  // the one last opened, and not finished, is gone back to — on the road or off it
  if (b && !done[here.id]) return b;
  if (first) {
    const i = firstWeek(lessons, done);
    if (i >= 0) return i;
  }
  if (b && road && done[here.id] && !(placedR >= 1100)) return lessons.findIndex((L) => !done[L.id]);
  if (!b && !(ls && ls.at) && !Object.keys(done).some((k) => done[k])) return lessonFrom(lessons, done, placedR);
  if (lessons[b] && !done[lessons[b].id]) return b;
  const i = lessons.findIndex((L, j) => j > b && !done[L.id]);
  return i < 0 ? lessons.findIndex((L) => !done[L.id]) : i;
}

export const ChessPlanner = { DOSE, REVIEW_MAX, DEBT_HIGH, reviewDose, MAX_STEPS, plan, snap, stepAt, stepDone, COUNTED, focusKey, lessonFrom, nextLesson, minutes, FIRST_WEEK, firstWeek, isFirst };
