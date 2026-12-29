/**
 * 着法区右上角的「⋯」（33.0；42.0 搬出 app.js，也装下完棋以后的次要功能）。
 *
 * While a game is being played the file's tools are in it as words (15.0 S2).
 * 42.0: once a game of yours is over the page is the result, the moves and
 * two keys; what else can be done with it — 选对手接着下, the live engine, the
 * arrows, 精细复盘, the explorer, copy, export — is in here too, and nowhere
 * else on the page. Every entry presses the control it stands for, which
 * keeps its state and its rules; an entry is there when that one is.
 * @module tool-menu
 */
const FILES = ["more-explorer-open", "more-pgn-copy", "more-pgn-download"]; // 15.0 S2
const AFTER = ["more-play-from", "more-retry-here", "more-an-run", "more-opt-live", "more-opt-engine-arrows", "more-an-deep", "more-btn-new"];

/** The control an entry stands for: its own id without the 「more-」. */
const of = (id) => id.slice(5);

/** @param {object} d {doc, el, t} */
export function createToolMenu(d) {
  const { doc, el, t } = d;
  const btn = () => el("more-tools"), row = () => el("more-row");

  /**
   * @param {{live: boolean, empty: boolean, after: boolean}} s a game under
   *   way; no move yet; a finished game of yours, its tools folded
   */
  function sync(s) {
    el("sec-moves").classList.toggle("folded", s.after);
    el("tool-row").classList.toggle("live", s.live);
    // …where they stand as words; before a move ⋯ is the whole row
    for (const id of FILES) { const m = el(id); if (m) m.hidden = !(((s.live || s.after) && !el(of(id)).hidden) || (id === "more-explorer-open" && s.empty)); }
    let any = false;
    for (const id of AFTER) {
      const m = el(id), key = el(of(id));
      if (!m || !key) continue;
      m.hidden = !s.after || key.hidden || (id === "more-an-deep" && el("an-more").hidden);
      if (m.hidden) continue;
      any = true;
      if (id === "more-an-run" && m.textContent !== key.textContent) m.textContent = key.textContent;
      if (key.hasAttribute("aria-pressed")) m.setAttribute("aria-pressed", key.getAttribute("aria-pressed"));
    }
    el("more-sep").hidden = !any;
  }

  function wire() {
    for (const id of FILES.concat(AFTER)) { const m = el(id); if (m) m.onclick = () => el(of(id)).click(); }
    const b = btn();
    b.onclick = () => {
      const show = row().hidden;
      row().hidden = !show;
      b.setAttribute("aria-expanded", show ? "true" : "false");
      // the key moves with the state, so a language switch re-renders the
      // label that matches what the disclosure is actually doing (7.9 §1d:
      // on the label and the name — writing the button's text threw its icon away)
      const key = show ? "act.less" : "act.more", lbl = b.querySelector(".tool-lbl");
      if (lbl) { lbl.setAttribute("data-i18n", key); lbl.textContent = t(key); }
      b.setAttribute("data-i18n-aria", key);
      b.setAttribute("aria-label", t(key));
    };
    // 33.0: it opens over the column, so it shuts as a menu does — on a choice, a click elsewhere, Escape
    const shut = (ev) => { if (!row().hidden && !b.contains(ev.target) && (ev.type === "click" || !row().contains(ev.target))) b.click(); };
    doc.addEventListener("pointerdown", shut);
    row().addEventListener("click", shut);
    row().addEventListener("keydown", (ev) => { if (ev.key === "Escape") { b.click(); b.focus(); } });
  }
  return { sync, wire };
}
