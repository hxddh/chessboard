/**
 * 复盘的形势图：棋盘边的形势条，和分析面板里的形势曲线。
 *
 * v8-0-plan F4 (M3): the first piece of app.js's review region to move into
 * review/ — the gauge beside the board (drawEvalBar), the curve under the
 * report (drawEvalCurve), the colours both paint the marks in
 * (judgeColours), and the curve's pointer handling (wire). Moved, not
 * rewritten: the bodies are the ones app.js had. 31.0: the curve itself is
 * review/eval-curve.js, a chunk; drawEvalCurve() here is its door.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createEvalGraph()`, createLibraryUI's shape; nothing here reaches back
 * into app.js. The pure modules are imported, not passed.
 * @module review/eval-graph
 */
import { ChessReview } from "../review.js";
import { tdot } from "../tdot.js";
import { chartTokens, fitCanvas } from "../charts.js";
import { loadChunk } from "../chunk.js";

export function createEvalGraph(d) {
  const {
    doc, store, t, tf, setText, analysisFor, setViewIndex, verboseHistory, boardMoveNo, startFen, gameAt,
  } = d;
  const document = doc;
  const Review = ChessReview;

  /**
   * The judgement colours, from the same tokens the stylesheet reads.
   *
   * The eval curve painted `?` and `??` markers as two hard-coded hexes while
   * the move list's `?!` `?` `??` annotations used two *different* hard-coded
   * hexes plus --danger — three copies of one idea, none of which any theme
   * could reach. 缺陷 8. Now there is one scale (--judge-soft / -mid / -bad),
   * each board palette answers for it, and the canvas asks the document for
   * the same value the CSS uses. Read per call: a theme change is exactly when
   * these move, and this runs once per repaint of a chart, not per frame.
   */
  function judgeColours() {
    const css = getComputedStyle(document.documentElement);
    const pick = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return {
      soft: pick("--judge-soft", "#c9b458"),
      mid: pick("--judge-mid", "#e0a03c"),
      bad: pick("--judge-bad", "#e05252"),
      good: pick("--judge-good", "#4caf6a"),
    };
  }


  /**
   * The eval gauge for the position the board is standing on.
   *
   * Pure rendering of `analysis.scalars[viewIndex]` — no engine call, which is
   * the whole reason this is review-only. During a live game `analysisFor()`
   * is null (the signature is the PGN, and that changes every move), so the
   * gauge hides itself without needing a mode check, and there is no way for
   * it to become an answer key while somebody is still playing.
   *
   * 7.7 §5: a vertical gauge down the board's left edge, where Lichess keeps
   * it, instead of a bar in the panel — the number is about the board, so it
   * stands beside the board, and it reads with the panel shut. White's share
   * fills from White's side, so it turns over with the board. Where the
   * window leaves no room beside the frame (a board that is width-bound), it
   * moves onto the frame's own left edge rather than off the screen.
   */
  function drawEvalBar() {
    const row = document.getElementById("eval-bar-row");
    const bar = document.getElementById("eval-bar");
    const fill = document.getElementById("eval-bar-fill");
    const text = document.getElementById("eval-bar-text");
    if (!row || !bar || !fill || !text) return;
    const a = analysisFor();
    const inReview = !!a && !store.session.editor && store.session.mode !== "learn" && store.session.mode !== "puzzle";
    if (!inReview) { row.hidden = true; return; }
    row.hidden = false;
    row.classList.toggle("is-flipped", !!store.game.flipped);
    // room to the left of the frame: the stage's padding plus whatever the
    // centring leaves. The gauge and its gap need about 20px.
    // v8-0-plan A4: in the wide layout what stands to the left of the frame
    // is the info column, 8px off it — the gauge lay across its cards, so
    // the room is measured to that column where there is one
    const wrap = document.getElementById("board-wrap");
    const col = document.getElementById("info-col");
    const edge = col && col.offsetParent ? col.getBoundingClientRect().right : 0;
    // …and the number beside it needs more than the gauge does: where it
    // would run off the window's edge (600 wide: 「12.5」 cut to 「2.5」) it
    // goes the way the inset gauge's number goes, to the curve and the
    // screen reader
    const wr = wrap ? wrap.getBoundingClientRect() : null;
    const room = wr ? wr.left - edge : 0;
    // 14.0 A1: the rail beside the board is an edge too — measured from the
    // window's, the number ran under it (「+5.6」 read 「.6」 at 1440×900).
    // Only a rail level with the board: the portrait one is a bar below it
    const rail = document.getElementById("rail");
    const rr = rail && rail.offsetParent && wr ? rail.getBoundingClientRect() : null;
    const railRoom = rr && rr.top < wr.bottom && rr.bottom > wr.top && rr.right <= wr.left ? wr.left - rr.right : Infinity;
    row.classList.toggle("is-inset", room < 24 || railRoom < 18);
    row.classList.toggle("is-tight", room >= 24 && railRoom >= 18 && Math.min(room, railRoom) < 56);
    const cp = a.scalars[store.game.viewIndex];
    const frac = Review.evalBar(cp);
    // the curve is a slider for the keyboard: ← / → (the global replay keys)
    // move it, and this is what a screen reader says at each stop
    const cv = document.getElementById("eval-curve");
    if (cv) {
      cv.setAttribute("aria-valuemin", "0");
      cv.setAttribute("aria-valuemax", String(a.scalars.length - 1));
      cv.setAttribute("aria-valuenow", String(store.game.viewIndex));
      cv.setAttribute("aria-valuetext", tdot(tf("curve.at", [store.game.viewIndex]), frac == null ? t("rv.evalNone") : evalText(cp)));
      if (Curve.real) Curve.real.followTip(cv); // the curve's readout, when it is here (31.0)
    }
    if (frac == null) {
      // measured and level is not the same thing as never measured
      bar.classList.add("is-unmeasured");
      fill.style.height = "50%";
      setText(text, t("rv.evalNone"));
      row.classList.remove("white-ahead", "black-ahead");
      return;
    }
    bar.classList.remove("is-unmeasured");
    fill.style.height = (frac * 100).toFixed(1) + "%";
    setText(text, evalText(cp));
    // the number sits at the end of the side that is ahead, like the fill
    row.classList.toggle("white-ahead", frac >= 0.5);
    row.classList.toggle("black-ahead", frac < 0.5);
  }

  /** Who plays ply 0 of the game on the board. */
  function gameStartTurn() {
    const f = startFen();
    return f && f.split(" ")[1] === "b" ? "b" : "w";
  }

  /** "+0.4", "−1.2", or "+#" — a forced mate has no meaningful pawn count. */
  function evalText(cp) {
    return Math.abs(cp) >= 5000
      ? (cp > 0 ? "+#" : "−#")
      : (cp > 0 ? "+" : cp < 0 ? "−" : "") + (Math.abs(cp) / 100).toFixed(1);
  }

  // 31.0 §2.1: the curve under the report — its drawing, its axis, its tip and
  // its pointer — is review/eval-curve.js (chunk-curve.js), asked for the first
  // time a game with an analysis has a curve to draw; the gauge stays here
  const Curve = { real: null, loading: null };
  const curveBag = () => Object.assign({ Review, tdot, chartTokens, fitCanvas, judgeColours, evalText, gameStartTurn }, d);
  function drawEvalCurve() {
    if (Curve.real) { Curve.real.drawEvalCurve(); return; }
    if (!document.getElementById("eval-curve") || !analysisFor() || Curve.loading) return;
    Curve.loading = loadChunk("chunk-curve.js", "createEvalCurve").then((create) => {
      Curve.real = create(curveBag());
      Curve.real.wire();
      Curve.real.drawEvalCurve();
    }, () => { Curve.loading = null; });
  }
  /** The curve's pointer is wired with it, once it is here. */
  function wire() {}

  return { judgeColours, drawEvalBar, evalText, drawEvalCurve, wire };
}
