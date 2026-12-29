/**
 * 学习：零基础互动课程与名局阅读。
 *
 * The lesson runner — its state on disk, the task loop, the demos, the
 * engine-played drills and the side panel — and 6.0's classic-game reader.
 * Carved out of app.js in v8-0-plan F4 without a change in behaviour; the
 * data is still lessons.js / classics.js, the words come through
 * trainer/content.js.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createLessonsRunner()` (createLibraryUI's shape); nothing here reaches back
 * into app.js. 31.0: it is chunk-lessons.js — trainer/lessons-lazy.js keeps
 * the learning state, the course index, the endgame camp and the classics'
 * catalog in the first paint and hands them over as `d.core`.
 * @module trainer/lessons
 */
import { ChessEndgameRules } from "../endgame-rules.js";
import { noteSegments } from "../note-moves.js";
import { movesOf, outcome as miniOutcome, passed, reply as miniReply } from "./mini-game.js";

/** 29.0 M2: endgame slip detector for winning (≥+250 → ≤+60) and draw (≥-80 → ≤-250) goals. */
export function egSlipped(before, now, goal) {
  if (before == null || now == null) return false;
  return goal === "draw" ? (before >= -80 && now <= -250) : (before >= 250 && now <= 60);
}
export function createLessonsRunner(d) {
  // 31.0: the shared singletons and the core come from trainer/lessons-lazy.js
  const {
    Chess, ChessEngine, loadChunk, ChessDrills, explainMistake, explainText, causeShapes, ChessTree,
    ChessReview, ChessReviewGrade, tdot, ChessPlanner, hintReason,
  } = d;
  const { Adv, Body, LESSONS, loadLearnState, saveLearnState, Endgames, stopLearn, CLASSICS, More, classicText } = d.core;
  const {
    Audio2, BoardView, PROMO_NAMES, Persist, adoptHeaderResult, animateReply,
    checkNewAchievements, choosePromotion, clearPreview, clearSelection, contentField, cursorSquare,
    draw, el, gameLoadPgn, invalidateEngine, kingSquare, lessonText, moveSound, practiceLeft,
    resetClocks, sanHistory, selectSquare, setSideTab, store, sync, t, taskText, tf, toast,
    confirmNative, maybeEngineTurn, puzzleMotif, puzzlesInCat, saveSettings, startPuzzleAt, syncAutoFlip, goTheme,
    setViewIndex, pinLine,
  } = d;

  /** 25.4: `seg` is the segment to open (a relaunch into 学习 restores the saved one) */
  function startLearn(seg) {
    if (/^(endgame|classic)$/.test(seg)) return openSeg(seg);
    startLesson(courseLesson());
  }
  /** 26.0 F (review-24.0 L5): 课程 opens the lesson 今天 recommends — planner.js nextLesson, one rule for both */
  function courseLesson() {
    const ls = store.session.learnState, placed = store.session.puzzleState && store.session.puzzleState.placed;
    const i = ChessPlanner.nextLesson(LESSONS, ls, placed ? placed.r : null, d.isFirst());
    return i >= 0 ? i : Math.max(0, Math.min(ls.last || 0, LESSONS.length - 1));
  }
  /**
   * A new run's first token: past the run being left (or the last one
   * stopped), so an engine reply still in flight for it can never match —
   * a lesson started from an endgame used to begin at 0 again (M3 评审).
   */
  function carryToken() { return (store.session.learn ? store.session.learn.token : store.session.lastLearnToken || 0) + 1; }

  // --- 6.0: reading a classic game (v6-plan Q3.5) ----------------------------
  // A study is learn mode with no lesson: the main board holds the game, the
  // lesson pane holds the note for the move on the board, and every replay and
  // variation tool works as in a finished game. Nothing is graded.
  /** review-25.2: what deferOpen (below) is waiting for, and its run token */
  const waiting = { seg: null, run: -1 };
  function startClassic(i) {
    const c = CLASSICS[i];
    if (!c) return;
    // 42.0: the runs' tokens as stopLearn moves them, and the player's game stays put aside from one classic to the next
    const held = store.session.held;
    store.session.held = null; stopLearn(); store.session.held = held;
    invalidateEngine();
    clearPreview();
    // 9.0 S3: 名局 picks up at the game last opened
    store.session.learnState.cl = i;
    saveLearnState();
    const text = '[Event "' + c.event.replace(/"/g, "'") + '"]\n[White "' + c.white.replace(/"/g, "'") + '"]\n[Black "' + c.black.replace(/"/g, "'") + '"]\n[Date "' + c.year + '.??.??"]\n[Result "' + c.result + '"]\n\n' + c.pgn + " " + c.result + "\n";
    if (!d.Held.during(() => gameLoadPgn(text, { sloppy: true }))) { toast(t("msg.import.badPgn"), "fault"); return; }
    store.session.study = { ci: i };
    // the notes ride the tree as comments, so they show in the move list and
    // travel with an export (Q2.1)
    const tx = classicText(c);
    for (const n of c.notes || []) {
      const id = store.game.line[n.ply];
      if (id != null && store.game.tree) ChessTree.setComment(store.game.tree, id, tx.note(n.ply) || n.text);
    }
    store.game.resigned = null; store.game.drawAgreed = false; store.game.drawClaimed = null;
    adoptHeaderResult();
    store.game.imported = true;
    store.game.selection = null;
    store.game.viewIndex = 0;
    resetClocks();
    setSideTab("play", { top: true });
    store.commit("game", "action");
    sync();
  }
  /** A page's title, with what it is one of small over it (33.0; 42.0: 名局 too). */
  function headed(title, lead, name) {
    const small = document.createElement("span");
    small.className = "lt-lead";
    small.textContent = lead;
    const dot = document.createElement("span"); // for whoever reads it in one line
    dot.hidden = true;
    dot.textContent = lead && " · ";
    title.replaceChildren(small, dot, name);
  }
  const studyDrawn = { sig: "", p: null };
  function syncStudyUI() {
    const st = store.session.study;
    if (store.session.mode !== "learn" || !st) return;
    const c = CLASSICS[st.ci];
    if (!c) return;
    const tx = classicText(c);
    const title = document.getElementById("lesson-title");
    const body = document.getElementById("lesson-text");
    const task = document.getElementById("lesson-task");
    const prog = document.getElementById("learn-progress");
    if (prog) prog.textContent = ""; // 42.0: 读谱 beside it is lit already
    // 10.0 M0: the players are the line over the board; the card's title is
    // where the game was played
    if (title) { headed(title, String(c.year), tx.event); title.dataset.strip = tx.white + " – " + tx.black + " · " + c.year; }
    // 31.0 §4.3: a line being stepped is a pinned preview; anything that let
    // it go (Esc, a move, ← →) ends the line too
    const pv = store.ui.preview;
    if (st.line && !(pv && pv.kind === "pv" && store.ui.previewPinned)) st.line = null;
    const at = store.game.viewIndex;
    const sig = [st.ci, at, store.ui.langId, st.line ? st.line.k : -1].join("|");
    // drawn again only when it changed (a button rebuilt under the pointer
    // loses the click on WebKit, 7.6) or something else wrote the card
    if (body && (studyDrawn.sig !== sig || body.firstChild !== studyDrawn.p)) {
      body.replaceChildren();
      const p = document.createElement("p");
      studyDrawn.sig = sig;
      studyDrawn.p = p;
      if (at === 0) p.textContent = tf("study.intro", [c.eco, c.result]);
      else {
        const note = tx.note(at);
        const all = tf(note ? "study.ofNote" : "study.ofNoNote", [at, sanHistory()[at - 1] || "", note]);
        const cut = note ? all.lastIndexOf(note) : -1;
        if (cut < 0) p.textContent = all;
        else {
          p.append(all.slice(0, cut));
          noteInto(p, note, st);
          p.append(all.slice(cut + note.length));
        }
      }
      body.appendChild(p);
      // v8-4-plan T2: a game's own paragraph, before the first move
      if (at === 0 && tx.intro) { const q = document.createElement("p"); q.textContent = tx.intro; body.appendChild(q); }
      if (st.line) body.appendChild(lineControls(st));
    }
    if (task) { task.hidden = true; task.replaceChildren(); }
    // a classic being read has no tasks, so no progress dots
    const dots = el("lesson-dots");
    if (dots && dots.firstChild) { dots.replaceChildren(); delete dots.dataset.sig; }
    for (const id of ["lesson-restart", "lesson-demo", "lesson-practice", "lesson-next"]) {
      const b = document.getElementById(id);
      if (b) b.hidden = true;
    }
    renderCatalog();
  }

  /**
   * 31.0 §4.3: the note with its moves as buttons (note-moves.js) — the
   * game's own go to the last of them; a line the game did not take steps
   * on the board from its first move, a pinned preview, until 回到主线.
   */
  function noteInto(p, note, st) {
    for (const seg of noteSegments(note, sanHistory(), Chess)) {
      if (seg.sans == null) { p.append(seg.text); continue; }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "note-move" + (seg.main ? "" : " note-line");
      b.textContent = seg.text;
      b.title = t(seg.main ? "study.goMove" : "study.tryLine");
      if (seg.main) b.onclick = () => setViewIndex(seg.ply0 + seg.sans.length);
      else b.onclick = () => { st.line = { fen: seg.fen, sans: seg.sans, k: 0 }; pinLine(seg.fen, seg.sans, 0); syncStudyUI(); };
      p.appendChild(b);
    }
  }
  /** ◀ ▶ through the line, and 回到主线 */
  function lineControls(st) {
    const row = document.createElement("div");
    row.className = "lesson-controls fit-row study-line";
    const L = st.line;
    const step = (dk) => {
      L.k = Math.max(0, Math.min(L.sans.length - 1, L.k + dk));
      pinLine(L.fen, L.sans, L.k);
      syncStudyUI();
    };
    const mk = (key, fn, off) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tool-btn";
      b.textContent = t(key);
      b.disabled = !!off;
      b.onclick = fn;
      return b;
    };
    const said = document.createElement("span");
    said.className = "hint num";
    said.textContent = L.sans.slice(0, L.k + 1).join(" ");
    row.append(mk("study.linePrev", () => step(-1), L.k === 0), mk("study.lineNext", () => step(1), L.k >= L.sans.length - 1),
      mk("study.lineBack", () => { st.line = null; clearPreview(); syncStudyUI(); }), said);
    return row;
  }

  // v8-2-plan T3: 名局猜着 — the runner is a chunk (trainer/guess.js), made on
  // the first start; a run is `learn.gs`, so until then there is none to draw
  const Gs = { m: null };
  function startGuess(ci) {
    store.session.learnState.cl = ci;
    if (Gs.m) { store.session.learnRuns++; Gs.m.start(ci); return; }
    // review-25.2 §1: through deferOpen, as 名局's catalog is — the
    // chunk used to start the run on arrival whatever the player had opened
    // meanwhile (its opponent's moves and their timers with it), and a failed
    // load left 学习 empty after the default lesson had been superseded
    deferOpen("classic", (ok, fail) => loadChunk("chunk-guess.js", "createGuess").then((create) => {
      Gs.m = Gs.m || create(Object.assign({ tdot, Chess, Engine: ChessEngine, Review: ChessReview, Grade: ChessReviewGrade, CLASSICS, classicText, carryToken, startClassic, saveLearnState, explainMistake, explainText, causeShapes }, d));
      ok();
    }, fail), () => Gs.m.start(ci));
  }

  /**
   * review-25.2 §1: one rule for whatever 学习 opens after a chunk —
   * 名局's catalog, 名局猜着's runner, the endgame camp. Learned twice on
   * 名局 (#141, #142): the wait is a run of its own (a learnRuns token), so it
   * supersedes a lesson still waiting for its body, and anything the player
   * starts meanwhile supersedes it; a chunk that does not come opens the
   * lesson it superseded; and while it waits, learnSeg() names the segment
   * waited for, so the switch over the panel (shell.js paintTrain) does not
   * light 课程 and write it back as the saved segment.
   * @param {string} seg what is being opened: "classic" or "endgame"
   * @param {(ok: Function, fail: Function) => void} when calls one of the two once
   * @param {Function} open what to open once it is in
   */
  function deferOpen(seg, when, open) {
    const my = ++store.session.learnRuns;
    Object.assign(waiting, { seg, run: my });
    const still = () => my === store.session.learnRuns && store.session.mode === "learn";
    // a failed chunk opens the lesson only when nothing is open: a hot switch
    // from a lesson keeps that lesson, at the step it was on (25.4)
    when(() => { if (still()) { open(); sync(); } }, () => { if (still()) { store.session.learnRuns++; if (!boardSeg()) startLearn(); sync(); } });
  }
  /** the segment a deferOpen is still waiting for, if nothing has superseded it */
  function pendingSeg() { return waiting.run === store.session.learnRuns && store.session.mode === "learn" ? waiting.seg : null; }

  // --- 9.0 S3: 训练's segments ------------------------------------------------

  /** The segment of what is on the board: 课程, 残局 or 名局 (null when nothing is). */
  function boardSeg() {
    const l = store.session.learn;
    if (store.session.study || (l && l.gs)) return "classic";
    return l ? (l.eg ? "endgame" : "course") : null;
  }
  /**
   * 学习's segment: the one a load is waiting for first — a hot switch from a
   * lesson on the board is that switch, not the lesson it is leaving (25.4) —
   * else what is on the board; null outside 学习, or when neither says
   * (shell.js then keeps the saved segment rather than writing 课程 over it).
   */
  function learnSeg() {
    if (store.session.mode !== "learn") return null;
    return pendingSeg() || boardSeg();
  }
  /** Read a classic, or guess it: 名局's one switch (store.ui.classicMode). */
  const guessing = () => store.ui.classicMode === "guess";
  /** Open classic `ci` the way the switch says. */
  // 25.2: the catalog is a chunk; opened before it is in, the game opens on its arrival
  function openClassic(ci) {
    // opened on arrival — deferOpen's rule (#141, #142)
    if (!More.ready()) { deferOpen("classic", More.whenReady, () => openClassic(ci)); return; }
    const i = Math.max(0, Math.min(ci, CLASSICS.length - 1));
    if (guessing()) startGuess(i); else startClassic(i);
  }
  /**
   * Into segment `seg` (学习 is on): where the player left it — the lesson
   * bookmarked, the endgame last opened (or the first not done), the
   * classic last opened.
   */
  function openSeg(seg) {
    // 25.2: "already there" needs something open — while a classic waits for its
    // chunk nothing is, learnSeg() reads 课程, and 课程 has to start a lesson (Codex on #142)
    if (seg === learnSeg() && (store.session.learn || store.session.study)) return;
    // 25.4: back to what is on the board while a switch away is still loading —
    // the wait is called off, and the lesson stays where it was
    if (pendingSeg() && seg === boardSeg()) store.session.learnRuns++;
    else if (seg === "course") startLesson(courseLesson());
    else if (seg === "endgame") {
      // review-25.2 §1: deferOpen's rule — a lesson picked while the
      // camp was loading was taken over by it on arrival
      const resume = () => { const id = Endgames.resumeId(); if (id) startEndgame(id); };
      // (and on to the sync below, which paints the switch on 残局 while it waits)
      if (Endgames.ready()) resume(); else deferOpen("endgame", Endgames.whenReady, resume);
    } else if (seg === "classic") openClassic(store.session.learnState.cl || 0);
    sync();
  }

  function curLesson() { const l = store.session.learn; return (l.gs && Gs.m.lesson()) || (l.eg && Endgames.lesson(l.eg)) || LESSONS[l.li]; }
  function curTask() { return curLesson().tasks[store.session.learn.ti]; }

  function startLesson(i, stand) {
    if (!LESSONS[i]) return;
    store.session.study = null; d.Held.back();
    // (an advanced lesson still wanted is called off by the learnRuns token)
    if (!stand) { store.session.learnState.last = i; saveLearnState(); }
    // an advanced lesson before its chunk: opened when it arrives; meanwhile,
    // and if it never does (lessons-adv.js), the nearest lesson before it
    // stands in, so 学习 is not a blank page — the bookmark stays (M2 review)
    // 25.4: by learnRuns, as deferOpen — a switch to 残局 or 名局 meanwhile
    // is not taken back when the chunk comes; the stand-in shares the token
    if (!LESSONS[i].n) {
      const my = ++store.session.learnRuns;
      // 31.0 (P3): still in 学习 too — a switch out does not always bump the token first
      Adv.want(i, () => my === store.session.learnRuns && store.session.mode === "learn");
      if (!store.session.learn) startLesson(Body.lessons.length - 1, true);
      return;
    }
    // 14.0 E: parts 1–2's bodies are a chunk too — the first lesson opened
    // waits for it, unless another run starts meanwhile (an endgame, a classic)
    const my = stand ? store.session.learnRuns : ++store.session.learnRuns;
    if (!Body.ready()) { Body.want(() => { if (my === store.session.learnRuns && store.session.mode === "learn") { startLesson(i, stand); sync(); } }); return; }
    // 14.0 A3: the step it was left at, when it is this lesson's (a relaunch, or the lesson opened again)
    const at = store.session.learnState.at, ti0 = at && at.id === LESSONS[i].id && at.ti < LESSONS[i].tasks.length ? at.ti : 0;
    store.session.learn = { li: i, ti: ti0, g: null, stars: new Set(), tapStep: 0, last: null, done: false, engineBusy: false, token: carryToken(), misses: 0, helpOn: false, helpArrow: null, helpPiece: null, flash: null, demoing: false, wantDemo: false };
    startLearnTask();
  }

  /** v8-1-plan T2: open endgame `id` of the camp (learn mode must be on) */
  function startEndgame(id) {
    if (!Endgames.lesson(id)) return;
    store.session.learnRuns++;
    // 9.0 S3: 残局 picks up at the one last opened
    Endgames.state().last = id;
    saveLearnState();
    const li = store.session.learn ? store.session.learn.li : store.session.learnState.last || 0;
    store.session.study = null; d.Held.back();
    // the token carries on from the run being left: an engine reply still in
    // flight for it must not match the new run's first token
    store.session.learn = { li, eg: id, ti: 0, g: null, stars: new Set(), tapStep: 0, last: null, done: false, engineBusy: false, token: carryToken(), misses: 0, helpOn: false, helpArrow: null, helpPiece: null, flash: null, demoing: false, wantDemo: false };
    startLearnTask();
  }

  /** 32.0: 朗读, where it is on — what the line under the board asks for, this tap's square and all. */
  function sayTask() {
    const lr = store.session.learn, tx = taskText(curLesson(), lr.ti);
    if (d.said) d.said(curTask().type === "tap" ? tx.step(lr.tapStep) : tx.prompt, true);
  }

  function startLearnTask() {
    if (store.session.learn.gs) { Gs.m.restart(); return; }
    const task = curTask(), held = store.session.learn.held;
    store.session.learn.held = null;
    store.session.learn.token++;
    BoardView.cancelAnim();
    store.session.learn.g = new Chess(task.fen);
    store.session.learn.stars = new Set(task.stars || []);
    store.session.learn.tapStep = 0;
    store.session.learn.last = null;
    store.session.learn.done = false;
    store.session.learn.engineBusy = false;
    store.session.learn.misses = 0;
    store.session.learn.helpOn = false;
    store.session.learn.helpArrow = null;
    store.session.learn.helpPiece = null;
    store.session.learn.flash = null;
    store.session.learn.demoing = false;
    // T2: what the engine starts with (a new queen is the defence failing),
    // and whether this try leaned on undo or the hint (→ the review queue)
    store.session.learn.egStart = task.eg ? ChessEndgameRules.startOf(store.session.learn.g) : null;
    store.session.learn.egHelped = false;
    store.session.learn.slip = null;
    store.session.learn.slipShapes = null;
    store.session.learn.egVal = null;
    if (task.eg) egValue(store.session.learn.g, store.session.learn.token).then((v) => { if (v != null) store.session.learn.egVal = v; });
    store.game.selection = null;
    sayTask();
    // 27.0 (review-26.0 §5.2): try first — the solution plays only when asked
    // for (演示) or after a second miss (learnRegisterMiss), never on entry
    if (store.session.learn.wantDemo && canDemo(task)) {
      store.session.learn.wantDemo = false;
      runLessonDemo();
      return;
    }
    sync();
    // W4: a square tapped in the pause before this task counts for it
    if (held && task.type === "tap") learnClick(held);
  }

  function canDemo(task) { return !!task.solution && (task.type === "stars" || task.type === "move"); }
  /** Auto-play the task's solution as a demo; any board click skips. */
  function runLessonDemo() {
    const task = curTask();
    const sol = task.solution;
    store.session.learn.demoing = true;
    const token = store.session.learn.token;
    let i = 0;
    toast(t("lm.demoIntro"));
    store.commit("session", "sync");
    const step = () => {
      if (!store.session.learn || store.session.learn.token !== token) return;
      if (i >= sol.length) {
        setTimeout(() => {
          if (!store.session.learn || store.session.learn.token !== token) return;
          endLessonDemo();
        }, 800);
        return;
      }
      const s = sol[i++];
      const g = store.session.learn.g;
      const mv = /^[a-h][1-8][a-h][1-8]$/.test(s)
        ? g.move({ from: s.slice(0, 2), to: s.slice(2, 4), promotion: "q" })
        : g.move(s);
      if (!mv) { endLessonDemo(); return; }
      store.session.learn.last = { from: mv.from, to: mv.to };
      if (task.type === "stars") {
        if (store.session.learn.stars.has(mv.to)) store.session.learn.stars.delete(mv.to);
        // hand the turn back, exactly like real star play
        const f = g.fen().split(" ");
        f[1] = "w"; f[3] = "-";
        store.session.learn.g = new Chess(f.join(" "));
      }
      Audio2.playMove("w");
      sync();
      setTimeout(step, 800);
    };
    setTimeout(step, 700);
  }

  function endLessonDemo() {
    const task = curTask();
    store.session.learn.demoing = false;
    store.session.learn.g = new Chess(task.fen);
    store.session.learn.stars = new Set(task.stars || []);
    store.session.learn.last = null;
    store.game.selection = null;
    sync();
    toast(t("lm.yourTurn"), "fix");
  }

  function skipLessonDemo() {
    store.session.learn.token++; // kill the pending demo timers
    endLessonDemo();
  }

  function learnModel() {
    if (store.session.learn.gs) return Gs.m.model();
    const g = store.session.learn.g;
    const task = curTask();
    let stars = Array.from(store.session.learn.stars);
    // stuck-help: after repeated misses, highlight the tap answer with stars
    if (store.session.learn.helpOn && task.type === "tap" && store.session.learn.tapStep < task.steps.length) {
      stars = task.steps[store.session.learn.tapStep].squares;
    }
    const hp = store.session.learn.helpPiece;
    const ss = store.session.learn.slipShapes;
    const arrows = ss && ss.arrows ? ss.arrows.slice() : [];
    const circles = ss && ss.circles ? ss.circles.slice() : [];
    if (hp && !store.session.learn.helpArrow && hp.fen === g.fen()) circles.push({ sq: hp.from, color: "G" });
    const shapes = arrows.length || circles.length ? { arrows, circles } : undefined;
    return {
      position: g.board(),
      flipped: false, // lessons are authored from the white side
      selected: store.game.selection ? store.game.selection.sq : null,
      legalTargets: store.game.selection ? store.game.selection.targets : [],
      lastMove: store.session.learn.last,
      checkSquare: g.in_check() ? kingSquare(g, g.turn()) : null,
      mated: g.in_checkmate(),
      // v8-0-plan A5: while the success flash is up, or the lesson is done,
      // a mate that completed the task is not lit in the check's red
      success: !!(store.session.learn.flash || store.session.learn.done),
      hintMove: store.session.learn.helpArrow,
      shapes,
      flashSquare: store.session.learn.flash,
      stars,
      cursor: cursorSquare(),
      // the drag is part of the picture, not a thing pushed in beforehand
      drag: store.ui.dragging,
    };
  }

  /**
   * Two misses on the same task → the answer: the solution's demo where the
   * task has one, then its arrow (stars for taps). 27.0: the one rule for
   * the demo besides 演示 — no task plays it on entry any more.
   */
  function learnRegisterMiss() {
    const lr = store.session.learn;
    lr.misses++;
    if (lr.misses < 2 || lr.helpOn) return;
    lr.helpOn = true;
    // 19.0 T4: the answer was given — not yet learnt; 27.0 (W6): by the app, not asked for
    lr.shown = lr.shown || "miss";
    const task = curTask();
    if (task.type === "move" && task.solution && task.solution.length) {
      try {
        const probe = new Chess(task.fen);
        const mv = probe.move(task.solution[0]);
        if (mv) store.session.learn.helpArrow = { from: mv.from, to: mv.to };
      } catch (_) {}
    }
    if (canDemo(task)) { runLessonDemo(); return; }
    toast(t("lm.answerShown"), "fix");
    store.commit("session", "sync");
  }

  function learnFlash(sq) {
    store.session.learn.flash = sq;
    draw();
    const token = store.session.learn.token;
    setTimeout(() => {
      if (store.session.learn && store.session.learn.token === token && store.session.learn.flash === sq) { store.session.learn.flash = null; draw(); }
    }, 380);
  }

  /** Where in the lesson a word of feedback belongs: this task, this tap. */
  // 25.0 (review-24.0 N2): a finished lesson is a step of its own — the last task's slip does not stand under 「完成！」
  const fbAt = (lr) => lr.ti + ":" + (lr.tapStep || 0) + (lr.done ? ":done" : "");
  /**
   * 22.0 A3: a wrong try is answered beside the task it was a try at. The
   * answer used to be a toast under the board, half a screen from the task
   * card, so a learner looked in two places to read one exchange. Where the
   * card is out of sight (the panel shut, the narrow window's sheet down)
   * the toast still says it.
   */
  function nudge(msg) {
    const lr = store.session.learn, task = document.getElementById("lesson-task");
    const r = task && task.offsetParent ? task.getBoundingClientRect() : null;
    const view = document.defaultView;
    if (!lr || !r || r.bottom <= 0 || r.top >= (view ? view.innerHeight : 0)) { toast(msg, "fix"); return; }
    lr.fb = { msg, at: fbAt(lr) };
    const fb = document.getElementById("lesson-fb");
    if (!fb) return;
    // 23.0 (review-22.0 §3.1-10): the same slip twice left the live region's
    // text unchanged, and a screen reader says nothing for an unchanged text —
    // emptied first, the second slip is announced like the first
    const again = fb.textContent === msg && !fb.hidden;
    fb.hidden = false;
    if (!again) { fb.textContent = msg; return; }
    fb.textContent = "";
    (view && view.requestAnimationFrame ? view.requestAnimationFrame.bind(view) : (f) => setTimeout(f, 16))(() => { fb.textContent = msg; });
  }

  function learnTaskText() {
    if (store.session.learn.gs) return Gs.m.task();
    const task = curTask();
    if (store.session.learn.demoing) return t("lm.demoing");
    if (store.session.learn.slip) return store.session.learn.slip;
    if (store.session.learn.done && store.session.learn.eg) return tf("lm.doneThen", [t(Endgames.next(store.session.learn.eg) ? "eg.tapNext" : "eg.allDone")]);
    if (store.session.learn.done && store.session.learn.shown && !store.session.learnState.done[curLesson().id]) return tf("lm.notYetTask", [t("lm.seen." + store.session.learn.shown)]);
    if (store.session.learn.done) return tf("lm.doneThen", [t(store.session.learn.li + 1 < LESSONS.length ? "lm.tapNext" : "lm.allDone")]);
    const tx = taskText(curLesson(), store.session.learn.ti);
    if (task.type === "tap") return tf("lm.tapOf", [tx.step(store.session.learn.tapStep), store.session.learn.tapStep + 1, task.steps.length]);
    if (task.type === "drill" && store.session.learn.engineBusy) return t("lm.sparThinking");
    // tx, not task: reading the prompt straight off the lesson showed every
    // move/stars/drill task in Chinese to English readers — the translations
    // were sitting in lessons-en.js unused, and only the tap tasks (which go
    // through tx.step above) ever looked translated
    return tx.prompt;
  }

  function learnClick(sq) {
    if (store.session.learn && store.session.learn.gs) { Gs.m.click(sq); return; }
    if (!store.session.learn || store.session.learn.done) return;
    // 27.0 (review-26.0 W4): between tasks the board is the last one's — a
    // click is held for the next task, not judged against this picture
    if (store.session.learn.held != null) { store.session.learn.held = sq; return; }
    if (store.session.learn.demoing) { skipLessonDemo(); return; }
    const task = curTask();
    if (task.type === "tap") {
      if (task.steps[store.session.learn.tapStep].squares.includes(sq)) {
        store.session.learn.tapStep++;
        store.session.learn.helpOn = false;
        store.session.learn.misses = 0;
        Audio2.playStar();
        learnFlash(sq);
        if (store.session.learn.tapStep >= task.steps.length) learnTaskDone();
        else { sayTask(); sync(); }
      } else {
        // the localised tip, not the authored one — same reason as learnTaskText
        nudge(tf("lm.wrongSquare", [taskText(curLesson(), store.session.learn.ti).step(store.session.learn.tapStep)]));
        learnRegisterMiss();
      }
      return;
    }
    if ((task.type === "drill" || task.type === "mini") && store.session.learn.engineBusy) return;
    const g = store.session.learn.g;
    // 27.0 (Codex on #147): a stars board is a lone piece walking, and chess.js
    // calls king + bishop / knight / nothing against a king a finished game
    // (insufficient material) — seven of the course's star tasks, the new
    // first move in lesson 2 among them. Up to 26.0 the opening demo walked
    // them; with try-first a click here was the only way on, and it did nothing
    if (g.game_over() && task.type !== "stars") return;
    const piece = g.get(sq);
    if (store.game.selection && store.game.selection.targets.includes(sq)) {
      const from = store.game.selection.sq;
      const vmv = g.moves({ square: from, verbose: true }).find((m) => m.to === sq);
      if (vmv && vmv.promotion) {
        choosePromotion(g.turn(), sq).then((p) => { if (p) learnMove(from, sq, p); });
        return;
      }
      learnMove(from, sq, "q");
      return;
    }
    if (piece && piece.color === "w" && g.turn() === "w" && (!task.only || task.only.includes(piece.type))) {
      selectSquare(sq, g.moves({ square: sq, verbose: true }).map((m) => m.to));
      return;
    }
    if (task.only && piece && piece.color === "w" && !task.only.includes(piece.type)) {
      nudge(tf("lm.onlyPiece", [[...task.only].map((k) => PIECE_NAMES[k]).join(" / ")]));
      return;
    }
    clearSelection();
  }

  const PIECE_NAMES = new Proxy({}, { get: (_, k) => t("piece." + String(k)) });

  function learnRetryTask(msg) {
    // T2: a camp position that went wrong joins the review queue (srs.js)
    const eg = store.session.learn.eg;
    if (eg) Endgames.record(eg, false, false);
    nudge(eg ? tf("lm.tip2", [msg, t("eg.queued")]) : msg);
    const token = store.session.learn.token;
    setTimeout(() => { if (store.session.learn && store.session.learn.token === token) startLearnTask(); }, 1400);
  }

  function learnMove(from, to, promotion) {
    const task = curTask();
    const g = store.session.learn.g;
    const mv = g.move({ from, to, promotion });
    if (!mv) return;
    store.game.selection = null;
    store.session.learn.last = { from: mv.from, to: mv.to };
    store.session.learn.helpArrow = null;
    store.session.learn.helpPiece = null;
    BoardView.cancelAnim(); // the student's own move — see animateReply
    moveSound(mv, g);
    if (task.type === "stars") {
      if (store.session.learn.stars.has(mv.to)) {
        store.session.learn.stars.delete(mv.to);
        Audio2.playStar();
        learnFlash(mv.to);
      }
      if (store.session.learn.stars.size === 0) { learnTaskDone(); return; }
      // hand the turn straight back to the student — the opponent never replies
      const f = g.fen().split(" ");
      f[1] = "w"; f[3] = "-";
      store.session.learn.g = new Chess(f.join(" "));
      sync();
      return;
    }
    if (task.type === "move") {
      const okByGoal =
        task.goal === "any" ? true :
        task.goal === "check" ? g.in_check() :
        task.goal === "mate" ? g.in_checkmate() :
        task.goal === "castle-k" ? mv.flags.includes("k") :
        task.goal === "castle-q" ? mv.flags.includes("q") :
        task.goal === "ep" ? mv.flags.includes("e") :
        task.goal === "promote" ? !!mv.promotion :
        task.goal === "capture" ? (mv.to === task.target && !!mv.captured) :
        task.goal === "one-of" ? (Array.isArray(task.accept) && task.accept.includes(mv.san)) :
        // safe: the moved piece cannot be captured by any reply
        task.goal === "safe" ? !g.moves({ verbose: true }).some((m) => m.to === mv.to) :
        task.goal === "draw-insufficient" ? g.insufficient_material() : false;
      if (okByGoal) {
        if (mv.promotion) toast(tf("mm.promoted", [PROMO_NAMES[mv.promotion]]));
        learnTaskDone();
        return;
      }
      if (task.failOnStalemate && g.in_stalemate()) {
        sync();
        learnRetryTask(t("lm.stalemateFail"));
        return;
      }
      const why = moveFact(g, mv, task); // read before the move is taken back
      g.undo();
      store.session.learn.last = null;
      // 28.0 M2 (Option A): on the first miss, state only board facts plus a
      // non-spoiling direction nudge; hold the authored retry hint (which
      // often names the exact square/move) until the second miss / reveal.
      // A capture task's hint still only applies when the move captured (25.0 N4).
      const firstMiss = store.session.learn.misses === 0;
      const authored = (task.goal === "capture" && !mv.captured ? null : taskText(curLesson(), store.session.learn.ti).retry) || t("lm.retry");
      const own = firstMiss ? nonSpoilerNudge(task) : authored;
      nudge(tdot(why, own));
      learnRegisterMiss();
      // 25.4 (design-constraints §8): where the goal says nothing about the
      // move, the board may — what it walks into, in the review's words
      if (!why) { const lr = store.session.learn, n = lr.misses; whyOf(g.fen(), mv.san, lr, () => lr.misses === n, (s) => { if (s) nudge(tdot(s, own)); }); }
      sync();
      return;
    }
    if (task.type === "mini") { sync(); miniAfter(mv); return; }
    if (task.type === "drill") {
      if (task.winOn === "promote" && mv.promotion) {
        toast(t("lm.promoWin"));
        learnTaskDone();
        return;
      }
      sync();
      const done = drillOutcome(g, task);
      if (done === "win") { learnTaskDone(); return; }
      if (done) { learnRetryTask(done); return; }
      if (task.eg) { egSlipCheck(g, task); return; }
      learnEngineReply();
    }
  }

  /**
   * 32.0: a small game goes on after `mv` — over, or the other side's turn
   * (trainer/mini-game.js). `lr.miniLost` counts the losses in this lesson:
   * the opponent plays more loosely after each, until it is beaten.
   */
  const MINI_FAIL = { queened: "lm.mini.queened", lost: "lm.mini.lost", stuck: "lm.mini.stuck" };
  function miniAfter(mv) {
    const lr = store.session.learn, task = curTask(), token = lr.token;
    const o = miniOutcome(Chess, lr.g, task, mv);
    if (o === "win") { learnTaskDone(); return; }
    if (o) { if (o !== "stuck") lr.miniLost = (lr.miniLost || 0) + 1; learnRetryTask(t(MINI_FAIL[o])); return; }
    if (lr.g.turn() === "w") {
      // nothing of yours can move: the turn goes over (never while in check)
      if (movesOf(lr.g, task.only).length || lr.g.in_check()) return;
      lr.g = passed(Chess, lr.g);
    }
    lr.engineBusy = true;
    setTimeout(() => {
      if (store.session.learn !== lr || lr.token !== token) return;
      lr.engineBusy = false;
      const m = miniReply(Chess, lr.g, task, lr.miniLost);
      const played = m && lr.g.move(m);
      if (played) {
        lr.last = { from: played.from, to: played.to };
        animateReply(played);
        moveSound(played, lr.g);
      } else lr.g = passed(Chess, lr.g);
      store.commit("session", "sync");
      miniAfter(played);
    }, 450);
  }

  /** 28.0 M2: non-spoiling direction nudge by task goal for the first miss. */
  function nonSpoilerNudge(task) {
    const g = task && task.goal;
    if (g === "check") return t("lm.nudge.check");
    if (g === "mate") return t("lm.nudge.mate");
    if (g === "castle-k" || g === "castle-q") return t("lm.nudge.castle");
    if (g === "ep") return t("lm.nudge.ep");
    if (g === "promote") return t("lm.nudge.promote");
    if (g === "capture") return t("lm.nudge.capture");
    if (g === "safe") return t("lm.nudge.safe");
    return t("lm.retry");
  }

  /**
   * 24.0 (review-23.0 W13, B3): what the move you made did, for the goals a
   * position can answer by itself — before the lesson's own retry hint, which
   * is about the task, not about your move. 「Nd6 没有将军」, 「Rxe5 之后对方可以
   * 走 Bxe5 吃掉它」. "" for the goals it cannot (one-of: a list of good moves).
   * `g` is the position after `mv`.
   */
  function moveFact(g, mv, task) {
    if (task.goal === "check" || task.goal === "mate") {
      if (!g.in_check()) return tf("lm.why.noCheck", [mv.san]);
      if (task.goal === "mate" && !g.in_checkmate()) return tf("lm.why.escapes", [mv.san, g.moves()[0]]);
      return "";
    }
    if (task.goal === "capture") {
      if (!mv.captured) return tf("lm.why.noCapture", [mv.san]);
      return mv.to !== task.target ? tf("lm.why.wrongTarget", [mv.san, task.target]) : "";
    }
    if (task.goal === "safe") {
      const hit = g.moves({ verbose: true }).find((m) => m.to === mv.to);
      return hit ? tf("lm.why.hangs", [mv.san, hit.san]) : "";
    }
    return "";
  }

  /**
   * 19.0 T3 / 29.0 M2: the move that gives the result away is named when it is
   * made — for both winning and defensive-draw endgames — with red refutation
   * shapes on the board.
   */
  const EG_BUDGET = 300;
  /** the position before the last move, as a game of its own */
  function undoneCopy(g, fen) { const c = new Chess(fen); for (const m of g.history({ verbose: true }).slice(0, -1)) c.move(m); return c; }
  function egValue(g, token) {
    if (!ChessEngine || !ChessEngine.analyze) return Promise.resolve(null);
    const fen = g.fen();
    return ChessEngine.analyze(fen, EG_BUDGET).then((r) => {
      if (!r || !store.session.learn || store.session.learn.token !== token) return null;
      const v = r.mate != null ? (r.mate > 0 ? 10000 : -10000) : r.cp;
      return v == null ? null : (r.turn === "w" ? v : -v);
    }, () => null);
  }
  /**
   * 25.4 / 29.0 M2: why `san` from `fen` went wrong — explain.js's sentence
   * plus red causeShapes, read off the engine's line after it.
   */
  function whyOf(fen, san, lr, still, say) {
    const g = new Chess(fen), tok = lr.token;
    if (!g.move(san)) return;
    ChessEngine.analyze(g.fen(), EG_BUDGET).then((r) => {
      const ex = r && explainMistake({ fen, played: san, line: r.pv }, Chess);
      const s = ex ? explainText(ex, t) : "";
      const sh = ex ? causeShapes(ex, fen, Chess) : null;
      if ((s || (sh && (sh.arrows.length || sh.circles.length))) && store.session.learn === lr && lr.token === tok && still()) {
        say(s, sh);
      }
    }, () => {});
  }
  function immediateDrawRefute(g, start) {
    for (const m of g.moves({ verbose: true })) {
      const c = new Chess(g.fen());
      c.move(m);
      const o = ChessEndgameRules.outcome(c, "draw", start);
      if (o && !o.ok) return true;
    }
    return false;
  }
  function egSlipCheck(g, task) {
    const lr = store.session.learn, token = lr.token;
    const beforeP = lr.egVal != null ? Promise.resolve(lr.egVal) : egValue(undoneCopy(g, task.fen), token);
    Promise.all([beforeP, egValue(g, token)]).then(([before, now]) => {
      if (!store.session.learn || store.session.learn.token !== token) return;
      const slipped = egSlipped(before, now, task.goal) && !(task.goal === "draw" && immediateDrawRefute(g, lr.egStart));
      if (!slipped) { if (now != null) lr.egVal = now; learnEngineReply(); return; }
      const rule = (curLesson().text || [])[0] || "";
      const isDraw = task.goal === "draw";
      const slipKey = isDraw ? "eg.slipDraw" : "eg.slipWin";
      const whyKey = isDraw ? "eg.slipDrawWhy" : "eg.slipWhy";
      lr.slip = tf("eg.slip", [t(slipKey), rule]);
      lr.slipShapes = null;
      lr.egHelped = true; // a try that needed the stop is not a clean one
      toast(t(slipKey), "fix");
      sync();
      whyOf(undoneCopy(g, task.fen).fen(), g.history().pop(), lr, () => !!lr.slip, (s, sh) => {
        if (s) lr.slip = tf("eg.slip", [tf(whyKey, [s]), rule]);
        if (sh && (sh.arrows.length || sh.circles.length)) lr.slipShapes = sh;
        sync();
      });
    });
  }

  /**
   * How a drill position stands after a move.
   * @returns {"win"|string|null} "win", a retry message, or null to play on.
   * Defensive drills (`winOn: "draw"`) invert the usual verdict: reaching a
   * draw *is* the goal, and being mated is the failure.
   */
  const EG_FAIL = { mated: "lm.mated", stalemate: "lm.stalemated", draw: "lm.drawn", material: "lm.lostMaterial", queened: "lm.blackQueened" };
  function drillOutcome(g, task) {
    // What happened, then what to do about it: the outcome names the result and
    // `drillAdvice()` reads the technique that was missing off the position.
    // Where it has nothing certain to say the plain outcome stands alone. 缺陷 26.
    const say = (key, goal, how) => {
      const tip = ChessDrills.drillAdvice(g, goal, how);
      return tip ? tf("lm.tip2", [t(key), t(tip)]) : t(key);
    };
    if (task.eg) {
      // v8-1-plan T2: the camp's own rules (endgame-rules.js), one table for
      // the app and for test-endgames.mjs
      const r = ChessEndgameRules.outcome(g, task.goal, store.session.learn.egStart);
      if (!r) return null;
      if (r.ok) return "win";
      return t(EG_FAIL[r.how] || "lm.drawn");
    }
    if (task.winOn === "draw") {
      if (g.in_checkmate()) return say("lm.mateDefLost", "draw", "mated");
      if (g.game_over()) return "win"; // stalemate / 50-move / insufficient
      // black queening means the defence has already collapsed
      for (const row of g.board()) for (const p of row) {
        if (p && p.color === "b" && p.type === "q") return say("lm.blackQueened", "draw", "queened");
      }
      return null;
    }
    if (g.in_checkmate()) return g.turn() === "b" ? "win" : say("lm.mated", "win", "mated");
    if (g.game_over()) {
      return g.in_stalemate()
        ? say("lm.stalemated", "win", "stalemate")
        : say("lm.drawn", "win", "draw");
    }
    return null;
  }

  /** White still has winning material for this drill (health check). */
  function learnHasHeavy(g) {
    for (const row of g.board()) for (const p of row) {
      if (p && p.color === "w" && (p.type === "q" || p.type === "r" || p.type === "p")) return true;
    }
    return false;
  }

  async function learnEngineReply() {
    if (!ChessEngine) { toast(t("lm.noEngine"), "fault"); return; }
    const g = store.session.learn.g;
    const token = store.session.learn.token;
    // drills default to the weakest tier: the sparring partner is there to
    // teach the technique, not to punish a beginner with perfect defense
    const tier = curTask().engine || "beginner";
    store.session.learn.engineBusy = true;
    store.commit("session", "sync");
    let mv = null;
    try { mv = await ChessEngine.bestMove(g.fen(), tier); } catch (_) {}
    if (!store.session.learn || token !== store.session.learn.token) return;
    store.session.learn.engineBusy = false;
    if (mv) {
      const played = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion || "q" });
      if (played) {
        store.session.learn.last = { from: played.from, to: played.to };
        animateReply(played);
        moveSound(played, g);
      }
    }
    const task = curTask();
    const done = drillOutcome(g, task);
    if (done === "win") { sync(); learnTaskDone(); return; }
    if (done) { sync(); learnRetryTask(done); return; }
    // attacking drills need the material that makes the win possible; the
    // defensive one is *expected* to be down material, so skip the check
    if (task.winOn !== "draw" && !task.eg && !learnHasHeavy(g)) {
      store.commit("session", "sync");
      learnRetryTask(t("lm.lostMaterial"));
      return;
    }
    store.commit("session", "sync");
  }

  /** Drill-only: take back the last white move (and the engine reply with it). */
  function learnUndo() {
    if (!store.session.learn || store.session.learn.done || store.session.learn.held != null || curTask().type !== "drill") return;
    const g = store.session.learn.g;
    if (!g.history().length) return;
    store.session.learn.token++; // drop any in-flight engine reply
    store.session.learn.engineBusy = false;
    store.session.learn.egHelped = true; // T2: a taken-back try is not a clean one
    store.session.learn.slip = null;
    store.session.learn.slipShapes = null;
    if (ChessEngine) ChessEngine.cancel();
    g.undo();
    if (g.history().length && g.turn() !== "w") g.undo();
    store.session.learn.last = null;
    store.session.learn.helpArrow = null;
    store.session.learn.helpPiece = null;
    store.game.selection = null;
    sync();
  }

  /** Drill-only engine hint: two-step (28.0 M1), matching play-hint & puzzle-hint. */
  async function learnHint() {
    if (!store.session.learn || store.session.learn.done || curTask().type !== "drill" || store.session.learn.engineBusy) return;
    if (!ChessEngine) { toast(t("msg.engine.unavailable"), "fault"); return; }
    const g = store.session.learn.g;
    if (g.game_over() || g.turn() !== "w") return;
    if (store.session.hintPending) return;
    const lr = store.session.learn, sig = g.fen();
    if (lr.helpPiece && lr.helpPiece.fen === sig && !lr.helpArrow) {
      const p = lr.helpPiece;
      lr.helpPiece = null;
      lr.helpArrow = { from: p.from, to: p.to };
      store.commit("session", "sync");
      toast(tdot(t("chrome.hint"), p.san, p.why2));
      return;
    }
    const token = lr.token;
    store.session.hintPending = true;
    store.commit("session", "sync");
    let e = null;
    try { e = await ChessEngine.analyze(sig, 400); } catch (_) {}
    store.session.hintPending = false;
    if (!store.session.learn || token !== store.session.learn.token || store.session.learn.g.fen() !== sig) { sync(); return; }
    if (!e || !e.best) { sync(); toast(t("msg.engine.noHint"), "fault"); return; }
    const from = e.best.slice(0, 2), to = e.best.slice(2, 4);
    const probe = new Chess(sig);
    const mv = probe.move({ from, to, promotion: e.best[4] || "q" });
    const why = await hintReason(sig, e.best, e.pv, t, tf);
    if (!store.session.learn || token !== store.session.learn.token || store.session.learn.g.fen() !== sig) return;
    store.session.learn.egHelped = true;
    store.session.learn.helpArrow = null;
    store.session.learn.helpPiece = { fen: sig, from, to, san: mv ? mv.san : e.best, why2: why.second };
    store.commit("session", "sync");
    toast(why.first);
  }

  function learnTaskDone() {
    const L = curLesson();
    store.game.selection = null;
    if (store.session.learn.ti + 1 < L.tasks.length) {
      Audio2.playMove("b");
      toast(t("lm.nextSubtask"), "fix");
      store.session.learn.ti++;
      // 14.0 A3: the course's step is kept, so a relaunch comes back to it (not the endgame camp's)
      if (!L.eg && !store.session.learn.gs) { store.session.learnState.at = { id: L.id, ti: store.session.learn.ti }; saveLearnState(); }
      // startLearnTask resets the per-task cursors, but it runs 900ms later —
      // and the board and prompt are redrawn now. A tap task followed by
      // another tap task would spend that gap reading step[3] of a 1-step task.
      store.session.learn.tapStep = 0;
      store.session.learn.helpOn = false;
      store.session.learn.held = "";
      const token = ++store.session.learn.token;
      setTimeout(() => { if (store.session.learn && store.session.learn.token === token) startLearnTask(); }, 900);
      sync();
      return;
    }
    store.session.learn.done = true;
    Audio2.playWin();
    const at = store.session.learnState.at;
    if (at && at.id === L.id) { delete store.session.learnState.at; saveLearnState(); } // finished: opened again, it starts at its first step
    if (L.eg) {
      // T2: the camp keeps its own record; a try that used undo or the hint
      // counts as reached, and comes back for review
      Endgames.record(L.eg, true, store.session.learn.egHelped);
      if (store.session.learn.egHelped) toast(t("eg.helped"), "fix");
      sync();
      return;
    }
    // 19.0 T4: a lesson whose answer had to be shown is not learnt yet — no
    // ✓, and the course offers it again (it was ✓ through 18.0, the same as
    // one found unaided); a lesson learnt before keeps its ✓
    if (store.session.learn.shown && !store.session.learnState.done[L.id]) {
      nudge(tf("lm.notYet", [t("lm.seen." + store.session.learn.shown)]));
      sync();
      return;
    }
    if (!store.session.learnState.done[L.id]) {
      // 9.0 S1: when, so 今天 can count the lessons finished today
      if (!store.session.learnState.done[L.id]) store.session.learnState.done[L.id] = Date.now();
      saveLearnState();
      checkNewAchievements();
    }
    // no toast (7.7 §4): the dot row fills, the task card says 完成 and
    // points at 下一课, and 下一课 takes the fill — the lesson's own screen
    // says it is finished, where the next step is
    sync();
  }

  /**
   * One lesson paragraph as a <p>, with `**…**` rendered bold.
   *
   * The course has emphasised its key sentences with `**…**` since 1.4 — the
   * one line in each lesson a beginner should carry away. The renderer set
   * `textContent`, so every reader saw the asterisks instead of the emphasis;
   * 24 paragraphs in the Chinese course and 17 in the English one. Split
   * rather than parsed, and assembled from text nodes rather than markup, so
   * lesson prose can never become HTML.
   * @param {string} src
   * @returns {HTMLParagraphElement}
   */
  function lessonParagraph(src) {
    const el = document.createElement("p");
    // odd indices are the bold runs; an unpaired ** leaves its text alone
    const parts = String(src).split("**");
    parts.forEach((chunk, i) => {
      if (!chunk) return;
      if (i % 2 === 1 && i < parts.length - 1) {
        const b = document.createElement("strong");
        b.textContent = chunk;
        el.appendChild(b);
      } else {
        el.appendChild(document.createTextNode(i % 2 === 1 ? "**" + chunk : chunk));
      }
    });
    return el;
  }

  function syncLearnUI() {
    const sec = document.getElementById("sec-learn");
    if (!sec) return;
    sec.hidden = store.session.mode !== "learn";
    // the task with the panel shut is trainer/train-bar.js's (15.0 S3)
    const info = document.getElementById("lesson-info");
    if (info && !store.session.learn) { info.hidden = true; document.getElementById("lesson-text").hidden = false; } // a classic being read
    if (store.session.mode !== "learn" || !store.session.learn) return;
    const L = curLesson();
    const doneCount = LESSONS.filter((x) => store.session.learnState.done[x.id]).length;
    const prog = document.getElementById("learn-progress");
    // "完成 3/72" reads differently from the header chip's "4/72", which is
    // where you ARE. Two bare N/72 on one screen meant two different things.
    const eg = store.session.learn.eg, gs = store.session.learn.gs;
    if (prog) prog.textContent = gs ? Gs.m.progress() : tf("learn.doneN", eg ? [Endgames.doneCount(), Endgames.total()] : [doneCount, LESSONS.length]);
    const loc = lessonText(L);
    const title = document.getElementById("lesson-title");
    if (title) {
      // 33.0: which lesson, small, over its name; 34.0: the line over the board
      // says of what (the course's part) — or the game being guessed (app.js
      // stripPeople) — so neither says what the other does
      const course = !eg && !gs, lead = course ? tf("learn.lessonN", [store.session.learn.li + 1]) : loc.part;
      headed(title, lead, loc.title.charAt(0).toUpperCase() + loc.title.slice(1));
      title.dataset.strip = L.game || loc.part || loc.title;
    }
    // 7.7 (v7-7-plan §4): the lesson's tasks as a row of dots — done filled,
    // current ringed; a finished lesson is a full row
    const dots = el("lesson-dots");
    if (dots) {
      const n = L.tasks.length;
      const ti = store.session.learn.ti;
      const done = !!store.session.learn.done;
      const sig = L.id + "|" + n + "|" + ti + "|" + done + "|" + store.ui.langId;
      if (dots.dataset.sig !== sig) {
        dots.dataset.sig = sig;
        dots.replaceChildren(...L.tasks.map((_, i) => {
          const d = document.createElement("li");
          d.className = "lesson-dot" + (done || i < ti ? " done" : i === ti ? " current" : "");
          return d;
        }));
        dots.classList.toggle("complete", done);
        dots.setAttribute("aria-label", tf("aria.lessonDotsOf", [done ? n : ti, n]));
      }
    }
    const textEl = document.getElementById("lesson-text");
    if (gs) Gs.m.render(textEl);
    else if (textEl) {
      textEl.replaceChildren();
      // 39.0: `after` is read once the lesson's last move is made — then it stands
      // open, on its own; behind 说明 it follows the rest
      const lr = store.session.learn, fresh = lr.done && lr.infoOpen !== L.id && loc.after.length;
      for (const p of fresh ? loc.after : lr.ti > 0 || lr.done || store.session.learnState.done[L.id] ? loc.text.concat(loc.after) : loc.text) {
        textEl.appendChild(lessonParagraph(p));
      }
    }
    // 15.0 S3: the lesson's words are read once — past its first task, or in
    // a lesson finished before, they fold behind 说明, which opens them again
    const lr = store.session.learn;
    const read = !gs && (lr.ti > 0 || !!lr.done || (!eg && !!store.session.learnState.done[L.id]));
    if (textEl) textEl.hidden = read && lr.infoOpen !== L.id && !(lr.done && !gs && loc.after.length);
    if (info) { info.hidden = !read; info.setAttribute("aria-expanded", String(!(textEl && textEl.hidden))); }
    const task = document.getElementById("lesson-task");
    if (task) task.textContent = learnTaskText();
    const fb = document.getElementById("lesson-fb");
    if (fb) {
      const say = lr.fb && lr.fb.at === fbAt(lr) ? lr.fb.msg : "";
      fb.hidden = !say;
      if (fb.textContent !== say) fb.textContent = say;
    }
    const demoBtn = document.getElementById("lesson-demo");
    if (demoBtn) {
      const curT = curTask();
      // Most tasks have nothing to demonstrate. Greying the button out on
      // those lessons said "this is unavailable" without ever saying when it
      // would be available — for a lesson with no solution to replay, the
      // answer is never. It is hidden there and shown where it works; the
      // disabled state is now only "a demo is playing right now", which the
      // moving pieces already explain.
      demoBtn.hidden = !canDemo(curT);
      demoBtn.disabled = store.session.learn.demoing;
    }
    const practice = document.getElementById("lesson-practice");
    if (practice) {
      // Shown only where the course has somewhere to send you. A lesson with
      // no matching puzzles offers no button at all rather than a dead one —
      // 缺陷 24 was the missing link, not a missing affordance for it.
      const rest = practiceLeft(L);
      practice.hidden = !rest.total;
      practice.disabled = false;
      if (rest.total) {
        practice.textContent = rest.theme ? t("act.practiceTheme") : tf("act.practice", [rest.left || rest.total]);
        practice.title = rest.theme ? tf("pz.fromLesson", [t("pzt." + rest.theme)]) : t("tip.lesson.practice");
        // Never the filled one (7.7 §3): once the lesson is done that is
        // 下一课, and two filled buttons in one row say nothing about which
        // to press. 接着练 stays one click away beside it.
        practice.classList.remove("primary");
      }
    }
    const next = document.getElementById("lesson-next");
    if (next && gs) next.hidden = true;
    else if (next && eg) {
      // T2: the camp's own 下一个 — the next untried position, then what is due
      next.textContent = t("eg.next");
      next.hidden = !Endgames.next(eg);
      next.disabled = false;
      next.classList.toggle("primary", !!store.session.learn.done);
    } else if (next) {
      const isLast = store.session.learn.li + 1 >= LESSONS.length;
      const onPath = pathNext();
      next.textContent = onPath < 0 ? t("daily.first") : isLast ? t("lm.toBeginnerAi") : t("act.next");
      // `learn.done` only records whether the tasks were finished *this
      // session*, so someone returning to a course they already completed
      // found the graduation button greyed out — the one button the whole
      // teaching track exists to reach. The saved progress counts too.
      const everDone = !!store.session.learnState.done[LESSONS[store.session.learn.li].id];
      // Not drawn rather than greyed. The gate itself is right — 「去人机·
      // 新手」 is graduation, and graduating out of the last lesson before
      // finishing it is not a thing to offer — but P3 says an action that does
      // not apply is absent, not disabled, and this was the app's last greyed
      // control: measured across eight states (人机 对局/设置/记录, 双人, 教学
      // 第 1 课, 教学 第 72 课, 做题 未解/已解) it was the only one, and only
      // because 3d has always looked at 人机 and the lesson row only exists in
      // 教学. Openly disabled for so long precisely because nothing looked.
      next.hidden = isLast && !store.session.learn.done && !everDone;
      next.disabled = false;
      next.classList.toggle("primary", store.session.learn.done || (isLast && everDone));
    }
    renderCatalog();
  }

  /**
   * 9.0 S3: the catalog is the segment's — 120 lessons by unit, the 40
   * classics once (read or guess is a switch, not a second list), or the
   * camp's 90 endgames by group. From the lesson's sync and the classic's.
   */
  function renderCatalog() {
    const l = store.session.learn;
    const eg = l ? l.eg : null, gs = l ? l.gs : null;
    const li = l ? l.li : -1;
    const seg = learnSeg() || "course";
    const list = document.getElementById("lesson-list");
    const mode = document.getElementById("classic-mode");
    if (mode) {
      mode.hidden = seg !== "classic";
      mode.querySelectorAll("button[data-cmode]").forEach((b) => {
        const on = b.dataset.cmode === (guessing() ? "guess" : "read");
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    const head = document.getElementById("lesson-list-h");
    const headText = seg === "classic" ? tf("train.allClassics", [More.total()])
      : seg === "endgame" ? tf("train.allEndgames", [Endgames.total() || 90])
      : tf("train.allLessons", [LESSONS.filter((x) => x.n).length]);
    if (head && head.textContent !== headText) head.textContent = headText;
    if (list) {
      list.replaceChildren();
      if (seg === "course") {
        // a unit's head carries its progress, so the list reads as fourteen units
        courseRows(list, unitCounts(), li, eg || gs, null);
      } else if (seg === "classic") {
        // v8-4-plan T2: the thirty more follow each ten, headed by their eras
        const gsDone = store.session.learnState.gs || {};
        const key = guessing() ? "gs" : "c";
        const cur = gs ? gs.ci : store.session.study ? store.session.study.ci : -1;
        More.ensure();
        let head2 = null;
        CLASSICS.forEach((c, i) => {
          const want = c.g ? More.groupName(c.g) : t("study.part");
          if (want !== head2) {
            head2 = want;
            const h = document.createElement("div");
            h.className = "lesson-part";
            h.textContent = want;
            list.appendChild(h);
          }
          const tx = classicText(c);
          const b = document.createElement("button");
          b.type = "button";
          b.className = "lesson-item" + (i === cur ? " current" : "");
          b.dataset[key] = String(i);
          b.textContent = (gsDone[c.id] ? "✓ " : "") + tx.white + " – " + tx.black + " · " + c.year;
          list.appendChild(b);
        });
      } else Endgames.renderList(list, eg);
    }
    // 12.0 L: the panel's lower half is the unit you are in — its lessons and
    // how far through it you are — not a blank under a shut fold (measured on
    // 11.0 at 1440: 410 of the panel's 900px empty on 课程, 480 on 残局)
    const unit = document.getElementById("lesson-unit");
    if (unit) {
      unit.replaceChildren();
      if (seg === "course" && !eg && !gs && LESSONS[li]) courseRows(unit, unitCounts(), li, null, lessonText(LESSONS[li]).part);
      else if (seg === "endgame" && eg) Endgames.renderList(unit, eg, true);
      // a long unit shows its stretch around the current one: the camp's
      // sixteen king-and-pawn endings ran off the bottom of the panel
      const items = [...unit.querySelectorAll(".lesson-item")];
      const SHOWN = 8;
      if (items.length > SHOWN) {
        const at = Math.max(0, items.findIndex((b) => b.classList.contains("current")));
        const from = Math.min(Math.max(0, at - 2), items.length - SHOWN);
        items.forEach((b, i) => { if (i < from || i >= from + SHOWN) b.remove(); });
      }
      // one line each: a long title ends in … inside its row, whole on hover
      for (const b of unit.querySelectorAll(".lesson-item")) {
        const span = document.createElement("span");
        span.textContent = b.textContent;
        b.title = b.title || b.textContent;
        b.replaceChildren(span);
      }
      unit.hidden = !unit.childElementCount;
    }
  }
  /** Each unit's size and how many of it are done, by its name. */
  function unitCounts() {
    const units = new Map();
    for (const x of LESSONS) {
      if (!x.n) continue;
      const part = lessonText(x).part;
      const u = units.get(part) || { n: 0, done: 0 };
      u.n++;
      if (store.session.learnState.done[x.id]) u.done++;
      units.set(part, u);
    }
    return units;
  }

  /** The course's rows — every unit, or (12.0 L) only the one named. */
  function courseRows(list, units, li, other, only) {
    let lastPart = null;
    LESSONS.forEach((x, i) => {
      if (!x.n) return; // T1: an advanced lesson, its chunk still on the way
      const xl = lessonText(x);
      if (only && xl.part !== only) return;
      if (xl.part !== lastPart) {
        lastPart = xl.part;
        const h = document.createElement("div");
        h.className = "lesson-part";
        const u = units.get(xl.part);
        h.textContent = tf("ui.pair", [xl.part, u.done + "/" + u.n]);
        list.appendChild(h);
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lesson-item" + (!other && i === li ? " current" : "");
      b.dataset.i = String(i);
      const mark = store.session.learnState.done[x.id] ? "✓ " : "";
      b.textContent = mark + (i + 1) + ". " + xl.title;
      list.appendChild(b);
    });
  }

  /** The lesson panel's controls — wired from app.js's boot as before (v8-0-plan F4). */
  /**
   * 32.0: in a first week 下一课 follows the road to the first whole game
   * (planner.js FIRST_WEEK). @returns {number|null} the lesson after this
   * one on it, −1 when the game is next, null when this is not that week
   * — or the lesson here is off the road, or not done yet
   */
  function pathNext() {
    const lr = store.session.learn;
    if (!lr || lr.eg || lr.gs || !d.isFirst()) return null;
    const id = LESSONS[lr.li].id;
    return lr.done && ChessPlanner.FIRST_WEEK.includes(id) ? ChessPlanner.firstWeek(LESSONS, store.session.learnState.done) : null;
  }
  function wireLessonPanel() {
    document.getElementById("lesson-info").onclick = () => {
      const lr = store.session.learn;
      if (lr) { const id = curLesson().id; lr.infoOpen = lr.infoOpen === id ? null : id; store.commit("session", "sync"); }
    };
    document.getElementById("lesson-restart").onclick = () => {
      // 19.0 T4: a lesson finished with an answer shown starts over from its first step
      const lr = store.session.learn;
      if (lr && lr.done && lr.shown && !lr.eg && !lr.gs) { startLesson(lr.li); toast(t("lm.restarted")); return; }
      if (lr) { startLearnTask(); toast(t("lm.restarted")); }
    };
    document.getElementById("lesson-demo").onclick = () => {
      if (!store.session.learn || store.session.learn.demoing) return;
      const task = curTask();
      if (!canDemo(task)) { toast(t("lm.noDemo"), "fix"); return; }
      // 27.0 (W6): asked for — this is the lesson 「看了演示」
      store.session.learn.shown = "demo";
      store.session.learn.wantDemo = true;
      startLearnTask();
    };
    document.getElementById("learn-reset").onclick = async () => {
      if (!(await confirmNative(t("dlg.resetLearn"), t("dlg.resetLearnTitle"),
        { ok: t("act.reset"), cancel: t("act.cancel"), danger: true }))) return;
      store.session.learnState = { v: 1, done: {}, last: 0, ord: 2 };
      saveLearnState();
      if (store.session.learn) startLesson(0);
      toast(t("lm.progressReset"));
    };
    document.getElementById("lesson-next").onclick = () => {
      if (!store.session.learn) return;
      if (store.session.learn.eg) { const to = Endgames.next(store.session.learn.eg); if (to) startEndgame(to); return; }
      const onPath = pathNext();
      if (onPath >= 0 && onPath !== null) { startLesson(onPath); return; }
      if (onPath == null && store.session.learn.li + 1 < LESSONS.length) { startLesson(store.session.learn.li + 1); return; }
      // graduation: straight into a beginner AI game
      d.firstOpponent();
      store.session.mode = "ai";
      stopLearn();
      saveSettings();
      store.game.selection = null;
      sync();
      toast(t("lm.firstGame"));
      maybeEngineTurn();
    };
    document.getElementById("lesson-practice").onclick = () => {
      if (!store.session.learn) return;
      const L = curLesson();
      const rest = practiceLeft(L);
      if (!rest.total) return;
      if (rest.theme && goTheme) {
        goTheme(rest.theme);
        toast(tf("pz.fromLesson", [t("pzt." + rest.theme)]));
        return;
      }
      const want = rest.all.find((p) => !store.session.puzzleState.solved[p.id]) || rest.all[0];
      invalidateEngine();
      stopLearn();
      store.session.mode = "puzzle";
      store.session.puzzleState.cat = "tac";
      const list = puzzlesInCat("tac");
      startPuzzleAt("tac", Math.max(0, list.findIndex((p) => p.id === want.id)));
      setSideTab("play", { top: true });
      saveSettings();
      syncAutoFlip();
      sync();
      toast(tf("pz.fromLesson", [puzzleMotif(want)]));
    };
    // 9.0 S3: 名局's switch — the same game, read or guessed
    const cmode = document.getElementById("classic-mode");
    if (cmode) cmode.onclick = (ev) => {
      const b = ev.target.closest("button[data-cmode]");
      if (!b || b.dataset.cmode === (guessing() ? "guess" : "read")) return;
      store.ui.classicMode = b.dataset.cmode;
      saveSettings();
      if (learnSeg() === "classic") openClassic(store.session.learnState.cl || 0);
      sync();
    };
    const pick = (ev) => {
      const b = ev.target.closest("button[data-i]");
      if (b && (store.session.learn || store.session.study)) {
        startLesson(Number(b.dataset.i));
        // 25.0 (review-24.0 N11): picked from the long list, the panel stayed
        // scrolled down there — the task card was off-screen, only 「到你了！」 showed
        const task = document.getElementById("lesson-task");
        if (task && task.scrollIntoView) setTimeout(() => task.scrollIntoView({ block: "nearest" }), 0);
      }
      const cb = ev.target.closest("button[data-c]");
      if (cb) startClassic(Number(cb.dataset.c));
      const gb = ev.target.closest("button[data-gs]");
      if (gb) startGuess(Number(gb.dataset.gs));
      const eb = ev.target.closest("button[data-eg]");
      if (eb && (store.session.learn || store.session.study)) startEndgame(eb.dataset.eg);
    };
    document.getElementById("lesson-list").onclick = pick;
    document.getElementById("lesson-unit").onclick = pick;
  }
  return {
    wireLessonPanel,
    LESSONS, loadLearnState, saveLearnState, startLearn, stopLearn, syncStudyUI,
    curTask, startLesson, startLearnTask, learnModel, learnClick, learnEngineReply, learnUndo,
    learnHint, syncLearnUI, learnTaskText, Endgames, startEndgame, learnSeg, openSeg, CLASSICS, classicText, classicsTotal: More.total, classicsEnsure: More.ensure,
  };
}
