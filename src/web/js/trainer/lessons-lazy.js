/**
 * 学习的门：课程运行器（trainer/lessons.js → chunk-lessons.js）按需载入。
 *
 * 31.0 (§2.1): the lesson runner was 36 KB of first-paint code that only a
 * session in 学习 runs. What every page reads stays here — the course's index
 * (LESSONS, for 今天 and ⌘K), the learning state on disk, the endgame camp's
 * progress and the classics' catalog — and the runner (the task loop, the
 * demos, the drills, the lesson panel, the classic reader) is a chunk.
 *
 * Cold start into 学习 has no race: lazy-content.js bootPlan puts the chunk on
 * the page before bundle.js when the saved mode is learn, so the factory is on
 * the window when this module is made and the runner is built synchronously.
 * A switch into 学习 later asks for the chunk; each action (open a lesson, an
 * endgame, a segment) waits for it and runs only if nothing has superseded it
 * meanwhile — the learnRuns token the runner itself uses (deferOpen) — and
 * every read before it is here answers what it would with no run on the board.
 *
 * The runner's shared singletons (Chess, the engine, the chunk loader, the
 * game tree, the review modules) are handed over from here, so the chunk
 * carries no second copy of them (retry-lazy.js's rule).
 * @module trainer/lessons-lazy
 */
import { Chess } from "../chess.js";
import { loadChunk } from "../chunk.js";
import { ChessDrills } from "../drills.js";
import { ChessEngine } from "../engine.js";
import { explainMistake, explainText, causeShapes } from "../explain.js";
import { ChessTree } from "../game-tree.js";
import { CHESS_LESSONS } from "../lessons.js";
import { ChessReview } from "../review.js";
import { ChessReviewGrade } from "../review-grade.js";
import { tdot } from "../tdot.js";
import { ChessPlanner } from "../planner.js";
import { inOrder } from "../learning.js";
import { hintReason } from "../play-hint.js";
import { createEndgames } from "./endgames.js";
import { createAdvLessons } from "./lessons-adv.js";
import { createLessonBodies } from "./lessons-body.js";
import { createMoreClassics } from "./classics-more.js";
import { LESSONS_CHUNK } from "../lazy-content.js";

/** what the runner answers before it is here: no run on the board */
const READS = {
  syncStudyUI: undefined, syncLearnUI: undefined, learnModel: null, learnClick: undefined, learnEngineReply: undefined,
  learnUndo: undefined, learnHint: undefined, startLearnTask: undefined, learnTaskText: "",
};
/** what waits for the runner, and runs on its arrival if still wanted */
const ACTS = ["startLearn", "startLesson", "startEndgame", "openSeg"];

/**
 * @param {object} d the bag trainer/lessons.js createLessonsUI() takes
 */
