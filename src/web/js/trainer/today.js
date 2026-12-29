/**
 * 今天的训练与做题战绩。
 *
 * The daily plan — the signals planner.js chooses from, the list under the
 * button, the step that is "here" and the jump to it — and the puzzle tally
 * with its rating trend. Carved out of app.js in v8-0-plan F4 without a
 * change in behaviour.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createTodayUI()` (createLibraryUI's shape); nothing here reaches back into
 * app.js. The shell is created later, so app.js hands in a forwarder.
 * @module trainer/today
 */
import { tdot } from "../tdot.js";
import { paintMini, measureMinis } from "../mini-board.js";
import { loadChunk } from "../chunk.js";
import { ChessTally as Tally } from "../tally.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createTodayUI(d) {
  const {
    ALL_PUZZLES, Icons, LESSONS, Library, Picker, Planner, Progress, Shell,
    avail, bookNow, el, loadStats, motifKeyOf, owedNow, puzzlesInCat,
    runLibraryPass, sanHistory, saveLearnState, saveProgress, savePuzzleState,
    saveSettings, setSideTab, setText, startLesson, startPuzzleAt, startPuzzles, store, switchMode,
    sync, t, tf, toast, pieceSrc, game, isOver, isLive, rep, lessonText,
  } = d;
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  /**
   * The counters the planner judges completion on (planner.js snap/stepDone),
   * for the day `key`. `need`: the kinds of step still open — a day's plan is
   * asked about on every commit, and what no open step reads is not counted.
   */
  function dailySnapSrc(key, need) {
    const st = store.session.puzzleState, from = new Date(key + "T00:00:00").getTime();
    const wants = (...k) => !need || k.some((x) => need.has(x));
    return {
      owed: wants("review") ? owedNow() : 0, reviewed: Number(st.rv) || 0,
      // 26.0 F: the first answers and the solves are the one ledger's (tally.js)
      byCat: Tally.attempts(st.tally), byMotif: Tally.motifAttempts(st),
      lessonsDone: lessonsDone(),
      repDue: wants("repdue") ? rep.due() : 0,
      focus: wants("focus") ? Object.fromEntries(focusItems().map((it) => [Planner.focusKey(it), it.at])) : {},
      // 27.0 (R3): off the ids, so a sitting begun before chunk-mined.js does
      // not snapshot 0 and call the opening step done when the lines arrive
      opSolved: Tally.opSolved(st),
      // 41.0: that day's, not all there are — a history at its limit does not
      // grow. A game brought in from another site was brought in that day (`t`)
      games: wants("game") ? loadStats().games.filter((g) => g.t >= from).length +
        store.session.library.filter((g) => g.side && g.t >= from && libPlayedAt(g) >= from).length : 0,
      libAnalysed: wants("lib") ? store.session.library.filter((g) => g.an).length : 0,
    };
  }
  const lessonsDone = () => Object.keys(store.session.learnState.done || {}).length;

  /**
   * The day a library game was played, as a Progress day key.
   *
   * A PGN `Date` is "2026.09.01" (or partly unknown, "2026.??.??"). Parsed
   * as local midnight, never as UTC: `dayKey` is local, and an imported game
   * would otherwise land on the previous day for anyone west of Greenwich.
   * Falls back to the import timestamp, which is at least a real instant.
   */
  function libPlayedAt(g) {
    const m = /^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/.exec(String((g && g.date) || "").trim());
    if (!m) return Number(g && g.t) || 0;
    const ms = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0).getTime();
    return Number.isFinite(ms) ? ms : (Number(g && g.t) || 0);
  }

  /**
   * 27.0 §5.3 / §5.6: 本周重点, the learner model and what they say on this
   * page are trainer/coach.js, a chunk (chunk-coach.js) asked for after the
   * first frame; until it is here the focus card waits and the plan has no
   * focus step (the endgame card's rule). `coach()` is null till then.
   */
  const COACH = { real: null, asked: false };
  function coach() {
    if (!COACH.real && !COACH.asked) {
      COACH.asked = true;
      const load = () => loadChunk("chunk-coach.js", "createCoach").then((create) => {
        COACH.real = create(Object.assign({}, d, { dailyJump, tdot, Tally }));
        syncDailyUI();
      }, () => { COACH.asked = false; });
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(load, 0)); else setTimeout(load, 0);
    }
    return COACH.real;
  }
  /** 25.4: the review toast's line on the first game and the fifth (trainer/coach.js). */
  const earlyNote = (leanOnly) => (coach() ? COACH.real.earlyNote(leanOnly) : "");
  /** This week's items with their progress, or none before the chunk. */
  const focusItems = () => (coach() ? COACH.real.focusNow().items : []);

  /** What the coach can see today — every signal already existed. */
  function dailySignals() {
    const st = store.session.puzzleState;
    const w = Picker.weakest(st, Object.keys(st.tally || {}));
    const today = Progress.dayKey(Date.now());
    const games = loadStats().games;
    // 27.0 §5.3: the weakness the games say is still there (trainer/coach.js)
    const done = store.session.learnState.done || {}, first = Planner.isFirst(st, games, store.session.library, done);
    const next = Planner.nextLesson(LESSONS, store.session.learnState, st.placed ? st.placed.r : null, first); // 26.0 F: the course page's lesson too
    const w2 = coach() ? COACH.real.weakFromGames() : {};
    return {
      owed: owedNow(),
      // T2: a drill in the review queue is the review step's, not a second step
      mineUnsolved: store.session.mines.filter((m) => !st.solved[m.id] && !st.missed[m.id]).length,
      repDue: rep.due(),
      focus: focusItems().find((it) => it.at < it.n) || null,
      // T1: placed on the first run, and no game yet — the game first
      placed: !!st.placed && !games.length,
      // T5: nothing played, solved or learnt yet — the first lesson, alone
      fresh: !st.placed && !games.length && !store.session.library.some((g) => g.side) && !store.session.mines.length &&
        !Object.keys(store.session.learnState.done || {}).length && !Object.keys(st.tally || {}).length &&
        !Object.keys(st.missed || {}).length && !Object.keys(st.solved || {}).length,
      // 24.0 (review-23.0 W15): 今天 names a weak kind from a handful of answers
      // only — two first tries made 「弱项 · 战绩最弱的题型」 of a kind
      weakCat: w && w.attempts >= 6 ? w.cat : null,
      weakMotif: (Picker.weakestMotif(st, Object.keys(st.mtally || {})) || {}).motif || null,
      first: first ? { i: Planner.firstWeek(LESSONS, done) < 0 ? -1 : next, left: LESSONS.filter((L) => Planner.FIRST_WEEK.includes(L.id) && !done[L.id]).length } : null,
      lessonNext: next,
      // 41.0: a lesson yesterday or today, and the weakness goes first (planner.js plan)
      lessonDue: Date.now() - new Date(Math.max(0, ...Object.values(done).map((x) => (typeof x === "number" ? x : 0)))).setHours(0, 0, 0, 0) >= 2 * 864e5,
      repDay: Math.round(new Date(today + "T12:00:00").getTime() / 864e5) % 3 === 0,
      opUnsolved: ALL_PUZZLES.some((p) => p.cat === "op" && !st.solved[p.id]),
      // 7.1: a game played on another site today is still a game played
      // today. Until now this read `stats` alone, so someone who imported
      // this morning's blitz session was told to go and play one.
      playedToday: games.some((g) => Progress.dayKey(g.t) === today) ||
        store.session.library.some((g) => g.side && Progress.dayKey(libPlayedAt(g)) === today),
      gameMotif: w2.gameMotif || null,
      libMotif: w2.libMotif || null,
      libQueued: Library.pending(store.session.library).filter((g) => !g.unplayable).length,
    };
  }

  /**
   * 41.0: 今天's plan — the day's three things, and the day's goal. Through
   * 40.1 the card had a plan (a sitting's, forgotten when the app closed) and
   * beside it a goal of its own, 课 1 · 题 5 · 局 1, which the plan did not add
   * up to: everything it asked for could be done and the day not be.
   *
   * It is worked out afresh until something is begun (what it reads — the
   * library, the coach — arrives after the first frame), and kept from then
   * on: with the progress record (`plan`, optional), so closing the app keeps
   * the ticks. `before` is the counters at that moment, so a thing done
   * without pressing 开始 is ticked too. A step says itself when it is done
   * (`ok`); the current one is the first that does not.
   *
   * `road`: a first week's plan, the next lesson alone. It is not a day's
   * three: finishing it opens the next one.
   */
  const DAY = { calm: null };
  function keep(p) {
    delete p.work;
    DAY.calm = null;
    if (!p.road) { store.session.progress.plan = p; saveProgress(); }
    return p;
  }
  function dayPlan() {
    const now = Date.now(), key = Progress.dayKey(now), on = store.session.daily;
    // a sitting that runs past midnight is finished as the day it began
    if (on && (on.d === key || new Date(now).getHours() < 4)) return on;
    store.session.daily = null;
    const was = store.session.progress && store.session.progress.plan;
    if (was && was.d === key && Array.isArray(was.steps) && was.steps.length && was.before) return was;
    const c = Tally.today(store.session.puzzleState, store.session.learnState, loadStats().games, now);
    const work = [c.lesson, c.puzzle, c.game].join(), calm = DAY.calm && DAY.calm.d === key ? DAY.calm : null;
    if (calm && calm.work !== work && calm.steps.length) {
      if (!calm.road) return keep(calm);
      tick(calm); // (a first week's lesson finished without 开始 is the day's too)
    } else if (calm && store.ui.view !== "home") return calm;
    const sig = dailySignals();
    DAY.calm = { d: key, work, steps: Planner.plan(sig).steps, before: Planner.snap(dailySnapSrc(key)), i: 0, road: !!(sig.first || sig.fresh) };
    return DAY.calm;
  }
  /** Nothing is left that this step could be done with: it is done. */
  function spent(step) {
    const st = store.session.puzzleState;
    if (step.kind === "mine") return !store.session.mines.some((m) => !st.solved[m.id] && !st.missed[m.id]);
    if (step.kind === "weak") { const l = ALL_PUZZLES.filter((p) => p.cat === step.cat); return l.length > 0 && l.every((p) => st.solved[p.id]); }
    return false;
  }
  /** Tick what has been earned; true when that finished the day's plan. */
  function tick(p) {
    if (p.fin || !p.steps.length) return false;
    const after = Planner.snap(dailySnapSrc(p.d, new Set(p.steps.filter((s) => !s.ok).map((s) => s.kind))));
    let was = false;
    for (const s of p.steps) {
      if (s.ok) continue;
      s.at = Math.min(s.n || 1, Planner.stepAt(s, p.before, after));
      if (Planner.stepDone(s, p.before, after) || (s.via != null && lessonsDone() > s.via) || spent(s)) s.ok = was = true;
    }
    p.i = p.steps.findIndex((s) => !s.ok);
    if (p.i >= 0) { if (was && !p.road) saveProgress(); return false; }
    p.i = p.steps.length;
    p.fin = true;
    if (store.session.daily === p) store.session.daily = null;
    Progress.recordSession(store.session.progress, new Date(p.d + "T12:00:00").getTime());
    saveProgress();
    const run = Progress.streak(store.session.progress, Date.now());
    toast(tdot(t("daily.done"), run >= 2 && tf("daily.streak", [run])));
    return true;
  }
  /** The first thing due, when it is a mistake of your own: 34.0 names the card after it — 「再走一次昨天那步棋」. */
  function ownFirst() {
    const p = puzzlesInCat("review")[0];
    return p && p.cat === "mine" && Number.isFinite(p.ply) ? p : null;
  }
  function ownWhen(p) {
    const src = p.from && p.from.kind === "lib" ? store.session.library.find((g) => g.id === p.from.id) : null;
    const day = (ms) => new Date(ms).setHours(0, 0, 0, 0);
    const days = Math.round((day(Date.now()) - day(src ? libPlayedAt(src) : p.t || Date.now())) / 864e5);
    return days <= 0 ? t("daily.when.today") : days === 1 ? t("daily.when.yesterday") : tf("daily.when.days", [days]);
  }
  /** `row`: in the list of the three; else as the card's title. */
  function dailyStepLabel(step, row) {
    // 41.0: the card names one thing only when it is one thing
    if (step.kind === "review" && !row && step.n === 1 && ownFirst()) return tf("daily.again", [ownWhen(ownFirst())]);
    if (step.kind === "review") return tf(row ? "daily.reviewN" : "daily.review", [step.n]);
    if (step.kind === "mine") return tf("daily.mine", [step.n]);
    if (step.kind === "weak") return tf("daily.weak", [t("pz.cat." + step.cat)]);
    if (step.kind === "motif") return tf("daily.motif", [t("motif." + step.motif)]);
    if (step.kind === "lesson") return t("daily.lesson");
    if (step.kind === "op") return t("daily.op");
    if (step.kind === "lib") return tf("daily.lib", [step.n]);
    if (step.kind === "repdue") return tf("daily.repdue", [step.n]);
    if (step.kind === "focus") return coach() ? COACH.real.focusLabel(Object.assign({}, step.item, { n: step.n })) : t("focus.h"); // 41.0: today's share of it, not the week
    return t(step.first ? "daily.first" : "daily.game");
  }

  /**
   * Why a step is there (T5: every item says where it came from). The review
   * step names the game when the first thing due is one of your own mistakes
   * (T2) — 「昨天那局第 23 步的失误」 — dated by the game where the library
   * knows it, else by when the drill was banked.
   */
  function dailyStepWhy(step, row) {
    if (step.kind === "review") {
      const first = ownFirst(), from = first && !step.ok && tf("daily.why.mineFrom", [ownWhen(first), Math.floor(first.ply / 2) + 1]);
      if (row) return from || t("daily.why.review");
      return tdot(from, step.of > step.n ? tf("daily.dose", [step.of, step.n]) : !from && t("daily.why.review"));
    }
    if (step.kind === "focus") return tdot(t("focus.h"), coach() ? COACH.real.focusWhy(step.item) : "");
    if (step.kind === "game" && !step.first) {
      const last = loadStats().games.at(-1);
      if (last) return step.ok ? d.opponentOf(last) : tf("daily.lastOpp", [d.opponentOf(last)]); // done: who it was
    }
    // 27.0 §5.3: from the games — how often lately (learner.js weakest)
    if (step.kind === "motif" && step.seen) return tf("lm.why", step.seen);
    // 22.0 A2: which lesson — 「课程的下一课」 named nothing
    if (step.kind === "lesson") {
      const L = LESSONS[step.i];
      if (L) return tdot(tf("today.lessonN", [step.i + 1, lessonText(L).title]), step.toGame && tf("daily.toFirst", [step.toGame]));
    }
    if (step.first) return t("daily.why.firstNow");
    return t("daily.why." + step.kind);
  }

  /**
   * The day's three under the card's button: a tick or a number, the step,
   * why it is there, and how much of it is done.
   */
  function renderDailyPlan(p) {
    const ol = document.getElementById("daily-plan"), steps = p && !p.road ? p.steps : [], on = steps.length > 1;
    const run = Progress.streak(store.session.progress, Date.now()), head = el("today-streak");
    setText(head, tdot(on && steps.filter((s) => s.ok).length + "/" + steps.length, run >= 2 && tf("daily.streak", [run])));
    ol.closest("section").hidden = !on && run < 2;
    // T5: one thing is the card's title already — a list of one repeats it
    ol.hidden = !on;
    // rebuilt only when something in it changed: this runs on every commit,
    // and a button rebuilt under the pointer loses the click on WebKit (7.6)
    const rows = steps.map((s) => [dailyStepLabel(s, 1), dailyStepWhy(s, 1), Planner.COUNTED.includes(s.kind) ? (s.ok ? s.n : s.at || 0) + "/" + s.n : "", s.ok ? 1 : 0]);
    const sig = JSON.stringify([rows, p && p.i, store.ui.langId]);
    if (ol.dataset.sig === sig) return;
    ol.dataset.sig = sig;
    const span = (cls, text, title) => {
      const x = document.createElement("span");
      x.className = cls;
      x.textContent = text;
      if (title) x.title = text;
      return x;
    };
    ol.replaceChildren(...rows.map(([what, why, count, ok], i) => {
      const li = document.createElement("li"), here = i === p.i, row = document.createElement(here ? "button" : "div");
      li.className = "daily-step" + (ok ? " done" : here ? " current" : "");
      row.className = "daily-row";
      if (here) {
        li.setAttribute("aria-current", "step");
        row.type = "button";
        row.dataset.daily = "go";
        // the three are listed under a game still being played, too: this is the step, not the game
        row.onclick = () => { store.session.todayPlanFirst = true; el("today-go").click(); };
      }
      const dot = span("daily-dot", ok ? "" : String(i + 1));
      dot.setAttribute("aria-hidden", "true");
      if (ok) dot.appendChild(Icons.icon("check"));
      const txt = span("daily-txt", "");
      txt.append(span("daily-what", what, 1), span("daily-why", why, 1));
      row.append(dot, txt, span("daily-n num", count));
      li.appendChild(row);
      return li;
    }));
  }

  /** 9.0 S1: the game still being played, for the card — null when there is none. */
  function liveGame() {
    const m = store.session.mode, n = sanHistory().length;
    if ((m !== "ai" && m !== "pvp") || !n || isOver() || !isLive()) return null;
    const last = game.history({ verbose: true }).pop();
    return { title: t("today.liveTitle"), meta: tf("home.cont.live", [t(m === "pvp" ? "mode.pvp" : "mode.ai"), Math.ceil(n / 2)]),
      fen: game.fen(), last: last ? last.from + last.to : "", flip: !!store.game.flipped };
  }

  /**
   * 9.0 S1: a position for a step, for the hero's board — the puzzle or the
   * lesson the step opens, where there is one; the starting position for a
   * game, an opening line or the library's pass.
   */
  function stepFen(step) {
    if (step.kind === "focus") return step.item.kind === "motif" ? stepFen({ kind: "motif", motif: step.item.motif }) : null;
    const fenOf = (p) => (p && p.fen) || null;
    if (step.kind === "review") return fenOf(puzzlesInCat("review").find((p) => p.fen));
    if (step.kind === "repdue") return fenOf(puzzlesInCat("repdue")[0]);
    if (step.kind === "mine") return fenOf(store.session.mines.find((p) => p.fen && !store.session.puzzleState.solved[p.id]));
    if (step.kind === "weak") return fenOf(ALL_PUZZLES.find((p) => p.cat === step.cat && p.fen && !store.session.puzzleState.solved[p.id]));
    if (step.kind === "motif") return fenOf(bookNow().find((p) => p.fen && !store.session.puzzleState.solved[p.id] && motifKeyOf(p) === step.motif));
    if (step.kind === "lesson") { const L = LESSONS[step.i]; return L ? L.fen0 : null; }
    return null;
  }

  /**
   * 今天's hero card (9.0 S1): the one thing to do next, on a board — the
   * game still being played, else the first of the day's three that is not
   * done. Its button starts there; 换一件事 puts that one last. Ticking is
   * judged on counter deltas (planner.js), so this is safe on every session
   * and game commit.
   */
  function syncDailyUI() {
    const title = el("today-hero-title"), meta = el("today-hero-meta"), go = el("today-go"), board = el("today-hero-board");
    if (!title || !go) return;
    let p = dayPlan();
    if (p !== DAY.calm && tick(p) && p.road) p = dayPlan(); // the road goes on
    // the card is drawn only where it is seen: a game commit lands on every
    // move, and the live game's last move is a walk of its history (perf-e2e)
    if (store.ui.view !== "home") return;
    measureMinis(document.querySelectorAll(".mini-board"));
    if (coach()) COACH.real.renderFocus();
    const live = !store.session.todayPlanFirst ? liveGame() : null, step = p.steps[p.i];
    const paint = (fen, last, flip) => paintMini(board, fen || START, { last, flip, pieceSrc, set: store.ui.pieceSet });
    if (live) {
      setText(title, live.title);
      setText(meta, live.meta);
      setText(go, t("today.goGame"));
      paint(live.fen, live.last, live.flip);
    } else if (!step) {
      // 41.0: the three are done, and the day is — or there was nothing to ask for
      setText(title, t(p.fin ? "daily.fin" : "daily.rest"));
      setText(meta, p.fin ? t(p.steps.length > 2 ? "daily.finAll" : "daily.finMeta") : "");
      setText(go, t(p.fin ? "go.again" : "train.puzzle"));
      paint(START);
    } else {
      setText(title, dailyStepLabel(step));
      // 31.0 §3.3: and about how long it takes — a figure beside the line, not
      // more of the sentence (`.num`, as a count is). 41.0: this one thing's
      const m = document.createElement("span");
      m.className = "num daily-min";
      m.textContent = tf("daily.minutes", [Planner.minutes([step.at ? Object.assign({}, step, { n: step.n - step.at }) : step])]);
      setText(meta, dailyStepWhy(step));
      meta.append(" · ", m);
      setText(go, t(store.session.daily || p.i || p.steps.some((s) => s.ok) ? "today.goOn" : "today.go"));
      paint(stepFen(step));
    }
    renderDailyPlan(p);
    avail(el("today-skip"), !!live || p.steps.filter((s) => !s.ok).length > 1);
  }

  /** 换一件事: from the game to the plan, or the current step to the end of the three. */
  function skipToday() {
    if (!store.session.todayPlanFirst && liveGame()) store.session.todayPlanFirst = true;
    else {
      const p = dayPlan();
      if (p === DAY.calm) keep(p);
      p.steps.push(...p.steps.splice(p.i, 1));
      p.i = p.steps.findIndex((s) => !s.ok);
      if (!p.road) saveProgress();
    }
    syncDailyUI();
  }

  /**
   * Is the puzzle on the board already where this step is done?
   *
   * The category steps are, when their category is the one being worked
   * through — the next puzzle in it is the plan's next puzzle too. A motif
   * step is never "here": the category a motif puzzle sat in says nothing
   * about whether the next one in it is about that motif. The other steps
   * are not puzzles at all.
   */
  function dailyStepIsHere(step) {
    const pz = store.session.puzzle;
    if (!pz || store.session.mode !== "puzzle") return false;
    if (step.kind === "review" || step.kind === "mine" || step.kind === "op" || step.kind === "repdue") return pz.cat === step.kind;
    if (step.kind === "weak") return pz.cat === step.cat;
    return false;
  }

  /**
   * Take the player to where the current step happens. Invited, not automatic.
   * @returns {boolean} false when there was nowhere to go (a motif step with
   *   nothing left unsolved about it), so a caller can fall back
   */
  function dailyJump(step) {
    if (step.kind === "lesson") {
      store.session.learnState.last = step.i;
      saveLearnState();
      if (store.session.mode !== "learn") switchMode("learn");
      else { startLesson(step.i); setSideTab("play", { top: true }); sync(); }
      // the one asked for (the palette's, finished or not) — entering 学习 opens the course's next (26.0 F)
      if (store.session.learn && store.session.learn.li !== step.i) startLesson(step.i);
      return true;
    }
    if (step.kind === "repdue") { rep.start(); return true; }
    if (step.kind === "focus" && step.item.kind === "motif") {
      const m = { kind: "motif", motif: step.item.motif }, ok = dailyJump(m);
      if (m.via != null) step.via = m.via;
      return ok;
    }
    if (step.kind === "focus") return coach() ? COACH.real.focusJump(step.item) : false;
    if (step.kind === "game") {
      if (step.first) d.firstOpponent(); // 32.0: the first whole game is against the first rung
      if (store.session.mode !== "ai") switchMode("ai");
      else setSideTab("play", { top: true });
      return true;
    }
    // the library step is the one that asks for time rather than answers:
    // show the section and start the pass, which is exactly what the player
    // would have done by hand
    if (step.kind === "lib") {
      Shell.go("me");   // 19.0 S1: the library is on 我的
      const sec = document.getElementById("lib-body");
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "center" });
      if (!store.session.libRun) runLibraryPass();
      return true;
    }
    // 5.2 / 28.0 M0: a motif step lands on a puzzle ABOUT that motif — the
    // player's own drill if one is unsolved, else a canned one, else the
    // matching Lichess theme (hanging, backRank, mateThreat→def, …) or lesson.
    if (step.kind === "motif") {
      const about = bookNow().filter((p) => !store.session.puzzleState.solved[p.id] && motifKeyOf(p) === step.motif);
      const pick = about.find((p) => p.cat === "mine") || about[0];
      if (pick) {
        store.session.puzzleState.cat = pick.cat;
        savePuzzleState();
        const go = () => {
          const list = puzzlesInCat(pick.cat);
          startPuzzleAt(pick.cat, Math.max(0, list.findIndex((p) => p.id === pick.id)));
          setSideTab("play", { top: true });
        };
        if (store.session.mode !== "puzzle") { switchMode("puzzle"); go(); }
        else { go(); saveSettings(); sync(); }
        return true;
      }
      const MOTIF_THEME = { fork: "fork", pin: "pin", skewer: "skewer", discovered: "discovered", double: "double",
        hanging: "hanging", backRank: "backRank", discoveredAttack: "discoveredAttack", promotion: "promotion", mateThreat: "def",
        drop: "fork", win: "hanging", missMate: "m2" }; // 40.0: a double attack is what most lost men were lost to
      const MOTIF_LESSON = { hanging: "defend", backRank: "backrank", mateThreat: "mate", removeDefender: "remove",
        overload: "overload", deflection: "deflect", decoy: "decoy", promotion: "promotion", tempo: "opening" };
      const theme = MOTIF_THEME[step.motif];
      if (theme && d.goTheme) { d.goTheme(theme); return true; }
      const lid = MOTIF_LESSON[step.motif];
      const li = lid ? LESSONS.findIndex((L) => L.id === lid) : -1;
      if (li >= 0) { step.via = lessonsDone(); return dailyJump({ kind: "lesson", i: li }); } // 41.0: and that lesson is the step
      toast(t("daily.motifDone")); return false;
    }
    // the puzzle steps: pick the category, then enter (or re-enter) the mode
    const cat = step.kind === "weak" ? step.cat : step.kind;
    store.session.puzzleState.cat = cat;
    savePuzzleState();
    if (store.session.mode !== "puzzle") switchMode("puzzle");
    else { startPuzzles(); setSideTab("play", { top: true }); saveSettings(); sync(); }
    return true;
  }

  /** 今天's two buttons — wired from app.js's boot as before (v8-0-plan F4). */
  function wireDaily() {
    el("today-go").onclick = () => {
      const live = !store.session.todayPlanFirst ? liveGame() : null;
      if (live) { Shell.go("play"); return; }
      const p = dayPlan();
      if (p.fin) { d.playNext(); return; }
      if (!p.steps.length) { Shell.openTrain("puzzle"); return; }
      if (!store.session.daily) {
        if (p.steps.length > 1 && !p.steps.some((s) => s.ok)) toast(tf("daily.begin", [p.steps.length]));
        store.session.daily = p === DAY.calm ? keep(p) : p;
      }
      const step = p.steps[p.i];
      // nothing left about that motif: it is not one of the day's things
      if (!dailyJump(step) && (step.kind === "motif" || (step.kind === "focus" && COACH.real))) { p.steps.splice(p.i, 1); if (!p.road) saveProgress(); }
      store.commit("session", "sync");
    };
    el("today-skip").onclick = skipToday;
  }
  return {
    wireDaily,
    libPlayedAt, dailySignals, dailyStepLabel, syncDailyUI, earlyNote,
    momentLine: (ply, guess) => (coach() ? COACH.real.momentLine(ply, guess) : ""),
    dailyStepIsHere, dailyJump,
  };
}
