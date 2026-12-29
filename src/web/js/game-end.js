/**
 * 终局：这盘棋怎么结束的，和结果卡。
 *
 * v8-0-plan F4 (M4): the ending of the live game (gameEnding: the result
 * token, the winner and the reason in words) and the result card that says
 * it (renderGameOverCard, 7.7 §4), moved out of app.js ahead of A5, which
 * draws the ending on the board as well. Moved, not rewritten: the bodies
 * are the ones app.js had.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createGameEnd()`, createLibraryUI's shape; nothing here reaches back
 * into app.js. The pure modules are imported, not passed.
 * @module game-end
 */
import { ChessEngine } from "./engine.js";
import { tdot } from "./tdot.js";

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createGameEnd(d) {
  const {
    store, t, tf, sideName, game, el, setText, avail, sanHistory, analysisFor, stripPeople, appEl, bottomSide,
    appGameOver, resultFromFile, gameResultToken, timeoutIsDraw, autoDrawReason, isLive, kingSquare, onMainline,
  } = d;

  /** The bottom strip's name in a loaded two-player game, "" otherwise: under the board the bar covers that strip; in the column (33.0) it does not. */
  function coveredName() {
    if (store.session.mode !== "pvp" || !stripPeople || el("go-card").offsetLeft > 0) return "";
    const p = stripPeople()[bottomSide()];
    return p && p.name !== t("vs.p1") && p.name !== t("vs.p2") ? p.name : "";
  }

  /**
   * How the live game ended, or null while it is still going (7.7 §4).
   * Only the two game modes have an ending to report; the trainers have
   * their own cards.
   */
  function gameEnding() {
    const mode = store.session.mode;
    if ((mode !== "ai" && mode !== "pvp") || store.session.editor) return null;
    // Off the mainline (a variation branched from a finished game), the
    // stored ending — a resignation, a flag, an agreed draw, the file's
    // result — is not this line's: only the rules can end it, and the result
    // is the position's own (Codex #89).
    const off = !onMainline();
    if (off ? !game.game_over() : !appGameOver() && !resultFromFile()) return null;
    const token = !off ? gameResultToken() : game.in_checkmate() ? (game.turn() === "w" ? "0-1" : "1-0") : "1/2-1/2";
    const winner = token === "1-0" ? "w" : token === "0-1" ? "b" : null;
    const g = store.game;
    // 37.0: `why` — the reason as a word, for the opponent's line (end-lines.js)
    const why = !off && resultFromFile() ? "file"
      : game.in_checkmate() ? "mate"
      : !off && g.flagFall ? (timeoutIsDraw() ? "flagDraw" : "flag")
      : !off && g.resigned ? "resign"
      : !off && g.drawAgreed ? "agreed"
      : !off && g.drawClaimed ? (g.drawClaimed === "threefold" ? "threefold" : "fifty")
      : game.in_stalemate() ? "stalemate"
      : game.insufficient_material() ? "insufficient"
      : off ? (game.in_threefold_repetition() ? "threefold" : "fifty")
      : autoDrawReason() === "fivefold" ? "fivefold" : "seventyfive";
    const loser = why === "flag" ? g.flagFall : why === "resign" ? g.resigned : why === "mate" || why === "stalemate" ? game.turn() : null;
    const reason = why === "flag" || why === "resign" ? tf("go.r." + why, [sideName(loser)]) : t("go.r." + why);
    return { token, winner, reason, why, loser, sig: sanHistory().length + "|" + game.fen() + "|" + token };
  }

  /** 42.0: reviewed, with the panel shut: nothing else on the screen says how it ended, so the result stays wherever the board is. */
  const beside = () => !d.panelOpen() && reviewed();
  /** Whether the result stands: at the end of the game, not put away, and the full report not up in its place (42.0). */
  function cardShown(end = gameEnding()) {
    const a = analysisFor();
    return !!end && store.session.goDismissed !== end.sig && (isLive() || beside()) && !(a && store.session.reportOf === a);
  }
  /** 42.0: reviewed, and it is a game of yours or one this app reviewed by itself. */
  const reviewed = () => { const auto = store.session.autoDone; return !!analysisFor() && (!store.game.imported || (!!auto && auto.sig === game.pgn())); };
  /** …with nothing in it the review would stop at: the result page says so, and is the review's last page too. */
  const clean = () => reviewed() && store.session.mode === "ai" && d.keyMoment() == null;
  /** …and the panel it would be read in is shut: 看复盘 is the next step. */
  const waits = () => reviewed() && !d.panelOpen() && !clean();

  /**
   * The result (7.7, v7-7-plan §4): the result, how it came about, and what
   * to do next — 复盘这局 filled while the game is not analysed, 再来一盘
   * beside it. ✕ puts it away for this ending.
   *
   * 9.0 M1: a bar in the bottom strip's place (in the wide layout, a card in
   * the column beside the board) — v8-0-plan A5 floated it over the middle
   * of the board, on the very position the player wants to look at. Not a
   * dialog, and it steps aside while the replay stands anywhere but the end.
   */
  function renderGameOverCard() {
    const card = el("go-card");
    if (!card) return;
    const end = gameEnding();
    // An ending's ✕ and its announcement belong to that ending. The signature
    // (plies, final FEN, result) cannot tell a replay of the same short mate
    // from the one already put away (Codex on #82), so whenever the game is
    // not over — every new game, undo, or load of an unfinished one passes
    // through that — both are forgotten.
    if (!end) { store.session.goDismissed = null; store.session.goAnnounced = null; store.session.goAch = null; }
    const show = cardShown(end);
    card.hidden = !show;
    // v8-0-plan B4: the engine's draw offer lapses at an ending; the persona's
    // line and the rating line are the card's (opponents-ui.js)
    if (d.onEnding) d.onEnding(end, show);
    if (!show) return;
    const mode = store.session.mode;
    const mine = mode === "ai" ? store.session.humanColor : null;
    const result = !end.winner ? t("go.draw")
      : mine ? t(end.winner === mine ? "go.youWin" : "go.youLose")
      : t(end.winner === "w" ? "go.whiteWins" : "go.blackWins");
    // (7.7 said the ending in a toast when the panel was shut, the card
    // being off-screen with it — Codex on #82. On the board since A5, the
    // card is on screen whenever the board is.)
    setText(el("go-result"), result);
    // the bar stands where the bottom player's strip was: a loaded game's
    // name for that chair stays on the bar, before the reason (14.0 A1)
    // 27.0 §5.1: the automatic review's outcome, once it is in (「复盘完成 · 3 个关键时刻」)
    // 42.0: 「已复盘」; what it found is the review's to say
    const done = reviewed();
    setText(el("go-reason"), tdot(coveredName(), end.reason, done && t("go.reviewed")));
    // the persona's line has no room in the bar: it is the bar's tooltip
    const say = el("go-say");
    card.title = say && !say.hidden ? say.textContent : "";
    setText(el("go-mark"), end.token === "1/2-1/2" ? "½–½" : end.token.replace("-", "–"));
    card.classList.toggle("won", !!end.winner && (!mine || end.winner === mine));
    const engineDown = !ChessEngine || !!store.session.engineDown;
    // A position loaded already over (a mated FEN, a result-only PGN) has an
    // ending but no moves, and analyzeGame() refuses an empty history — the
    // review row's 分析 already asks for one (Codex on #82)
    const canAnalyse = !engineDown && sanHistory().length > 0 && !analysisFor() && !store.session.analyzing;
    avail(el("go-analyse"), canAnalyse || done);
    setText(el("go-analyse"), t(!done ? "go.analyse" : clean() ? "rv.report" : "go.see"));
    // v8-0-plan §5: a finished game from the library or a file is a record,
    // and 再来一盘 of a game you did not play is not a rematch
    avail(el("go-again"), !store.game.imported);
    // …which can leave the row empty (an analysed library game)
    const acts = card.querySelector(".go-acts");
    if (acts) acts.hidden = ![...acts.children].some((b) => !b.hidden);
    const ach = el("go-ach"), got = store.session.goAch;
    const has = !!got && got.sig === end.sig;
    if (ach && has && ach.dataset.id !== got.id) {
      ach.dataset.id = got.id;
      const name = document.createElement("span"); name.className = "go-ach-name"; name.textContent = got.name;
      ach.replaceChildren(d.Icons.icon(got.icon), name);
      ach.title = tdot(t("ach.unlocked"), got.name);
    }
    if (ach && ach.hidden === has) ach.hidden = !has;
  }

  /**
   * 9.0 M1: an achievement the ending unlocked is a badge on the result bar,
   * not a toast over the board. True when the bar took it.
   */
  const GAME_ACH = new Set(["first-win", "win-10", "extreme-win", "veteran"]);
  function takeAch(ach) {
    const end = gameEnding();
    if (!end || !isLive() || !ach) return false;
    // 25.0 (review-24.0 N10): only what this game earned — a puzzle badge filed
    // late took a lost game's bar and cut its rating line short
    if (!GAME_ACH.has(ach.id)) return false;
    store.session.goAch = { sig: end.sig, id: ach.id, icon: ach.icon, name: ach.nameKey ? t(ach.nameKey) : ach.name };
    store.commit("session", "sync");
    return true;
  }

  /**
   * v8-0-plan A5: the ending on the board — each king's square carries the
   * result in its corner (1 and 0, # for the mated king, ½ for a draw), on
   * the final position only: the replay standing anywhere else is a
   * position of the game, not its end.
   */
  function resultBadges() {
    const end = gameEnding();
    if (!end || !isLive()) return null;
    // gameEnding() already answers for a variation's leaf (Codex #89)
    return ["w", "b"].map((side) => ({
      sq: kingSquare(game, side),
      kind: !end.winner ? "draw" : end.winner === side ? "win" : game.in_checkmate() ? "mate" : "loss",
    })).filter((b) => !!b.sq);
  }

  return { cardShown, clean, waits, gameEnding, renderGameOverCard, resultBadges, takeAch };
}
