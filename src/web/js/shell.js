/**
 * 顶层导航与首页：左侧窄栏（宽窗）或顶栏（窄窗），以及三张卡的首页。
 *
 * v8-0-plan A1. Until now the app had no top level: the mode was a segment
 * on the settings page (index.html's #sec-mode), the library and its
 * diagnosis were ~460px dialogs, and 统计 / 棋谱库 / 开局书 / 对局历史 / 成就
 * were stacked in the 400px side panel under 记录. This is the level above
 * all of that — five views (19.0 S1 took 棋谱 off), one of them showing at a time:
 *
 *   home     今天: the next thing on a board, today's counts, where each
 *            course was left, the last games, the ratings (9.0 S1)
 *   play     下棋: the board with the panel — the geometry players know
 *   train    训练: the same board view, in the lesson or the puzzle mode —
 *            课程 / 谜题 / 开局 / 残局 / 名局 at the top of the panel (9.0 S3)
 *   me       我的: a page — the record, the diagnosis, the library and the
 *            history (19.0 S1: 棋谱库's page went; its book is 训练 · 开局)
 *   settings 设置: a page — the one place settings live (9.0 S5)
 *
 * The two board views are the one stage in its modes, so the board's
 * rect is the same in all of them (test-layout-e2e). The two pages lie over
 * the stage rather than replacing it: the board keeps its size underneath,
 * and coming back to it moves nothing.
 *
 * The view follows the mode, not the other way round: every path that
 * changes the mode (the daily plan, 接着练, a lesson's graduation, the
 * onboarding) lands on the matching board view through onSession(), so none
 * of them had to learn about views. Everything it needs from app.js arrives
 * in the bag handed to createShell() (createLibraryUI's shape).
 * @module shell
 */
import { ChessDialog } from "./dialog.js";
import { ChessBoardView } from "./board.js";

/** The views, in the rail's order; `home` is the rail's head. */
export const SHELL_VIEWS = ["home", "play", "train", "me", "settings"];
/**
 * 19.0 S1: 棋谱 left the rail — its library and history are on 我的, its
 * book under 训练 · 开局. A saved or linked "library" opens 我的.
 */
