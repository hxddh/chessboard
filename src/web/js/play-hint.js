/**
 * 提示 in a game you are playing: the piece first, the move after it.
 *
 * 21.0 T3: through 19.x one press of H in a game was the answer — 「提示 ·
 * Nf3」 and the arrow — while the puzzles had shown the piece first since
 * 8.x (trainer/puzzle-hint.js). Now a game does what a puzzle does: the first
 * press rings the piece the engine would move (「提示：动亮圈里的这个子。再按一次看
 * 答案」), the second, on the same position, draws the arrow and names the
 * move. The engine is asked once; the second press reads what the first one
 * found. Moved out of app.js, which was at its line ceiling.
 * @module play-hint
 */
import { Chess } from "./chess.js";
import { lineMotif, mateMotif } from "./motif.js";
import { tdot } from "./tdot.js";
import { loadChunk } from "./chunk.js";
import { ChessEngine } from "./engine.js";

/**
 * 34.0: 提示's reason (play-coach.js hintReason) — a chunk, so a promise; the
 * plain 「动亮圈里的这个子」 when it cannot come.
 */
export async function hintReason(fen, uci, pv, t, tf) {
  try {
    const m = await loadChunk("chunk-playcoach.js", "CHESS_PLAY_COACH");
    return m.hintReason({ Chess, lineMotif, mateMotif }, fen, uci, pv, t, tf);
  } catch (_) { return { first: t("pz.hintPiece"), second: "" }; }
}

/**
 * @param {object} d what this borrows from app.js
 */
export function createPlayHint(d) {
  const { store, t, tf, toast, game, isLive, appGameOver, engineOut, engineDownToast, stopLiveAnalysis,
    learnHint, showPuzzleAnswer, sync, OppUI } = d;

  // 34.0: the coach beside the game and 提示's reasons — play-coach.js, a chunk
  // asked for once a game against the engine has a move
  const lz = { real: null, asked: null };
  const chunk = () => lz.asked || (lz.asked = loadChunk("chunk-playcoach.js", "CHESS_PLAY_COACH").then((m) => { lz.real = m.createPlayCoach(Object.assign({ Chess, el: (id) => document.getElementById(id) }, d)); sync(); return m; }, (e) => { lz.asked = null; throw e; }));

  /** Paint the coach's card; true while it stands where the opening's name does. */
  function coach() {
    const s = store.session, on = s.mode === "ai" && s.coachSay !== "off" && !s.analysisBoard && !store.game.imported && game.history().length > 0 && isLive() && !appGameOver();
    if (on && !lz.real) chunk().catch(() => {});
    return !!lz.real && lz.real.paint(on);
  }

  /** The ring the first press put on the board, while its position stands. */
  function piece() {
    const p = store.session.hintPiece;
    return p && isLive() && p.fen === game.fen() && !store.session.hintMove ? p : null;
  }

  async function request() {
    if (store.session.mode === "learn" && store.session.learn) { learnHint(); return; }
    if (store.session.mode === "puzzle") { showPuzzleAnswer(); return; }
    if (!ChessEngine) { toast(t("msg.engine.unavailable"), "fault"); return; }
    if (engineOut()) { engineDownToast(); return; }
    if (!isLive()) { toast(t("msg.replay.returnToLive"), "fix"); return; }
    if (appGameOver()) return;
    if (store.session.mode === "ai" && (store.session.engineThinking || game.turn() !== store.session.humanColor)) return;
    // the second press: the answer the first one found, with its concise reason
    const shown = piece();
    if (shown) {
      store.session.hintPiece = null;
      store.session.hintMove = { from: shown.from, to: shown.to, fen: shown.fen, san: shown.san, why2: shown.why2 || "" };
      store.commit("session", "sync");
      toast(tdot(t("chrome.hint"), shown.san, shown.why2));
      return;
    }
    // 22.0 F3: a third press says the answer again; through 21.0 it searched
    // afresh and put the ring back over an arrow already given
    const told = store.session.hintMove;
    if (told && told.fen === game.fen() && isLive()) { toast(tdot(t("chrome.hint"), told.san, told.why2)); return; }
    if (store.session.hintPending || store.session.analyzing) return;
    const sig = game.fen();
    store.session.hintPending = true;
    await stopLiveAnalysis();
    store.commit("session", "sync");
    let e = null;
    try { e = await ChessEngine.analyze(sig, 400); } catch (_) {}
    store.session.hintPending = false;
    if (!isLive() || game.fen() !== sig) { sync(); return; }
    if (!e || !e.best) { sync(); toast(t("msg.engine.noHint"), "fault"); return; }
    const from = e.best.slice(0, 2), to = e.best.slice(2, 4);
    const vmv = game.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
    const r = await hintReason(sig, e.best, e.pv, t, tf);
    if (!isLive() || game.fen() !== sig) return;
    store.session.hintMove = null;
    store.session.hintPiece = { fen: sig, from, to, san: vmv ? vmv.san : from + " → " + to, why2: r.second };
    store.commit("session", "sync");
    toast(OppUI && OppUI.helped() ? tdot(r.first, t("go.helped")) : r.first);
  }

  /** The board's circles plus the ring of a first press, if one stands. */
  function withRing(s) {
    const p = piece();
    const sq = !p && lz.real && lz.real.ring();
    return p || sq ? { arrows: s.arrows, circles: s.circles.concat({ sq: sq || p.from, color: sq ? "R" : "G" }) } : s;
  }

  /** Is a ring up — the next press is the answer (the button says 答案)? */
  const ringed = () => !!piece();

  return { request, withRing, ringed, coach };
}
