/**
 * The play view stretches with its window (v8-0-plan §2 A2).
 *
 * Two things the stylesheet cannot do alone, each a small observer, and the
 * drawer's grip:
 *
 *   the play view     its own box — the window less the navigation — goes to
 *                     the stylesheet as --pv-w / --pv-h, which every length
 *                     of the board and its column is worked out from
 *                     (styles.css #app). A window wide enough for
 *                     a column with the panel shut is .is-wide (36.0).
 *   the move strip    In a portrait window the drawer's first screen used to
 *                     be tabs and the opening name, with the notation below
 *                     the fold. A strip of the mainline, one line that
 *                     scrolls sideways to the move on the board, now stands
 *                     at the top of the drawer. It mirrors #move-list — the
 *                     one place the notation is rendered — and a press on a
 *                     move clicks the same move there, so the two can never
 *                     disagree about what a move does. Pointer only: the
 *                     list is the keyboard's and the screen reader's route,
 *                     and a second copy of it in the tab order would be noise.
 *
 * Nothing here rebuilds a node under a pressed button (7.6): the strip is
 * keyed like the list, and the box only writes two properties.
 * @module play-layout
 */
import { reconcile } from "./keyed.js";
import { watchFitRows } from "./fit-row.js";
import { watchSegThumbs } from "./seg-thumb.js";

/** Keep the play view's size in --pv-w / --pv-h on `app`; `view` is .stage. */
function watchShape(app, view) {
  let last = "", frame = 0;
  const apply = () => {
    frame = 0;
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    // an unchanged size writes nothing: every write re-lays-out the panel
    if (w + "x" + h === last) return;
    last = w + "x" + h;
    app.style.setProperty("--pv-w", w + "px");
    app.style.setProperty("--pv-h", h + "px");
    // 36.0: with the panel shut, a window at least 4 wide to 3 high
    // keeps the players and the tools in a narrow column beside the board; a
    // squarer one has more room over and under it (styles.css, .is-wide)
    app.classList.toggle("is-wide", window.innerWidth > 820 && window.innerWidth * 3 >= window.innerHeight * 4);
  };
  apply();
  // a frame later, not in the observer's own pass: writing here resizes boxes
  // other observers are being told about, and WebKit reports a loop (#86)
  const soon = () => { if (!frame) frame = requestAnimationFrame(apply); };
  if (typeof ResizeObserver === "function") new ResizeObserver(soon).observe(view);
  else window.addEventListener("resize", soon);
}

/**
 * 33.0: beside the board the ending heads the column — a title, why, a level,
 * what they said, a medal: one line to seven, by language and by game. The
 * column under it starts where it ends, so its height goes to the stylesheet
 * as --go-h (a frame later, like the box above).
 */
function watchResult(app, card) {
  if (!card || typeof ResizeObserver !== "function") return;
  const parts = [...card.querySelectorAll(".go-txt, .go-ach")];
  let frame = 0;
  const apply = () => {
    frame = 0;
    // offsets, not a drawn box: the card arrives moving (result-in)
    const h = Math.max(0, ...parts.map((e) => (e.offsetParent ? e.offsetTop + e.offsetHeight : 0)));
    if (h) app.style.setProperty("--go-h", h + "px");
  };
  const ro = new ResizeObserver(() => { if (!frame) frame = requestAnimationFrame(apply); });
  for (const e of parts) ro.observe(e);
}

/**
 * 9.0: the list centres the current move when it renders (app.js), but what
 * is inside it can grow afterwards without the list's own box changing — the
 * column is resized, a font arrives, a row refits — and
 * the move it centred slides below the edge (WebKit, a 120-move game at
 * 1024×768: scrollTop 1234 of 1278, the current move 44px under the edge).
 * So the rows are watched as well as the list: when the list or any row
 * changes size, bring the current move back if it is no longer inside.
 * @param {HTMLElement} list
 */
