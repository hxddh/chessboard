/**
 * 复盘是一堂短课（34.0）。
 *
 * The review of a game of yours opened on a report: a summary, a card of
 * moments, a curve, a fold of tables, and its keys wherever the panel had
 * scrolled to. This is the same facts as a lesson with a beginning and an
 * end — the one mistake the review is about, said as what went wrong; you
 * find the better move; what it was and why; what to look for next time and
 * when it is asked again. At most three steps, one main key always at the
 * foot of the panel. The report is one press away and unchanged.
 *
 * It draws; it decides nothing: which move (review-grade.js oneThing), why
 * (explain.js through retry.js), whether a try is right (retry.js). A reason
 * is said before the try only when it does not name the answer. Its words are
 * its own: this is part of chunk-moments.js, and they are no part of the
 * first paint.
 * @module review/lesson
 */
import { MX_RULE, NEW_KINDS } from "../game-misses.js";
import { isMissed } from "./show-line.js";
import { thrownEnding } from "./thrown.js";

const W = {
  "zh-CN": {
    who: "你是哪一方？", whoP: "选好之后，只讲你该记住的那一步。", whoNone: "都不是，看完整报告", wWon: "白方胜", bWon: "黑方胜", drew: "和棋", ready: "复盘好了", picking: "正在挑那一步…", eye: "这盘只讲一件事 · 第 {0} 回合", ask: "第 {0} 回合 · 轮到{1}", askH: "自己找一步更好的", found: "找到了", answer: "答案",
    hanging: "{0}没有保护，你走了 {1}", cheap: "你走了 {1}，{0}会被{2}吃掉", mated: "你走了 {1}，让对方有了杀棋", missMate: "这里有杀棋，你走了 {1}",
    motif: "你走了 {1}，漏看了{2}", lost: "你走了 {1}，丢了子", free: "这里能赢子，你走了 {1}", plain: "你走了 {1}，这里有更好的走法",
    many: "和你水平相近的人，约 {0}% 也会这样走。",
    win: "这一步让你的胜率从 {0}% 掉到 {1}%。", ok: "{0} 走对了", okBest: "引擎更想走 {0}。", best: "这里该走 {0}", next: "接下来大概是", later: "隔几天会再问你一次这个局面。",
    find: "自己找一步更好的", show: "直接看答案", same: "再看一处同样的错", more: "再看一处", wrap: "这盘学到什么", skip: "跳到最后", report: "完整报告", back: "返回", lesson: "回到短课",
    done: "这盘的课上完了", clean: "这盘没有大失误", cleanP: "没有哪一步让胜率明显下滑。", again: "再来一盘", redo: "从那里重下", from: "从这一步前重下", threwWin: "第 {0} 回合时残局还赢着（胜率 {1}%），后来没赢下来。", threwDraw: "第 {0} 回合时残局还守得住（胜率 {1}%），后来输了。", learn: "去学这一课", end: "回到终局", step: "第 {0} 步，共 3 步",
    book: "放进复习", bookN: "{0} 道，都来自这盘", when: "什么时候再考", d0: "今天就能做", d1: "明天", dn: "{0} 天后", month: "这个月同样的错", nth: "第 {0} 次",
    soon: "你走了 {1}，几步之后丢了{0}", will: "你走了 {1}，接下来会丢{0}", freeMan: "这里能赢{0}，你走了 {1}", chance: "这里有{2}的机会，你走了 {1}",
    dev: "你走了 {1}，还有子没出动", king: "你走了 {1}，王变得不安全", pawn: "你走了 {1}，留下了弱兵", perp: "你走了 {1}，让对方能一直将军", stuck: "你走了 {1}，王没法易位了", chased: "你走了 {1}，{0}马上被赶走", chase: "这里能赶走对方的{0}，你走了 {1}", see: "看对方怎么走", seeMissed: "看错过了什么", seeBetter: "看更好的走法",
    rForce: "走之前先看：对方的每一个将军和吃子", rFork: "走之前先看：有没有一步能同时攻你两个子", rLine: "走之前先看：你的子是不是和王、后排在一条线上", rReveal: "走之前先看：对方挪开一个子，后面露出什么",
    rDev: "开局先问：还有哪个子没出动", rKing: "动王前的兵之前，先看王还安不安全", rPawn: "走兵之前先想：兵走了就退不回来",
    rCheap: "走之前先看：会不会被更小的子吃掉", rHang: "走之前先看：谁没人保", rMate: "走之前先看：对方能不能将死你", rMiss: "先看将军，再看别的", rCastle: "王还没易位时先看：对方能不能一将就把王逼出来", rChased: "走之前先看：对方能不能用小子赶走你的大子", rChase: "轮到你时先看：能不能用小子赶走对方的大子", rFree: "轮到你时先看：能不能赢子", rAny: "走之前先看：对方最狠的一步",
  },
  en: {
    who: "Which side were you?", whoP: "Then the review is about the one move worth remembering.", whoNone: "Neither: show the full report", wWon: "White won", bWon: "Black won", drew: "Draw", ready: "Review ready", picking: "Choosing the move…", eye: "One thing from this game · move {0}", ask: "Move {0} · {1} to play", askH: "Find a better move", found: "Found it", answer: "The answer",
    hanging: "Your {0} had no defender when you played {1}", cheap: "{1} let a {2} take your {0}", mated: "{1} let them mate", missMate: "There was a mate here; you played {1}",
    motif: "{1} missed this: {2}", lost: "{1} lost material", free: "You could win material here; you played {1}", plain: "You played {1}; there was a better move",
    many: "About {0}% of players at your level play it too.",
    win: "Your win chance went from {0}% to {1}%.", ok: "{0} is right", okBest: "The engine prefers {0}.", best: "The move here is {0}", next: "What probably follows", later: "You will be asked this position again in a few days.",
    find: "Find a better move", show: "Show the answer", same: "One more like it", more: "One more", wrap: "What to take away", skip: "Skip to the end", report: "Full report", back: "Back", lesson: "Back to the lesson",
    done: "That is the lesson from this game", clean: "No big mistakes in this game", cleanP: "No move cost you much of your win chance.", again: "Play again", redo: "Play it again from there", from: "Play again from before it", threwWin: "At move {0} the ending was still won ({1}%); it got away.", threwDraw: "At move {0} the ending still held ({1}%); then it was lost.", learn: "Take the lesson", end: "Final position", step: "Step {0} of 3",
    book: "Added to review", bookN: "{0} from this game", when: "Asked again", d0: "Ready today", d1: "Tomorrow", dn: "In {0} days", month: "Same mistake this month", nth: "{0}",
    soon: "{1} lost a {0} a few moves later", will: "After {1} you lose a {0}", freeMan: "You could win a {0} here; you played {1}", chance: "There was a chance here ({2}); you played {1}",
    dev: "{1}, with pieces still at home", king: "{1} left your king less safe", pawn: "{1} left you a weak pawn", perp: "{1} let them check forever", stuck: "{1} cost you the right to castle", chased: "After {1} your {0} is chased away", chase: "You could chase their {0} away; you played {1}", see: "See their moves", seeMissed: "See what you missed", seeBetter: "Show the better move",
    rForce: "Before you move: look at every check and capture they have", rFork: "Before you move: can one move hit two of your pieces?", rLine: "Before you move: is a piece in line with your king or queen?", rReveal: "Before you move: what opens up if a piece of theirs steps aside?",
    rDev: "In the opening: which piece is still at home?", rKing: "Before you push a pawn by your king: is the king still safe?", rPawn: "Before you push a pawn: it cannot come back",
    rCheap: "Before you move: can a cheaper piece take one of yours?", rHang: "Before you move: what is undefended?", rMate: "Before you move: can they mate you?", rMiss: "Look at checks first", rCastle: "Before you castle: can one check drive your king out?", rChased: "Before you move: can a cheaper piece chase one of yours away?", rChase: "On your turn: can a cheaper piece chase one of theirs away?", rFree: "On your turn: can you win material?", rAny: "Before you move: what is their best reply?",
  },
  ja: {
    who: "あなたはどちら？", whoP: "選ぶと、覚えておくべき一手だけを取り上げます。", whoNone: "どちらでもない。詳しいレポートへ", wWon: "白の勝ち", bWon: "黒の勝ち", drew: "引き分け", ready: "振り返りが終わりました", picking: "一手を選んでいます…", eye: "この対局の要点はひとつ · {0} 手目", ask: "{0} 手目 · {1}の番", askH: "もっと良い手を探す", found: "正解", answer: "答え",
    hanging: "{0}に守りがないまま {1} と指した", cheap: "{1} で{0}を{2}に取られる", mated: "{1} で相手に詰みを許した", missMate: "ここで詰みがあったが {1} と指した",
    motif: "{1} で{2}を見落とした", lost: "{1} で駒を失った", free: "駒得できたのに {1} と指した", plain: "{1} と指したが、もっと良い手があった",
    many: "同じくらいの実力の人も、約 {0}% がこう指します。",
    win: "この手で勝率が {0}% から {1}% に下がりました。", ok: "{0} で正解", okBest: "エンジンの第一候補は {0} です。", best: "ここは {0}", next: "この後の進行", later: "数日後にこの局面をもう一度出題します。",
    find: "もっと良い手を探す", show: "答えを見る", same: "同じミスをもうひとつ", more: "もうひとつ見る", wrap: "まとめへ", skip: "最後へ", report: "詳しいレポート", back: "戻る", lesson: "レッスンに戻る",
    done: "この対局のレッスンは終わりです", clean: "大きなミスはありません", cleanP: "勝率を大きく下げた手はありませんでした。", again: "もう一局", redo: "そこから指し直す", from: "この手の前から指し直す", threwWin: "{0} 手目の終盤はまだ勝ち（勝率 {1}%）でしたが、勝ちきれませんでした。", threwDraw: "{0} 手目の終盤はまだ守れていました（勝率 {1}%）が、負けました。", learn: "このレッスンを学ぶ", end: "終局図へ", step: "3 段階中 {0}",
    book: "復習に追加", bookN: "この対局から {0} 問", when: "次の出題", d0: "今日できます", d1: "明日", dn: "{0} 日後", month: "今月の同じミス", nth: "{0} 回目",
    soon: "{1} の数手後に{0}を失った", will: "{1} のあと{0}を失う", freeMan: "ここで{0}を取れたが {1} と指した", chance: "ここに{2}の機会があったが {1} と指した",
    dev: "{1} と指したが、まだ出ていない駒がある", king: "{1} でキングが危なくなった", pawn: "{1} で弱いポーンが残った", perp: "{1} で相手に永久チェックを許した", stuck: "{1} でキャスリングできなくなった", chased: "{1} のあと{0}がすぐ追い払われる", chase: "相手の{0}を追い払えたが {1} と指した", see: "相手の指し手を見る", seeMissed: "逃した手順を見る", seeBetter: "より良い手順を見る",
    rForce: "指す前に見る：相手のチェックと駒取りをすべて", rFork: "指す前に見る：一手で二つの駒を狙われないか", rLine: "指す前に見る：駒がキングやクイーンと一直線に並んでいないか", rReveal: "指す前に見る：相手の駒が動くと後ろから何が利くか",
    rDev: "序盤で考える：まだ出ていない駒はどれか", rKing: "キングの前のポーンを突く前に：キングは安全か", rPawn: "ポーンを突く前に：ポーンは戻れない",
    rCheap: "指す前に見る：安い駒に取られる駒はないか", rHang: "指す前に見る：守りのない駒はどれか", rMate: "指す前に見る：詰まされないか", rMiss: "まずチェックから見る", rCastle: "キャスリング前に見る：チェックでキングが追い出されないか", rChased: "指す前に見る：安い駒に追い払われる駒はないか", rChase: "自分の番で見る：安い駒で相手の駒を追い払えるか", rFree: "自分の番で見る：駒得できるか", rAny: "指す前に見る：相手の最善の応手",
  },
};
/**
 * 42.0: the reason where the headline above it is the better move already.
 * 「这里该走 Qxh8」 stood over 「更好的是 Qxh8，吃掉没有保护住的车」: the move
 * twice in two lines. These are the same reasons without it; one that only
 * ends on it loses that half.
 */
