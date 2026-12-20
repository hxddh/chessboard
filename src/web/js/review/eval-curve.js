/**
 * 复盘的形势曲线：分析面板里的曲线、它的坐标轴、悬停读数与指针。
 *
 * 31.0 §2.1: carved out of review/eval-graph.js, which keeps the gauge beside
 * the board and the marks' colours and asks for this chunk (chunk-curve.js)
 * the first time a game with an analysis has a curve to draw. The bodies are
 * the ones eval-graph.js had; what they read from it (the colours, the score
 * text, the side to move first) and the shared modules arrive in the bag, so
 * the chunk carries no second copy of them.
 * @module review/eval-curve
 */
/**
 * @param {object} d everything this module borrows from app.js
 */
/**
 * The plies the curve's move axis labels: where each move begins (White's
 * ply), plus the first ply when the game starts with Black to move — "30…"
 * is move 30, not a move to skip (Codex #89) — every `every` moves; the
 * first ply is always labelled, whatever its number.
 * @returns {Array<{i:number, no:number}>}
 */
/**
 * The label interval: at most about six labels over the moves plotted — a
 * three-move study from move 50 is three moves, not fifty (Codex #89).
 */
export function tickEvery(firstNo, lastNo) {
  const span = Math.max(0, lastNo - firstNo + 1);
  return [1, 2, 5, 10, 20, 50].find((k) => Math.floor(span / k) <= 6) || 100;
}

export function axisTicks(n, firstMover, moveNo, every) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (i > 0 && (i % 2 === 0) !== (firstMover === "w")) continue;
    const no = moveNo(i);
    if (i === 0 || !(no % every)) out.push({ i, no });
  }
  return out;
}

/**
 * @param {object} d eval-graph.js's bag, plus Review, tdot, chartTokens,
 *   fitCanvas, judgeColours, evalText and gameStartTurn
 */