const OLD_VIEW = { library: "me" };
const viewOf = (v) => OLD_VIEW[v] || v;
/** 9.0 S3: 训练's segments, in the switch's order (19.0 S1: 开局 the fifth). */
export const TRAIN_SEGS = ["course", "puzzle", "opening", "endgame", "classic"];
/** 19.0 S1: the puzzle categories that are 开局's — the built-in book, yours, its reviews due. */
const OPENING_CATS = ["op", "rep", "repdue"];
/** The views that are pages over the stage, and the page each one shows. */
const PAGES = { home: "page-home", me: "page-me", settings: "page-settings" };
/** 9.0 S5: the settings page's categories, in the list's order. */
export const SETTING_CATS = ["general", "board", "game", "data"];
/** 19.0 S4: the two categories folded into others, for a remembered or linked one */
const OLD_CAT = { sound: "general", advanced: "game" };

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createShell(d) {
  const {
    doc, store, appEl, switchMode, saveSettings, onSettings, onHome, onMe, learnSeg, openSeg, puzzles,
  } = d;
  const Dlg = ChessDialog;
  const rail = doc.getElementById("rail");
  const railBtns = () => (rail ? [...rail.querySelectorAll("button[data-view]")] : []);

  const isPage = (v) => Object.prototype.hasOwnProperty.call(PAGES, v);
  /** The board view the current mode belongs to. */
  function boardView() {
    const m = store.session.mode;
    return m === "learn" || m === "puzzle" ? "train" : "play";
  }

  // --- 训练 (9.0 S3) ----------------------------------------------------------

  /** The segment on the board now, or null outside 训练. */
  function trainSeg() {
    const m = store.session.mode;
    if (m === "puzzle") return OPENING_CATS.includes(store.session.puzzleState.cat) ? "opening" : "puzzle";
    if (m !== "learn") return null;
    // 25.4: nothing on the board yet and nothing loading (a relaunch, a body
    // chunk on its way) — the saved segment, not 课程 written over it
    const ui = store.ui.trainSeg;
    return learnSeg() || (ui === "endgame" || ui === "classic" ? ui : "course");
  }
  /**
   * Into segment `seg`: 谜题 is the puzzle mode; the other three are the
   * lesson mode, opened where the segment was left (lessons.js openSeg).
   */
  function openTrain(seg) {
    const want = TRAIN_SEGS.includes(seg) ? seg : "course";
    store.ui.trainSeg = want;
    if (want === "puzzle" || want === "opening") openPuzzles(want);
    else {
      if (store.session.mode !== "learn") switchMode("learn");
      openSeg(want);
    }
    show("train");
    saveSettings();
  }
  /**
   * 19.0 S1: 谜题 and 开局 are both the puzzle mode — 开局 its opening drills
   * (yours if you have a book, else the built-in one's), 谜题 the category it
   * was left on. A switch between them changes the category, not the mode.
   */
  function openPuzzles(want) {
    const st = store.session.puzzleState;
    const op = OPENING_CATS.includes(st.cat);
    const was = st.cat;
    if (want === "opening" && !op) st.cat = puzzles && puzzles.hasBook() ? "rep" : "op";
    if (want === "puzzle" && op) st.cat = store.ui.pzCat || "grp:mate";
    if (store.session.mode !== "puzzle") { if (puzzles) puzzles.save(); switchMode("puzzle"); }
    else if (st.cat !== was && puzzles) { puzzles.save(); puzzles.restart(); }
  }
  /** The switch over the panel: shown while training, the segment lit. */
  function paintTrain() {
    const row = doc.getElementById("train-seg");
    if (!row) return;
    const seg = trainSeg();
    row.hidden = !seg;
    if (seg) store.ui.trainSeg = seg;
    // 19.0 S1: what 谜题 goes back to from 开局; and the book's card, under 开局 only
    if (seg === "puzzle") store.ui.pzCat = store.session.puzzleState.cat;
    const rep = doc.getElementById("sec-rep");
    if (rep) rep.hidden = seg !== "opening";
    for (const b of row.querySelectorAll("button[data-seg]")) {
      const on = b.dataset.seg === seg;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  // before the first show() at launch, nothing is showing yet: the restored
  // view is not the flows' to change (restore() paints it)
  const shown = () => appEl.hasAttribute("data-view");
  /**
   * Paint `view` — the rail's current entry, the page on top (or none), and
   * which half of the window is live. No state is changed but the view's.
   */
  /**
   * 37.0: 今天's board and the game's are one object: going from one to the
   * other, the board moves and grows (or shrinks) into its place, and the
   * column beside it follows. Through 36.0 the page faded and another board
   * was simply there. One motion at a time — the view's own fade would blink
   * the board — transforms only, and none under 减少动态效果.
   */
  const CARRY = { duration: 420, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" };
  const rectOf = (id) => { const n = doc.getElementById(id), r = n && n.offsetParent && n.getBoundingClientRect(); return r && r.width ? r : null; };
  function carry(id, from) {
    const node = doc.getElementById(id), r = rectOf(id);
    if (!r || !node.animate || !appEl.getAnimations) return;
    // 40.1: the thinking pulse never ends, and finish() of one that never ends throws
    for (const a of appEl.getAnimations({ subtree: true })) if (a.animationName && a.effect.getComputedTiming().endTime !== Infinity) a.finish();
    const still = { transformOrigin: "0 0", transform: "none" };
    // the canvas is not animated itself: its box is what holds it, the coordinates and the marks
    const box = id === "board" ? node.parentElement : node, b = box.getBoundingClientRect(), k = from.width / r.width;
    const at = (r.left - b.left) + "px " + (r.top - b.top) + "px";
    still.transformOrigin = at;
    box.animate([{ transformOrigin: at, transform: "translate(" + (from.left - r.left) + "px," + (from.top - r.top) + "px) scale(" + k + ")" }, still], CARRY);
    const side = id === "board" && doc.getElementById("side");
    if (side) side.animate([{ opacity: 0, transform: "translateX(24px)" }, { opacity: 1, transform: "none" }], Object.assign({}, CARRY, { delay: 90 }));
  }
  const stillness = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function show(view) {
    const was = shown() ? store.ui.view : null, to = SHELL_VIEWS.includes(viewOf(view)) ? viewOf(view) : "play";
    const from = was === to || stillness() ? null : was === "home" && !isPage(to) ? rectOf("today-hero-board") : to === "home" && was && !isPage(was) ? rectOf("board") : null;
    paintView(view);
    if (from) requestAnimationFrame(() => { if (store.ui.view === to) carry(to === "home" ? "today-hero-board" : "board", from); });
  }
  function paintView(view) {
    const want = SHELL_VIEWS.includes(viewOf(view)) ? viewOf(view) : "play";
    store.ui.view = want;
    appEl.setAttribute("data-view", want);
    // v8-2-plan F3: the board is drawn when it is uncovered, not under a page
    ChessBoardView.cover(appEl.classList.toggle("page-on", isPage(want)));
    for (const b of railBtns()) {
      if (b.dataset.view === want) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    // Focus inside a page that is about to be hidden (a home card worked from
    // the keyboard, a sheet that hands focus back to its opener) would sit in
    // a display:none subtree, with nothing visible to go on from. It goes to
    // the rail's entry for where the player went instead (Codex on #86).
    const had = doc.activeElement;
    for (const [v, id] of Object.entries(PAGES)) {
      const page = doc.getElementById(id);
      if (!page) continue;
      if (v !== want && had && page.contains(had)) {
        const to = railBtns().find((b) => b.dataset.view === want);
        if (to) to.focus();
      }
      page.hidden = v !== want;
    }
    // Under a page the board and the panel are still laid out (so nothing
    // moves when the page goes), but they are not there for the keyboard or
    // a screen reader: the stage and the panel go inert.
    for (const sel of [".stage", "#side"]) {
      const n = doc.querySelector(sel);
      if (!n) continue;
      if (isPage(want)) n.setAttribute("inert", "");
      else if (sel !== "#side" || appEl.classList.contains("panel-open")) n.removeAttribute("inert");
    }
    if (want === "home") renderHome();
    // 我的 draws its charts at the width it opens at (me-page.js, v8-0-plan B5)
    else if (want === "me" && onMe) onMe();
    else if (want === "settings") showCat(store.ui.setCat);
  }

  /**
   * Go to `view`: the one door the rail, the home cards and the app use.
   * A board view puts its mode on the board first (switchMode is the old
   * mode segment's handler: it stops the engine, leaves the editor, resets
   * the clocks); a page leaves the mode alone.
   */
  function go(view) {
    // a sheet over the library page (the game list, the diagnosis, the
    // history) belongs to the page it was opened from
    while (closeSheet()) { /* one sheet per pass */ }
    if (view === "play" && boardView() !== "play") switchMode(store.ui.playMode === "pvp" ? "pvp" : "ai");
    // 训练 from elsewhere: the segment it was left on
    else if (view === "train" && boardView() !== "train") { openTrain(store.ui.trainSeg); return; }
    show(view);
    saveSettings();
  }
  /** Close the topmost dialog if it is one of the page sheets. */
  function closeSheet() {
    const open = [...doc.querySelectorAll(".modal-bg.page-sheet.show")];
    if (!open.length) return false;
    return Dlg.closeTop();
  }

  /** Leave a page for the board, keeping the mode (app.js's setSideTab). */
  function toBoard() {
    if (!shown() || !isPage(store.ui.view)) return;
    show(boardView());
    // saved, as go() saves: a flow that leaves a page for the board (an
    // import, a history or library game) is where the app reopens next
    // (Codex on #86)
    saveSettings();
  }

  /** At launch: the page that was open, or the board of the restored mode. */
  function restore() {
    show(isPage(viewOf(store.ui.view)) ? viewOf(store.ui.view) : boardView());
  }

  /**
   * A session commit: the mode may have changed under a board view. The
   * view follows it, and the last playing mode is remembered for 下棋.
   */
  /**
   * A game commit: 首页 reads the game (继续上次's move count, whether it is
   * over), so an open home page follows it — an engine reply or a finished
   * game lands while it is showing (Codex on #86).
   */
  function onGame() {
    paintTrain();
    if (shown() && store.ui.view === "home") renderHome();
  }

  function onSession() {
    const m = store.session.mode;
    if (m === "ai" || m === "pvp") store.ui.playMode = m;
    paintTrain();
    if (!shown()) return;
    if (!isPage(store.ui.view) && store.ui.view !== boardView()) show(boardView());
    else if (store.ui.view === "home") renderHome();
  }

  // --- the panel -----------------------------------------------------------
  //
  // 9.0 S5: the panel is one page again. Its 设置 tab went to the settings
  // page (the opponent, the side and the clock to the new-game dialog), and
  // with one pane left the tab row went with it. The name stays for the
  // flows that call it: "show the board, with the panel at its top".
  function setSideTab(_id, opts) {
    toBoard();
    const pane = doc.getElementById("pane-play");
    if (pane && opts && opts.top) pane.scrollTop = 0;
  }

  // --- 设置 -------------------------------------------------------------------
  //
  // Four categories down the left (six through 18.0), one shown on the right (Apple HIG's
  // settings window; v9-0-plan S5). Which one was open is remembered, so ⌘,
  // goes back to where the player was.
  function showCat(cat) {
    const c0 = OLD_CAT[cat] || cat;
    const want = SETTING_CATS.includes(c0) ? c0 : "general";
    store.ui.setCat = want;
    for (const c of SETTING_CATS) {
      const tab = doc.getElementById("cat-" + c);
      const pane = doc.getElementById("set-" + c);
      const on = c === want;
      if (tab) {
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
      }
      if (pane) pane.hidden = !on;
    }
    if (onSettings) onSettings(want);
  }

  function wireCats() {
    const list = doc.querySelector(".set-cats");
    if (!list) return;
    list.addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-cat]");
      if (!b) return;
      showCat(b.dataset.cat);
      saveSettings();
    });
    // a vertical tablist: up and down walk it, Home / End jump to its ends
    list.addEventListener("keydown", (ev) => {
      const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(ev.key)) return;
      const i = SETTING_CATS.indexOf(store.ui.setCat);
      const n = SETTING_CATS.length;
      const back = ev.key === "ArrowUp" || ev.key === "ArrowLeft";
      const j = ev.key === "Home" ? 0 : ev.key === "End" ? n - 1 : (i + (back ? n - 1 : 1)) % n;
      ev.preventDefault();
      ev.stopPropagation();
      showCat(SETTING_CATS[j]);
      saveSettings();
      const b = doc.getElementById("cat-" + SETTING_CATS[j]);
      if (b) b.focus();
    });
  }

  // --- 今天 (9.0 S1) ------------------------------------------------------------

  /** The page is today-page.js's and trainer/today.js's; this only asks it to draw. */
  function renderHome() { if (onHome) onHome(); }

  // --- wiring ----------------------------------------------------------------

  const isMac = /Mac|iPhone|iPad/.test((typeof navigator !== "undefined" && (navigator.platform || navigator.userAgent)) || "");

  function wire() {
    wireCats();
    const seg = doc.getElementById("train-seg");
    if (seg) seg.addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-seg]");
      if (b && b.dataset.seg !== trainSeg()) openTrain(b.dataset.seg);
    });
    if (rail) {
      rail.addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (b && b.dataset.view) go(b.dataset.view);
      });
      // A column of links on a wide window, a row on a narrow one: both
      // arrow pairs walk it, Home / End jump to its ends. The keys stop
      // here — on the window they would step through the game.
      rail.addEventListener("keydown", (ev) => {
        const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
        if (!keys.includes(ev.key)) return;
        const all = [...rail.querySelectorAll("button")];
        const i = all.indexOf(doc.activeElement);
        if (i < 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        const back = ev.key === "ArrowUp" || ev.key === "ArrowLeft";
        const j = ev.key === "Home" ? 0 : ev.key === "End" ? all.length - 1
          : (i + (back ? all.length - 1 : 1)) % all.length;
        all[j].focus();
      });
    }
    // ⌘, on macOS, Ctrl+, elsewhere — every desktop app's settings key
    // (design review #10). Capture phase: a focused control must not eat it.
    doc.defaultView.addEventListener("keydown", (ev) => {
      if (ev.key !== "," || ev.altKey || ev.shiftKey) return;
      if (!(isMac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey)) return;
      ev.preventDefault();
      ev.stopPropagation();
      go("settings");
    }, true);
  }

  return {
    go, show, toBoard, restore, onSession, onGame, renderHome, wire, boardView, setSideTab, openTrain,
    /** Is a page (not the board) in front? The game's keys stand down. */
    pageShown: () => isPage(store.ui.view),
  };
}
