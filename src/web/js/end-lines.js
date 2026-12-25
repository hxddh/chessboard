/**
 * 终局那一句（37.0）：how the game ended, said by the one across the board.
 *
 * Through 36.0 a persona's last line was a count — 「本局开局：意大利开局；
 * 凯将军 3 次」 — true of any game and about none. What there is to say at the
 * end is on the board: the move that mated and what it left no square, whose
 * clock it was, how many men there were when somebody stopped. So the line
 * is built from that, and from nothing else: no praise, no feeling, no guess
 * at why. Where the board says nothing clear, nothing is said (null).
 *
 * 「我」 is the opponent, 「你」 the player (7.8's rule for the personas: facts).
 * Part of chunk-opponents.js with the names; content, not interface.
 * @module end-lines
 */
const W = {
  "zh-CN": {
    p: "兵", n: "马", b: "象", r: "车", q: "后", k: "王",
    mateYou: "你的{0}到 {1}，我的王没有格子可走了。", mateYouTake: "你的{0}在 {1} 吃掉了我的{2}，这也是将杀。", promoYou: "你的兵在 {1} 变成了{0}，将杀。",
    mateMe: "我的{0}到 {1}，将杀。", mateMeTake: "我的{0}在 {1} 吃掉{2}，将杀。", promoMe: "我的兵在 {1} 变成{0}，将杀。",
    resignMe: "我少了 {0} 分的子力，这盘认输。", resignMe0: "这盘我认输。", resignYouUp: "你认输的时候，子力还是你多 {0} 分。", resignYouEven: "你认输的时候，子力还是一样多。", resignYouDown: "你认输的时候，少了 {0} 分的子力。",
    flagYou: "你的时间先用完了。", flagMe: "我的时间先用完了。", flagDraw: "时间用完了，可对方剩下的子将不死人，算和棋。",
    staleYou: "你的王没有被将军，可你一步都走不了：逼和。", staleMe: "我的王没有被将军，可我一步都走不了：逼和。",
    three: "同一个局面出现了三次，和棋。", fifty: "五十回合没有吃子，也没有动兵，和棋。", bare: "剩下的子谁也将不死谁，和棋。", agreed: "第 {0} 回合，我们说好和棋。",
  },
  en: {
    p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king",
    mateYou: "Your {0} went to {1} and my king had nowhere to go.", mateYouTake: "Your {0} took my {2} on {1}, and that was mate.", promoYou: "Your pawn became a {0} on {1}, and that was mate.",
    mateMe: "My {0} to {1}, checkmate.", mateMeTake: "My {0} took the {2} on {1}, checkmate.", promoMe: "My pawn became a {0} on {1}, checkmate.",
    resignMe: "I was {0} points of material down, so I resigned.", resignMe0: "I resign this one.", resignYouUp: "When you resigned you were still {0} points of material up.", resignYouEven: "When you resigned the material was still level.", resignYouDown: "When you resigned you were {0} points of material down.",
    flagYou: "Your time ran out first.", flagMe: "My time ran out first.", flagDraw: "Time ran out, but what the other side had left cannot mate: a draw.",
    staleYou: "Your king was not in check, but you had no move: stalemate.", staleMe: "My king was not in check, but I had no move: stalemate.",
    three: "The same position came up three times: a draw.", fifty: "Fifty moves without a capture or a pawn move: a draw.", bare: "Neither of us has enough left to mate: a draw.", agreed: "Move {0}, and we agreed a draw.",
  },
  ja: {
    p: "ポーン", n: "ナイト", b: "ビショップ", r: "ルーク", q: "クイーン", k: "キング",
    mateYou: "あなたの{0}が {1} に来て、こちらのキングは行き場がなくなった。", mateYouTake: "あなたの{0}が {1} の{2}を取って、それがチェックメイト。", promoYou: "あなたのポーンが {1} で{0}に成って、チェックメイト。",
    mateMe: "こちらの{0}が {1} へ、チェックメイト。", mateMeTake: "こちらの{0}が {1} の{2}を取って、チェックメイト。", promoMe: "こちらのポーンが {1} で{0}に成って、チェックメイト。",
    resignMe: "駒の点数で {0} 点少なくなったので、投了した。", resignMe0: "この一局は投了した。", resignYouUp: "投了のとき、駒の点数はまだそちらが {0} 点多かった。", resignYouEven: "投了のとき、駒の点数はまだ互角だった。", resignYouDown: "投了のとき、そちらは駒の点数で {0} 点少なかった。",
    flagYou: "そちらの時間が先に切れた。", flagMe: "こちらの時間が先に切れた。", flagDraw: "時間は切れたが、相手に残った駒では詰ませられないので引き分け。",
    staleYou: "そちらのキングは王手されていないが、動かせる手がない。ステイルメイト。", staleMe: "こちらのキングは王手されていないが、動かせる手がない。ステイルメイト。",
    three: "同じ局面が三回現れて、引き分け。", fifty: "五十手のあいだ駒取りもポーンの動きもなく、引き分け。", bare: "どちらにも詰ませるだけの駒が残っていない。引き分け。", agreed: "{0} 手目、合意で引き分け。",
  },
};
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** The material on the board, the player's minus the opponent's, in pawns. */
export function materialFor(fen, side) {
  let d = 0;
  for (const c of String(fen).split(" ")[0]) {
    const v = VAL[c.toLowerCase()];
    if (v) d += (c < "a") === (side === "w") ? v : -v;
  }
  return d;
}

/**
 * @param {string} lang
 * @param {{why: string, you: "w"|"b", loser?: "w"|"b"|null, last?: object, fen: string}} f
 *   `why` game-end.js's (mate / flag / resign / …); `loser` whose clock, king
 *   or resignation it was; `last` the last move as chess.js gives it
 * @returns {string|null}
 */
export function endLine(lang, f) {
  const T = W[lang] || W["zh-CN"];
  const say = (k, ...v) => T[k].replace(/\{(\d)\}/g, (_, i) => String(v[i]));
  const mine = f.loser === f.you, m = f.last, up = materialFor(f.fen, f.you);
  switch (f.why) {
    case "mate": {
      // castling into mate, or a record without its last move: nothing to point at
      if (!m || !m.to || /^O-O/.test(m.san || "")) return null;
      const who = mine ? "Me" : "You";
      if (m.promotion) return say("promo" + who, T[m.promotion], m.to);
      return m.captured ? say("mate" + who + "Take", T[m.piece], m.to, T[m.captured]) : say("mate" + who, T[m.piece], m.to);
    }
    case "resign":
      if (!mine) return up >= 1 ? say("resignMe", up) : say("resignMe0");
      return up >= 1 ? say("resignYouUp", up) : up === 0 ? say("resignYouEven") : say("resignYouDown", -up);
    case "flag": return say(mine ? "flagYou" : "flagMe");
    case "flagDraw": return say("flagDraw");
    case "stalemate": return say(mine ? "staleYou" : "staleMe");
    case "threefold": return say("three");
    case "fifty": return say("fifty");
    case "insufficient": return say("bare");
    case "agreed": return say("agreed", f.fen.split(" ")[5]);
    default: return null;
  }
}
export const END_WORDS = W;