const BARE = {
  "zh-CN": { tail: /；更好的是 \{\d\}$/, end: "。", "ex.better": "", "ex.betterMotif": "这一步有{1}", "ex.betterWins": "能赢下对方一个{1}", "ex.betterHanging": "吃掉没有保护住的{1}", "ex.betterCheap": "{2}吃{1}，净赚子力",
    "ex.posOpposition": "占住对王：对方先走，只能让路", "ex.posOwnPasser": "造出一个 {1} 线通路兵", "ex.posOutpost": "马进 {1} 前哨，对方的兵赶不走它", "ex.posOpenFile": "车占住没有兵的 {1} 线", "ex.posSeventh": "车进到对方的第二横线" },
  en: { tail: /; better was \{\d\}$/, end: ".", "ex.better": "", "ex.betterMotif": "The idea: {1}", "ex.betterWins": "It wins a {1}", "ex.betterHanging": "It wins the loose {1}", "ex.betterCheap": "The {2} takes the {1} and wins material",
    "ex.posOpposition": "It takes the opposition: the other side must move and give way", "ex.posOwnPasser": "It makes a passed pawn on the {1}-file", "ex.posOutpost": "The knight reaches {1}, where no pawn can chase it away", "ex.posOpenFile": "The rook takes the open {1}-file", "ex.posSeventh": "The rook reaches the seventh rank" },
  ja: { tail: /。\{\d\} が良かった$/, end: "。", "ex.better": "", "ex.betterMotif": "ここに{1}があります", "ex.betterWins": "{1}を得られます", "ex.betterHanging": "守られていない{1}を取れます", "ex.betterCheap": "{2}が{1}を取り、駒得になります",
    "ex.posOpposition": "オポジションを取れます。相手は動いて道を譲るしかありません", "ex.posOwnPasser": "{1} ファイルにパスポーンを作れます", "ex.posOutpost": "ナイトが {1} の拠点に入り、相手のポーンでは追い払えません", "ex.posOpenFile": "ルークがポーンのない {1} ファイルを押さえます", "ex.posSeventh": "ルークが相手の 2 段目に入ります" },
};
/** From this share up a mistake is one its player's level makes, and the lesson says so (38.0). */
const MANY = 15;
/** What the reason (explain.js's key, and the motif it names) is about: its headline, the rule it ends on, and whether its sentence keeps the answer to itself. */
export function kindOf(key, motif) {
  const k = String(key || "").replace(/^ex\./, "");
  if (/^(hanging|threatHanging)$/.test(k)) return { head: "hanging", rule: "rHang", tells: false };
  if (/^(hangingCheap|threatCheap)$/.test(k)) return { head: "cheap", rule: "rCheap", tells: false };
  if (/^(allowsMate|threatMate)/.test(k)) return { head: "mated", rule: "rMate", tells: false };
  if (/^mate/.test(k)) return { head: "missMate", rule: "rMiss", tells: true };
  if (/^(motif|motifLoss|forkHits)$/.test(k)) return { head: "motif", rule: RULE_OF[motif] || "rForce", tells: false };
  if (k === "loss") return { head: "lost", rule: "rForce", tells: false };
  // 39.0: what a line comes to further on is the shown line's to say (kindShown)
  if (/^(later|small)/.test(k)) return { head: "plain", rule: "rAny", tells: false };
  if (k === "perpetual") return { head: "perp", rule: "rForce", tells: false };
  if (/^(betterHanging|betterCheap|betterWins)$/.test(k)) return { head: "free", rule: "rFree", tells: true };
  if (k === "betterMotif") return { head: "chance", rule: "rFree", tells: true };
  // what the move did to the position: the sentence also names the better one
  if (/^pos(Develop)$/.test(k)) return { head: "dev", rule: "rDev", tells: true };
  if (/^pos(Castle|Shield)$/.test(k)) return { head: "king", rule: "rKing", tells: true };
  if (/^pos(Isolated|Doubled)$/.test(k)) return { head: "pawn", rule: "rPawn", tells: true };
  return { head: "plain", rule: "rAny", tells: true };
}
/** 35.0: the rule a pattern ends on; any other ends on 「每一个将军和吃子」 */
const RULE_OF = { fork: "rFork", pin: "rLine", skewer: "rLine", xray: "rLine", discovered: "rReveal", discoveredAttack: "rReveal", double: "rReveal" };
/**
 * 35.0: …and where the sentence has none, what the line on the board shows
 * (review/show-line.js): the men it ends without, or the men it would have won.
 */
