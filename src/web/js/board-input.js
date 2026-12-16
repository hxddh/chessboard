// Board pointer, drag, shape annotations and wheel-scrubbing input controller.

export function shapeColor(ev) {
  if (ev.shiftKey && ev.altKey) return "Y";
  if (ev.shiftKey) return "R";
  if (ev.altKey) return "B";
  return "G";
}

export function createWheelStepper({ threshold = 32, cooldownMs = 90, resetMs = 260, step }) {
  let acc = 0, lastEv = 0, lastStep = -Infinity;
  return function onDelta(deltaY, deltaMode = 0, now = Date.now()) {
    if (!Number.isFinite(deltaY) || deltaY === 0) return false;
    const dy = deltaY * (deltaMode === 1 ? 24 : deltaMode === 2 ? 120 : 1);
    if (now - lastEv > resetMs || (acc !== 0 && Math.sign(acc) !== Math.sign(dy))) acc = 0;
    lastEv = now;
    acc += dy;
    if (Math.abs(acc) < threshold) return false;
    if (now - lastStep < cooldownMs) {
      acc = Math.sign(acc) * Math.min(Math.abs(acc), threshold);
      return false;
    }
    const dir = acc > 0 ? 1 : -1;
    acc = 0;
    lastStep = now;
    step(dir);
    return true;
  };
}

export function attachBoardInput(d) {
  const {
    canvas, BoardView, store, game, EdLazy, Host, Audio2,
    curTask, puzzleHumanSide, isLive, canBranchHere, viewGame, appGameOver,
    inModal, onSquareClick, draw, toggleCircle, toggleArrow,
    sanHistory, viewIndex, setViewIndex,
  } = d;

  const pt = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (canvas.width / r.width), y: (ev.clientY - r.top) * (canvas.height / r.height) };
  };

  function grabbableAt(sq) {
    if (store.session.editor) return true;
    if (store.session.mode === "learn") {
      if (!store.session.learn || store.session.learn.done || store.session.learn.demoing) return false;
      const task = curTask();
      if (task.type === "tap") return false;
      const p = store.session.learn.g.get(sq), me = store.session.learn.gs ? store.session.learn.gs.side : "w";
      return !!p && p.color === me && store.session.learn.g.turn() === me && (!task.only || p.type === task.only);
    }
    if (store.session.mode === "puzzle") {
      if (!store.session.puzzle || store.session.puzzle.done || store.session.puzzle.hidden) return false;
      const p = store.session.puzzle.g.get(sq);
      return !!p && p.color === puzzleHumanSide() && store.session.puzzle.g.turn() === p.color;
    }
    if (store.session.retry) {
      const r = store.session.retry, p = r.g.get(sq);
      return !r.verdict && !!p && p.color === r.side && r.g.turn() === r.side;
    }
    if (!isLive()) {
      if (!canBranchHere()) return false;
      const g = viewGame(), p = g.get(sq);
      return !!p && p.color === g.turn();
    }
    if (appGameOver()) return false;
    if (store.session.mode === "ai" && game.turn() !== store.session.humanColor) return false;
    const p = game.get(sq);
    return !!p && p.color === game.turn();
  }

  canvas.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    if (!store.session.editor) return;
    const p = pt(ev), sq = BoardView.cellAt(p.x, p.y);
    if (sq) EdLazy.ui.erase(sq);
  });

  canvas.addEventListener("pointerdown", (ev) => {
    const p = pt(ev), sq = BoardView.cellAt(p.x, p.y);
    if (!sq) return;
    if (ev.button === 2) {
      if (inModal()) return;
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
      store.ui.shaping = { from: sq, over: sq, color: shapeColor(ev) };
      return;
    }
    if (ev.button !== 0) return;
    try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
    onSquareClick(sq);
    if (store.session.editor) { store.ui.painting = sq; return; }
    store.ui.dragging = store.game.selection && store.game.selection.sq === sq ? { from: sq } : null;
    if (store.ui.dragging) canvas.style.cursor = "grabbing";
  });

  canvas.addEventListener("pointermove", (ev) => {
    const p = pt(ev);
    if (store.ui.shaping) {
      const sq = BoardView.cellAt(p.x, p.y);
      if (sq && sq !== store.ui.shaping.over) { store.ui.shaping.over = sq; draw(); }
      return;
    }
    if (store.ui.painting) {
      const sq = BoardView.cellAt(p.x, p.y);
      if (sq && sq !== store.ui.painting) { store.ui.painting = sq; EdLazy.ui.click(sq); }
      return;
    }
    if (!store.ui.dragging) {
      const sq = BoardView.cellAt(p.x, p.y);
      canvas.style.cursor = sq && grabbableAt(sq) ? "grab" : "default";
      return;
    }
    const over = BoardView.cellAt(p.x, p.y);
    const legal = !!(over && store.game.selection && store.game.selection.targets.includes(over));
    store.ui.dragging = { from: store.ui.dragging.from, x: p.x, y: p.y, over, legal };
    draw();
  });

  canvas.addEventListener("pointerup", (ev) => {
    store.ui.painting = null;
    if (store.ui.shaping) {
      const s = store.ui.shaping;
      store.ui.shaping = null;
      const p = pt(ev), sq = BoardView.cellAt(p.x, p.y) || s.over;
      if (!sq || sq === s.from) toggleCircle(s.from, s.color);
      else toggleArrow(s.from, sq, s.color);
      return;
    }
    const wasDrag = store.ui.dragging;
    store.ui.dragging = null;
    canvas.style.cursor = "default";
    if (!wasDrag) return;
    const p = pt(ev), sq = BoardView.cellAt(p.x, p.y);
    const refused = !sq || sq === wasDrag.from || !(store.game.selection && store.game.selection.targets.includes(sq));
    const g = store.session.retry ? store.session.retry.g : viewGame();
    const held = refused ? g.get(wasDrag.from) : null;
    const cap = !refused && sq ? g.get(sq) : null;
    draw();
    if (sq && !refused && wasDrag.x && store.ui.haptics) Host.haptic(cap ? "level" : "align");
    if (sq && sq !== wasDrag.from) onSquareClick(sq);
    else if (held && wasDrag.x) {
      Audio2.playRefused();
      if (store.ui.haptics) Host.haptic("generic");
    }
    if (held) BoardView.reboundDrag(held, wasDrag.from, p.x, p.y);
  });

  canvas.addEventListener("pointercancel", () => {
    store.ui.painting = store.ui.shaping = store.ui.dragging = null;
    canvas.style.cursor = "default";
    draw();
  });

  const onWheelStep = createWheelStepper({
    step(dir) {
      const total = sanHistory().length;
      if (!total) return;
      const cur = viewIndex(), next = Math.max(0, Math.min(total, cur + dir));
      if (next !== cur) setViewIndex(next);
    },
  });
  canvas.addEventListener("wheel", (ev) => {
    if (inModal() || store.session.editor || store.session.retry) return;
    if (store.ui.dragging || store.ui.shaping || store.ui.painting) return;
    if (store.session.mode !== "ai" && store.session.mode !== "pvp") return;
    if (!sanHistory().length || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    ev.preventDefault();
    onWheelStep(ev.deltaY, ev.deltaMode, ev.timeStamp || Date.now());
  }, { passive: false });
}