export function createLessonsUI(d) {
  const { store, t, toast, sync, Persist, contentField } = d;
  const state = { real: null, loading: null, wired: false };
  const run = (name, ...a) => state.real && state.real[name](...a);

  // --- the core: read by 今天, 我的, ⌘K and the shell before 学习 opens ---
  // v8-2-plan T1: the advanced part 3 follows as placeholders over its chunk;
  // one asked for before the chunk is here opens when it arrives
  const Adv = createAdvLessons((i) => { if (i >= 0 && store.session.mode === "learn") out.startLesson(i); else sync(); }, () => toast(t("learn.advFailed"), "fix"));
  // 14.0 E: parts 1–2 are an index in the bundle, their bodies a chunk
  // fetched when a lesson is first opened (lessons-body.js)
  const Body = createLessonBodies(CHESS_LESSONS || [], () => toast(t("learn.advFailed"), "fix"));
  const LESSONS = Body.lessons.concat(Adv.stubs);
  function loadLearnState() {
    return inOrder(Persist.read("learn").value) || { v: 1, done: {}, last: 0, ord: 2 };
  }
  store.session.learnState = loadLearnState();
  function saveLearnState() {
    Persist.setJson("learn", store.session.learnState);
  }
  // v8-1-plan T2: the endgame camp — its content is a chunk, its runs are
  // one-task drills in the runner (`learn.eg` names the position)
  const Endgames = createEndgames({ store, t, tf: d.tf, saveLearnState, onReady: () => sync() });
  function stopLearn() { store.session.learnRuns++; if (store.session.learn) store.session.lastLearnToken = ++store.session.learn.token; store.session.learn = null; store.session.study = null; d.Held.back(); }
  // 25.2: empty until the classics chunk arrives (trainer/classics-more.js),
  // which fills it in index order — the ten, then the thirty
  const CLASSICS = [];
  const More = createMoreClassics({ store, list: CLASSICS, onReady: () => sync() });
  function classicText(c) {
    // the thirty carry their own translations; the ten read the language chunks
    const tr = c.tr ? c.tr[store.ui.langId] : null;
    const field = (k) => (c.tr ? tr && tr[k] : contentField("classics", c.id, k));
    return {
      white: field("white") || c.white,
      black: field("black") || c.black,
      event: field("event") || c.event,
      intro: field("intro") || c.intro || "",
      note: (ply) => {
        const notes = field("notes");
        if (notes && notes[ply]) return notes[ply];
        const n = (c.notes || []).find((x) => x.ply === ply);
        return n ? n.text : null;
      },
    };
  }
  const core = { Adv, Body, LESSONS, loadLearnState, saveLearnState, Endgames, stopLearn, CLASSICS, More, classicText };
  const bag = Object.assign({ Chess, ChessEngine, loadChunk, ChessDrills, explainMistake, explainText, causeShapes, ChessTree, ChessReview, ChessReviewGrade, tdot, ChessPlanner, hintReason }, d, { core });

  function build(create) {
    state.real = state.real || create(bag);
    if (state.wired) state.real.wireLessonPanel();
    return state.real;
  }
  function ensure() {
    if (state.real) return Promise.resolve(state.real);
    if (!state.loading) {
      state.loading = loadChunk(LESSONS_CHUNK.file, LESSONS_CHUNK.global).then(build, (err) => { state.loading = null; throw err; });
    }
    return state.loading;
  }
  // boot-loaded (the saved mode is 学习): the runner is here before the first frame
  const g = typeof window !== "undefined" ? window : globalThis;
  if (typeof g[LESSONS_CHUNK.global] === "function") build(g[LESSONS_CHUNK.global]);

  const out = {
    LESSONS, loadLearnState, saveLearnState, stopLearn, Endgames, CLASSICS, classicText,
    classicsTotal: More.total, classicsEnsure: More.ensure,
    ensure, ready: () => !!state.real,
    curTask: () => (state.real ? state.real.curTask() : null),
    wireLessonPanel() { state.wired = true; run("wireLessonPanel"); },
  };
  for (const [name, empty] of Object.entries(READS)) out[name] = (...a) => (state.real ? state.real[name](...a) : empty);
  // one action waits for the runner, the latest: a switch into 学习 asks to
  // start (startLearn) and the shell then opens the saved segment (openSeg) —
  // the second is what the player is going to, and the first, run on arrival,
  // started a run of its own that the second then counted as superseding it
  const waiting = { name: null, args: null, run: -1 };
  const segOf = (w) => (w.name === "openSeg" ? w.args[0] : w.name === "startLearn" && /^(endgame|classic)$/.test(w.args[0]) ? w.args[0] : null);
  out.learnSeg = () => {
    if (state.real) return state.real.learnSeg();
    // while the runner loads, the segment asked for — so the switch over the
    // panel lights it and does not write 课程 back as the saved one
    return store.session.mode === "learn" && waiting.run === store.session.learnRuns ? segOf(waiting) : null;
  };
  for (const name of ACTS) {
    out[name] = (...a) => {
      if (state.real) return state.real[name](...a);
      // superseded by anything the player does meanwhile: a switch out of
      // 学习 (stopLearn) and every run the runner starts bump the token
      Object.assign(waiting, { name, args: a, run: store.session.learnRuns });
      ensure().then((real) => {
        const w = Object.assign({}, waiting);
        waiting.name = null;
        if (w.name && w.run === store.session.learnRuns && store.session.mode === "learn") { real[w.name](...w.args); sync(); }
      }, () => { if (waiting.name && waiting.run === store.session.learnRuns) { waiting.name = null; toast(t("learn.advFailed"), "fix"); } });
      return undefined;
    };
  }
  return out;
}
