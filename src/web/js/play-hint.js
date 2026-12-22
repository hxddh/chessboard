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
import { ChessEngine } from "./engine.js";

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Convert a UCI pv array to SAN moves from `fen`. */
function pvToSan(fen, pv) {
  if (!Array.isArray(pv) || !pv.length) return [];
  const g = new Chess(fen), out = [];
  for (const u of pv.slice(0, 6)) {
    if (typeof u !== "string" || u.length < 4) break;
    const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" });
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

/** Is the piece on `sq` in `fen` currently attacked for a net loss if left alone? */
function underThreat(fen, sq) {
  const g = new Chess(fen), p = g.get(sq);
  if (!p || p.type === "k") return false;
  const parts = fen.split(" ");
  parts[1] = p.color === "w" ? "b" : "w";
  parts[3] = "-";
  const opp = (() => { try { return new Chess(parts.join(" ")); } catch (_) { return null; } })();
  if (!opp) return false;
  for (const m of opp.moves({ verbose: true })) {
    if (m.to !== sq || !m.captured) continue;
    const after = new Chess(opp.fen());
    after.move(m);
    const rec = after.moves({ verbose: true }).some((r) => r.to === sq && r.captured);
    if (!rec || VAL[m.piece] < VAL[p.type]) return true;
  }
  return false;
}

/**
 * 28.0 M1: deterministic, non-spoiling coaching reason for a play hint.
 * `first` is shown on press 1 (rings the piece, never names the destination);
 * `second` is appended to press 2 (`提示 · Qd4+ · 捉双`).
 */
export function hintReason(fen, uci, pv, t, tf) {
  if (!fen || typeof uci !== "string" || uci.length < 4) return { first: t("pz.hintPiece"), second: "" };
  const g = new Chess(fen);
  const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
  if (!mv) return { first: t("pz.hintPiece"), second: "" };
  const bLine = pvToSan(fen, pv);
  if (!bLine.length || bLine[0] !== mv.san) bLine.unshift(mv.san);
  if (g.in_checkmate()) {
    const mm = mateMotif(fen, bLine, Chess);
    return { first: t("hint.mate1"), second: mm ? t("motif." + mm) : t("hint.tagMate") };
  }
  const lm = (() => { try { return lineMotif(fen, bLine, Chess); } catch (_) { return null; } })();
  if (lm && lm.motif) {
    const name = t("motif." + lm.motif);
    return { first: tf("hint.motif", [name]), second: name };
  }
  if (underThreat(fen, mv.from)) {
    // 30.0: safe is "not lost there", the same test as the threat it escapes —
    // a square the queen hits and a pawn guards is safe for a knight; through
    // 29.0 any capture at all ruled it out and the reason went unsaid
    const afterSafe = !underThreat(g.fen(), mv.to);
    if (afterSafe) return { first: t("hint.save"), second: t("hint.tagSave") };
  }
  if (/[kq]/.test(mv.flags)) return { first: t("hint.castle"), second: t("hint.tagCastle") };
  const moveNo = Number(fen.split(" ")[5]) || 1;
  const home = mv.color === "w" ? "1" : "8";
  if (moveNo <= 10 && (mv.piece === "n" || mv.piece === "b") && mv.from[1] === home && mv.to[1] !== home) {
    return { first: t("hint.develop"), second: t("hint.tagDevelop") };
  }
  if (mv.captured) return { first: t("hint.capture"), second: "" };
  return { first: t("pz.hintPiece"), second: "" };
}

/**
 * @param {object} d what this borrows from app.js
 */
export function createPlayHint(d) {
  const { store, t, tf, toast, game, isLive, appGameOver, engineOut, engineDownToast, stopLiveAnalysis,
    learnHint, showPuzzleAnswer, sync, OppUI } = d;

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
    const r = hintReason(sig, e.best, e.pv, t, tf || ((k, v) => t(k).replace(/\{(\d)\}/g, (_, i) => v[i])));
    store.session.hintMove = null;
    store.session.hintPiece = { fen: sig, from, to, san: vmv ? vmv.san : from + " → " + to, why2: r.second };
    store.commit("session", "sync");
    toast(OppUI && OppUI.helped() ? tdot(r.first, t("go.helped")) : r.first);
  }

  /** The board's circles plus the ring of a first press, if one stands. */
  function withRing(s) {
    const p = piece();
    return p ? { arrows: s.arrows, circles: s.circles.concat({ sq: p.from, color: "G" }) } : s;
  }

  /** Is a ring up — the next press is the answer (the button says 答案)? */
  const ringed = () => !!piece();

  return { request, withRing, ringed };
}
