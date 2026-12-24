/**
 * The first-run question — asked once, on a genuinely fresh install.
 *
 * Everything the app has for a beginner — the interactive course, the rungs
 * that make real mistakes on purpose — was reachable only by someone who
 * already knew to go looking. Until 1.7 the first screen was a 1700-rated
 * Stockfish, which is exactly the "hard to get started" complaint the whole
 * teaching side was built to answer.
 *
 * v10-0-plan T1: three answers, as Duolingo Chess asks them — never played,
 * know the moves, play often — and the latter two go through a placement:
 * six puzzles whose difficulty follows the answers (trainer/runs.js
 * 「定级」), whose estimate becomes the puzzle rating and picks the opponent.
 * The never-played answer goes to lesson 1, as before. 25.4: 会走子 is no
 * longer a test before the first move — it sits down to a game at once,
 * against the rung its placement would have started from, with the same
 * provisional rating the first answers and games then move (startAtBoard);
 * 常下棋 keeps the placement, which is what a regular player wants matched.
 * Dismissing the dialog
 * leaves the player on the board against the default rung (休闲, not the
 * 1700 中级 it was through 9.0), so this can never trap anyone.
 *
 * 14.0 A3: a question closed unanswered — 以后再说, or the app quit over it
 * — is asked again at the next launch, three launches at most
 * (`store.ui.ob`, kept in the settings); 以后再说 lands on 今天.
 *
 * Moved out of app.js with T1, which grew it past the file's line budget,
 * and a chunk (chunk-onboarding.js): it runs on a fresh install, and again
 * until answered.
 * @module onboarding
 */

/** Where each self-assessment starts its placement (a puzzle rating). */
export const PLACE_BASE = { knows: 900, often: 1400 };
/**
 * 19.0 S6: where 没下过棋 starts the puzzle rating — not the 1500 a fresh
 * rating is. Provisional (rd 350, rating.js's fresh deviation): it is a
 * guess, and the first answers move it fast.
 */
export const NEW_RATING = { r: 800, rd: 350, vol: 0.06 };

/** 34.0: this chunk's own words, off the first paint */
const W = {
  "zh-CN": { lead: "按你的回答安排第一件事。", eye: "6 道题做完，你的水平约", say: "第一盘配一位你有机会赢的对手。赢了，下一位更强；课和题也从这个水平开始。", play: "和{0}下一盘", other: "换一位对手", today: "先去今天" },
  en: { lead: "Your answer decides what comes first.", eye: "Six puzzles done. Your level is about", say: "Your first opponent is one you can beat. Win, and the next is stronger; lessons and puzzles start from this level too.", play: "Play {0}", other: "Choose someone else", today: "Go to Today" },
  ja: { lead: "答えに合わせて、最初にすることを決めます。", eye: "6 問終了。あなたのレベルは約", say: "最初の相手は勝てる見込みのある相手です。勝てば次はもっと強い相手に。レッスンと問題もこのレベルから始まります。", play: "{0}と対局する", other: "ほかの相手を選ぶ", today: "今日へ" },
};
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/**
 * @param {object} d what the question needs from app.js
 */
