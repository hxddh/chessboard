/**
 * 「为什么错」与「再试一次」的门：review/retry.js (chunk-retry.js) 在对局有了
 * 分析之后按需载入。
 *
 * 30.0: 再试一次, the reasons under the engine lines and the list of mistakes
 * all need an analysis before they have anything to say — so none of them is
 * first-paint code. The first call made while an analysis exists asks for the
 * chunk; until it is here each door answers what it would with nothing to
 * show (no list, no line, no retry board), and `onReady` repaints the review
 * once it is. 再试一次 itself can only start from inside the chunk (the
 * key-moments card, which waits for it), so the board's retry model and
 * click never meet the empty door.
 *
 * The pure modules retry.js used to import are handed over from here: these
 * imports are the main bundle's own objects, and a chunk that imported them
 * would carry copies (moments-lazy.js's rule).
 * @module review/retry-lazy
 */
import { loadChunk } from "../chunk.js";
import { Chess } from "../chess.js";
import { ChessBoardView } from "../board.js";
import { ChessEngine } from "../engine.js";
import { ChessExplain } from "../explain.js";
import { ChessMistakes } from "../mistakes.js";
import { ChessReview } from "../review.js";
import { youSide } from "../app-state.js";
import { PRESSURE } from "../progress-metrics.js";

/** what retry.js's factory returns, and what each door answers before it is here */
const DOORS = {
  renderMistakeList: undefined, renderWhyLine: undefined, renderRetry: undefined,
  startRetry: undefined, showAnswer: undefined, startLearn: undefined, retryClick: undefined,
  retryModel: null, mistakeFacts: null, retryFacts: null, mistakeMotif: null, mistakeClass: null, mistakeKey: null, shownLine: null, playShown: undefined, shownFact: "",
  writeWhy: undefined, plyLabel: "", clockNote: null, clockThought: null, learnPlies: [], mistakePlies: [],
  causeShapes: { arrows: [], circles: [] }, bankState: null, bank: undefined,
};

/**
 * @param {object} d the bag retry.js's createRetry() takes, plus `onReady`
 */
export function createRetryLazy(d) {
  const state = { real: null, loading: null };
  const bag = Object.assign({ Chess, ChessBoardView, ChessEngine, ChessExplain, ChessMistakes, ChessReview, youSide, PRESSURE }, d);

  function ensure() {
    if (state.real) return Promise.resolve(state.real);
    if (!state.loading) {
      state.loading = loadChunk("chunk-retry.js", "createRetry").then((create) => {
        state.real = create(bag);
        if (d.onReady) d.onReady();
        return state.real;
      }, (err) => { state.loading = null; throw err; });
    }
    return state.loading;
  }

  const out = { ensure, ready: () => !!state.real };
  for (const [name, empty] of Object.entries(DOORS)) {
    out[name] = (...a) => {
      if (state.real) return state.real[name](...a);
      // nothing to say before an analysis exists: no chunk asked for either
      if (d.analysisFor()) ensure().catch(() => {});
      return Array.isArray(empty) ? [] : empty && typeof empty === "object" ? { arrows: [], circles: [] } : empty;
    };
  }
  return out;
}