export function kindShown(s) {
  if (s.kind === "better") return { head: "plain", rule: "rAny", tells: true };
  if (s.kind === "mated") return { head: "mated", rule: "rMate", tells: false };
  if (s.kind === "loses") return { head: s.back.length ? "lost" : "soon", rule: "rForce", tells: false, man: s.men[0] };
  if (s.kind === "uncastled") return { head: "stuck", rule: "rCastle", tells: false };
  if (s.kind === "chased") return { head: "chased", rule: "rChased", tells: false, man: s.men[0] };
  if (s.kind === "chase") return { head: "chase", rule: "rChase", tells: true, man: s.men[0] };
  return s.mate ? { head: "missMate", rule: "rMiss", tells: true } : { head: s.back.length ? "free" : "freeMan", rule: "rFree", tells: true, man: s.men[0] };
}
export const LESSON_WORDS = W;

const DAY = 86400000;
const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);

/**
 * @param {object} d createMoments()'s bag, plus `lessonFor(ply)` (the course
 *   that teaches that mistake, −1 for none) and `ending(a)` (how it ended)
 */
export function createLesson(d) {
  const { doc, store, t, writeSan, analysisFor, sanHistory, Retry, sideName, boardMoveNo, setViewIndex, openLesson, loadStats, gameAt, result, playFrom, youSide } = d;
  const L = (k, a) => (W[store.ui.langId] || W.en)[k].replace(/\{(\d)\}/g, (_, i) => (a && a[i] != null ? a[i] : ""));
  const mk = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const el = (id) => doc.getElementById(id);
  /** A line with one move in it, drawn as the move list draws moves: `k`'s `{at}`. */
  const withSan = (node, k, a, at, san, side) => {
    const parts = (W[store.ui.langId] || W.en)[k].split("{" + at + "}");
    const fill = (s) => s.replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : ""));
    const s = mk("span", "why-san");
    writeSan(s, san, side);
    node.append(fill(parts[0]), s, fill(parts[1] || ""));
    return node;
  };
  const bare = (key) => { const B = BARE[store.ui.langId] || BARE.en, own = B[key]; return own ? own + B.end : own == null && /^ex\.pos/.test(key) ? t(key).replace(B.tail, B.end) : null; };
  const state = { a: null, open: true, end: false, main: null, extra: false };

  const shown = (r) => !!r && !!r.verdict && r.verdict !== "checking" && (r.verdict !== "wrong" || r.shown);
  const kindAt = (ply) => {
    const k = kindOf(Retry.mistakeKey(ply), Retry.mistakeMotif(ply)), s = k.head === "plain" ? Retry.shownLine(ply) : null;
    return s ? kindShown(s) : k;
  };
  const motifAt = (ply) => { const k = Retry.mistakeMotif(ply) || kindAt(ply).head; return k === "plain" ? null : k; };
  /** 39.0: looked for further on as well, and there was nothing to point at */
  const nothing = (ply) => { const s = Retry.mistakeKey(ply) === "ex.better" ? Retry.shownLine(ply) : null; return !!s && s.kind === "better"; };
  /** The other mistake worth a look: the same kind first. */
  function another(ply) {
    if (state.extra) return null;
    const rest = Retry.learnPlies().filter((p) => p !== ply && p !== state.main);
    const same = rest.find((p) => motifAt(p) && motifAt(p) === motifAt(ply));
    return same != null ? { ply: same, same: true } : rest.length ? { ply: rest[0], same: false } : null;
  }
  /** 37.0: the ending of this game that got away (review/thrown.js), kept with the analysis it was read from. */
  function threw(a) {
    if (state.threwFor === a) return state.threw;
    const side = youSide(store), r = result(), n = sanHistory().length;
    state.threwFor = a;
    return (state.threw = side && a.scalars && r !== "*" ? thrownEnding({ scalars: a.scalars, fens: Array.from({ length: n }, (_, i) => gameAt(i).fen()), side,
      outcome: r === "1/2-1/2" ? "draw" : (r === "1-0") === (side === "w") ? "win" : "loss", winPct: d.winPct }) : null);
  }
  const redo = (ply) => { const g = gameAt(ply); playFrom({ fen: g.fen(), side: g.turn() }); };
  /** The end's facts, each only where there is one: what was banked, when it is due, how often this month. */
  function ledger(ply) {
    const out = [], id = store.game.recordedId;
    const mine = id ? store.session.mines.filter((m) => m.from && m.from.id === id) : [];
    if (mine.length) {
      out.push([L("book"), L("bookN", [mine.length])]);
      const due = mine.map((m) => store.session.puzzleState.missed[m.id]).filter(Boolean).map((e) => e.due || 0);
      if (due.length) {
        const n = Math.max(0, Math.round((midnight(Math.min(...due)) - midnight(Date.now())) / DAY));
        out.push([L("when"), n > 1 ? L("dn", [n]) : L("d" + n)]);
      }
    }
    const motif = ply == null ? null : Retry.mistakeClass(ply);
    if (motif && loadStats) {
      const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      let n = 0;
      for (const g of loadStats().games || []) if (g.t >= first && Array.isArray(g.mx)) if (NEW_KINDS.includes(motif) && !(g.mv >= MX_RULE)) { n = 0; break; } else n += g.mx.filter((x) => Array.isArray(x) && x[1] === motif).length;
      if (n) out.push([L("month"), L("nth", [n])]);
    }
    return out;
  }

  /**
   * 40.0: three more of the same kind (trainer/again.js), or null where no
   * puzzle practises this mistake. What the line on the board shows stands in
   * for a class the sentence did not have.
   */
  function practice(ply) {
    if (ply == null || !d.again) return null;
    const f = Retry.mistakeFacts(ply) || {}, head = kindAt(ply).head, best = (Retry.retryFacts(ply) || {}).better || f.better;
    const cls = Retry.mistakeClass(ply) || { lost: "drop", soon: "drop", free: "win", freeMan: "win", mated: "mateThreat", missMate: "missMate" }[head];
    return cls ? d.again.offer(cls, { mate: cls === "mateThreat" ? f.refute && f.refute.mate : best && best.mate, takes: !!best && /x/.test(best.san || "") }) : null;
  }

  /** The two places it draws in: over the review, and the foot of the panel. */
  function boxes() {
    let top = el("ls"), foot = el("ls-foot");
    if (!top) {
      top = mk("section", "ls"); top.id = "ls";
      el("eval-wrap").prepend(top);
      foot = mk("div", "ls-foot"); foot.id = "ls-foot";
      el("sec-moves").append(foot);
    }
    return [top, foot];
  }
  function off() {
    const sec = el("sec-moves");
    if (sec.dataset.lesson) delete sec.dataset.lesson;
    for (const id of ["ls", "ls-foot"]) { const b = el(id); if (b) { b.hidden = true; b.dataset.key = ""; } }
  }

  /**
   * Draw it, or stand down.
   * @param {object|null} a the analysis
   * @param {object|null} m the moment the review is about (oneThing), null for a clean game
   * @param {boolean} fits a finished game of yours, on the play board
   * @returns {boolean} whether the lesson is what the panel shows
   */
  function paint(a, m, fits) {
    if (!a || !fits) { off(); return false; }
    // 40.1: once the game is on the board: read while 训练 is up, the review has no moment of yours, and the lesson never came
    if (a !== state.a) Object.assign(state, { a, open: true, end: false, main: m ? m.ply : null, extra: false });
    const r = store.session.retry;
    // 42.0: asked for from the result page of a clean game (app.js go-analyse)
    if (store.session.reportOf === a) state.open = false;
    // 从错误中学 is the report's own run
    const on = state.open && !(r && r.run);
    const goAgain = el("go-again"), card = !!goAgain && !el("go-card").hidden, dup = card && !goAgain.hidden;
    // 42.0: a clean game has one page, the result's own (game-end.js clean)
    const step = !m && card && store.session.mode === "ai" ? "clean" : !m || state.end ? "end" : !r ? "ask0" : shown(r) ? "told" : "try";
    const [top, foot] = boxes();
    const sec = el("sec-moves"), want = on ? step : "report";
    if (sec.dataset.lesson !== want) sec.dataset.lesson = want;
    const ply = r ? r.ply : state.main;
    const key = JSON.stringify([want, dup, ply, state.extra, r && [r.verdict, r.tried, r.later], store.ui.langId, step === "end" && [ledger(ply), state.practised],
      ply != null && m && step !== "try" ? [kindAt(ply), Retry.shownFact(ply)] : null]);
    if (top.dataset.key === key) return on;
    top.dataset.key = key;
    top.hidden = !on || step === "clean"; foot.hidden = on && step === "clean";
    top.replaceChildren(); foot.replaceChildren();
    const quiet = mk("div", "ls-quiet"), cta = mk("div", "ls-cta");
    foot.append(quiet, cta);
    const btn = (box, id, label, fn, cls) => { const b = mk("button", cls, L(label)); b.type = "button"; b.id = "ls-" + id; b.onclick = fn; box.append(b); };
    const link = (id, label, fn) => btn(quiet, id, label, fn, "ls-link");
    const quietBtn = (label, fn) => { const b = mk("button", "ls-link", L(label)); b.type = "button"; b.id = "ls-" + label; b.onclick = fn; return b; };
    const repaint = () => store.commit("session", "sync");
    if (!on) {
      link("back", m ? "lesson" : "back", () => { const live = store.session.reportOf === a; state.open = true; store.session.retry = store.session.reportOf = null; if (live) setViewIndex(sanHistory().length); repaint(); });
      return false;
    }
    if (step === "clean") return true;

    if (m) {
      const n = step === "end" ? 3 : step === "told" ? 2 : state.extra ? 2 : 1;
      const dots = mk("div", "ls-dots");
      dots.setAttribute("role", "img"); dots.setAttribute("aria-label", L("step", [n]));
      for (let i = 1; i <= 3; i++) dots.append(mk("span", i <= n ? "on" : ""));
      top.append(dots);
    }
    const eye = (text) => top.append(mk("div", "cc-eye", text));
    const head = () => { const h = mk("h2", "cc-h"); top.append(h); return h; };
    const p = (text) => { const e = mk("p", "cc-p", text); top.append(e); return e; };
    /** the line that proves it, on the board — before the try only what the move allowed: what it missed is the answer */
    const see = (asking) => {
      const s = Retry.shownLine(ply), fact = Retry.shownFact(ply);
      if (!s || (asking && isMissed(s))) return;
      if (fact) p(fact);
      else link("see", s.kind === "better" ? "seeBetter" : isMissed(s) ? "seeMissed" : "see", () => Retry.playShown(ply));
    };
    /** the reason; `said`: the headline is the better move already, and the sentence goes on from it (42.0) */
    const why = (said) => { const f = Retry.mistakeFacts(ply); if (!f) return; if (said && (f.better || {}).san === said) { const key1 = Retry.mistakeKey(ply), say = bare(key1); if (say !== "") Retry.writeWhy(p(), say ? Object.assign({}, f, { say: false }) : f, ply, say ? (k) => (k === key1 ? say : t(k)) : undefined); } else Retry.writeWhy(p(), f, ply); };
    // 42.0: beside 看错过了什么 and 跳到最后 the answer had a third way out; the report's is on the first page and the last
    if (step !== "told") link("report", "report", () => { state.open = false; store.session.retry = null; repaint(); });
    const finish = () => { state.end = true; store.session.retry = null; setViewIndex((state.main == null ? sanHistory().length - 1 : state.main) + 1); };

    if (step === "ask0") {
      const key0 = Retry.mistakeKey(ply), k = kindAt(ply), f = Retry.mistakeFacts(ply) || {};
      const man = k.man || (k.head === "lost" && f.lost && f.lost.piece) || (f.threat && f.threat.piece) || (f.refute && f.refute.piece);
      const by = (f.threat && f.threat.by) || (f.refute && f.refute.by), motif = k.head === "chance" ? f.better && f.better.motif : f.refute && f.refute.motif;
      const which = (k.head === "hanging" || k.head === "cheap") && !man || k.head === "cheap" && !by || (k.head === "motif" || k.head === "chance") && !motif ? "plain" : k.head === "lost" && man ? "will" : k.head;
      eye(L("eye", [m.moveNo]));
      withSan(head(), which, [man ? t("piece." + man) : "", null, k.head === "cheap" ? (by ? t("piece." + by) : "") : motif ? t("motif." + motif) : ""], 1, m.san, m.side);
      if (key0 && !/^ex\.(better$|later|small)/.test(key0) && !k.tells) why();
      // 39.0: no reason found is said, not covered with a number
      if (nothing(ply)) p(t("ex.none"));
      p(L("win", [Math.round(m.before), Math.round(m.after)]) + (d.ending(a) ? (store.ui.langId === "en" ? " " : "") + d.ending(a) : ""));
      if (ply === a.one && a.same >= MANY) p(L("many", [a.same]));
      see(true);
      const can = !!(Retry.retryFacts(ply) || {}).better;
      if (can) {
        link("show", "show", () => Retry.showAnswer(ply));
        btn(cta, "go", "find", () => Retry.startRetry(ply), "act-btn primary");
      } else btn(cta, "go", "wrap", finish, "act-btn primary");
    } else if (step === "try") {
      // (retry.js's own box, under this, says what each try came to)
      eye(L("ask", [boardMoveNo(ply), sideName(r.side)]));
      head().textContent = L("askH");
      link("skip", "skip", finish);
      btn(cta, "show", "show", () => Retry.showAnswer(ply), "act-btn");
    } else if (step === "told") {
      const right = r.verdict === "right", best = r.ex.better.san;
      eye(L(right ? "found" : "answer"));
      withSan(head(), right ? "ok" : "best", [], 0, right ? r.tried : best, r.side);
      if (right && r.tried !== best) withSan(p(), "okBest", [], 0, best, r.side);
      if (!right || r.tried === best) why(best);
      if (nothing(ply)) p(t("ex.none"));
      const pv = (a.pvs && a.pvs[ply] || "").split(" ").filter(Boolean).slice(0, 5);
      if (pv.length > 1 && pv[0] === best) {
        const box = mk("p", "cc-p ls-pv num"), white = r.side === "w";
        box.append(mk("span", "", L("next")), mk("br"));
        pv.forEach((san, i) => {
          const s = mk("span", "why-san"), w = (i % 2 === 0) === white;
          if (w || !i) box.append((boardMoveNo(ply) + Math.floor((i + (white ? 0 : 1)) / 2)) + (w ? ". " : "… "));
          writeSan(s, san, w ? "w" : "b"); box.append(s, " ");
        });
        top.append(box);
      }
      see();
      if (r.later) p(L("later"));
      const x = another(ply);
      link("skip", "skip", finish);
      if (x) btn(cta, "go", x.same ? "same" : "more", () => { state.extra = true; Retry.startRetry(x.ply); }, "act-btn primary");
      else btn(cta, "go", "wrap", finish, "act-btn primary");
    } else {
      const at = m ? m.ply : null, k = m ? kindAt(at) : null;
      if (m) { eye(L("done")); head().textContent = L(k.rule); } else {
        eye(L("done")); head().textContent = L("clean"); p(L("cleanP"));
        const e = d.ending(a); if (e) p(e);
      }
      const lost = threw(a);
      if (lost) p(L(lost.goal === "win" ? "threwWin" : "threwDraw", [boardMoveNo(lost.ply), Math.round(lost.before)]));
      const rows = ledger(at), li = m ? d.lessonFor(at) : -1;
      const box = mk("div", "ls-led");
      for (const [a0, b0] of rows) { const row = mk("div", "cc-fact"); row.append(mk("span", "", a0), mk("b", "num", b0)); box.append(row); }
      if (rows.length) top.append(box);
      link("end", "end", () => { setViewIndex(sanHistory().length); });
      // 37.0: what to do next — the ending that got away, or the position
      // before the mistake, played again; and 再来一盘 only where the result
      // card above does not already offer it (through 36.0 there were two)
      const own = store.session.mode === "ai";
      // 40.0: while the mistake is fresh, three of its kind — the main key, once
      const more = practice(at), lead = !!more && state.practised !== at;
      if (more) {
        if (lead) top.insertBefore(mk("p", "cc-p", more.text), rows.length ? box : null);
        const b = mk("button", "act-btn" + (lead ? " primary" : ""), more.go);
        b.type = "button"; b.id = "ls-more"; b.onclick = () => { state.practised = at; d.again.start(more); };
        cta.append(b);
        if (li >= 0) quiet.insertBefore(quietBtn("learn", () => openLesson(li)), quiet.lastChild);
      }
      const main = lead ? "" : " primary";
      if (lost) btn(cta, "redo", "redo", () => redo(lost.ply), "act-btn" + main);
      else if (!own && at != null) btn(cta, "redo", "from", () => redo(at), "act-btn" + main);
      if (own && !dup) btn(cta, "again", "again", () => goAgain.click(), "act-btn" + (lost ? "" : main));
      if (li >= 0 && !more) btn(cta, "learn", "learn", () => openLesson(li), "act-btn");
    }
    return true;
  }
  /**
   * 39.0: a game brought in from a file has no 「你」 until somebody says so, and
   * without one there is no lesson. Asked once, before anything of the review
   * is shown — the board stays on the end of the game.
   * @param {object} a the analysis
   * @param {{w: string, b: string}} names the players, "" where the file has none
   * @param {function("w"|"b"|null, string=): void} done
   */
  function who(a, names, done) {
    const [top, foot] = boxes(), sec = el("sec-moves"), key = JSON.stringify(["who", names, result(), store.ui.langId]);
    if (sec.dataset.lesson !== "who") sec.dataset.lesson = "who";
    if (top.dataset.key === key && !top.hidden && state.who === a) return;
    top.dataset.key = key; state.who = a;
    top.hidden = foot.hidden = false;
    const r = { "1-0": "wWon", "0-1": "bWon", "1/2-1/2": "drew" }[result()], box = mk("div", "ls-who"), quiet = mk("div", "ls-quiet"), none = mk("button", "ls-link", L("whoNone"));
    top.replaceChildren(mk("div", "cc-eye", d.tdot(r && L(r), L("ready"))), mk("h2", "cc-h", L("who")), mk("p", "cc-p", L("whoP")), box);
    const answer = (side) => {
      for (const b of box.children) { b.disabled = true; if (b.dataset.side === side) { b.setAttribute("aria-busy", "true"); b.lastChild.textContent = L("picking"); } }
      none.disabled = true; done(side, side ? names[side] : "");
    };
    for (const s of ["w", "b"]) {
      const b = mk("button", "ls-side"), disc = mk("i", "ls-disc " + s);
      disc.setAttribute("aria-hidden", "true");
      b.type = "button"; b.dataset.side = s;
      b.append(disc, mk("b", "", names[s] || sideName(s)), mk("span", "", names[s] ? sideName(s) : ""));
      b.onclick = () => answer(s);
      box.append(b);
    }
    none.type = "button"; none.id = "ls-none"; none.onclick = () => answer(null);
    quiet.append(none);
    foot.replaceChildren(quiet);
  }
  return { paint, who };
}
