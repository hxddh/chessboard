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
 *   1. review — debts first, always. Unfinished business beats novelty
 *      (the picker's own first rule, applied to the session).
 *   2. mine   — your own blunders next: the highest-value content the app
 *      holds, and the whole point of banking them.
 *   3. weak   — two puzzles in the tally's worst category; since 27.0 §5.3
 *      first the motif the player's recent games still miss (learner.js).
 *   4. lib    — analyse what the library still owes. 7.1 added it because
 *      the library is where steps 2 and 3 get their content from: an
 *      imported archive nobody ever presses 分析 on is a folder, not a
 *      coach. It is the one step that asks for time rather than answers.
 *   5. lesson / opening — forward motion: the next unfinished lesson, or an
 *      unsolved opening line when the course is done.
 *   6. game   — play, if today has had none. Training that never becomes a
 *      game is the opening-trainer mistake all over again. 35.0: always the
 *      last of the three then, whatever else is owed.
 *
 * v10-0-plan T5: the sitting is at most `MAX_STEPS` of these, taken in the
 * order above with the repertoire's due moves (`repdue`) between the
 * weakness and the library — what is owed before what is new — and a
 * brand-new profile (`fresh`: nothing played, solved or learnt yet) is
 * given the first lesson alone, not a list of things it has no reason to
 * know about yet.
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
  const steps = [];
  if (sig.owed > 0) steps.push({ kind: "review", n: Math.min(sig.owed, DOSE.review) });
  if (sig.mineUnsolved > 0) steps.push({ kind: "mine", n: Math.min(sig.mineUnsolved, DOSE.mine) });
  // the weak step repeats what review/mine already cover only when the weak
  // category is a real third thing — a session of three copies of one idea
  // is one idea, not a session
  // v10-0-plan T3: this week's focus is the sharpest statement of all — what
  // the player's own games say, made into a week's work — and takes the
  // weakness step's place; a sitting does a dose of it, not the whole week
  if (sig.focus) steps.push({ kind: "focus", item: sig.focus, n: Math.min(DOSE[sig.focus.kind === "motif" ? "weak" : "focusOne"], sig.focus.n - (sig.focus.at || 0)) });
  // 27.0 §5.3: first what the player's recent games still miss and are not
  // missing less (learner.js weakest) — a fork missed three months ago no
  // longer weighs what yesterday's does; the puzzle record and the all-time
  // diagnosis below speak only while the games are too few to say it
  else if (sig.gameMotif) steps.push({ kind: "motif", motif: sig.gameMotif.motif, n: DOSE.weak, from: "games", seen: [sig.gameMotif.games, sig.gameMotif.n] });
  // 5.2: a motif the player keeps missing is the sharper statement of the
  // same weakness — it replaces the shelf step rather than joining it, so
  // the sitting still says one thing about weakness
  else if (sig.weakMotif) steps.push({ kind: "motif", motif: sig.weakMotif, n: DOSE.weak });
  // 7.1: failing that, what the player's OWN GAMES say catches them. The
  // puzzle tally only knows the puzzles they have attempted here, so someone
  // who imported an archive and has answered nothing yet — the exact person
  // the library is for — used to get no weakness step at all. A diagnosis
  // drawn from twenty real games is the better evidence anyway; it is second
  // only because the tally measures answers this app watched.
  else if (sig.libMotif) steps.push({ kind: "motif", motif: sig.libMotif, n: DOSE.weak, from: "lib" });
  else if (sig.weakCat && sig.weakCat !== "mine") steps.push({ kind: "weak", cat: sig.weakCat, n: DOSE.weak });
  if (sig.repDue > 0) steps.push({ kind: "repdue", n: Math.min(sig.repDue, DOSE.rep) });
  if (sig.libQueued > 0) steps.push({ kind: "lib", n: sig.libQueued });
  if (sig.lessonNext >= 0) steps.push({ kind: "lesson", i: sig.lessonNext });
  else if (sig.opUnsolved) steps.push({ kind: "op" });
  // 35.0: a day without a game has one in it. With reviews, a focus and a book
  // of one's own the three places were gone before the game was reached —
  // under a goal, on the same page, that asks for one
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
 *   games: number,              // recorded games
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
 * Has this step been earned since `before`?
 *
 * Deliberately generous where the sources move on their own: the review
 * queue can shrink below the dose because SRS graduated something — an
 * empty queue completes the step regardless of how it emptied. Every rule
 * is a counter delta, so abandoning the session mid-step costs nothing and
 * fakes nothing.
 */
function stepDone(step, before, after) {
  const dcat = (c) => (after.byCat[c] || 0) - (before.byCat[c] || 0);
  const dall = (s) => Object.values(s.byCat).reduce((n, x) => n + x, 0);
  switch (step.kind) {
    // one clean solve does not graduate a puzzle (SRS wants two), so `owed`
    // barely moves during honest work: the dose is counted in answers. 34.0:
    // in review answers of their own (puzzleState.rv) — the tallies take a
    // puzzle's first answer only, which a review never is, and 「先清复习 3 题」
    // stood through seven right ones. An emptied queue completes it regardless.
    case "review": return after.owed === 0 || Math.max(dall(after) - dall(before), (after.reviewed || 0) - (before.reviewed || 0)) >= step.n; // a drill's first solve is in both
    case "mine": return dcat("mine") >= step.n;
    case "weak": return dcat(step.cat) >= step.n;
    case "motif": return ((after.byMotif || {})[step.motif] || 0) - ((before.byMotif || {})[step.motif] || 0) >= step.n;
    case "lesson": return after.lessonsDone > before.lessonsDone;
    case "op": return after.opSolved > before.opSolved;
    // the due moves are graded one by one; the step is done when the dose
    // has gone out of the queue, or the queue is empty
    case "focus": { const k = focusKey(step.item); return ((after.focus || {})[k] || 0) - ((before.focus || {})[k] || 0) >= step.n; }
    case "repdue": return after.repDue === 0 || before.repDue - after.repDue >= step.n;
    case "game": return after.games > before.games;
    // one analysed game completes it: the pass runs for as long as the player
    // leaves it running, and a step that only ticks when the whole queue is
    // empty would stay unfinished for an hour
    case "lib": return after.libAnalysed > before.libAnalysed;
    default: return false;
  }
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

export const ChessPlanner = { DOSE, MAX_STEPS, plan, snap, stepDone, focusKey, lessonFrom, nextLesson, minutes, FIRST_WEEK, firstWeek, isFirst };
