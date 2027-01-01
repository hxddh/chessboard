/**
 * 复盘的关键时刻：每方 3 个，可以依次翻看；和「从错误中学」的入口。
 *
 * v8-0-plan A4: B2 (review-grade.js keyMoments) decides the moments — the
 * three largest win-rate swings a side, a marked move by what it gave away,
 * a !! or ! by what it saved — and this draws them as one card you step
 * through, in the order they were played. Each step puts the board on the
 * position after the move (where its mark and the engine's arrow are), and
 * each card carries the three things to do about a moment: 为什么 (the
 * coach's sentence, explain.js through review/retry.js), 再试一次 (the same
 * retry the mistakes list uses) and 看引擎线 (the position before the move,
 * where the review's engine lines and their arrows answer "what then?").
 *
 * Under it, 从错误中学: every ? and ?? of the game as one run of 再试一次
 * (retry.js startLearn), Lichess's "Learn from your mistakes".
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createMoments()`, createLibraryUI's shape; nothing here reaches back into
 * app.js. It is a chunk (review/moments-lazy.js), so even review-grade.js
 * arrives in the bag — imported here, it would be a second copy of the
 * module the bundle already carries.
 * @module review/moments
 */
import { createLesson } from "./lesson.js";
import { fitName } from "../fit-name.js";
/** 42.1: what you were before the turn. At 50% nobody is ahead (「你还领先（胜率 50%）」); from 60% on you are. */
export const turnKey = (before) => (Math.round(before) >= 60 ? "rv.sum.turn" : "rv.sum.level");
/**
 * @param {object} d everything this module borrows from app.js
 */