export function createEvalCurve(d) {
  const {
    doc, store, t, tf, setText, analysisFor, setViewIndex, verboseHistory, boardMoveNo, gameAt,
    Review, tdot, chartTokens, fitCanvas, judgeColours, evalText, gameStartTurn,
  } = d;
  const document = doc;

  function drawEvalCurve() {
    const cv = document.getElementById("eval-curve");
    const a = analysisFor();
    if (!cv || !a) return;
    // 7.6 §3b: a curve asked to draw while its tab, its panel or itself is
    // hidden measures 0×0, and the `max(1, …)` below used to turn that into
    // a 1×1 backing store — which the stylesheet then stretched to 60px of
    // one blurred pixel, a solid red block after opening a library game from
    // the 记录 tab or switching language on the 设置 tab. Nothing drawn from
    // a box that is not laid out; the ResizeObserver on the canvas redraws it
    // the moment it gets a size again.
    const fit = fitCanvas(cv);
    if (!fit) return;
    const { ctx, W, H, dpr } = fit;
    const n = a.scalars.length - 1;
    // 7.8 §2: the height is White's win chance, 50 % on the midline — the
    // scale the marks are judged on. It was ±5 pawns linear, where a game
    // decided by a lost rook still drew as a line hugging the axis for its
    // first thirty moves and a mate as the same height as +5.
    const x = (i) => plotX(i, n, W, dpr);
    const y = (s) => 4 * dpr + (1 - Review.winPct(s) / 100) * (H - 8 * dpr);
    // 12.0 C: the chart tokens (charts.js)
    const k = chartTokens(document);
    const cData = k.line, cLine = k.grid, cAccent = k.now, cPanel = k.panel;
    const JC = judgeColours();

    // 9.0 M2: one thin line in the data colour over a faint fill of the
    // same, on the panel — the shape is the game, nothing else is loud.
    // v8-0-plan A4 painted the area under the line in White's colour and
    // the area over it in Black's: right in principle (the white share of
    // the height is White's chance), but in every theme it made the curve
    // the brightest block on the screen. The fill is still White's share;
    // an unmeasured stretch leaves a gap, not a guess drawn as level.
    let i0 = 0;
    while (i0 <= n) {
      if (a.scalars[i0] == null) { i0++; continue; }
      let i1 = i0;
      while (i1 + 1 <= n && a.scalars[i1 + 1] != null) i1++;
      // a single measured position still owns its column
      const l = i1 > i0 ? x(i0) : x(i0) - dpr, r = i1 > i0 ? x(i1) : x(i0) + dpr;
      ctx.beginPath();
      ctx.moveTo(l, H);
      ctx.lineTo(l, y(a.scalars[i0]));
      for (let i = i0; i <= i1; i++) ctx.lineTo(x(i), y(a.scalars[i]));
      ctx.lineTo(r, H);
      ctx.closePath();
      ctx.fillStyle = cData;
      ctx.globalAlpha = k.area;
      ctx.fill();
      ctx.globalAlpha = 1;
      i0 = i1 + 1;
    }
    // the midline: level is a place. One hairline, in the hairline colour.
    ctx.strokeStyle = cLine;
    ctx.lineWidth = dpr;
    {
      const yy = Math.round(4 * dpr + 0.5 * (H - 8 * dpr)) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke();
    }

    // the line itself (skip null gaps)
    ctx.strokeStyle = cData;
    ctx.lineWidth = 1.5 * dpr;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= n; i++) {
      const s = a.scalars[i];
      if (s == null) { pen = false; continue; }
      if (pen) ctx.lineTo(x(i), y(s));
      else { ctx.moveTo(x(i), y(s)); pen = true; }
    }
    ctx.stroke();
    // current view marker: the board's position, the one accent here
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.moveTo(x(store.game.viewIndex), 2 * dpr); ctx.lineTo(x(store.game.viewIndex), H - 2 * dpr); ctx.stroke();
    // 9.0 M2: the marked moves as small diamonds at the position after each,
    // ? and ?? in the marks' colours (--judge-*), a graded pass's !! and !
    // in the praise colour (v8-0-plan A4), ringed in the panel's colour so
    // they separate from the line they sit on
    for (const { i, tag } of curveMarks(a)) {
      const s = a.scalars[i + 1];
      if (s == null) continue;
      const cx = x(i + 1), cy = y(s), rr = (tag === "??" ? 5.5 : 4.5) * dpr;
      ctx.fillStyle = tag === "??" ? JC.bad : tag === "?" ? JC.mid : JC.good;
      ctx.strokeStyle = cPanel;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rr); ctx.lineTo(cx + rr, cy); ctx.lineTo(cx, cy + rr); ctx.lineTo(cx - rr, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    drawMoveAxis(cv, n);
  }

  /** x of position `i` of `n` on a plot `W` device pixels wide: a 4px margin each side. */
  function plotX(i, n, W, dpr) {
    return n ? (i / n) * (W - 8 * dpr) + 4 * dpr : W / 2;
  }

  /** The plies the curve marks: ? and ??, and a graded pass's !! and !. */
  function curveMarks(a) {
    const out = [];
    const graded = a.v === 2 && Array.isArray(a.grades) ? a.grades : null;
    for (let i = 0; i < a.scalars.length - 1; i++) {
      const tag = a.tags && (a.tags[i] === "?" || a.tags[i] === "??") ? a.tags[i]
        : graded && (graded[i] === "brilliant" || graded[i] === "only") ? "!" : null;
      if (tag) out.push({ i, tag });
    }
    return out;
  }

  /**
   * v8-0-plan A4: the move numbers under the graph — every 1, 2, 5, 10 or
   * 20 moves, whichever leaves at most six — each at the position where
   * that move begins. Written only when the count or the width changes.
   */
  function drawMoveAxis(cv, n) {
    const axis = document.getElementById("curve-x");
    if (!axis) return;
    const w = cv.clientWidth;
    const firstMover = gameStartTurn();
    const every = n ? tickEvery(boardMoveNo(0), boardMoveNo(n - 1)) : 1;
    const key = [n, w, every, firstMover].join("|");
    if (axis.dataset.key === key) return;
    axis.dataset.key = key;
    axis.replaceChildren();
    for (const { i, no } of axisTicks(n, firstMover, boardMoveNo, every)) {
      const s = document.createElement("span");
      s.textContent = String(no);
      s.style.left = ((plotX(i, n, w, 1)) / Math.max(1, w) * 100).toFixed(2) + "%";
      axis.appendChild(s);
    }
  }

  /**
   * 「应走 Nf3」 for ply `i` when it is a ? or ?? and the analysis kept a
   * different best move for the position before it; "" otherwise.
   */
  function bestText(a, i) {
    const tag = a.tags && a.tags[i];
    const uci = a.bests && a.bests[i];
    if ((tag !== "?" && tag !== "??") || !uci || uci.length < 4) return "";
    // a hover asks once a pointer move: the answer is kept per analysis
    let memo = bestMemo.get(a);
    if (!memo) { memo = new Map(); bestMemo.set(a, memo); }
    const key = i + "|" + store.ui.langId;
    if (memo.has(key)) return memo.get(key);
    const g = gameAt(i);
    let mv = null;
    try { mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" }); } catch (e) { mv = null; }
    const played = verboseHistory()[i];
    const out = mv && (!played || mv.san !== played.san) ? tf("curve.best", [mv.san]) : "";
    memo.set(key, out);
    return out;
  }
  const bestMemo = new WeakMap();

  /**
   * Has `el` the keyboard's focus (a Tab, not a click)? Safari 14 — the
   * macOS 11 floor's WKWebView — has no :focus-visible and throws on it;
   * there the readout stays the pointer's (a11y.js focusIsVisible, the
   * same guard).
   */
  function keyFocused(el) {
    if (!el || document.activeElement !== el) return false;
    try { return el.matches(":focus-visible"); } catch (_) { return false; }
  }

  /**
   * 7.8 §2: what is at position `i`, as Lichess's graph says it — the move
   * that led there and the score after it; 12.0 C: and White's win chance,
   * the scale the curve is drawn on. Shown for the pointer, and for the
   * keyboard while the curve has focus (←/→ walk it, drawEvalBar calls this).
   */
  function tipAt(i) {
    const a = analysisFor();
    const curveEl = document.getElementById("eval-curve");
    const tipEl = document.getElementById("curve-tip");
    if (!a || !tipEl || !curveEl) return;
    const rect = curveEl.getBoundingClientRect();
    const n = a.scalars.length - 1;
    const s = a.scalars[i];
    const score = s == null ? t("rv.evalNone") : tdot(evalText(s), tf("curve.win", [Math.round(Review.winPct(s))]));
    const vh = verboseHistory();
    const mv = i > 0 ? vh[i - 1] : null;
    const head = mv ? tf("curve.hover", [boardMoveNo(i - 1), (mv.color === "b" ? "…" : "") + mv.san, score])
      : tf("curve.atScore", [0, score]);
    if (tipEl.childElementCount !== 3) {
      const main = document.createElement("span");
      const best = document.createElement("span");
      best.className = "curve-tip-best";
      const h = document.createElement("span");
      h.className = "curve-tip-hint";
      tipEl.replaceChildren(main, best, h);
    }
    setText(tipEl.firstElementChild, head);
    // 9.0 M2: on a ? or ??, what the engine would have played instead
    setText(tipEl.children[1], i > 0 ? bestText(a, i - 1) : "");
    setText(tipEl.lastElementChild, t("tip.evalCurve"));
    tipEl.hidden = false;
    // centred on the point, kept inside the panel
    const wrap = tipEl.offsetParent || curveEl.parentElement;
    const wr = wrap.getBoundingClientRect();
    const half = tipEl.offsetWidth / 2;
    const px = rect.left - wr.left + 4 + (n ? (i / n) * (rect.width - 8) : rect.width / 2);
    tipEl.style.left = Math.max(half, Math.min(wr.width - half, px)) + "px";
    tipEl.style.top = (rect.top - wr.top) + "px";
  }

  /** The curve answers the pointer: a click or a drag walks the replay, a hover says where. */
  function wire() {
    const curveEl = document.getElementById("eval-curve");
    if (curveEl) {
      // `snap`: a press lands on a marked move when it is within 10px of its
      // dot (v8-0-plan A4) — on a long game the positions are 4px apart and
      // "click the mistake" was a pixel hunt. A drag does not snap: it is a
      // scrub through every position, and must not stick to the dots.
      const jumpOnCurve = (ev, snap) => {
        const a = analysisFor();
        if (!a) return;
        const rect = curveEl.getBoundingClientRect();
        const n = a.scalars.length - 1;
        const frac = (ev.clientX - rect.left - 4) / Math.max(1, rect.width - 8);
        let to = Math.round(Math.max(0, Math.min(1, frac)) * n);
        if (snap) {
          let near = 10;
          for (const { i } of curveMarks(a)) {
            const d = Math.abs(ev.clientX - rect.left - plotX(i + 1, n, rect.width, 1));
            if (d <= near) { near = d; to = i + 1; }
          }
        }
        setViewIndex(to);
      };
      curveEl.onclick = (ev) => jumpOnCurve(ev, true);
      // the time machine: hold the curve and drag — the board scrubs with the
      // pointer, every position on the way is really committed (same call the
      // click makes), and letting go simply stops
      curveEl.onpointerdown = (ev) => {
        curveEl.setPointerCapture(ev.pointerId);
        jumpOnCurve(ev, true);
      };
      // 7.8 §2: what is under the pointer, as Lichess's graph says it — the
      // move that led to that position and the score after it
      const tipEl = document.getElementById("curve-tip");
      const showCurveTip = (ev) => {
        const a = analysisFor();
        if (!a) return;
        const rect = curveEl.getBoundingClientRect();
        const n = a.scalars.length - 1;
        const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left - 4) / Math.max(1, rect.width - 8)));
        tipAt(Math.round(frac * n));
      };
      curveEl.onpointermove = (ev) => { showCurveTip(ev); if (ev.buttons & 1) jumpOnCurve(ev); };
      curveEl.onpointerleave = () => { if (tipEl && !keyFocused(curveEl)) tipEl.hidden = true; };
      // the keyboard's readout: focus shows the board's position, blur hides it
      curveEl.onfocus = () => { if (keyFocused(curveEl)) tipAt(store.game.viewIndex); };
      curveEl.onblur = () => { if (tipEl) tipEl.hidden = true; };
      curveEl.style.cursor = "pointer";
    }
  }

  /** the gauge's repaint keeps a keyboard-focused curve's readout on the board's position */
  function followTip(cv) { if (keyFocused(cv)) tipAt(store.game.viewIndex); }

  return { drawEvalCurve, wire, followTip };
}
