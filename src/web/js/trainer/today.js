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

  /** The counters the planner judges completion on (planner.js snap/stepDone). */
  function dailySnapSrc() {
    const st = store.session.puzzleState;
    return {
      owed: owedNow(), reviewed: Number(st.rv) || 0,
      // 26.0 F: the first answers and the solves are the one ledger's (tally.js)
      byCat: Tally.attempts(st.tally), byMotif: Tally.motifAttempts(st),
      lessonsDone: Object.keys(store.session.learnState.done || {}).length,
      repDue: rep.due(),
      focus: Object.fromEntries(focusItems().map((it) => [Planner.focusKey(it), it.at])),
      // 27.0 (R3): off the ids, so a sitting begun before chunk-mined.js does
      // not snapshot 0 and call the opening step done when the lines arrive
      opSolved: Tally.opSolved(st),
      // stats parse deferred: only the game step reads it, and snap() copies
      games: loadStats().games.length,
      libAnalysed: store.session.library.filter((g) => g.an).length,
    };
  }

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
  const earlyNote = () => (coach() ? COACH.real.earlyNote() : "");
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
   * 26.0 F (review-24.0 L5 / N16): one rule for 今天 — once the day's goals
   * are met (tally.js today, the rings' own count), the day is done and the
   * plan is what more there is: no step says 「先」 and the hero says it is
   * extra, instead of 「先清复习」 beside 「今天的目标完成了」.
   */
  const goalsMet = () => Tally.today(store.session.puzzleState, store.session.learnState, loadStats().games, Date.now()).done;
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
  function dailyStepLabel(step, met) {
    if (step.kind === "review" && !met && ownFirst()) return tf("daily.again", [ownWhen(ownFirst())]);
    if (step.kind === "review") return tf(met ? "daily.reviewMore" : "daily.review", [step.n]);
    if (step.kind === "mine") return tf("daily.mine", [step.n]);
    if (step.kind === "weak") return tf("daily.weak", [t("pz.cat." + step.cat)]);
    if (step.kind === "motif") return tf("daily.motif", [t("motif." + step.motif)]);
    if (step.kind === "lesson") return t("daily.lesson");
    if (step.kind === "op") return t("daily.op");
    if (step.kind === "lib") return tf("daily.lib", [step.n]);
    if (step.kind === "repdue") return tf("daily.repdue", [step.n]);
    if (step.kind === "focus") return coach() ? COACH.real.focusLabel(step.item) : "";
    return t(step.first ? "daily.first" : "daily.game");
  }

  /**
   * Why a step is there (T5: every item says where it came from). The review
   * step names the game when the first thing due is one of your own mistakes
   * (T2) — 「昨天那局第 23 步的失误」 — dated by the game where the library
   * knows it, else by when the drill was banked.
   */
  function dailyStepWhy(step) {
    const first = step.kind === "review" ? ownFirst() : null;
    if (first) return tdot(tf("daily.why.mineFrom", [ownWhen(first), Math.floor(first.ply / 2) + 1]), step.n > 1 && tf("pz.countN", [step.n]));
    if (step.kind === "focus") return tdot(t("focus.h"), coach() ? COACH.real.focusWhy(step.item) : "");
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
   * 今天的训练 — advance earned steps, then dress the button.
   *
   * Steps are judged on counter deltas (planner.js), so this is safe to run
   * on every session/game commit: nothing here mutates the sources it reads,
   * and an inactive sitting costs one streak lookup.
   */
  /** The plan as a list under the button: each step, and why it is there.
      planner.js has always chosen in a fixed, explainable order; until 5.1
      nothing on screen explained it (audit, work package C). */
  function renderDailyPlan(steps, current, met) {
    const ol = document.getElementById("daily-plan");
    if (!ol) return;
    // T5: one thing is the card's title already — a list of one repeats it
    ol.hidden = steps.length < 2;
    // 7.7 (v7-7-plan §1i): the step you would go to next — the current one,
    // or the first before the plan has begun — is a control of its own. It
    // is rebuilt only when the plan or the language changed: this runs on
    // every commit, and a button rebuilt under the pointer loses the click
    // on WebKit (7.6).
    const go = current < 0 ? 0 : current;
    // the label and the why both feed the signature: the why names a game
    const labels = steps.map((s) => JSON.stringify([dailyStepLabel(s, met), dailyStepWhy(s)]));
    const sig = current + "|" + labels.join("\u0001") + "|" + store.ui.langId;
    if (ol.dataset.sig === sig) return;
    ol.dataset.sig = sig;
    ol.replaceChildren();
    steps.forEach((step, i) => {
      // 22.0 A2: before the session starts the card's own title is step 1;
      // the list is what comes after it, not the title said again
      if (current < 0 && i === 0) return;
      const li = document.createElement("li");
      li.className = "daily-step" + (i < current ? " done" : i === current ? " current" : "");
      const row = document.createElement(i === go ? "button" : "div");
      row.className = "daily-row";
      if (i === go) {
        row.type = "button";
        row.dataset.daily = "go";
        row.onclick = () => el("today-go").click();
      }
      const dot = document.createElement("span");
      dot.className = "daily-dot";
      dot.setAttribute("aria-hidden", "true");
      if (i < current) dot.appendChild(Icons.icon("check"));
      else dot.textContent = String(i + 1);
      // 7.4 §5: the step, then why — two lines, see .daily-step
      const txt = document.createElement("span");
      txt.className = "daily-txt";
      const what = document.createElement("span");
      what.className = "daily-what";
      what.textContent = dailyStepLabel(step, met);
      what.title = what.textContent;
      const why = document.createElement("span");
      why.className = "daily-why";
      why.textContent = dailyStepWhy(step);
      why.title = why.textContent;
      txt.append(what, why);
      row.append(dot, txt);
      if (i === go) {
        const arrow = document.createElement("span");
        arrow.className = "daily-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.appendChild(Icons.icon("chevron-right"));
        row.appendChild(arrow);
      }
      li.appendChild(row);
      ol.appendChild(li);
    });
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
    const fenOf = (p) => (p && p.fen) || null;
    if (step.kind === "review") return fenOf(puzzlesInCat("review").find((p) => p.fen));
    if (step.kind === "repdue") return fenOf(puzzlesInCat("repdue")[0]);
    if (step.kind === "mine") return fenOf(store.session.mines.find((p) => p.fen && !store.session.puzzleState.solved[p.id]));
    if (step.kind === "weak") return fenOf(ALL_PUZZLES.find((p) => p.cat === step.cat && p.fen && !store.session.puzzleState.solved[p.id]));
    if (step.kind === "motif") return fenOf(bookNow().find((p) => p.fen && !store.session.puzzleState.solved[p.id] && motifKeyOf(p) === step.motif));
    if (step.kind === "lesson") { const L = LESSONS[step.i]; return L ? L.fen0 : null; }
    return null;
  }

  /** The plan as it would start now: the steps, turned by 换一件事. */
  function planNow() {
    const steps = Planner.plan(dailySignals()).steps;
    const k = steps.length ? (store.session.todayTurn || 0) % steps.length : 0;
    return steps.slice(k).concat(steps.slice(0, k));
  }

  /**
   * 今天's hero card (9.0 S1): the one thing to do next, on a board — the
   * game still being played, else the plan's step (planner.js: the review
   * debt, your own blunder, the weakest kind, the next lesson, a game). Its
   * button starts the plan there, or goes on with it; 换一件事 offers the
   * next one. Advancing earned steps is judged on counter deltas
   * (planner.js), so this is safe on every session and game commit.
   */
  function syncDailyUI() {
    const title = el("today-hero-title"), meta = el("today-hero-meta"), go = el("today-go"), board = el("today-hero-board");
    if (!title || !go) return;
    const d = store.session.daily;
    if (d) {
      let after = Planner.snap(dailySnapSrc());
      while (d.i < d.steps.length && Planner.stepDone(d.steps[d.i], d.before, after)) {
        d.i++;
        d.before = after;
        after = Planner.snap(dailySnapSrc());
      }
      if (d.i >= d.steps.length) {
        store.session.daily = null;
        Progress.recordSession(store.session.progress, Date.now());
        saveProgress();
        const run = Progress.streak(store.session.progress, Date.now());
        toast(tdot(t("daily.done"), run >= 2 && tf("daily.streak", [run])));
      }
    }
    // the card is drawn only where it is seen: a game commit lands on every
    // move, and the live game's last move is a walk of its history (perf-e2e)
    if (store.ui.view !== "home") return;
    measureMinis(document.querySelectorAll(".mini-board"));
    if (coach()) COACH.real.renderFocus();
    const live = !store.session.todayPlanFirst ? liveGame() : null;
    const run = store.session.daily;
    const steps = run ? run.steps : planNow();
    const at = run ? run.i : 0;
    const paint = (fen, last, flip) => paintMini(board, fen || START, { last, flip, pieceSrc, set: store.ui.pieceSet });
    if (live) {
      setText(title, live.title);
      setText(meta, live.meta);
      setText(go, t("today.goGame"));
      paint(live.fen, live.last, live.flip);
      renderDailyPlan([], -1);
    } else if (!steps.length) {
      setText(title, t("daily.rest"));
      setText(meta, "");
      setText(go, t("train.puzzle"));
      paint(START);
      renderDailyPlan([], -1);
    } else {
      const met = goalsMet();
      setText(title, dailyStepLabel(steps[at], met));
      // a sitting under way keeps its 第 N 项; one not begun after the goals is extra
      setText(meta, tdot(dailyStepWhy(steps[at]), met && !run ? t("daily.extra") : steps.length > 1 && tf("daily.of", [at + 1, steps.length])));
      // 31.0 §3.3: and about how long what is left of it takes — a figure
      // beside the line, not more of the sentence (`.num`, as a count is)
      const mins = Planner.minutes(steps.slice(at));
      if (mins > 0) {
        const m = document.createElement("span");
        m.className = "num daily-min";
        m.textContent = tf("daily.minutes", [mins]);
        meta.append(" · ", m);
      }
      setText(go, t(run ? "today.goOn" : "today.go"));
      paint(stepFen(steps[at]));
      renderDailyPlan(steps, run ? at : -1, met);
    }
    avail(el("today-skip"), !!live || steps.length > 1);
  }

  /** 换一件事: from the game to the plan, or the plan's next step to the front. */
  function skipToday() {
    if (!store.session.todayPlanFirst && liveGame()) store.session.todayPlanFirst = true;
    else if (store.session.daily) {
      const d = store.session.daily;
      // the step goes to the end of the sitting, not out of it
      if (d.i < d.steps.length - 1) d.steps.push(d.steps.splice(d.i, 1)[0]);
    } else store.session.todayTurn = (store.session.todayTurn || 0) + 1;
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
      if (li >= 0) return dailyJump({ kind: "lesson", i: li });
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
      if (!store.session.daily) {
        const steps = planNow();
        if (!steps.length) { Shell.openTrain("puzzle"); return; }
        store.session.daily = { steps, i: 0, before: Planner.snap(dailySnapSrc()) };
        toast(tf("daily.begin", [steps.length]));
      }
      dailyJump(store.session.daily.steps[store.session.daily.i]);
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
