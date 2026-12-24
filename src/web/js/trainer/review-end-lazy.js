/**
 * 复习收尾页的入口：什么时候出现、按下去去哪里。
 *
 * 34.0: the page itself is a chunk (trainer/review-end.js), asked for when a
 * review answer is counted (puzzle-rating.js countReview). Without it, or
 * with nothing answered this sitting, show() is false and trainer/puzzles.js
 * says the old line in a toast instead.
 * @module trainer/review-end-lazy
 */
/** @param {object} d store, t, sync, dailyJump, playNext, smartNext, `left()` the reviews still due today */
export function createReviewEnding(d) {
  const { store } = d;
  const state = { on: false, real: null };
  /** the plan's step under way, null outside a sitting */
  const step = () => { const p = store.session.daily; return (p && p.steps[p.i]) || null; };
  function off() { state.on = false; store.session.rvLog = null; }
  function go() {
    const s = step();
    off();
    if (s && d.dailyJump(s)) store.commit("session", "sync"); else d.playNext();
  }
  function show() {
    const log = store.session.rvLog;
    if (!window.createReviewEnd || !log || !Object.keys(log).length) return false;
    if (!state.real) state.real = window.createReviewEnd({ doc: document, store, t: d.t, left: d.left, step, go, more: () => { off(); d.smartNext(); } });
    state.on = true;
    d.sync();
    return true;
  }
  return {
    show, off, go,
    get on() { return state.on; },
    /** another puzzle is on the board: the page goes, the sitting's log stays */
    hide() { state.on = false; },
    paint() { if (state.real) state.real.paint(state.on); },
  };
}