export function createOnboarding(d) {
  const {
    t, store, pickFromList, startLearn, startPlacement, setPanelOpen, panelCoversBoard,
    saveSettings, maybeEngineTurn, goHome, savePuzzleState, startAtBoard, goPlay,
    paintMini, pieceSrc, setPortrait, opponent, playNow, chooseOpponent,
  } = d;
  const L = (k) => (W[store.ui.langId] || W.en)[k];

  /**
   * 34.0: the question and the placement's result are a page, not a dialog
   * over a page nobody has seen yet: the picker's own list on the right
   * (its keys, its focus), a board or a face on the left.
   * @param {string} cls  @param {(art: HTMLElement, say: HTMLElement) => void} fill
   * @returns {() => void} put the picker back as it was
   */
  function asPage(cls, fill) {
    const modal = document.getElementById("pick-modal"), box = modal.querySelector(".modal"), list = document.getElementById("pick-list");
    const art = document.createElement("div"), say = document.createElement("div");
    art.className = "door-art"; say.className = "door-say";
    modal.classList.add("door", cls);
    box.prepend(art);
    list.before(say);
    fill(art, say);
    return () => { modal.classList.remove("door", cls); art.remove(); say.remove(); };
  }
  const para = (box, cls, text) => { const p = document.createElement("p"); p.className = cls; p.textContent = text; box.append(p); };

  /** The placement is done: about where you are, who you meet first, and the way to the board. */
  async function placed(r) {
    const who = opponent();
    const undo = asPage("door-placed", (art, say) => {
      const face = document.createElement("span"); face.className = "ng-face";
      setPortrait(face, who.portrait);
      art.append(face);
      para(art, "ng-name", who.name); para(art, "ng-say", who.level);
      para(say, "cc-eye", L("eye")); para(say, "door-num num", String(Math.round(r))); para(say, "ng-say", L("say"));
    });
    const asked = pickFromList(L("eye") + " " + Math.round(r), [{ label: L("play").replace("{0}", who.name) }, { label: L("other") }], { cancelLabel: L("today") });
    document.querySelector("#pick-list .pick-item").classList.add("primary");
    const choice = await asked;
    undo();
    if (choice === 0) playNow(); else if (choice === 1) chooseOpponent(); else goHome();
  }

  async function run() {
    // counted before it is answered: quitting over the question is a launch it was asked in
    store.ui.ob = { n: ((store.ui.ob && store.ui.ob.n) || 0) + 1, done: false };
    saveSettings();
    // 5.1: the first door is marked as the one to take, and the way out says
    // where it leads (audit, work package E)
    const undo = asPage("door-ask", (art, say) => {
      const b = document.createElement("div"); b.className = "mini-board"; b.setAttribute("aria-hidden", "true");
      art.append(b); paintMini(b, START, { pieceSrc, set: store.ui.pieceSet });
      para(say, "ng-say", L("lead"));
    });
    const choice = await pickFromList(t("ob.title"), [
      { label: t("ob.newLabel"), sub: t("ob.newSub"), tag: t("ob.recommended") },
      { label: t("ob.knowLabel"), sub: t("ob.knowSub") },
      { label: t("ob.oftenLabel"), sub: t("ob.oftenSub") },
    ], { cancelLabel: t("ob.later") });
    undo();
    if (choice === 0) {
      store.session.mode = "learn";
      // …and the engine they meet after the first lessons is the one built
      // for them (7.6 §3a)
      store.session.difficulty = "beginner";
      // 19.0 S6: and the puzzles meet them near 800, not at 1500 — an answer
      // that has a rating already (an imported profile) is left alone
      const st = store.session.puzzleState;
      if (st && !st.rating && savePuzzleState) { st.rating = Object.assign({}, NEW_RATING); savePuzzleState(); }
      startLearn();
    } else if (choice !== 2) {
      store.session.mode = "ai";
      if (choice === 1) startAtBoard(PLACE_BASE.knows);
    }
    // 32.0: which answer — a player who has never played starts from there (level.js)
    if (choice === 0) store.ui.ob.fresh = true;
    store.ui.ob.done = choice === 0 || choice === 1 || choice === 2;
    // …but not where the panel is a full-height sheet over the board: ending
    // the onboarding by covering the thing it just set up is not a welcome
    // (7.3 §1)
    setPanelOpen(!panelCoversBoard());
    saveSettings();
    store.commit("session", "sync");
    if (choice === 2) startPlacement(PLACE_BASE.often);
    else if (choice === 1) { maybeEngineTurn(); goPlay(); }
    else if (choice !== 0) { maybeEngineTurn(); if (goHome) goHome(); }
  }

  return { run, placed };
}
