/**
 * 15.0 S3: a lesson or a puzzle with the panel shut still says what to do,
 * and what comes next.
 *
 * Up to 14.0 the panel held all of it: the task, whether the move was right,
 * 下一课 / 下一题. Shut it and the board went quiet; only a lesson kept a line
 * of small type over the board (the task strip). This bar takes the bottom
 * strip's place under the board, the shape the game's result bar has
 * (game-end.js, .go-card): a mark, the task or the verdict, and the one next
 * step, which is the panel's own button pressed for you.
 *
 * The stylesheet decides when it shows (the panel shut, or a narrow window
 * where the panel is a sheet); this only fills it.
 * @module trainer/train-bar
 */

/**
 * @param {object} d what it borrows from app.js
 */
export function createTrainBar(d) {
  const { doc, store, appEl, setIcon, learnTaskText, tf } = d;
  const $ = (id) => doc.getElementById(id);
  const put = (node, s) => { if (node && node.textContent !== s) node.textContent = s; };
  const shown = (b) => !!b && !b.hidden && !b.disabled;

  /** The bar's content: the mark, two lines, and which panel button is next. */
  function read() {
    const s = store.session;
    if (s.editor) return null;
    if (s.mode === "learn" && s.learn) {
      const L = s.learn;
      const n = ($("lesson-dots") || { children: [] }).children.length;
      return {
        // 18.0 R7: named — a bare 「1/2」 beside 「点第 1 处，共 3 处」 counted a different thing
        mark: L.done ? "check" : n > 1 ? tf("lm.taskMark", [Math.min(L.ti + 1, n), n]) : "",
        ok: L.done ? true : null,
        head: learnTaskText(), sub: "",
        next: L.done ? "lesson-next" : null,
      };
    }
    if (s.mode === "puzzle" && s.puzzle && $("pz-run").hidden && $("pz-vis").hidden) {
      const P = s.puzzle, fb = P.fb;
      return {
        mark: fb ? (fb.ok ? "check" : "x") : "",
        ok: fb ? fb.ok : null,
        head: fb ? fb.head : P.done ? $("puzzle-task").textContent : $("puzzle-task").dataset.goal || "", sub: fb ? fb.sub || "" : "",
        // solved or given up: the next one; a miss with the question still
        // open: the way to the answer, as the feedback card offers it
        next: P.done ? "puzzle-next" : fb && !fb.ok ? "puzzle-fb-hint" : null,
      };
    }
    return null;
  }

  function sync() {
    const bar = $("tr-bar");
    if (!bar) return;
    const r = read();
    appEl.classList.toggle("has-task", !!r);
    if (!r) return;
    const mark = $("tr-mark");
    if (mark) {
      mark.hidden = !r.mark;
      if (r.mark === "check" || r.mark === "x") setIcon(mark, r.mark);
      else put(mark, r.mark);
    }
    bar.classList.toggle("won", r.ok === true);
    bar.classList.toggle("miss", r.ok === false);
    fit($("tr-head"), r.head);
    const sub = $("tr-sub");
    put(sub, r.sub);
    if (sub) sub.hidden = !r.sub;
    const go = $("tr-next"), target = r.next && $(r.next);
    if (go) {
      go.hidden = !shown(target);
      if (shown(target)) { put(go, target.textContent.trim()); go.dataset.for = r.next; }
    }
  }

  /**
   * 27.0: the lesson task in two lines. Try-first shows the whole prompt here
   * from the first move (up to 26.0 the opening demo's 「演示中」 sat in its
   * place), and a long one — "The pawn on b7 is one step from queening, but
   * the black rook watches b8 — find a quiet rook move" — ran past the bar's
   * two lines at 520px. Rather than clip it, the bar steps down to a shorter
   * form until one fits: without the closing aside in brackets, then only the
   * last clause, which is where the prompts put what to do. The card keeps the
   * whole text, and so does the bar's title.
   */
  const shorter = (s) => {
    const out = [s];
    const bare = s.replace(/\s*[(（][^()（）]*[)）]\s*$/, "");
    if (bare && bare !== s) out.push(bare);
    const parts = bare.split(/\s+—\s+|——|—|(?<=[.?!。？！：:])\s*/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) out.push(parts[parts.length - 1]);
    return out;
  };
  const over = (n) => n.clientHeight > 0 && n.scrollHeight > n.clientHeight + 1;
  const fitAt = { node: null, text: "" }; // what fit() last put, to redo when the bar is measured again
  function fit(node, s) {
    if (!node) return;
    fitAt.node = node; fitAt.text = s;
    const forms = shorter(s);
    let i = 0;
    put(node, forms[0]);
    while (i + 1 < forms.length && over(node)) put(node, forms[++i]);
    const t = i ? s : "";
    if (node.title !== t) node.title = t;
  }
  // the bar is display:none while the panel is open on a wide window; it is
  // measured again when it shows, or when the window narrows
  const view = doc.defaultView;
  if (view && view.ResizeObserver) {
    let seen = -1;
    const ro = new view.ResizeObserver(() => {
      if (!fitAt.node) return;
      const w = fitAt.node.clientWidth;
      if (w !== seen) { seen = w; fit(fitAt.node, fitAt.text); }
    });
    const head = $("tr-head");
    if (head) ro.observe(head);
  }

  function wire() {
    const go = $("tr-next");
    if (go) go.onclick = () => { const b = go.dataset.for && $(go.dataset.for); if (b) b.click(); };
  }

  return { sync, wire };
}
