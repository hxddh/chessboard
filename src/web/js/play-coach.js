/**
 * 34.0: 下棋时的教练 — one checkable fact beside the board, or nothing.
 *
 * An on-demand chunk (chunk-playcoach.js, asked for by play-hint.js once a
 * game against the engine has moves). It says what the position itself proves
 * and stops there: a man was taken and nothing takes back; you took one and
 * it was not taken back; two men were traded. It has no engine, gives no
 * marks and writes no sentences of its own — every line below is a fixed
 * sentence with squares and men filled in, and an unclear position is silent.
 *
 *   after   (走完后说, the default) — about what has already happened: no help,
 *           so the game counts for the rating like any other;
 *   before  (走之前提醒, opt-in) — also names your man that stands attacked and
 *           can be lost. That is help, so the game is not rated and the card
 *           says so.
 *
 * It also holds 提示's reasons (hintReason, 28.0), which the first frame never
 * needs either.
 * @module play-coach
 */
import { settle } from "./settle.js";

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const other = (c) => (c === "w" ? "b" : "w");
/** least a claim is worth: a man for less than a pawn's difference is a trade */
const MARGIN = 2;
/** how far back a claim is checked against: a man won two moves ago and lost now is no loss */
const WINDOW = 6;

/** `fen` with `color` on move, or null when that is no position (its king could be taken). */
function asMove(Chess, fen, color) {
  const p = fen.split(" ");
  if (p[1] === color) return new Chess(fen);
  if (new Chess(fen).in_check()) return null;
  p[1] = color; p[3] = "-";
  try { return new Chess(p.join(" ")); } catch (_) { return null; }
}

/** Legal takes on `sq`, one per man (a pawn's four promotions are one). */
function takes(g, sq) {
  const by = new Map();
  for (const m of g.moves({ verbose: true })) if (m.captured && m.to === sq) by.set(m.from, m);
  return [...by.values()];
}

/** plies looked at in full before a claim (settle.js): your move, theirs, yours */
const AHEAD = 3;

/** Who can take the man on `sq`, and who could take back. */
function standing(Chess, fen, sq) {
  const p = new Chess(fen).get(sq);
  const them = p && asMove(Chess, fen, other(p.color)), us = p && asMove(Chess, fen, p.color);
  if (!them || !us) return null;
  const by = takes(them, sq);
  us.remove(sq);
  us.put({ type: "n", color: other(p.color) }, sq); // a stand-in to take back: pins and checks are the rules' own
  return { p, by, guards: takes(us, sq).length };
}