function keepCurrentInView(list) {
  if (typeof ResizeObserver !== "function") return;
  let frame = 0, tries = 0;
  const check = () => {
    frame = 0;
    const cur = list.querySelector(".current");
    if (!cur) return;
    const c = cur.getBoundingClientRect(), l = list.getBoundingClientRect();
    if (c.top >= l.top - 0.5 && c.bottom <= l.bottom + 0.5) { tries = 0; return; }
    // past the end is asked for as the end (app.js renderMoveList: WebKit)
    const want = list.scrollTop + (c.top + c.bottom) / 2 - l.top - list.clientHeight / 2; // the row's middle (40.1): a list one row high showed half of it
    list.scrollTop = want >= list.scrollHeight - list.clientHeight - 1 ? list.scrollHeight : Math.max(0, want);
    // WebKit's scroll range can lag its own layout by a few frames with
    // nothing to say it grew (1234 of 1278 for the first frames, then 1278,
    // no resize, no mutation): look again on the next frames, a bounded number
    if (++tries < 30) frame = requestAnimationFrame(check);
  };
  const soon = () => { tries = 0; if (!frame) frame = requestAnimationFrame(check); };
  const sizes = new ResizeObserver(soon);
  sizes.observe(list);
  // 30.0: and after app.js places the list. WebKit clamped that to the range
  // of the list's box before it last shrank (a 120-move game at 1024×768 under
  // the two-line review row: 1297 of 1341 on End, the last move two rows under
  // the edge) with no resize or mutation after it to ask again
  list.addEventListener("ml-placed", soon);
  for (const row of list.children) sizes.observe(row);
  new MutationObserver((recs) => {
    for (const r of recs) {
      for (const n of r.removedNodes) if (n.nodeType === 1) sizes.unobserve(n);
      for (const n of r.addedNodes) if (n.nodeType === 1 && n.parentNode === list) sizes.observe(n);
    }
    soon();
  }).observe(list, { childList: true, subtree: true });
}

/**
 * The strip is a portrait window's (styles.css shows it there only), and the
 * same query decides here whether it is kept up to date: in a landscape
 * window, mirroring every move would be work for a box nobody sees.
 */
const PORTRAIT = "(max-aspect-ratio: 1/1)";

/**
 * 42.1: a window made small turns the column beside the board into a sheet over
 * it. Left open, it lay on the player's own two ranks while it said 「走一步就
 * 开始」. It goes as the window gets there and is back when the window is wide
 * again; what the player chose is not rewritten. A lesson or a review is read
 * in it, so there it stays.
 */
function watchSheet(app, sheet) {
  if (typeof window.matchMedia !== "function") return;
  let put = false;
  window.matchMedia(sheet.query).addEventListener("change", (e) => {
    const moves = document.getElementById("sec-moves");
    const read = app.dataset.view === "train" || "card" in moves.dataset || "lesson" in moves.dataset;
    if (e.matches ? sheet.isOpen() && !read : put && !sheet.isOpen()) { put = e.matches; sheet.set(!e.matches); } else put = false;
  });
}

/** The portrait strip: `strip` mirrors the mainline rows of `list`. */
function watchStrip(list, strip) {
  const mq = typeof window.matchMedia === "function" ? window.matchMedia(PORTRAIT) : null;
  const render = () => {
    if (!mq || !mq.matches) return;
    const items = [];
    for (const row of list.querySelectorAll(":scope > .mlrow")) {
      const num = row.querySelector(".mlnum");
      if (num) items.push({ key: "n" + row.dataset.k, sig: num.textContent, num: num.textContent });
      for (const mv of row.querySelectorAll(".mlmove")) {
        if (mv.classList.contains("mlgap")) continue;
        // a node never changes its move, so its text says the rest: NAGs, the review tag
        items.push({ key: "m" + mv.dataset.node, sig: mv.textContent + (mv.classList.contains("current") ? "*" : ""), mv });
      }
    }
    reconcile(strip, items, (it) => it.key, (it) => it.sig, (it, _i, reuse) => {
      if (it.num) {
        const s = reuse || document.createElement("span");
        s.className = "ms-num";
        s.textContent = it.num;
        return s;
      }
      const b = reuse || document.createElement("button");
      b.type = "button";
      b.tabIndex = -1;
      b.className = "ms-move" + (it.mv.classList.contains("current") ? " current" : "");
      b.dataset.node = it.mv.dataset.node;
      b.replaceChildren(...[...it.mv.childNodes].map((n) => n.cloneNode(true)));
      return b;
    });
    strip.hidden = !items.length;
    // the move on the board, in view — scrolled within the strip only
    const cur = strip.querySelector(".current") || strip.lastElementChild;
    if (cur) strip.scrollLeft = Math.max(0, cur.offsetLeft + cur.offsetWidth - strip.clientWidth + 16);
  };
  strip.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-node]");
    const twin = b && list.querySelector('.mlmove[data-node="' + b.dataset.node + '"]');
    if (twin) twin.click();
  });
  new MutationObserver(render).observe(list, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  if (mq && mq.addEventListener) mq.addEventListener("change", render);
  else if (mq && mq.addListener) mq.addListener(render);
  render();
}

