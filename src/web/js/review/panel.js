/**
 * 复盘面板：精准度、着法标记与分级、关键时刻、把转折点收进错题本，和导出复盘图。
 *
 * v8-0-plan F4 (M3): the review panel's code, moved out of app.js — the
 * view that follows every sync (setAnalyzeUI: the 分析 buttons, the engine
 * lines of the analysis, the curve's box). 34.0: the report card and what is
 * exported of it are review/report-card.js, a chunk this asks for once a
 * game has an analysis.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createReviewPanel()`, createLibraryUI's shape; nothing here reaches back
 * into app.js. The pure modules are imported, not passed.
 * @module review/panel
 */
import { loadChunk } from "../chunk.js";
import { REVIEW_CHUNKS } from "../lazy-content.js";
import { Chess } from "../chess.js";
import { ChessHost } from "../host.js";
import { ChessMistakes } from "../mistakes.js";
import { ChessSrs } from "../srs.js";
import { ChessReview } from "../review.js";
import { ChessReviewGrade as Grade } from "../review-grade.js";
import { ChessRepertoire } from "../repertoire.js";
import { ChessExplain } from "../explain.js";
import { tdot } from "../tdot.js";
import { youSide } from "../app-state.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createReviewPanel(d) {
  const {
    doc, store, t, tf, analysisFor, sanHistory, viewGame, avail, inModal, setText, toast,
    deskHead, lineRows, paintLineRow, reviewLines, savePvAsVariation, lockPgnEdits,
    drawEvalCurve, drawEvalBar, renderWhyLine, renderRetry, renderMoments,
  } = d;
  const document = doc;

  function setAnalyzeUI() {
    if (store.session.analyzing && !card.asked) ensureCard().catch(() => {}); // here by the time the pass is over
    const btn = document.getElementById("an-run");
    // while a run is in flight the primary button becomes the stop control —
    // a deep pass over a long game is a minute of engine time to be stuck in
    // 27.0 §5.1: an automatic pass told to step aside (turn.js invalidateEngine)
    // is over as far as the player is concerned — the next game is on the board.
    // Its last search can take seconds to come back on a single-threaded engine
    // (WebKit: 3.8 s on CI), and 「停 3/24」 should not sit there meanwhile.
    // 精析 still waits for it below: a pass started now would be refused
    const running = store.session.analyzing && !(store.session.autoPass && store.session.analyzeAbort);
    if (btn) {
      btn.disabled = !running && !sanHistory().length;
      btn.textContent = running ? tf("act.stopAt", [store.session.analyzeProgress]) : t("act.analyze");
      btn.title = t(running ? "tipRun.stop" : "tipRun.analyze");
    }
    const deep = document.getElementById("an-deep");
    if (deep) deep.disabled = store.session.analyzing || !sanHistory().length;
    const wrap = document.getElementById("eval-wrap");
    if (wrap) {
      wrap.hidden = !analysisFor();
      // 7.7 §5: the curve is drawn for every analysed game. 5.1 hid it below
      // the verdict's sample floor (Review.longEnough, 30 judged moves) as
      // "an empty box with a flat line in it" — but a curve over eleven moves
      // is not empty, it is short, and hiding it meant the one picture of the
      // game was missing after every analysis of an ordinary short game (the
      // 7.7 walk-through: no curve in three screenshots at 1440×900). The
      // floor still decides what the report may *say* (verdictKey); what
      // happened is always worth showing.
      if (!wrap.hidden) drawEvalCurve();
    }
    drawEvalBar();
    // the export and the mark legend describe a report — none, and they do
    // not stand there promising one (audit F7)
    avail(document.getElementById("report-export"), !!analysisFor());
    avail(document.getElementById("report-md"), !!analysisFor());
    avail(document.getElementById("report-json"), !!analysisFor());
    // v11-0-plan P: the mark legend is a first-time note — it stands under
    // the first analysis kept on this device; after that the curve carries it
    // as its tooltip, and the marks speak for themselves
    const kept = store.session.analysesKept;
    avail(document.getElementById("analysis-legend"), !!analysisFor() && !(kept && kept.length > 1));
    const box = document.querySelector(".curve-box");
    if (box && box.title !== t("hint.analysis")) box.title = t("hint.analysis");
    const pvEl = document.getElementById("pv-line");
    if (pvEl) {
      const a = analysisFor();
      const vi = store.game.viewIndex;
      const turn = viewGame().turn();
      const lines = a ? reviewLines(a, vi, turn) : [];
      // 再试一次 hides the lines: at the position before the mistake they are the answer
      pvEl.hidden = !lines.length || !!store.session.retry;
      // 7.6 (v7-6-plan §2): rebuilt only when what it shows changes. This
      // runs once a ply while a pass is in flight, over the previous
      // analysis's line — the same line every time — and rebuilding it
      // swapped the chip under a pointer that was mid-press for a new node:
      // the click then went to #pv-line itself and pinned nothing.
      const depth = a && a.depths ? a.depths[vi] : null;
      const key = lines.length ? JSON.stringify([lines, turn, depth || null,
        inModal(), store.ui.langId, !!store.session.analyzing]) : "";
      const fresh = pvEl.dataset.key !== key;
      pvEl.dataset.key = key;
      if (fresh) pvEl.replaceChildren();
      if (lines.length && fresh) {
        // 7.8 §2: the same desk as 持续分析 — a head with the depth, then one
        // row per line, numbered 1, 2, 3, each a score box and its moves. The
        // principal line used to be 「引擎主变」 and the others 「第 2 线」
        // 「第 3 线」, one thing under two names. Every chip is a button: a
        // click walks the board into that line, whichever line it is.
        const head = deskHead();
        setText(head.firstElementChild, tdot(t("an.pv"), depth ? tf("an.depthN", [depth]) : ""));
        pvEl.appendChild(head);
        const rows = lineRows(lines.length);
        rows.forEach((row, i) => { paintLineRow(row, i, lines[i], lines[i].sans, turn); pvEl.appendChild(row); });
        // …and the principal line can be kept: written into the tree as a
        // variation at this position (Q2.3)
        if (!inModal()) {
          const save = document.createElement("button");
          save.type = "button";
          save.className = "pv-act";
          save.textContent = t("an.pvSave");
          save.title = t("tip.pvSave");
          save.onclick = () => { savePvAsVariation(lines[0].sans.slice()); };
          head.appendChild(save);
        }
      }
    }
    renderRetry();
    renderReview();
    renderMoments();
    renderWhyLine(); // after the moments: it stands down for the card's ply (18.0 R4)
    lockPgnEdits();
  }

  /**
   * 34.0: the report itself (review/report-card.js) is drawn once a game has an
   * analysis, so it is a chunk; the modules it reads are the bundle's own.
   */
  const REPORT_BOXES = ["review-body", "report-card", "acc-line", "rv-mistakes", "rv-full"];
  const card = { real: null, asked: null, due: false };
  function ensureCard() {
    if (!card.asked) {
      const { file, global } = REVIEW_CHUNKS.card;
      card.asked = loadChunk(file, global).then((create) => (card.real = create(Object.assign({
        Chess, Host: ChessHost, Mistakes: ChessMistakes, Srs: ChessSrs, Review: ChessReview, Grade, Rep: ChessRepertoire, Explain: ChessExplain, tdot, youSide, loadChunk, REPORT: REVIEW_CHUNKS.report,
      }, d))), (e) => { card.asked = null; throw e; });
    }
    return card.asked;
  }
  function renderReview() {
    if (card.real) { card.real.renderReview(); return; }
    if (!analysisFor()) { for (const id of REPORT_BOXES) { const b = document.getElementById(id); if (b) b.hidden = true; } return; }
    // asked for as the pass started and not here yet: painted once, when it comes
    if (card.due) return;
    card.due = true;
    ensureCard().then(() => { card.due = false; card.real.renderReview(); }, () => { card.due = false; });
  }
  const failed = () => { toast(t("msg.file.readFailed"), "fault"); };
  const exportReport = () => ensureCard().then((c) => c.exportReport(), failed);
  const exportReviewText = (kind) => ensureCard().then((c) => c.exportReviewText(kind), failed);

  return { setAnalyzeUI, renderReview, exportReport, exportReviewText };
}
