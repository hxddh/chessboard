/**
 * 谜题的玩法：冲刺、连胜、按主题练，以及常驻的评级与评级曲线（v8-0-plan B1）。
 *
 * Built on the puzzle trainer (trainer/puzzles.js), which creates this module
 * and hands it the pieces of itself it needs: a puzzle is still seated,
 * graded and answered by the trainer, and this module decides which puzzle
 * comes next and what the panel says around it.
 *
 *   冲刺 / 连胜   trainer/runs.js holds the rules; here are the clock, the card
 *                 and the hand-off from one puzzle to the next.
 *   主题          a sheet over 谜题 listing every theme the importer can
 *                 verify (trainer/themes.js), searchable and filterable by
 *                 progress, each with its count, the player's first answers
 *                 in it and its own rating — kept beside the global one in
 *                 the puzzle state (`themes`).
 *   评级          the rating and its curve, on the puzzle view at all times.
 *
 * The imported Lichess puzzles (puzzle-db.js) are served from here: a theme
 * or a run asks for the bands it needs, and a band joins the pool when its
 * chunk arrives. A band is added at the end of what is already loaded, so a
 * theme's list only ever grows at its end — the index of the puzzle on the
 * board keeps naming the same puzzle, as with the mined set's join.
 *
 * Every flow that starts something from here reveals the board (setSideTab,
 * which leaves a page for the board) and saves where the app should reopen.
 * @module trainer/puzzle-modes
 */
import { ChessDialog } from "../dialog.js";
import { ChessPuzzleDb } from "../puzzle-db.js";
import { ChessLazy } from "../lazy-content.js";
import { countTo } from "../count-to.js";
import { ChessRating } from "../rating.js";
import { THEME_IDS, themesOf, themeRecord, attemptsIn, filterThemes } from "./themes.js";
import { ChessRuns as Runs } from "./runs.js";
import { VIS_KINDS } from "./visual.js";
import { tdot } from "../tdot.js";
import { ChessTally as Tally } from "../tally.js";

/** A theme's category id in the puzzle state: "theme:fork". */
export const THEME_CAT = "theme:";
export const isThemeCat = (cat) => typeof cat === "string" && cat.startsWith(THEME_CAT);

/**
 * 9.0 S3: the six kinds a player picks from — one set, where 8.x had the
 * built-in book's twelve categories beside the importer's twenty-eight
 * themes. Four are pools of puzzles from both books (a group category,
 * "grp:mate"); 开局 and 我的错题 are the book's own categories, served as
 * before ("op", "mine").
 */
export const GROUP_CAT = "grp:";
export const isGroupCat = (cat) => typeof cat === "string" && cat.startsWith(GROUP_CAT);
// 19.0 S6: 我的错题 went into 复习 (the drills are queued there the moment they are mined)
// 30.0 心智减法: 开局 is 训练's own segment, not a fifth kind here — the
// opening categories still group as "opening" (groupOfCat) for the drill's light
export const PUZZLE_GROUPS = ["mate", "tactic", "endgame", "defense"];
/** The endings the importer verifies (trainer/themes.js): 残局 is these. */
const ENDINGS = ["knightEnding", "bishopEnding", "queenEnding", "queenRookEnding", "pawnEnding", "rookEnding"];
/** A pooled group's categories, in both books (a Lichess puzzle has one too). */
const GROUP_CATS = { mate: ["m1", "m2", "m3"], tactic: ["win", "tac", "real"], defense: ["def", "draw"] };
/** The group a category is shown under, so the tile of what is on the board is lit. */
export function groupOfCat(cat) {
  if (isGroupCat(cat)) return cat.slice(GROUP_CAT.length);
  for (const g of Object.keys(GROUP_CATS)) if (GROUP_CATS[g].includes(cat)) return g;
  if (cat === "op" || cat === "rep" || cat === "repdue") return "opening";
  return null;
}
/** Is `p` in the pooled group `g`? Endings by their verified themes. */
export function inGroup(g, p) {
  if (g === "endgame") return Array.isArray(p.themes) && p.themes.some((x) => ENDINGS.includes(x));
  return !!GROUP_CATS[g] && GROUP_CATS[g].includes(p.cat);
}

/**
 * @param {object} d everything this module borrows from the trainer and app.js
 */
