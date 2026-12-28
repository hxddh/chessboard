/**
 * 复盘讲完，接着练三道同一类的（40.0）。
 *
 * A review ended on a rule (「走之前先看：谁没人保」) and a door to a lesson,
 * and the mistake was asked again days later. The one moment a player wants to
 * practise it is that one: three puzzles of the same kind, from the Lichess
 * set, near the player's rating, then back to the game.
 *
 * Which kind goes with which mistake is `kindFor`: a pattern goes with its own
 * theme; the classes with no pattern (explain.js MISTAKE_KINDS) go with
 * the theme most of them come from, and the page says that rather than 「同一
 * 类」. A mistake with none has no practice, and the review does not offer it.
 * The puzzles always win what the mistake lost, never defend it, so the words
 * say 「找出没人保的子」 and not 「练防守」.
 *
 * They are ordinary puzzles: rated, a miss goes into the review. It is not a
 * run (trainer/runs.js) and does not move the category the player was on.
 * @module trainer/again
 */
import { THEME_CAT } from "./puzzle-modes.js";

export const AGAIN_N = 3;
/** From this far off the player's rating, the page does not say 「和你水平相近」 */
const NEAR = 250;
const OWN = ["hanging", "fork", "pin", "skewer", "discovered", "discoveredAttack", "double", "backRank", "promotion"];

/**
 * The Lichess theme that practises a mistake, or null.
 * @param {string|null} motif what the mistake is classed as (explain.js mistakeMotifOf)
 * @param {{mate?: number|null, takes?: boolean}} [x] the mate's length where it is one; whether the better move takes a man
 * @returns {{theme: string, via: string|null}|null} `via`: the class whose usual cause the theme is
 */
export function kindFor(motif, x = {}) {
  if (OWN.includes(motif)) return { theme: motif, via: null };
  if (motif === "xray") return { theme: "skewer", via: null };
  if (motif === "missMate" || motif === "mateThreat") return { theme: x.mate === 1 ? "m1" : "m2", via: motif === "mateThreat" ? "mateThreat" : null };
  if (motif === "win") return { theme: x.takes ? "hanging" : "fork", via: "win" };
  return motif === "drop" ? { theme: "fork", via: "drop" } : null;
}