/** 走之前: your man most in danger — attacked, and lost if taken — or null. */
export function danger(Chess, fen) {
  const g = new Chess(fen), side = g.turn();
  if (g.in_check() || g.moves().some((s) => /#/.test(s))) return null;
  let best = null;
  g.board().forEach((row, r) => row.forEach((q, f) => {
    if (!q || q.color !== side || !"nbrq".includes(q.type)) return;
    const sq = "abcdefgh"[f] + (8 - r), s = standing(Chess, fen, sq);
    if (!s || !s.by.length) return;
    const m = s.by.reduce((a, b) => (VAL[b.piece] < VAL[a.piece] || a.piece === "k" ? b : a));
    // guarded: only a cheaper taker wins anything
    if (s.guards && (m.piece === "k" || VAL[q.type] - VAL[m.piece] < MARGIN)) return;
    // the take itself must stand: what you can take back, there or elsewhere, is less than the man
    const h = asMove(Chess, fen, other(side));
    h.move(m);
    if (!(VAL[q.type] - settle(h.fen(), AHEAD) >= MARGIN)) return;
    if (!best || VAL[q.type] > VAL[best.man]) best = { kind: "danger", man: q.type, sq, by: m.piece, from: m.from, attackers: s.by.length, guards: s.guards };
  }));
  return best;
}

/**
 * 走完后: what the last exchange came to, for `side`, who is on move — or null.
 * 35.0: an exchange is the whole run of takes, however long, and it is spoken
 * of once what can still be won back is counted (settle) — not kept quiet
 * because something, somewhere, could be taken.
 * @param {object[]} hist the game's moves (chess.js verbose), the opponent's last
 */
export function happened(Chess, fen, hist, side) {
  const n = hist.length;
  if (n < 2 || hist[n - 1].color === side || hist[n - 1].promotion) return null;
  const end = hist[n - 1].captured ? n - 1 : hist[n - 2].captured ? n - 2 : -1;
  if (end < 0) return null;
  let from = end;
  while (from > 0 && hist[from - 1].captured) from--;
  const run = hist.slice(from, end + 1);
  if (hist.slice(Math.max(0, n - WINDOW)).some((m) => m.promotion)) return null;
  const sum = (ms) => ms.reduce((a, m) => a + (m.captured ? (m.color === side ? 1 : -1) * VAL[m.captured] : 0), 0);
  const net = sum(run), wide = sum(hist.slice(Math.min(from, Math.max(0, n - WINDOW))));
  // the men each side is short of, equal ones against each other: what is left is what it came to
  const men = (mine) => run.filter((m) => (m.color === side) !== mine).map((m) => m.captured);
  const lost = men(true), won = men(false), long = lost.length > 1 || won.length > 1;
  if (long) for (const x of lost.slice()) { const i = won.findIndex((y) => VAL[y] === VAL[x]); if (i >= 0) { won.splice(i, 1); lost.splice(lost.indexOf(x), 1); } }
  const last = hist[end], g = new Chess(fen);
  const f = { net, sq: last.to, by: last.piece, lost: lost[0], won: won[0] };
  const dear = (a, b) => VAL[b] - VAL[a];
  if (long) Object.assign(f, { men: lost.sort(dear), got: won.sort(dear) });
  if (net <= -MARGIN && wide <= -MARGIN) {
    // what can still be won back, here or elsewhere, is not lost yet: more than
    // a third of it within reach — by the takes on the board alone, or three
    // plies on — or too much to look at, and nothing is said. 36.0: a third
    // exactly (a pawn for the bishop) is spoken of when it is there to be taken
    // now; one that has to be worked for may turn out to be more
    const all = -Math.max(net, wide), now = settle(fen, 0) * 3, soon = settle(fen, AHEAD) * 3;
    if (!(now <= all && (soon < all || (soon === all && now === soon)))) return null;
    if (long) return Object.assign(f, { kind: "run" });
    if (end !== n - 1 || won.length) return Object.assign(f, { kind: "less" });
    // the man as it stood: put back, and counted
    const was = new Chess(fen);
    was.remove(last.to); was.remove(last.from);
    was.put({ type: last.captured, color: side }, last.to);
    was.put({ type: last.piece, color: other(side) }, last.from);
    const s = standing(Chess, was.fen().replace(/ [wb] /, " " + other(side) + " "), last.to);
    return Object.assign(f, { kind: "lost", back: takes(g, last.to).length, attackers: s ? s.by.length : 0, guards: s ? s.guards : 0 });
  }
  const theirs = () => { const h = asMove(Chess, fen, other(side)); return h ? settle(h.fen(), AHEAD) : NaN; };
  if (net >= MARGIN && wide >= MARGIN) {
    // it can still be taken back, or paid for elsewhere
    if (end !== n - 2 || long || !(Math.min(net, wide) - theirs() >= MARGIN)) return null;
    return Object.assign(f, { kind: lost.length ? "more" : "won" });
  }
  if (!net && !wide && !long && lost.length && won.length && lost[0] !== "p") {
    return settle(fen, AHEAD) < MARGIN && theirs() < MARGIN ? Object.assign(f, { kind: "trade" }) : null;
  }
  return null;
}

// --- the words ------------------------------------------------------------------

const L = {
  "zh-CN": {
    p: "兵", n: "马", b: "象", r: "车", q: "后", k: "王", w: "白", B: "黑",
    just: "刚才这一步", ahead: "走之前看一眼", attackers: "攻它的子", guards: "保它的子",
    lost: ["你丢了一个{0}", "{1} 的{0}被{2}吃掉，没有子能吃回来。"], lostBack: "{1} 的{0}被{2}吃掉，吃回来也补不上。",
    less: ["你用{0}换了{3}", "按子力算，你少了 {4} 分。"], more: ["你用{0}换了{3}", "按子力算，你多了 {4} 分。"],
    won: ["你赢了一个{3}", "在 {1} 吃掉的，对方没有吃回来。"], trade: ["你用{0}换了{3}", "双方子力没有变化。"],
    run: ["这串交换你亏了", "丢了{6}，按子力算少了 {4} 分。"], runFor: "丢了{6}，换回{7}；按子力算少了 {4} 分。", and: "、",
    danger: ["{5}{2}盯着你的{0}", "{0}在 {1}，现在没有子保护。"], cheap: "{0}在 {1}，被更便宜的子攻着。",
    unrated: "开着提醒，这盘不计等级分", stop: "关掉提醒",
  },
  en: {
    p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king", w: "White", B: "Black",
    just: "The last move", ahead: "Before you move", attackers: "Attacking it", guards: "Guarding it",
    lost: ["You lost a {0}", "The {2} took the {0} on {1}, and nothing takes back."], lostBack: "The {2} took the {0} on {1}; taking back does not make up for it.",
    less: ["You gave a {0} for a {3}", "By piece value you are {4} down on it."], more: ["You gave a {0} for a {3}", "By piece value you are {4} up on it."],
    won: ["You won a {3}", "Taken on {1}, and not taken back."], trade: ["You traded a {0} for a {3}", "The material is level."],
    run: ["That exchange cost you", "Lost: {6}. By piece value you are {4} down on it."], runFor: "Lost: {6}. Got back: {7}. By piece value you are {4} down on it.", and: ", ",
    danger: ["{5}’s {2} is on your {0}", "The {0} on {1} has nothing guarding it."], cheap: "The {0} on {1} is attacked by a cheaper piece.",
    unrated: "Reminders are on: this game is not rated", stop: "Turn off",
  },
  ja: {
    p: "ポーン", n: "ナイト", b: "ビショップ", r: "ルーク", q: "クイーン", k: "キング", w: "白", B: "黒",
    just: "今の一手", ahead: "指す前に", attackers: "狙っている駒", guards: "守っている駒",
    lost: ["{0}を失いました", "{1} の{0}が{2}に取られ、取り返せる駒がありません。"], lostBack: "{1} の{0}が{2}に取られ、取り返しても足りません。",
    less: ["{0}と{3}の交換", "駒の価値で {4} 点の損です。"], more: ["{0}と{3}の交換", "駒の価値で {4} 点の得です。"],
    won: ["{3}を得ました", "{1} で取り、取り返されていません。"], trade: ["{0}と{3}の交換", "駒の損得はありません。"],
    run: ["この交換は損でした", "失った駒：{6}。駒の価値で {4} 点の損です。"], runFor: "失った駒：{6}。取った駒：{7}。駒の価値で {4} 点の損です。", and: "・",
    danger: ["{5}の{2}が{0}を狙っています", "{1} の{0}を守る駒がありません。"], cheap: "{1} の{0}が、より安い駒に狙われています。",
    unrated: "事前の注意がオン：この対局はレーティング対象外", stop: "オフにする",
  },
};

/** A fact in words: {eye, head, text, facts: [[label, n]]}. */
export function factWords(f, side, lang) {
  const w = L[lang] || L["zh-CN"], ahead = f.kind === "danger", man = ahead ? f.man : f.lost;
  const names = (l) => (l || []).map((x) => w[x]).join(w.and);
  const fill = (s) => s.replace(/\{(\d)\}/g, (_, i) => [w[man] || "", f.sq, w[f.by], w[f.won] || "", Math.abs(f.net), w[other(side) === "w" ? "w" : "B"], names(f.men), names(f.got)][i]);
  const cap = (s) => (lang === "en" ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const text = ahead && f.guards ? w.cheap : f.kind === "lost" && f.back ? w.lostBack : f.kind === "run" && f.got.length ? w.runFor : w[f.kind][1];
  const counted = (ahead || f.kind === "lost") && f.attackers > 0 && !(f.kind === "lost" && !f.back && f.guards);
  return { eye: ahead ? w.ahead : w.just, head: cap(fill(w[f.kind][0])), text: cap(fill(text)), facts: counted ? [[w.attackers, f.attackers], [w.guards, f.guards]] : [] };
}

/**
 * @param {object} d play-hint.js's bag, with Chess
 */
export function createPlayCoach(d) {
  const { Chess, store, game, el, OppUI, saveSettings, sync } = d;
  const memo = { key: "", fact: null };

  function factNow() {
    const s = store.session, hist = game.history({ verbose: true });
    const mine = game.turn() === s.humanColor, before = s.coachSay === "before";
    // while the opponent thinks the last thing said stays: a card that blinks
    // off and on with every move is read as an alarm
    if (!mine) return memo.key ? memo.fact : null;
    const key = s.coachSay + "|" + hist.length + "|" + game.fen();
    if (memo.key !== key) {
      let fact = null;
      try { fact = (before && danger(Chess, game.fen())) || happened(Chess, game.fen(), hist, s.humanColor); } catch (_) { fact = null; }
      Object.assign(memo, { key, fact });
    }
    return memo.fact;
  }

  /** Draw the card; true while it has something to say. */
  function paint(on) {
    const box = el("coach-card"), s = store.session;
    if (!box) return false;
    if (!on) memo.key = "";
    // reminders are help: the game stops being rated as soon as they are on in it
    if (on && s.coachSay === "before") OppUI.helped();
    const f = on ? factNow() : null;
    if (!f) { if (!box.hidden) { box.hidden = true; delete box.dataset.key; } return false; }
    const lang = store.ui.langId, key = lang + JSON.stringify(f);
    if (box.dataset.key !== key || box.hidden) {
      const w = factWords(f, s.humanColor, lang), n = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
      const kids = [n("span", "cc-eye", w.eye), n("h2", "cc-h", w.head), n("p", "cc-p", w.text)];
      for (const [k, v] of w.facts) { const row = n("div", "cc-fact", k); row.append(n("b", v ? "num" : "num none", String(v))); kids.push(row); }
      if (s.coachSay === "before") {
        const foot = n("div", "cc-foot", (L[lang] || L["zh-CN"]).unrated), b = n("button", "tool-txt", (L[lang] || L["zh-CN"]).stop);
        b.type = "button"; b.id = "coach-stop";
        b.onclick = () => { s.coachSay = "after"; saveSettings(); sync(); };
        foot.append(b); kids.push(foot);
      }
      box.replaceChildren(...kids);
      box.dataset.key = key;
      box.hidden = false;
    }
    return true;
  }

  /** The square to ring: a man in danger, while it is your move. */
  const ring = () => (memo.fact && memo.fact.kind === "danger" && game.turn() === store.session.humanColor ? memo.fact.sq : null);
  return { paint, ring };
}

// --- 提示's reasons (28.0 M1; here from play-hint.js since 34.0) ---------------
/** Convert a UCI pv array to SAN moves from `fen`. */
function pvToSan(Chess, fen, pv) {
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
function underThreat(Chess, fen, sq) {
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
export function hintReason({ Chess, lineMotif, mateMotif }, fen, uci, pv, t, tf) {
  if (!fen || typeof uci !== "string" || uci.length < 4) return { first: t("pz.hintPiece"), second: "" };
  const g = new Chess(fen);
  const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
  if (!mv) return { first: t("pz.hintPiece"), second: "" };
  const bLine = pvToSan(Chess, fen, pv);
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
  if (underThreat(Chess, fen, mv.from)) {
    // 30.0: safe is "not lost there", the same test as the threat it escapes —
    // a square the queen hits and a pawn guards is safe for a knight; through
    // 29.0 any capture at all ruled it out and the reason went unsaid
    const afterSafe = !underThreat(Chess, g.fen(), mv.to);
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

export const CHESS_PLAY_COACH = { createPlayCoach, hintReason, danger, happened, factWords };