/**
 * 18.0 P: the move list is one stop on the Tab key, not one per move. After
 * twenty moves the main navigation was the 29th press away (2026-11-04
 * audit). The current move — or the last, before any is current — holds the
 * stop; the arrows walk the list from there, Home and End go to its ends,
 * and Enter / Space are the button's own click.
 */
function rovingList(list) {
  const all = () => [...list.querySelectorAll("button.mlmove[data-node]:not(.mlgap)")];
  const hold = (bs, stop) => { for (const b of bs) b.tabIndex = b === stop ? 0 : -1; };
  list.addEventListener("keydown", (ev) => {
    const bs = all(), at = bs.indexOf(ev.target);
    const to = at < 0 ? null : { ArrowRight: at + 1, ArrowDown: at + 2, ArrowLeft: at - 1, ArrowUp: at - 2, Home: 0, End: bs.length - 1 }[ev.key];
    const b = to == null ? null : bs[to];
    if (!b) return;
    ev.preventDefault();
    ev.stopPropagation(); // the arrows are the list's here, not the replay's
    hold(bs, b);
    b.focus();
  });
  const settle = () => { const bs = all(); hold(bs, bs.find((b) => b === document.activeElement) || list.querySelector(".mlmove.current") || bs[bs.length - 1]); };
  new MutationObserver(settle).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  settle();
}

/**
 * Wire the play view's layout. `d` names the elements, so this module never
 * looks anything up by a guess: { app, view, side, list, strip } — `view` the play view's own box (.stage), where it is not
 * all of `app`. The panel's action rows (fit-row.js, 7.9 §1b) are the
 * panel's half of the same job and are wired here with the rest.
 */
/**
 * 9.0 M3: the portrait drawer's three stops. Shut, half (the reserve under
 * the board) and nine tenths (`sheet-full`); the grip drags between them —
 * up to nine tenths, down to half and from half down to shut — and a tap on
 * it trades half and nine tenths. Shut, it comes back at half.
 */
function wireSheet(app, grip, close) {
  let y0 = null;
  grip.addEventListener("pointerdown", (e) => {
    y0 = e.clientY;
    if (grip.setPointerCapture) grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener("pointercancel", () => { y0 = null; });
  grip.addEventListener("pointerup", (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0, full = app.classList.contains("sheet-full");
    y0 = null;
    if (Math.abs(dy) < 8) app.classList.toggle("sheet-full", !full);
    else if (dy < 0) app.classList.add("sheet-full");
    else if (full) app.classList.remove("sheet-full");
    else close();
  });
  new MutationObserver(() => {
    if (!app.classList.contains("panel-open") && app.classList.contains("sheet-full")) app.classList.remove("sheet-full");
  }).observe(app, { attributes: true, attributeFilter: ["class"] });
}

export function watchPlayLayout(d) {
  watchSheet(d.app, d.sheet);
  if (d.app && d.grip && d.close) wireSheet(d.app, d.grip, d.close);
  if (d.app) watchShape(d.app, d.view || d.app);
  if (d.app) watchResult(d.app, document.getElementById("go-card"));
  if (d.side) watchFitRows(d.side);
  // 9.0 V1: a label is one line everywhere (white-space: nowrap), so the
  // action rows on the pages and in 偏好设置 step their columns down too
  for (const el of document.querySelectorAll(".page")) watchFitRows(el, { wide: false });
  watchSegThumbs(document); // 16.0 M: the chosen segment slides
  if (d.list) { keepCurrentInView(d.list); rovingList(d.list); }
  if (d.list && d.strip) watchStrip(d.list, d.strip);
}