const W = {
  "zh-CN": {
    offer: "趁还记得，练 {0} 道同一类的：{1}。", go: "接着练 {0} 道", at: "接着刚才那盘 · 第 {0} 道，共 {1} 道", w: "白先，{0}", b: "黑先，{0}",
    own: "你刚才丢的就是这种子。", same: "刚才那步错的就是这一类。", rate: "难度约 {0}。", near: "难度约 {0}，和你水平相近。",
    drop: "几步之内丢子，最常见的就是被一步打两个。", win: "刚才能赢的子，多半是这样赢到的。", mateThreat: "你会杀别人，就看得出别人要杀你。",
    offerVia: "{2}趁还记得，练 {0} 道：{1}。", loading: "正在挑题…", step: "第 {0} 道，共 {1} 道",
    skip: "跳过", next: "下一道", end: "看结果", back: "回到那盘", play: "再来一盘", done: "{0} 道练完了", stopped: "练到这里",
    all: "{0} 道都做对了", score: "做对 {0} 道，错 {1} 道", none: "这几道都跳过了", skipped: "跳过了 {0} 道。",
    bank: "错的放进了复习，{0}再问你。", d0: "今天", d1: "明天", dn: "{0} 天后", month: "这个月「{0}」", did: "练过 {0} 道，对 {1} 道",
    hanging: "找出没人保的子", fork: "一步打两个子", pin: "用牵制赢子", skewer: "用串击赢子", discovered: "用闪将赢子", discoveredAttack: "用闪击赢子", double: "找出双将",
    backRank: "找出底线杀", promotion: "让兵升变", m1: "一步将死", m2: "两步将死",
  },
  en: {
    offer: "While it is fresh, {0} more of the same kind: {1}.", go: "Practise {0} more", at: "After that game · {0} of {1}", w: "White to move: {0}", b: "Black to move: {0}",
    own: "This is the kind of piece you just lost.", same: "The move you missed was this kind.", rate: "Rated about {0}.", near: "Rated about {0}, close to your level.",
    drop: "Pieces lost within a few moves are most often lost to a double attack. ", win: "A piece you could have won is most often won like this. ", mateThreat: "Knowing how to mate helps you see it coming. ",
    offerVia: "{2}While it is fresh, try {0}: {1}.", loading: "Choosing puzzles…", step: "{0} of {1}",
    skip: "Skip", next: "Next", end: "See how it went", back: "Back to the game", play: "Play again", done: "All {0} done", stopped: "That is where you stopped",
    all: "All {0} right", score: "{0} right, {1} wrong", none: "All of them skipped", skipped: "{0} skipped.",
    bank: "What you missed is in your review, to be asked again {0}.", d0: "today", d1: "tomorrow", dn: "in {0} days", month: "“{0}” this month", did: "{0} practised, {1} right",
    hanging: "win the undefended piece", fork: "attack two at once", pin: "win with a pin", skewer: "win with a skewer", discovered: "win with a discovered check", discoveredAttack: "win with a discovered attack", double: "find the double check",
    backRank: "mate on the back rank", promotion: "get a pawn through", m1: "mate in one", m2: "mate in two",
  },
  ja: {
    offer: "忘れないうちに、同じ種類を {0} 問：{1}。", go: "続けて {0} 問練習", at: "さっきの対局から · {0} 問目、全 {1} 問", w: "白番。{0}", b: "黒番。{0}",
    own: "さっき失ったのも、こういう駒です。", same: "さっきのミスと同じ種類です。", rate: "難度は約 {0}。", near: "難度は約 {0}、あなたの実力に近い問題です。",
    drop: "数手で駒を失う原因は、両取りがいちばん多いです。", win: "取れたはずの駒は、多くがこの形で取れます。", mateThreat: "詰ませ方を知れば、詰まされる形も見えてきます。",
    offerVia: "{2}忘れないうちに {0} 問：{1}。", loading: "問題を選んでいます…", step: "{0} 問目、全 {1} 問",
    skip: "とばす", next: "次の問題", end: "結果を見る", back: "対局に戻る", play: "もう一局", done: "{0} 問終わりました", stopped: "ここまで",
    all: "{0} 問とも正解", score: "正解 {0} 問、不正解 {1} 問", none: "すべてとばしました", skipped: "{0} 問とばしました。",
    bank: "間違えた問題は復習に入りました。{0}また出題します。", d0: "今日", d1: "明日", dn: "{0} 日後に", month: "今月の「{0}」", did: "{0} 問練習、{1} 問正解",
    hanging: "守りのない駒を取る", fork: "一手で二つを狙う", pin: "ピンで駒得する", skewer: "串刺しで駒得する", discovered: "ディスカバードチェックで駒得する", discoveredAttack: "ディスカバードアタックで駒得する", double: "ダブルチェックを見つける",
    backRank: "バックランクで詰ます", promotion: "ポーンを昇格させる", m1: "一手で詰ます", m2: "二手で詰ます",
  },
};
export const AGAIN_WORDS = W;

const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);
const monthOf = (now) => { const x = new Date(now); return x.getFullYear() + "-" + (x.getMonth() + 1); };

/**
 * @param {object} d doc, store, t, tdot, sync, toast, Db, Modes (lcPool, wantBand, withIndex, seenRating),
 *   level() (your playing strength, NaN without one), seat(cat, idx, p), switchMode, playNext, savePuzzleState
 */
