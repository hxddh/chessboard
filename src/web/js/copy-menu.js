/**
 * 30.0 心智减法: copy, and what a right-click does.
 *
 * Through 29.0 nothing on the page could be selected but the text fields
 * (body is `user-select: none`), and a right-click did one of three things
 * depending on the platform: on Windows nothing at all (B16 turned WebView2's
 * menus off, the text fields' Cut / Copy / Paste with them), on macOS the
 * web view's own menu with 重新载入 in it — a reload of the whole app from
 * a click on a blank strip. The coach's sentences, the lesson text, the
 * engine's lines: none of it could be copied out.
 *
 * One rule for both shells now, decided here, on the page:
 *   - in a text field, or over a real selection inside text written to be
 *     read (READING below), the system's own menu — Copy, Paste, Look Up;
 *   - over an engine line, this app's one-item menu, 「复制这条线」, the line
 *     in numbered SAN (the chips are buttons repainted every frame, so a
 *     selection across them is not a thing a hand can make);
 *   - anywhere else, no menu: the board, the move list and the canvas have
 *     their own right-click (arrows, the move menu) and stop it themselves.
 *
 * `menuFor` and `numberLine` are pure, for scripts/test-copy-menu.mjs.
 * @module copy-menu
 */

/** Text written to be read, and copied out: the selectable regions (styles.css). */
export const READING = [
  "#lesson-text", "#lesson-task", "#lesson-fb", "#puzzle-task", "#pz-about-rows",
  "#rv-summary", "#review-body", "#why-line", "#human-line", "#opening-line",
  "#info-opening", "#go-say", "#go-reason", "#about-modal dd", ".hint", ".confirm-msg",
].join(", ");

const EDITABLE = "input, textarea, [contenteditable=''], [contenteditable='true']";

/** The element a node is, or sits in. */
function elementOf(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement || null;
}

/**
 * What a right-click on `target` gets: "native" (the system's menu),
 * "line" (this app's 复制这条线) or "none".
 * @param {Element|null} target the event's target
 * @param {{isCollapsed: boolean, anchorNode: Node|null, toString(): string}|null} selection
 */
export function menuFor(target, selection) {
  const el = elementOf(target);
  if (!el || typeof el.closest !== "function") return "none";
  if (el.closest(EDITABLE)) return "native";
  if (el.closest(".pv-row")) return "line";
  if (selection && !selection.isCollapsed && String(selection).trim()) {
    const at = elementOf(selection.anchorNode);
    const region = el.closest(READING);
    if (region && at && region.contains(at)) return "native";
  }
  return "none";
}

/**
 * A line's moves with their numbers, from the position they start in:
 * `1. e4 e5 2. Nf3`, or `12... Qd7 13. Rfe1` when Black is to move.
 * @param {string} fen the position before the first move
 * @param {string[]} sans the moves, in SAN
 */
export function numberLine(fen, sans) {
  const parts = String(fen || "").split(" ");
  let turn = parts[1] === "b" ? "b" : "w";
  let no = Math.max(1, Number(parts[5]) || 1);
  const out = [];
  (sans || []).forEach((san, k) => {
    if (turn === "w") out.push(no + ". " + san);
    else { out.push(k === 0 ? no + "... " + san : san); no++; }
    turn = turn === "w" ? "b" : "w";
  });
  return out.join(" ");
}

/** the standard start, as game-tree.js and chess.js write it */
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/**
 * The game up to a move, as PGN another program reads: the moves numbered,
 * `*` for a game that goes on, and — from a set-up position — the FEN and
 * SetUp tags it needs to be legal (the move list's 「复制到此处的 PGN」, 30.0).
 * @param {string} fen the position the game starts from
 * @param {string[]} sans the moves up to and including the one clicked
 */
export function pgnTo(fen, sans) {
  const moves = numberLine(fen, sans);
  const body = (moves ? moves + " " : "") + "*";
  if (!fen || fen === START) return body;
  return '[SetUp "1"]\n[FEN "' + fen + '"]\n\n' + body;
}

/**
 * The page's right-click, wired.
 * @param {object} d doc, t, copyText(text, okMsg), lineOf(row) → {fen, sans}|null
 */
export function wireCopyMenu(d) {
  const { doc, t } = d;
  const menu = doc.getElementById("line-menu");
  let row = null;

  function close() {
    if (!menu || menu.hidden) return false;
    const inside = menu.contains(doc.activeElement);
    menu.hidden = true;
    const back = row;
    row = null;
    if (inside && back) { const chip = back.querySelector("button"); if (chip) chip.focus(); }
    return true;
  }
  function open(r, x, y) {
    if (!menu) return;
    row = r;
    menu.hidden = false;
    const w = menu.offsetWidth || 160, h = menu.offsetHeight || 40;
    const win = doc.defaultView || { innerWidth: 1e4, innerHeight: 1e4 };
    menu.style.left = Math.max(4, Math.min(x, win.innerWidth - w - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y, win.innerHeight - h - 4)) + "px";
    const first = menu.querySelector("button");
    if (first) first.focus();
  }

  doc.addEventListener("contextmenu", (ev) => {
    // the board's arrows and the move list's menu answered it already
    if (ev.defaultPrevented) return;
    const kind = menuFor(ev.target, doc.getSelection ? doc.getSelection() : null);
    if (kind === "native") return;
    ev.preventDefault();
    if (kind === "line") open(elementOf(ev.target).closest(".pv-row"), ev.clientX, ev.clientY);
  });
  if (menu) {
    doc.addEventListener("pointerdown", (ev) => { if (!menu.hidden && !menu.contains(ev.target)) close(); }, true);
    menu.addEventListener("keydown", (ev) => { if (ev.key === "Tab") close(); });
    const copy = doc.getElementById("lm-copy");
    if (copy) copy.onclick = () => {
      const line = row && d.lineOf(row);
      close();
      if (!line || !line.sans.length) return;
      d.copyText(numberLine(line.fen, line.sans), t("msg.copy.lineDone"));
    };
  }
  return { close };
}