export function createPuzzleModes(d) {
  const {
    doc, store, t, tf, el, avail, setText, sync, toast, Audio2, drawRatingTrend,
    ALL_PUZZLES, isRatedCat, puzzleRating, playerRating, motifKeyOf,
    savePuzzleState, saveSettings, switchMode, setSideTab, seatPuzzle, startPuzzles, puzzleHumanSide, makeVis,
    onPlaced, goHome,
  } = d;
  const Db = ChessPuzzleDb;
  const Dlg = ChessDialog;
  // the run in progress (or just finished): trainer/runs.js's record, plus
  // the clock that drives it. Session state, never saved: a run is a sitting.
  if (!("run" in store.session)) store.session.run = null;
  // …and one set aside while a load asks first (parkRun)
  if (!("parkedRun" in store.session)) store.session.parkedRun = null;
  if (!("themeUi" in store.ui)) store.ui.themeUi = { q: "", prog: "all" };

  // --- the Lichess bands ------------------------------------------------------

  /** Bands in the order their chunks arrived — the order they join a list in. */
  const arrived = [];
  /** Every decoded puzzle of the bands that are here. */
  function lcPool() {
    const out = [];
    for (const b of arrived) out.push(...(Db.band(b) || []));
    return out;
  }
  /**
   * Ask for a band; `then` runs once it is part of the pool. A band already
   * here answers at once, and a failed load is reported and forgotten (the
   * next ask tries again — chunk.js does not remember failures); `failed`,
   * if given, runs after that report.
   */
  function wantBand(b, then, failed) {
    if (b == null) return;
    if (arrived.includes(b)) { if (then) then(); return; }
    Db.ensureBand(b).then((list) => {
      if (list && !arrived.includes(b)) arrived.push(b);
      if (then) then();
    }, () => { toast(t("theme.loadFailed"), "fix"); if (failed) failed(); });
  }

  /**
   * Run `fn` once the Lichess index is here. It rides in chunk-mined.js
   * (mined-chunk.js), which every session fetches right after the first
   * paint; a player quicker than that waits for it instead of getting a
   * theme or a run without the Lichess set.
   */
  function withIndex(fn) {
    if (Db.indexReady()) { fn(); return; }
    ChessLazy.ensureMined().then(fn, () => toast(t("theme.loadFailed"), "fix"));
  }

  // --- 主题 ---------------------------------------------------------------------

  const themeName = (id) => t("pzt." + id);
  /** motif keys cost a derivation per puzzle: worked out once per book size */
  const localThemes = { n: -1, byId: new Map() };
  function localByTheme() {
    if (localThemes.n === ALL_PUZZLES.length) return localThemes.byId;
    const byId = new Map(THEME_IDS.map((id) => [id, []]));
    for (const p of ALL_PUZZLES) {
      if (!p.fen || !isRatedCat(p.cat)) continue;
      for (const id of themesOf(p, motifKeyOf(p))) byId.get(id).push(p);
    }
    localThemes.n = ALL_PUZZLES.length;
    localThemes.byId = byId;
    return byId;
  }
  /** The puzzles of theme `id` that can be served right now, in a stable order. */
  function themeList(id) {
    const local = localByTheme().get(id) || [];
    return local.concat(lcPool().filter((p) => p.themes.includes(id)));
  }
  /** How many puzzles theme `id` has in all, loaded or not. */
  function themeCount(id) {
    const lc = Db.index.themes[id];
    return (localByTheme().get(id) || []).length + (lc ? lc.n : 0);
  }
  function themeRating(id) {
    const rec = store.session.puzzleState.themes && store.session.puzzleState.themes[id];
    return rec && rec.rating ? rec.rating : null;
  }
  // v9-0-plan S6: a provisional rating says 暂定 in words, not 「1104?」
  const ratingText = (r) => (ChessRating.isProvisional(r) ? tf("rating.prov", [Math.round(r.r)]) : String(Math.round(r.r)));
  /**
   * The player's rating for showing: the trainer's (idle days charged) once
   * there is one, else a fresh one that is NOT filed — a view must not write
   * a rating nobody has earned (7.3 B1: a rote drill leaves `rating` unset).
   */
  const seenRating = () => (store.session.puzzleState.rating ? playerRating() : ChessRating.newRating());

  /**
   * The first answer to a puzzle moves the rating of every theme it belongs
   * to, against the puzzle's rating as it stood before the answer — the same
   * Glicko-2 step as the global rating, on a record per theme.
   */
  function rateThemes(p, score, puzzleR) {
    const st = store.session.puzzleState;
    for (const id of themesOf(p, motifKeyOf(p))) {
      const rec = themeRecord(st, id);
      rec.rating = ChessRating.rate1v1(rec.rating || ChessRating.newRating(), puzzleR, score).player;
      if (score) rec.solve = (rec.solve || 0) + 1; else rec.miss = (rec.miss || 0) + 1;
    }
  }

  /** Nearest the theme's own rating first, unsolved first. */
  function themeStartIdx(id, list) {
    const r = (themeRating(id) || seenRating()).r;
    let best = -1;
    list.forEach((p, i) => {
      if (store.session.puzzleState.solved[p.id]) return;
      if (best < 0 || Math.abs(puzzleRating(p).r - r) < Math.abs(puzzleRating(list[best]).r - r)) best = i;
    });
    return best < 0 ? 0 : best;
  }

  /**
   * Put theme `id` on the board: the local puzzles at once, the bands that
   * hold the theme as they arrive — nearest the theme's rating first. With
   * nothing local, the board waits for the first band.
   */
  function startTheme(id) {
    const cat = THEME_CAT + id;
    const serve = () => {
      // the player may have gone elsewhere while the chunk loaded
      if (store.session.mode !== "puzzle" || store.session.puzzleState.cat !== cat || store.session.run) return;
      if (store.session.puzzle && store.session.puzzle.cat === cat) { sync(); return; }
      const list = themeList(id);
      if (list.length) seatPuzzle(cat, themeStartIdx(id, list));
      else sync();
    };
    withIndex(() => {
      const bands = Db.bandsWith(id).map((x) => x.band);
      const r = (themeRating(id) || seenRating()).r;
      bands.sort((a, b) => Math.abs(a + 100 - r) - Math.abs(b + 100 - r));
      // the nearest band first, the rest once it is here: whichever arrives
      // first seats the puzzle, so it has to be the near one — and if it
      // cannot load, the next nearest takes its place (Codex #89)
      const from = (k) => wantBand(bands[k], () => { serve(); for (const b of bands.slice(k + 1)) wantBand(b, serve); }, () => from(k + 1));
      from(0);
    });
    store.session.puzzle = null;
    serve();
  }

  /** From the browser (or its row on the panel): into the theme, on the board. */
  function goTheme(id) {
    closeThemes();
    endRun();
    store.session.run = null;
    store.session.puzzleState.cat = THEME_CAT + id;
    savePuzzleState();
    if (store.session.mode !== "puzzle") switchMode("puzzle"); // startPuzzles → startTheme
    else startTheme(id);
    setSideTab("play", { top: true });
    saveSettings();
    sync();
  }

  // --- 按类 (9.0 S3) -----------------------------------------------------------

  /** A group's local puzzles, worked out once per book size (as the themes). */
  const localGroups = { n: -1, byId: new Map() };
  function localInGroup(g) {
    if (localGroups.n !== ALL_PUZZLES.length) {
      localGroups.byId = new Map();
      localGroups.n = ALL_PUZZLES.length;
    }
    if (!localGroups.byId.has(g)) {
      localGroups.byId.set(g, ALL_PUZZLES.filter((p) => p.fen && isRatedCat(p.cat) && inGroup(g, p)));
    }
    return localGroups.byId.get(g);
  }
  /** The puzzles of group `g` that can be served now, in a stable order. */
  function groupList(g) {
    return localInGroup(g).concat(lcPool().filter((p) => inGroup(g, p)));
  }
  /**
   * How many puzzles group `g` has in all, loaded or not. The index counts
   * per theme: the three mate lengths and the defence are themes there, the
   * endings do not overlap, and a tactic is whatever is none of the others.
   */
  function groupCount(g) {
    const ix = Db.index;
    const n = (ids) => ids.reduce((sum, id) => sum + (ix.themes[id] ? ix.themes[id].n : 0), 0);
    const lc = g === "mate" ? n(["m1", "m2", "m3"]) : g === "defense" ? n(["def"]) : g === "endgame" ? n(ENDINGS)
      : g === "tactic" ? Math.max(0, ix.total - n(["m1", "m2", "m3", "def"])) : 0;
    return localInGroup(g).length + lc;
  }
  /** The bands that hold some of group `g`: every band for the tactics. */
  function groupBands(g) {
    if (g === "tactic") return Db.index.bands.map((x) => x.band);
    const ids = g === "mate" ? ["m1", "m2", "m3"] : g === "defense" ? ["def"] : ENDINGS;
    const set = new Set();
    for (const id of ids) for (const x of Db.bandsWith(id)) set.add(x.band);
    return [...set];
  }
  /** Nearest the player's rating first, unsolved first (themeStartIdx's rule). */
  function groupStartIdx(list) {
    const r = seenRating().r;
    let best = -1;
    list.forEach((p, i) => {
      if (store.session.puzzleState.solved[p.id]) return;
      if (best < 0 || Math.abs(puzzleRating(p).r - r) < Math.abs(puzzleRating(list[best]).r - r)) best = i;
    });
    return best < 0 ? 0 : best;
  }
  /**
   * 下一题 in a pooled kind or a theme: the unsolved puzzle nearest the
   * player's rating, not the next in list order — the list is the built-in
   * book first and the bands after it, so order alone walked a 2300 player
   * from a 2295 puzzle back to a built-in one of 1900 at most. -1: none left.
   */
  function nearestIdx(list, except) {
    const r = seenRating().r, was = store.session.pzSeen || (store.session.pzSeen = new Set());
    // 40.0: and not one passed over this sitting — with only the puzzle on the
    // board left out, 下一题 without an answer went back and forth between the
    // two nearest. Once every one has been passed, they come round again.
    const pick = (fresh) => {
      let best = -1;
      list.forEach((p, i) => {
        if (i === except || store.session.puzzleState.solved[p.id] || (fresh && was.has(p.id))) return;
        if (best < 0 || Math.abs(puzzleRating(p).r - r) < Math.abs(puzzleRating(list[best]).r - r)) best = i;
      });
      return best;
    };
    const next = pick(true);
    if (next >= 0) return next;
    for (const p of list) was.delete(p.id);
    return pick(false);
  }

  /** Put group `g` on the board: startTheme's flow, over the group's bands. */
  function startGroup(g) {
    const cat = GROUP_CAT + g;
    const serve = () => {
      if (store.session.mode !== "puzzle" || store.session.puzzleState.cat !== cat || store.session.run) return;
      if (store.session.puzzle && store.session.puzzle.cat === cat) { sync(); return; }
      const list = groupList(g);
      if (list.length) seatPuzzle(cat, groupStartIdx(list));
      else sync();
    };
    // the built-in book is here at once, but it stops near 1900: when none
    // of it is near the player, the near band is waited for rather than a
    // far easier puzzle served first (the board says 正在载入 meanwhile)
    const r = seenRating().r;
    const nearHere = localInGroup(g).some((p) => !store.session.puzzleState.solved[p.id] && Math.abs(puzzleRating(p).r - r) <= 200);
    // cleared first: a band already here seats the puzzle synchronously below
    store.session.puzzle = null;
    withIndex(() => {
      const bands = groupBands(g).sort((a, b) => Math.abs(a + 100 - r) - Math.abs(b + 100 - r));
      // past the last band (none, or none would load): the book after all
      const from = (k) => (k >= bands.length ? serve()
        : wantBand(bands[k], () => { serve(); for (const b of bands.slice(k + 1, k + 3)) wantBand(b, serve); }, () => from(k + 1)));
      from(0);
    });
    if (nearHere) serve();
    else if (!store.session.puzzle) sync();
  }
  /** A tile: into its group, on the board (开局 and 我的错题 are categories). */
  function goGroup(g) {
    endRun();
    store.session.run = null;
    const cat = g === "opening" ? "op" : GROUP_CAT + g;
    store.session.puzzleState.cat = cat;
    savePuzzleState();
    if (store.session.mode !== "puzzle") switchMode("puzzle"); // startPuzzles → startGroup
    else if (isGroupCat(cat)) startGroup(g);
    else startPuzzles();
    setSideTab("play", { top: true });
    saveSettings();
    sync();
  }

  function themeRows() {
    const st = store.session.puzzleState;
    return THEME_IDS.map((id) => ({ id, name: themeName(id), n: themeCount(id), tried: attemptsIn(st, id), rating: themeRating(id) }));
  }

  function renderThemes() {
    const list = el("theme-list");
    if (!list) return;
    const ui = store.ui.themeUi;
    const rows = filterThemes(themeRows(), ui.q, ui.prog);
    doc.querySelectorAll("#theme-prog-seg button").forEach((b) => b.classList.toggle("active", b.dataset.tprog === ui.prog));
    list.replaceChildren(...rows.map((r) => {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "pick-item";
      b.dataset.theme = r.id;
      b.disabled = !r.n && Db.indexReady();
      b.textContent = r.name;
      const sub = doc.createElement("span");
      sub.className = "pick-sub";
      sub.textContent = tdot(tf("theme.sub", [r.n, r.tried]), r.rating ? tf("me.sw.theme", [ratingText(r.rating)]) : "");
      b.appendChild(sub);
      return b;
    }));
    const count = el("theme-list-count");
    setText(count, rows.length ? tf("theme.count", [rows.length]) : t("theme.none"));
  }
  function openThemes() {
    renderThemes();
    // the counts include the Lichess set: redraw them once its index is here
    if (!Db.indexReady()) withIndex(renderThemes);
    Dlg.open(el("theme-modal"), el("theme-search"));
  }
  function closeThemes() { Dlg.close(el("theme-modal")); }

  // --- 冲刺 / 连胜 --------------------------------------------------------------

  /** What a run may serve: the rated puzzles with a position, and the bands here. */
  function runPool() {
    return ALL_PUZZLES.filter((p) => p.fen && isRatedCat(p.cat)).concat(lcPool());
  }
  const runRating = (p) => puzzleRating(p).r;
  /** The band the run is heading into, and the one after it, asked for early. */
  function wantRunBands(run) {
    const aim = Runs.targetOf(run);
    withIndex(() => {
      wantBand(Db.bandFor(aim));
      wantBand(Db.bandFor(aim + 200));
    });
  }

  /**
   * M2 评审 P2-1: a set of 看 N 步 / 盲走 takes a while to make (its band, the
   * engine, the first question's searches). Each ask is numbered, and any run
   * starting or stopping, or the mode changing, makes it stale: a set made
   * for an older ask is dropped, never started over what the player did
   * since. Its button says it is busy meanwhile — an attribute, so nothing is
   * rebuilt under it between pointerdown and pointerup (7.6).
   */
  const vis = { ask: 0, kind: null };
  function visWait(kind) {
    vis.kind = kind;
    doc.querySelectorAll("#pz-modes button[data-run], #vis-look, #vis-blind").forEach((b) => {
      if (kind && (b.dataset.run || b.id.slice(4)) === kind) b.setAttribute("aria-busy", "true");
      else b.removeAttribute("aria-busy");
    });
  }
  function dropVis() { vis.ask++; if (vis.kind) visWait(null); }

  function startRun(kind, made) {
    // v8-2-plan T2: 看 N 步 / 盲走 — a set made by trainer/visual.js (its
    // chunk loads first), a run like these two from here on, with `own`
    // answering for it where the rules below are runs.js's
    if (!made && VIS_KINDS.includes(kind)) {
      if (vis.kind === kind) return; // already being made
      const ask = ++vis.ask, mode = store.session.mode;
      const alive = () => ask === vis.ask && store.session.mode === mode;
      visWait(kind);
      const done = (r) => {
        if (ask !== vis.ask) return;
        visWait(null);
        if (r && alive()) startRun(kind, r);
      };
      makeVis(kind, alive).then(done, () => done(null));
      return;
    }
    endRun();
    const run = made || Runs.newRun(kind, Date.now(), Date.now());
    if (!run) return;
    store.session.run = run;
    if (store.session.mode !== "puzzle") switchMode("puzzle");
    if (!run.own) wantRunBands(run);
    serveNext();
    run.timer = run.endsAt ? setInterval(tick, 250) : 0;
    setSideTab("play", { top: true });
    saveSettings();
  }

  /** The next puzzle of the run on the board, or the run's end. */
  function serveNext() {
    const run = store.session.run;
    if (!run) return;
    if (Runs.checkClock(run, Date.now())) { finishRun(); return; }
    if (run.own) { run.own.serve(run); return; }
    const p = Runs.pickNext(run, runPool(), runRating);
    if (!p) { run.over = true; run.why = "spent"; finishRun(); return; }
    Runs.served(run, p);
    // 14.0 A3: a placement is kept as it goes — quit half way, the next launch picks it up
    if (run.kind === "place") { store.session.puzzleState.placeRun = Object.assign({}, run, { timer: 0 }); savePuzzleState(); }
    wantRunBands(run);
    seatPuzzle(run.kind, run.used.length - 1, p, run);
  }

  /** After a solve or a miss: the next one, once the answer has been seen. */
  function advanceLater(pz, ms) {
    setTimeout(() => {
      const run = store.session.run;
      if (!run || store.session.puzzle !== pz || run !== pz.run) return;
      if (run.over) finishRun(); else serveNext();
    }, ms);
  }

  /** The trainer's puzzleSolved, for a run's puzzle (done and the sound are its). */
  function runSolved() {
    const pz = store.session.puzzle;
    const run = pz.run;
    if (run.own) { run.own.solved(pz); return; }
    // 24.0 (review-23.0 W6): a placement puzzle answered right is a puzzle
    // solved — 已解, 这一类 and the first-solve achievement count it (they read 0 after it)
    if (run.kind === "place" && pz.p && pz.p.id && !pz.usedAnswer) store.session.puzzleState.solved[pz.p.id] = true;
    Runs.onSolve(run);
    pz.fb = { ok: true, head: t("pz.fb.best"), sub: tf("run.score", [run.score]) };
    sync();
    advanceLater(pz, 450);
  }

  /** The trainer's puzzleWrong (and 答案), for a run's puzzle: a strike. */
  function runMissed(reason) {
    const pz = store.session.puzzle;
    const run = pz.run;
    if (pz.done) return;
    if (run.own) { run.own.missed(pz, reason); return; }
    pz.done = true;
    store.game.selection = null;
    Audio2.playWrong();
    Runs.onMiss(run);
    // 28.0 M0: during placement, show what the move was before advancing so it feels like coaching, not an exam
    if (run.kind === "place" && d.answerMove) pz.helpArrow = d.answerMove(pz);
    pz.fb = { ok: false, head: t("run.missed"), sub: reason || "" };
    store.commit("session", "sync");
    advanceLater(pz, run.kind === "place" ? 1200 : 900);
  }

  function tick() {
    const run = store.session.run;
    // leaving 谜题 ends the run (stopPuzzles), and with it this clock
    if (!run || run.over) { stopClock(run); return; }
    if (Runs.checkClock(run, Date.now())) { finishRun(); return; }
    paintClock(run);
  }
  function stopClock(run) {
    if (run && run.timer) { clearInterval(run.timer); run.timer = 0; }
  }

  /** The run is over: its score is filed, the board keeps the last puzzle. */
  function finishRun(run = store.session.run) {
    if (!run || run.filed) return;
    run.over = true;
    run.filed = true;
    if (run.kind === "place") delete store.session.puzzleState.placeRun;
    stopClock(run);
    const pz = store.session.puzzle;
    if (pz && pz.run === run) pz.done = true;
    run.newBest = Runs.recordBest(store.session.puzzleState, run);
    if (run.kind === "place" && run.why === "placed") placed(run);
    savePuzzleState();
    if (run.newBest) toast(tf("run.newBest", [run.score]));
    store.commit("session", "sync");
  }
  /**
   * v10-0-plan T1: the placement's estimate becomes the puzzle rating it
   * starts from (provisional: six answers are a start), and app.js picks the
   * opponent and says so. Only a placement run to its end does this — one
   * stopped half way leaves the rating where it was.
   */
  function placed(run) {
    const st = store.session.puzzleState, now = Date.now();
    const r = Math.round(run.est);
    st.rating = { r, rd: Runs.PLACE_RD, vol: ChessRating.DEFAULT.vol };
    st.ratedAt = now;
    // `place`: a rating set by the assessment, not one puzzle answered — 今天's
    // 题 ring counts answers, and read 1/5 after it while 已解 said 0 (14.0 A1)
    // 24.0 (W6): and `n`, the answers it took — 今天's 题 counts those (it read 0/5 after six)
    st.rhist = (Array.isArray(st.rhist) ? st.rhist : []).concat([{ t: now, r, place: true, n: (run.score || 0) + (run.strikes || 0) }]).slice(-60);
    st.placed = { r, at: now };
    // 18.0 R3: and the puzzles open near it. A fresh profile's category is
    // 一步杀, served in list order from #1 — a player just placed at 1775
    // met 1100-rated mates in one next. 战术 serves near the rating.
    if (!st.cat || st.cat === "m1") st.cat = GROUP_CAT + "tactic";
    run.opp = onPlaced ? onPlaced(r) : "";
  }
  /** v10-0-plan T1: the first run of all, from the first-run question. */
  function startPlacement(base) {
    startRun("place", Runs.newRun("place", Date.now(), Date.now(), base));
  }
  /**
   * 14.0 A3: a placement the app was closed in, where it was — the puzzle on
   * the board when it closed is served again (the answer to it was not in).
   * @returns {boolean} there was one
   */
  function resumePlacement() {
    const kept = store.session.puzzleState.placeRun;
    if (!kept || kept.kind !== "place" || !Array.isArray(kept.used) || kept.over) return false;
    const run = Object.assign({}, kept, { used: kept.used.slice(0, -1), timer: 0 });
    startRun("place", run);
    return true;
  }

  /** Stop the run in progress (leaving the mode, 结束, another run). */
  function endRun() {
    dropVis();
    // a parked run ends here too: the load it was parked for went ahead
    const run = store.session.run || store.session.parkedRun;
    store.session.parkedRun = null;
    if (!run) return;
    if (!run.why) run.why = "stopped";
    finishRun(run);
  }

  /**
   * Set the run aside while a load asks 「替换当前棋局？」 (the trainer's
   * leaveTrainer). The answer may be no, and then the same run goes on — so
   * nothing is ended or filed here, only its clock stopped; a yes leaves the
   * mode, and stopPuzzles' endRun files the parked run then (Codex on #88).
   */
  function parkRun() {
    const run = store.session.run;
    store.session.run = null;
    if (!run) return;
    stopClock(run);
    store.session.parkedRun = run;
  }
  /** The load was refused: the parked run is back, its puzzle already seated. */
  function unparkRun() {
    const run = store.session.parkedRun;
    store.session.parkedRun = null;
    if (!run) return;
    store.session.run = run;
    // an ending (the last strike, the clock) that was waiting on the board
    if (run.over || Runs.checkClock(run, Date.now())) { finishRun(run); return; }
    // endsAt is wall-clock time, so the clock resumes where it stands now
    if (run.endsAt) run.timer = setInterval(tick, 250);
    // an answered puzzle whose hand-off fell while the run was parked
    // (advanceLater found another board) moves on now — not a mode's own
    // (看 N 步 / 盲走), whose answer card waits for 下一题 (M2 review)
    const pz = store.session.puzzle;
    if (pz && pz.run === run && pz.done && !run.own) serveNext();
  }
  function paintClock(run) {
    const left = Runs.timeLeft(run, Date.now());
    const clock = el("pz-run-clock");
    avail(clock, Number.isFinite(left));
    if (Number.isFinite(left)) {
      const s = Math.ceil(left / 1000);
      setText(clock, Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"));
    }
  }

  /**
   * 12.0 F: the big rating is a figure, and "provisional" is a tag beside it,
   * not a full-width bracket set in the figure's own size (「1500（暂定）」).
   * Rebuilt only when what it says changes.
   */
  function paintRating(v, r, extra) {
    if (!v) return;
    const prov = ChessRating.isProvisional(r);
    const sig = [Math.round(r.r), prov, extra || "", store.ui.langId].join("|");
    if (v.dataset.sig === sig) return;
    v.dataset.sig = sig;
    // the figure's own node is kept, so a new rating counts up or down to
    // itself from the one shown (count-to.js) instead of being swapped in
    const num = v.querySelector(".num") || doc.createElement("span");
    num.className = "num";
    countTo(num, r.r);
    const kids = [num];
    if (prov) {
      const tag = doc.createElement("span");
      tag.className = "prov-tag";
      tag.textContent = t("rating.provTag");
      kids.push(tag);
    }
    if (extra) {
      const more = doc.createElement("span");
      more.className = "pz-hero-more";
      more.textContent = extra;
      kids.push(more);
    }
    v.replaceChildren(...kids);
  }

  // --- the panel -------------------------------------------------------------

  /**
   * 12.0 L: the panel's lower half — what this puzzle is and how you do at
   * it, where 11.0 left 410px blank under 更多练法. While it is open, its
   * kind and how many of that kind you have solved; once it is over, its
   * themes (naming one before would give the answer away, as 10.0 M0's goal
   * names take care not to) with your record on each, a click from more of
   * the same.
   */
  function renderAbout(run) {
    const box = el("pz-about"), rows = el("pz-about-rows");
    if (!box || !rows) return;
    const pz = store.session.puzzle;
    const p = pz && pz.p;
    const kind = p && !run && isRatedCat(p.cat) ? ALL_PUZZLES.filter((q) => q.cat === p.cat) : [];
    box.hidden = !kind.length;
    // 24.0 (review-23.0 T7): the head's 「已解 x/N」 and this box's 「这一类 x/N」
    // were one count said twice — with the box up, the head keeps quiet;
    // 28.0 M0: placement keeps it quiet too (no 「已解 2/25585」)
    const prog = el("puzzle-progress");
    if (prog) prog.hidden = !box.hidden || (!!run && run.kind === "place");
    if (box.hidden) return;
    const st = store.session.puzzleState;
    const ids = pz.done || pz.usedAnswer ? themesOf(p, motifKeyOf(p)) : [];
    const row = (name, nums, id) => {
      const r = doc.createElement(id ? "button" : "div");
      r.className = "pz-about-row";
      if (id) {
        r.type = "button";
        r.dataset.theme = id;
        r.title = t("pz.aboutGo");
      }
      const b = doc.createElement("b");
      b.textContent = name;
      const n = doc.createElement("span");
      n.className = "num";
      n.textContent = nums;
      r.append(b, n);
      return r;
    };
    const head = (text) => {
      const h = doc.createElement("h3");
      h.className = "side-h";
      h.textContent = text;
      return h;
    };
    // the kind: how far through it, and the first answers in it
    const [solved] = Tally.progressIn(st, kind); // 26.0 F: the one ledger's counts (tally.js)
    const kindRow = row(t("pz.cat." + p.cat), solved + "/" + kind.length);
    const bar = doc.createElement("span");
    bar.className = "today-bar pz-about-bar";
    bar.style.setProperty("--p", String(Math.round((solved / kind.length) * 100)));
    bar.append(doc.createElement("i"));
    const tl = Tally.first(st, p.cat);
    // the kind is a theme too (themes.js GATED), with its own rating
    const gated = themesOf(p, null).includes(p.cat);
    const kr = gated && themeRating(p.cat);
    const out = [head(t("pz.aboutKind")), kindRow, bar];
    // (T7: and no second rating that is only a dash — the hero above has the rating)
    if (gated && kr) out.push(row(t("pz.aboutRating"), ratingText(kr)));
    out.push(row(t("pz.aboutFirst"), tf("pz.aboutRec", [tl.solve || 0, tl.miss || 0])));
    // …and once it is over, what it was about
    if (ids.length) {
      out.push(head(t("pz.aboutThemes")));
      for (const id of ids) {
        const rec = (st.themes || {})[id] || {};
        out.push(row(themeName(id), tf("pz.aboutRec", [rec.solve || 0, rec.miss || 0]), id));
      }
    }
    rows.replaceChildren(...out);
  }


  /** The rating, its curve, the mode row, the run card and the theme row. */
  function render() {
    const st = store.session.puzzleState;
    const run = store.session.run;
    const cat = store.session.puzzle ? store.session.puzzle.cat : st.cat;
    // 评级: always here — the number, and the curve of the last first answers
    const v = el("pz-rating-v");
    const theme = !run && isThemeCat(cat) ? cat.slice(THEME_CAT.length) : null;
    const tr = theme ? themeRating(theme) : null;
    paintRating(v, seenRating(), theme && tf("ui.pair", [themeName(theme), tr ? ratingText(tr) : "—"]));
    renderAbout(run);
    if (v) v.title = ChessRating.isProvisional(seenRating()) ? t("tip.ratingProv") : "";
    // 12.0 C: a curve needs three points; until then it says how many more
    // answers make one, instead of drawing a flat line through one point
    const cv = el("pz-rating-curve");
    const ys = (Array.isArray(st.rhist) ? st.rhist : []).map((h) => h.r);
    const soon = el("pz-rating-soon");
    if (cv) cv.hidden = ys.length < 3;
    if (soon) {
      soon.hidden = ys.length >= 3;
      if (ys.length < 3) setText(soon, tf("pz.curveSoon", [3 - ys.length]));
    }
    if (cv && !cv.hidden && cv.clientWidth) drawRatingTrend(cv, ys);
    // 9.0 S3: 挑战 and 专项 are buttons, lit while their run is on
    doc.querySelectorAll("#pz-modes button[data-run]").forEach((b) => {
      const on = !!run && b.dataset.run === run.kind;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    // the theme being practised, and the way to another
    avail(el("row-pz-theme"), !!theme);
    if (theme) setText(el("pz-theme-name"), themeName(theme));
    const card = el("pz-run");
    avail(card, !!run);
    if (run) {
      const place = run.kind === "place";
      // 22.0 A5: the end of a placement is a result, not a line of status —
      // the level large, what follows from it under it, and one way on
      const placedNow = place && run.why === "placed";
      card.classList.toggle("pz-placed", placedNow);
      // 34.0: while it runs the panel is the question alone — where it is of six, 不会 and the way out
      const testing = place && !run.over, again = el("pz-run-again");
      card.classList.toggle("is-place", testing);
      if (testing) card.style.setProperty("--k", String(run.k + 1));
      again.classList.toggle("primary", !testing);
      setText(el("pz-run-stop"), t(testing ? "run.quit" : "run.stop"));
      if (!run.own) setText(el("pz-run-head"), placedNow ? tf("run.placed", [Math.round(run.est)])
        : run.over ? t("run.over." + (run.why || "stopped"))
        : place ? tf("run.rule.place", [run.k + 1, Runs.RUN_RULES.place.steps.length]) : t("run.rule." + run.kind));
      setText(el("pz-run-score"), tf("run.score", [run.score]));
      avail(el("pz-run-score"), !place); // the placement's head says where it stands
      const strikes = el("pz-run-strikes");
      avail(strikes, run.kind === "rush");
      if (!run.own) setText(strikes, tf("run.strikes", [run.strikes, Runs.RUN_RULES[run.kind].strikes]));
      paintClock(run);
      if (run.over) avail(el("pz-run-clock"), false);
      setText(el("pz-run-best"), placedNow ? tf("run.placedSub", [run.opp || "—"]) : place ? t("run.placeWhy") : run.over && run.newBest ? tf("run.newBest", [run.score]) : tf("run.best", [Runs.bestOf(st, run.kind)]));
      avail(el("pz-run-stop"), !run.over);
      // a placement is not played again: its end goes to 今天, where the plan is
      avail(again, run.over || testing);
      setText(again, t(testing ? "run.skip" : place ? "run.toToday" : "run.again"));
      // practice's own controls stand down while a run owns the board (the
      // panel's paint sets the last three afresh on every sync)
      avail(el("row-op-side"), false);
    }
    avail(el("puzzle-retry"), !run);
    // 19.0 S6: and over, it is the way back to practice — 22.0 A5: but not beside a
    // placement's result, whose 去今天 is the one way on (the picker under it still leads to practice)
    avail(el("puzzle-next"), !run || (!!run.over && !(run.kind === "place" && run.why === "placed")));
    // the picker is practice's: a run owns the board until it is over, and
    // then the picker is the way on (its score card stays above it)
    const picking = !run || !!run.over;
    for (const id of ["pz-hero", "pz-review", "pz-groups-sec", "pz-themes-row"]) avail(el(id), picking);
    avail(el("pz-list-fold"), !run);
    if (!store.session.puzzle && (theme || isGroupCat(cat)) && !run) setText(el("puzzle-task"), t("theme.loading"));
    // v8-2-plan T2: a set of 看 N 步 / 盲走 asks its question in a card of its own
    const own = run && run.own;
    avail(el("pz-vis"), !!own);
    avail(el("puzzle-task"), !own);
    if (own) own.render(run);
  }

  /** The chrome's 答案 in a run: giving up this puzzle is a miss. */
  function runAnswer() {
    const pz = store.session.puzzle;
    if (!pz || !pz.run || pz.done) return;
    if (pz.run.own) { pz.run.own.answer(pz); return; }
    if (pz.g.turn() !== puzzleHumanSide()) return;
    runMissed(t("run.gaveUp"));
  }

  function wire() {
    const seg = el("pz-modes");
    if (seg) seg.onclick = (ev) => {
      const b = ev.target.closest("button[data-run]");
      if (!b) return;
      const cur = store.session.run ? store.session.run.kind : "practice";
      // staying where one is drops a set still being made for another click
      if (b.dataset.run === cur && !(store.session.run && store.session.run.over)) { dropVis(); return; }
      startRun(b.dataset.run);
    };
    const stop = el("pz-run-stop");
    if (stop) stop.onclick = () => endRun();
    const again = el("pz-run-again");
    if (again) again.onclick = () => {
      const run = store.session.run;
      if (run && run.kind === "place") { if (run.over) goHome(); else runAnswer(); }
      else if (run) startRun(run.kind);
    };
    const open = el("pz-themes-open");
    if (open) open.onclick = () => openThemes();
    const change = el("pz-theme-change");
    if (change) change.onclick = () => openThemes();
    const modal = el("theme-modal");
    // Escape's closer is registered with the others (app.js wireDialogs)
    if (modal) {
      modal.onclick = (ev) => { if (ev.target === modal) closeThemes(); };
    }
    const close = el("theme-close");
    if (close) close.onclick = () => closeThemes();
    const search = el("theme-search");
    if (search) search.oninput = () => { store.ui.themeUi.q = search.value; renderThemes(); };
    const prog = el("theme-prog-seg");
    if (prog) prog.onclick = (ev) => {
      const b = ev.target.closest("button[data-tprog]");
      if (!b || b.dataset.tprog === store.ui.themeUi.prog) return;
      store.ui.themeUi.prog = b.dataset.tprog;
      renderThemes();
    };
    const about = el("pz-about-rows");
    if (about) about.onclick = (ev) => {
      const b = ev.target.closest("button[data-theme]");
      if (b) goTheme(b.dataset.theme);
    };
    const list = el("theme-list");
    if (list) list.onclick = (ev) => {
      const b = ev.target.closest("button[data-theme]");
      if (b && !b.disabled) goTheme(b.dataset.theme);
    };
  }

  return { groupStartIdx, lcPool, wantBand, withIndex, seenRating, themeList, startTheme, groupList, groupCount, startGroup, goGroup, nearestIdx, rateThemes, runSolved, runMissed, runAnswer, endRun, parkRun, unparkRun, render, wire, closeThemes, startRun, finishRun, startPlacement, resumePlacement, goTheme };
}