export function createAgain(d) {
  const { doc, store, t, sync, Db, Modes } = d;
  const L = (k, a) => (W[store.ui.langId] || W.en)[k].replace(/\{(\d)\}/g, (_, i) => (a && a[i] != null ? a[i] : ""));
  const mk = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const now = () => store.session.again || null;
  let seating = false;

  /** The puzzle rating once there is one, else what your games say. */
  const aim = () => {
    const g = store.session.puzzleState.rating ? NaN : d.level();
    return Number.isFinite(g) ? g : Modes.seenRating().r;
  };

  /**
   * What the review's last page offers for a mistake: its words, or null.
   * @param {string|null} motif  @param {object} [x] kindFor's
   */
  function offer(motif, x) {
    const k = kindFor(motif, x);
    if (!k || (Db.indexReady() && !((Db.index.themes[k.theme] || {}).n >= AGAIN_N))) return null;
    return Object.assign(k, { motif, text: L(k.via ? "offerVia" : "offer", [AGAIN_N, L(k.theme), k.via ? L(k.via) : ""]), go: L("go", [AGAIN_N]) });
  }

  function start(k) {
    const A = { theme: k.theme, motif: k.motif, via: k.via, mode: store.session.mode, used: [], res: [], over: false, r: aim() };
    store.session.again = A;
    d.switchMode("puzzle"); // startPuzzles → serve
  }

  /** The unsolved puzzle nearest what this one is aimed at: a little under the player first. */
  function pick(A) {
    const st = store.session.puzzleState, want = A.r - 50 * (AGAIN_N - 1 - A.used.length);
    let best = null;
    for (const p of Modes.lcPool()) {
      if (!p.themes.includes(A.theme) || A.used.includes(p.id) || st.solved[p.id] || (st.missed && st.missed[p.id])) continue;
      if (!best || Math.abs(p.rating - want) < Math.abs(best.rating - want)) best = p;
    }
    return best;
  }
  function seat(A, p) {
    seating = true;
    try { d.seat(THEME_CAT + A.theme, 0, p); } finally { seating = false; }
  }
  /** The next puzzle on the board, once the band nearest the player that has this theme is here. */
  function serve() {
    const A = now();
    if (!A || A.over) return;
    store.session.puzzle = null;
    const ours = () => now() === A && store.session.mode === "puzzle" && !A.over;
    const lost = () => { if (ours()) back(); };
    Modes.withIndex(() => {
      if (!ours()) return;
      const bands = Db.bandsWith(A.theme).map((b) => b.band).sort((x, y) => Math.abs(x + 100 - A.r) - Math.abs(y + 100 - A.r));
      const from = (k) => {
        if (k >= bands.length) { if (A.used.length) finish(A); else lost(); return; }
        Modes.wantBand(bands[k], () => {
          if (!ours() || store.session.puzzle) return;
          const p = pick(A);
          if (!p) { from(k + 1); return; }
          A.used.push(p.id);
          seat(A, p);
        }, () => { if (ours()) from(k + 1); });
      };
      from(0);
    });
    if (!store.session.puzzle) sync();
  }

  /** How the puzzle on the board went: right, wrong, or passed over. */
  const went = (A, pz) => (A.bad === pz.p.id || pz.misses || pz.usedAnswer ? "bad" : pz.done ? "ok" : "skip");
  function next() {
    const A = now(), pz = store.session.puzzle;
    if (!A || A.over || !pz) return;
    A.res.push(went(A, pz));
    if (A.res.length >= AGAIN_N) finish(A); else serve();
  }
  function finish(A) {
    A.over = true;
    const pz = store.session.puzzle, st = store.session.puzzleState, m = monthOf(Date.now());
    if (pz) { pz.done = true; pz.demo = null; pz.fb = null; }
    store.game.selection = null;
    // an optional field of the puzzle state: this month's practice by kind of mistake
    if (!st.again || st.again.m !== m) st.again = { m, k: {} };
    const rec = st.again.k[A.motif] || (st.again.k[A.motif] = [0, 0]);
    rec[0] += A.res.filter((x) => x !== "skip").length;
    rec[1] += A.res.filter((x) => x === "ok").length;
    d.savePuzzleState();
    store.commit("session", "sync");
  }
  /** Back to the game it came from. */
  function back() {
    const A = now();
    store.session.again = null;
    if (A) d.switchMode(A.mode);
  }
  /** 重来 (R): the same puzzle from its start; what went wrong the first time still counts. */
  function reseat() {
    const A = now(), pz = store.session.puzzle;
    if (!A || A.over || !pz) return;
    if (went(A, pz) === "bad") A.bad = pz.p.id;
    seat(A, pz.p);
  }

  /** Its page in the puzzle panel, or nothing of it. */
  function paint() {
    const sec = doc.getElementById("sec-puzzle"), A = store.session.mode === "puzzle" ? now() : null;
    let top = doc.getElementById("pz-again"), foot = doc.getElementById("pz-again-foot");
    if (!sec) return;
    sec.classList.toggle("is-again", !!A);
    sec.classList.toggle("is-over", !!A && A.over);
    if (!A) { if (top) { top.remove(); foot.remove(); } return; }
    const pz = store.session.puzzle, n = A.over ? AGAIN_N : Math.max(1, A.used.length);
    const key = JSON.stringify([n, A.over, A.res, pz && [pz.p.id, pz.done], store.ui.langId]);
    if (top && top.dataset.key === key) return;
    if (!top) {
      top = mk("section"); top.id = "pz-again"; sec.prepend(top);
      foot = mk("div", "lesson-controls fit-row fit-fill"); foot.id = "pz-again-foot"; sec.append(foot);
    }
    top.dataset.key = key;
    const dots = mk("div", "ls-dots");
    dots.setAttribute("role", "img"); dots.setAttribute("aria-label", L("step", [n, AGAIN_N]));
    for (let i = 1; i <= AGAIN_N; i++) dots.append(mk("span", i <= n ? "on" : ""));
    top.replaceChildren(dots);
    foot.replaceChildren();
    const add = (cls, text) => top.append(mk(cls === "cc-h" ? "h2" : cls === "cc-p" ? "p" : "div", cls, text));
    const btn = (id, label, fn, main) => { const b = mk("button", "tool-btn" + (main ? " primary" : ""), L(label)); b.type = "button"; b.id = "pz-again-" + id; b.onclick = fn; foot.append(b); };
    if (A.over) {
      const ok = A.res.filter((x) => x === "ok").length, bad = A.res.filter((x) => x === "bad").length, skip = A.res.filter((x) => x === "skip").length;
      add("cc-eye", A.res.length === AGAIN_N ? L("done", [AGAIN_N]) : L("stopped"));
      add("cc-h", !ok && !bad ? L("none") : !bad && !skip ? L("all", [ok]) : L("score", [ok, bad]));
      const st = store.session.puzzleState, due = A.used.map((id) => (st.missed || {})[id]).filter(Boolean).map((e) => e.due || 0);
      const days = due.length ? Math.max(0, Math.round((midnight(Math.min(...due)) - midnight(Date.now())) / 86400000)) : 0;
      const said = [bad && due.length ? L("bank", [days > 1 ? L("dn", [days]) : L("d" + days)]) : "", skip && skip < A.res.length ? L("skipped", [skip]) : ""].filter(Boolean);
      if (said.length) add("cc-p", said.join(store.ui.langId === "en" ? " " : ""));
      const rec = st.again && st.again.k[A.motif];
      if (rec && rec[0]) {
        const led = mk("div", "ls-led"), row = mk("div", "cc-fact");
        row.append(mk("span", "", L("month", [t("motif." + A.motif)])), mk("b", "num", L("did", rec)));
        led.append(row); top.append(led);
      }
      const own = A.mode === "ai";
      btn("back", "back", back, !own);
      if (own) btn("play", "play", () => { store.session.again = null; d.playNext(); }, true);
      return;
    }
    add("cc-eye", L("at", [n, AGAIN_N]));
    if (!pz) { add("cc-h", L("loading")); btn("back", "back", back); return; }
    add("cc-h", L(pz.p.side === "b" ? "b" : "w", [L(A.theme)]));
    const R = Math.round(pz.p.rating / 50) * 50, why = A.via ? "" : L(A.motif === "hanging" ? "own" : "same");
    add("cc-p", [why, L(Math.abs(pz.p.rating - A.r) <= NEAR ? "near" : "rate", [R])].filter(Boolean).join(store.ui.langId === "en" ? " " : ""));
    btn("back", "back", back);
    btn("next", pz.done ? (A.used.length >= AGAIN_N ? "end" : "next") : "skip", next, pz.done);
  }
  /** Something else was put on the board: this is over. */
  const moved = () => { if (!seating) store.session.again = null; };
  return { on: () => !!now(), offer, start, serve, next, back, reseat, paint, moved };
}