export function createMoments(d) {
  const {
    doc, store, t, tf, tdot, sideName, analysisFor, sanHistory, startFen, boardMoveNo, setViewIndex, writeSan,
    inModal, Retry, Grade, oppName, Review, result, LESSONS, lessonText, openLesson, youSide, momentLine, draw, said,
  } = d;
  const document = doc;

  /** 28.0 M2: paint/clear red refutation arrows when 「为什么」 opens on a mistake moment. */
  function setKmShapes(next) {
    const prev = store.session._kmShapes;
    const sig = (x) => (x ? x.vi + "|" + x.arrows.map((a) => a.from + a.to + a.color).join(",") + "|" + x.circles.map((c) => c.sq + c.color).join(",") : "");
    if (sig(prev) === sig(next)) return;
    store.session._kmShapes = next;
    if (draw) draw();
  }

  /**
   * Which moment the card shows, and whether its 为什么 is open — per
   * analysis record. In the session, like the engine arrows' memo, and not
   * persisted: a view of the report, not a fact about the game.
   *
   * v10-0-plan A2: 为什么 is open as a moment comes up — the coach's sentence
   * is the point of the card (Chess.com's Game Review leads with it); it can
   * still be folded away, until the card turns.
   */
  function view() {
    if (!store.session._km) store.session._km = { at: 0, whyOpen: null, forA: null, lines: null };
    return store.session._km;
  }

  /** Your side, in a game against the engine; null where nobody at the board is "you". */
  const you = () => youSide(store);
  /** 39.0: a game brought in, and nobody has said which player of it is you — "" is the answer 「都不是」, kept with the game (play-from.js) */
  const asks = (a) => !!a && !inModal() && !you() && store.session.mode === "pvp" && !!store.game.imported && store.game.side !== "" && !store.session.analyzing && sanHistory().length > 0;
  /**
   * The moments of the analysed game, in the order they were played — 14.0
   * B: in a game of yours, yours first, then the opponent's (the review is
   * about what you can change; it led with whichever came first).
   */
  /** Who moved first in the game on the board (a [FEN] start may be black's move). */
  const firstMoverOf = () => (startFen() ? (startFen().split(" ")[1] === "b" ? "b" : "w") : "w");
  function momentsOf(a) {
    // 24.0 (review-23.0 §2.1 P5): one rule for who moved first, also for the announcement above
    const firstMover = firstMoverOf();
    const graded = a.v === 2 && Array.isArray(a.grades) ? a.grades : null;
    const m = Grade.keyMoments({ sans: sanHistory(), scalars: a.scalars, bests: a.bests, seconds: a.seconds || [] },
      graded, firstMover, boardMoveNo);
    const me = you(), byPly = (x, y) => x.ply - y.ply;
    if (!me) return m.w.concat(m.b).sort(byPly);
    // 19.0 T2: against the engine, your moments only — the opponent's were
    // three of five cards and none of them yours to replay; a chance you
    // missed after one of its mistakes is already yours (错失良机)
    return m[me].slice().sort(byPly);
  }

  /** The one the review is about: the pass's own choice where it made one (35.0) */
  const oneOf = (list) => { const a = analysisFor(); return Grade.oneThing(list, a ? a.one : null); };

  /** The mark a moment carries: its glyph where it has one, else its tag. */
  function markOf(m) {
    return Grade.GLYPH[m.grade] || m.tag || "";
  }
  function markClass(m) {
    return m.good ? "t-good"
      : m.tag === "??" ? "t-bad" : m.tag === "?" || m.grade === "miss" ? "t-mid" : "t-soft";
  }

  // 34.0: a finished game of yours is a short lesson first, this report behind it
  const Lesson = createLesson(Object.assign({}, d, { ending: (a) => endingNote(a), lessonFor: (ply) => courseOf(ply).li, winPct: (x) => Review.winPct(x) }));

  /** Step to moment `k`: the card turns, and the board stands after its move. */
  function go(list, k) {
    const v = view();
    v.at = Math.max(0, Math.min(list.length - 1, k));
    v.whyOpen = null;
    v.lines = null;
    setViewIndex(list[v.at].ply + 1);
  }

  function render() {
    const box = document.getElementById("rv-km");
    const row = document.getElementById("rv-learn-row");
    const a = analysisFor();
    const list = a && !inModal() ? momentsOf(a) : [];
    const v = view();
    // 40.1: one that arrived while 训练 was up is still new when the game is back
    if (a !== v.forA && !inModal()) {
      const fresh = !!a && !!v.forA !== !!a;
      Object.assign(v, { forA: a, at: 0, whyOpen: null, lines: null, told: new Set() });
      // 22.0 A1: a review that has just arrived opens on its first key
      // moment. The board stood on the last move while the card spoke of
      // move 7 — two positions on one screen. Only from the end of the game:
      // a reader who has already stepped back is left where they are, and a
      // game still being played here keeps its board on the move to be made.
      const over = store.game.imported || (!!result && result() !== "*");
      // 32.0: on the one the review is about — the costliest, not the earliest
      const lead = asks(a) ? null : oneOf(list) || list[0];
      if (lead) v.at = list.indexOf(lead);
      if (fresh && over && lead && d.panelOpen() && store.game.viewIndex === sanHistory().length && !store.session.analyzing && !store.session.retry) {
        setViewIndex(lead.ply + 1);
        // 23.0 (review-22.0 §3.1-11): said, not only shown — to a screen
        // reader the board otherwise just moved under them
        const live = document.getElementById("board-live"), san = sanHistory()[lead.ply];
        if (live && san) live.textContent = tdot(t("rv.keyMoments"), boardMoveNo(lead.ply) + ((lead.ply % 2 === 0) === (firstMoverOf() === "w") ? ". " : "… ") + san);
        return;
      }
    }
    // 看引擎线 stood the board before this moment's move — after the move
    // before it, which may be a moment too: while the board stays there, the
    // card stays on the moment whose lines these are (#89 review)
    if (v.lines !== store.game.viewIndex) v.lines = null;
    // the board standing on a moment (a click on the curve, the move list,
    // the keys) turns the card to it: the card follows the board
    const here = v.lines == null ? list.findIndex((m) => m.ply + 1 === store.game.viewIndex) : -1;
    if (here >= 0 && here !== v.at) Object.assign(v, { at: here, whyOpen: null });
    if (v.at >= list.length) v.at = 0;
    const at = v.at;
    // 39.0: a game brought in is over, whether its file says how it ended or not
    const over = result() !== "*" || store.game.imported;
    const rt = store.session.retry;
    if (rt && v.told && rt.verdict && rt.verdict !== "checking" && (rt.verdict !== "wrong" || rt.shown)) v.told.add(rt.ply);
    if (asks(a)) {
      Lesson.who(a, d.names(), (side, name) => {
        d.claim(side, name).then(() => { const m = oneOf(momentsOf(a)); if (m) setViewIndex(m.ply + 1); store.commit("session", "sync"); });
      });
      delete document.getElementById("sec-moves").dataset.card;
      setKmShapes(null);
      return;
    }
    if (Lesson.paint(a, oneOf(list), !!a && !inModal() && !!you() && over)) {
      const r = store.session.retry, one = oneOf(list);
      const sh = one && !r && store.game.viewIndex === one.ply + 1 ? Retry.causeShapes(one.ply) : null;
      setKmShapes(sh && (sh.arrows.length || sh.circles.length) ? { vi: one.ply + 1, arrows: sh.arrows, circles: sh.circles } : null);
      return;
    }
    renderLearn(row, a);
    renderSummary(a, list);
    if (!box) return;
    box.hidden = !list.length;
    const sec = document.getElementById("sec-moves"); // styles.css: the opening is one line over the card
    if (list.length) sec.dataset.card = here >= 0 || list[at].ply + 1 === store.game.viewIndex ? "here" : "1"; else delete sec.dataset.card;
    const openingEl = document.getElementById("opening-line");
    if (openingEl) fitName(openingEl); // 42.1: the card moves the name beside the keys
    if (!list.length) { box.dataset.key = ""; setKmShapes(null); return; }
    const m = list[at];
    // 14.0 B: 再试一次 is for your own moves — the opponent's are not yours to replay
    // 24.0 (W10): not while a retry is on — the panel below has its own 「再走一次」
    const canRetry = !store.session.retry && (!you() || m.side === you()) && !!(Retry.retryFacts(m.ply) || {}).better;
    // 21.0 T1: a moment you can replay opens on 再试一次, not on the answer.
    // 为什么 is the coach's reason, and for a mistake that reason is the better
    // move (「更好的是 Bxd4…」) — open by default, it was the answer printed
    // right above the 再试一次 that asked you to find it. Until you open it
    // yourself (whyOpen true / false), it is open only where there is nothing
    // to replay, and for a good move, where it spoils nothing.
    // 25.4: a good move — an only move, a brilliancy, or the opponent's
    // mistake cashed (review-grade.js keyMoments `good`)
    const good0 = !!m.good;
    // 42.0: …and a move the lesson has already told you the answer to: 再走一次 beside it, no question
    const known = !!v.told && v.told.has(m.ply);
    const whyOpen = v.whyOpen == null ? good0 || !canRetry || known : v.whyOpen;
    const ex = whyOpen ? Retry.mistakeFacts(m.ply) : null;
    const sh = whyOpen && !good0 && ex && !store.session.retry && Retry.causeShapes ? Retry.causeShapes(m.ply) : null;
    setKmShapes(sh && (sh.arrows.length || sh.circles.length) ? { vi: m.ply + 1, arrows: sh.arrows, circles: sh.circles } : null);
    // 27.0 §5.3: a mistake of the motif this week's focus is about, joined to
    // the longer run — 「这一类你最近 10 盘错了 2 次」 (trainer/coach.js)
    const long = !good0 && momentLine && (!you() || m.side === you()) ? momentLine(m.ply, Retry.mistakeMotif(m.ply)) : "";
    // 32.0: the damage, played out on the board (review/show-line.js). What the
    // move allowed spoils nothing; what it missed is the answer, so that one
    // waits for 为什么 while the move can still be tried again
    const line = good0 || store.session.retry ? null : Retry.shownLine(m.ply);
    const show = line && ((line.kind !== "missed" && line.kind !== "better") || whyOpen) ? line : null;
    const fact = show ? Retry.shownFact(m.ply) : "";
    // 7.6: rebuilt only when what it shows changes — the step keys are
    // written once in the page and never rebuilt, so they can be pressed
    // again and again while the card under them turns
    // 35.0: a game files one drill by itself; any other ? / ?? of yours is filed from here
    const bank = !good0 && !store.session.retry && you() && m.side === you() ? Retry.bankState(m.ply) : null;
    const key = JSON.stringify([list.map((x) => [x.ply, x.grade, x.swing]), at, whyOpen, canRetry, store.ui.langId, !!ex, long, show && show.kind, fact, bank, known]);
    const pos = box.querySelector(".km-pos");
    if (pos) pos.textContent = (at + 1) + " / " + list.length;
    const prev = box.querySelector(".km-prev"), next = box.querySelector(".km-next");
    if (prev) { prev.disabled = at === 0; prev.onclick = () => go(list, at - 1); }
    if (next) { next.disabled = at === list.length - 1; next.onclick = () => go(list, at + 1); }
    const body = box.querySelector(".km-body");
    if (!body || box.dataset.key === key) return;
    box.dataset.key = key;
    body.replaceChildren();

    const card = document.createElement("div");
    card.className = "km-card";
    card.dataset.ply = String(m.ply);
    const head = document.createElement("button");
    head.type = "button";
    head.className = "km-move num";
    head.title = t("rv.jumpTip");
    const san = document.createElement("span");
    writeSan(san, m.san, m.side);
    const mark = document.createElement("span");
    mark.className = "rv-mark " + markClass(m);
    mark.textContent = markOf(m);
    head.append(document.createTextNode(Retry.plyLabel(m.ply)), san, mark);
    head.onclick = () => setViewIndex(m.ply + 1);
    const what = document.createElement("span");
    what.className = "km-what";
    what.textContent = tdot(sideName(m.side), t(Grade.LABEL[m.grade]));
    const win = document.createElement("p");
    win.className = "km-win num";
    win.textContent = tf("rv.km.win", [Math.round(m.before), Math.round(m.after)]);
    const top = document.createElement("div");
    top.className = "km-top";
    top.append(head, what);
    card.append(top, win);
    if (long) {
      const p = document.createElement("p");
      p.className = "km-long";
      p.textContent = long;
      card.appendChild(p);
    }

    const acts = document.createElement("div");
    acts.className = "km-acts";
    const act = (id, label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pv-act";
      b.dataset.act = id;
      b.textContent = t(label);
      b.onclick = fn;
      acts.appendChild(b);
      return b;
    };
    // 21.0 T1: 再试一次 first, and the card's main action
    const retry = act("retry", known ? "rt.again" : "rv.retry", () => Retry.startRetry(m.ply));
    retry.hidden = !canRetry;
    // 27.0 (W9): the main action only where there is a mistake to put right —
    // a best / only move or a brilliancy can be found again, not 「再试」 first
    retry.classList.toggle("primary", !good0);
    const whyBtn = act("why", "rv.km.why", () => { v.whyOpen = !whyOpen; render(); if (v.whyOpen && said) said(why.textContent); });
    whyBtn.setAttribute("aria-expanded", whyOpen ? "true" : "false");
    // 19.0 T2: no reason in words, no 为什么 — it only said the win chance again
    whyBtn.hidden = known || (!good0 && !Retry.mistakeFacts(m.ply));
    if (show) act("show", show.kind === "better" ? "rv.show.goBetter" : show.kind === "missed" || show.kind === "chase" ? "rv.show.goMissed" : "rv.show.go", () => Retry.playShown(m.ply));
    act("lines", "rv.km.lines", () => {
      // the position before the move: the review's lines and their arrows
      // are the engine's answer there (setAnalyzeUI draws them on the sync)
      v.lines = m.ply;
      setViewIndex(m.ply);
      const pv = document.getElementById("pv-line");
      if (pv && !pv.hidden && pv.scrollIntoView) pv.scrollIntoView({ block: "nearest" });
    });
    if (bank && bank !== "have") act("bank", "rv.bank", () => Retry.bank(m.ply)); // 42.0: one already there is the lesson's to say
    const why = document.createElement("p");
    why.className = "km-why";
    why.hidden = !whyOpen;
    if (whyOpen) {
      // what the move did to the game, in numbers, then — for a ? or ?? —
      // the coach's reason in words (explain.js, the mistakes list's own)
      // 19.0 T2: the coach's reason alone — the card's own line above already
      // says the win chance (「胜率 96% → 26%」), and 为什么 repeated it
      const good = good0;
      if (good) why.textContent = tf(m.hl ? "rv.km.whyPunish" : "rv.km.whyGood", [Math.round(m.swing)]);
      if (ex) {
        const coach = document.createElement("span");
        coach.className = "km-coach";
        Retry.writeWhy(coach, ex, m.ply);
        why.append(coach);
        if (show && show.kind === "better") {
          const none = document.createElement("span");
          none.className = "km-none";
          none.textContent = t("ex.none");
          why.append(none);
        }
      }
      if (!good && !ex) why.hidden = true;
    }
    card.appendChild(why);
    if (fact) {
      const p = document.createElement("p");
      p.className = "km-why km-shown";
      p.textContent = fact;
      card.appendChild(p);
    }
    card.appendChild(acts); // 42.0: what it was, then what to do about it
    body.appendChild(card);
  }

  /**
   * 9.0 M2: the review's first line — one sentence for the whole game,
   * above the curve and the moments. Against the engine it is the
   * opponent's, about you (7.8's rule for the personas' lines holds: facts
   * — the move, the win chance — never a verdict); between two people or
   * for an imported game it names the side. Built from the same moments
   * the card steps through: the largest fall in win chance is the game's
   * turning point, and a game without one says so.
   */
  /**
   * 14.0 B: how a game of yours ended, when that is the story — resigned
   * with the game still in hand (≥ 70%), a won game (≥ 85% at some point)
   * lost, or the clock run out in a level position. Null otherwise.
   */
  function endingNote(a) {
    const me = youSide(store), sc = a.scalars || [];
    if (!Review || !result) return null;
    const winOf = (x) => { const w = x == null ? null : Review.winPct(x); return w == null ? null : me === "w" ? w : 100 - w; };
    const token = result(), lost = token === (me === "w" ? "0-1" : "1-0");
    const last = winOf(sc[sc.length - 1]);
    if (lost && store.game.resigned === me && last != null && last >= 70) return tf("rv.sum.resignAhead", [Math.round(last)]);
    if (lost && store.game.flagFall === me && last != null && last >= 40 && last <= 60) return tf("rv.sum.flagDrawn", [Math.round(last)]);
    if (!lost) return null;
    let peak = null;
    // 25.0 (review-24.0 N12): not from the opening — an 89% at move 3 against a
    // beginner's slip is not 「一盘赢棋」; from move 7 on (ply 12) it is a position
    sc.forEach((x, i) => { const w = winOf(x); if (i >= 12 && w != null && (!peak || w > peak.w)) peak = { w, i }; });
    return peak && peak.w >= 85 ? tf("rv.sum.reversed", [Math.round(peak.w), boardMoveNo(Math.max(0, peak.i - 1))]) : null;
  }
  function summaryText(a, list) {
    // 37.0: a library game of yours is about you too, but nobody across the
    // board is there to say it: the sentence without the speaker
    const you = youSide(store), ai = !!you, lib = ai && store.session.mode !== "ai";
    const own = (s) => (lib ? s.replace(/^\s*[：:]\s*/, "") : s);
    const drops = list.filter((m) => !m.good && (!ai || m.side === you));
    const m = drops.reduce((w, x) => (!w || x.swing > w.swing ? x : w), null);
    const pct = (x) => Math.round(x);
    if (ai) {
      const who = !lib && oppName ? oppName() : "";
      const ending = endingNote(a);
      if (ending) return ending; // 42.0: about you, and in nobody's voice: 「托莫 · 你认输时…」 read as theirs
      if (!m) return own(tf("rv.sum.clean", [who]));
      // 18.0 R4: …and when you won it back, the sentence says so — through
      // 17.0 a won game's summary ended on 「局面就到了我这边」
      const won = !!result && result() === (you === "w" ? "1-0" : "0-1");
      if (!lib && won && m.before >= 50 && m.after < 50) return tf("rv.sum.turnBack", [who, m.moveNo, pct(m.before), pct(m.after)]);
      return !lib && m.before >= 50 && m.after < 50
        ? tf(turnKey(m.before), [who, m.moveNo, pct(m.before)])
        : own(tf("rv.sum.drop", [who, m.moveNo, pct(m.before), pct(m.after)]));
    }
    if (!m) return t("rv.sum.calm");
    return tf("rv.sum.side", [Retry.plyLabel(m.ply) + m.san, sideName(m.side), pct(m.before), pct(m.after)]);
  }
  /**
   * 19.0 T2: one thing to work on — the motif behind most of your marked
   * moves, and the lesson that teaches it. Chess.com's Coach and Aimchess end
   * a review with one; this one ended on the numbers.
   * 27.0 (W5): a hanging piece is your own piece left en prise — 救受攻的子, not
   * 吃子前先看保护 (which is about not capturing a guarded piece)
   */
  const LESSON_OF = { fork: "fork", pin: "pin", skewer: "skewer", discovered: "discovery", discoveredAttack: "discovery",
    double: "discovery", hanging: "defend", backRank: "backrank", mateThreat: "mate", removeDefender: "remove",
    overload: "overload", deflection: "deflect", decoy: "decoy", promotion: "promotion", loss: "defend", missMate: "mate" };
  /** …and, where the reason names no motif, the kind of sentence it is */
  const KIND_OF = (key) => !key ? null : /^ex\.allowsMate/.test(key) ? "mateThreat" : /^ex\.(hanging|hangingCheap|threatHanging|threatCheap)$/.test(key) ? "hanging"
    : /^ex\.(loss|motifLoss)$/.test(key) ? "loss" : /^ex\.mate/.test(key) ? "missMate" : null;
  /** The course that teaches the mistake at `ply`, and the motif it is of; li −1: none does */
  function courseOf(ply) {
    const motif = Retry.mistakeMotif(ply) || KIND_OF(Retry.mistakeKey(ply));
    return { motif, li: LESSONS && LESSON_OF[motif] ? LESSONS.findIndex((L) => L.id === LESSON_OF[motif]) : -1 };
  }
  // 39.0: 「这盘就记一件事」 under the summary said what the summary and the card
  // say (the same move, by oneOf), and pushed 再试一次 off a small window; the
  // course that teaches it is the lesson's last page
  function renderSummary(a, list) {
    const el = document.getElementById("rv-summary");
    if (!el) return;
    const text = a && !inModal() && !store.session.analyzing ? summaryText(a, list) : "";
    el.hidden = !text;
    if (el.textContent !== text) el.textContent = text;
  }

  /** 从错误中学, with how many there are to learn from — absent when none. */
  function renderLearn(row, a) {
    const btn = document.getElementById("rv-learn");
    if (!row || !btn) return;
    const n = a && !inModal() && !store.session.retry ? Retry.learnPlies().length : 0;
    row.hidden = !n;
    if (!n) return;
    const text = tf("rv.learn", [n]);
    if (btn.textContent !== text) btn.textContent = text;
    btn.onclick = () => Retry.startLearn();
  }

  return { render };
}
