/**
 * 复习做完：说清这一回改变了什么。
 *
 * 34.0: a finished review ended in a toast and dropped the player into
 * mate-in-ones. Now the panel says what the sitting came to — how many were
 * right at once, when each lot comes back, what is still owed — and offers
 * the game to try it in. Every figure is read off the queue itself
 * (puzzleState.missed) and the sitting's own log (`store.session.rvLog`,
 * written by puzzle-rating.js countReview, one entry per puzzle).
 *
 * An on-demand chunk (chunk-reviewend.js): asked for when a review answer is
 * counted, so it is here by the time the queue runs out. Its words are its
 * own, off the first paint.
 * @module trainer/review-end
 */
const DAY = 86400000;
const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);

const W = {
  "zh-CN": {
    eye: "做完 {0} 道，一遍就对 {1} 道", motif: "{0}，这次认出 {1} 次", all: "今天的复习做完了", part: "这一组做完了",
    ok: "一遍就对的 {0} 道", fixed: "错过又做对的 {0} 道", bad: "还没做对的 {0} 道", left: "今天还要复习", leftN: "{0} 道",
    gone: "学会了，不再考", d0: "今天再做", d1: "明天再考", dn: "{0} 天后再考",
    play: "下一盘试试", more: "再练几道", on: "接着复习", next: "下一件事",
  },
  en: {
    eye: "{0} done, {1} right first time", motif: "{0}: seen {1} times", all: "Today's review is done", part: "This set is done",
    ok: "Right first time: {0}", fixed: "Missed, then solved: {0}", bad: "Not solved yet: {0}", left: "Still due today", leftN: "{0}",
    gone: "Learnt, no more tests", d0: "Again today", d1: "Again tomorrow", dn: "Again in {0} days",
    play: "Try it in a game", more: "A few more", on: "Keep reviewing", next: "Next step",
  },
  ja: {
    eye: "{0} 問終了、一度で正解 {1} 問", motif: "{0}を {1} 回見つけました", all: "今日の復習は終わりです", part: "この組は終わりです",
    ok: "一度で正解：{0} 問", fixed: "間違えてから正解：{0} 問", bad: "まだ解けていない：{0} 問", left: "今日まだ残っている復習", leftN: "{0} 問",
    gone: "習得済み", d0: "今日もう一度", d1: "明日もう一度", dn: "{0} 日後にもう一度",
    play: "次の対局で試す", more: "もう少し解く", on: "復習を続ける", next: "次へ進む",
  },
};
export const REVIEW_END_WORDS = W;

/**
 * What a sitting came to.
 * @param {Record<string, {ok: boolean, again?: boolean, motif?: string|null}>} log first answers, `again` a later clean one
 * @param {Record<string, any>} missed the queue as it stands
 * @param {number} now
 */
export function sum(log, missed, now) {
  const ids = Object.keys(log || {}), lots = { ok: [], fixed: [], bad: [] }, seen = {};
  for (const id of ids) {
    const x = log[id];
    lots[x.ok ? "ok" : x.again ? "fixed" : "bad"].push(id);
    if (x.ok && x.motif) seen[x.motif] = (seen[x.motif] || 0) + 1;
  }
  /** the first day any of them comes back: null once none does */
  const when = (list) => {
    const due = list.map((id) => missed[id]).filter(Boolean).map((e) => Number(e.due) || 0);
    return due.length ? Math.max(0, Math.round((midnight(Math.min(...due)) - midnight(now)) / DAY)) : null;
  };
  const top = Object.entries(seen).sort((a, b) => b[1] - a[1])[0];
  return {
    n: ids.length, ok: lots.ok.length, bad: lots.bad.length, motif: top && top[1] >= 2 ? top : null,
    rows: ["ok", "fixed", "bad"].filter((k) => lots[k].length).map((k) => ({ k, n: lots[k].length, days: k === "bad" ? 0 : when(lots[k]) })),
  };
}

/** @param {object} d the trainer's bag: store, t, `left()` still due today, `play`, `more`, `step()` (the plan's next, or null) */
export function createReviewEnd(d) {
  const { doc, store, t } = d;
  const L = (k, a) => (W[store.ui.langId] || W.en)[k].replace(/\{(\d)\}/g, (_, i) => (a && a[i] != null ? a[i] : ""));
  const mk = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /** Draw it into the puzzle panel, or take it away. */
  function paint(on) {
    const sec = doc.getElementById("sec-puzzle");
    let box = doc.getElementById("pz-end");
    sec.classList.toggle("is-end", !!on);
    if (!on) { if (box) box.remove(); return; }
    const s = sum(store.session.rvLog, store.session.puzzleState.missed || {}, Date.now()), left = d.left(), step = d.step();
    const key = JSON.stringify([s, left, !!step, store.ui.langId]);
    if (box && box.dataset.key === key) return;
    if (!box) { box = mk("section", "pz-end"); box.id = "pz-end"; sec.append(box); }
    box.dataset.key = key;
    box.replaceChildren(mk("div", "cc-eye", L("eye", [s.n, s.ok])),
      mk("h2", "cc-h", s.motif ? L("motif", [t("motif." + s.motif[0]), s.motif[1]]) : L(left ? "part" : "all")));
    const led = mk("div", "ls-led");
    const row = (a, b) => { const r = mk("div", "cc-fact"); r.append(mk("span", "", a), mk("b", "num", b)); led.append(r); };
    for (const r of s.rows) row(L(r.k, [r.n]), r.days == null ? L("gone") : r.days > 1 ? L("dn", [r.days]) : L("d" + r.days));
    if (left > s.bad) row(L("left"), L("leftN", [left]));
    const cta = mk("div", "ls-cta");
    const btn = (id, label, fn, cls) => { const b = mk("button", cls, L(label)); b.type = "button"; b.id = id; b.onclick = fn; cta.append(b); };
    btn("pz-end-go", step ? "next" : "play", d.go, "act-btn primary");
    btn("pz-end-more", left ? "on" : "more", d.more, "act-btn");
    box.append(led, cta);
  }
  return { paint };
}
