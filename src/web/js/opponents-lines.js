/**
 * The personas' names and their two lines, in the three languages
 * (v8-0-plan B4). Content, like a lesson's text, not interface: it ships in
 * the opponents chunk (opponents-chunk.js) rather than in the first-paint
 * dictionary, and scripts/test-chess.mjs holds it to what the dictionary
 * checks hold keys to — every persona in every language, and 7.8's rule:
 * the lines state facts (the rung, the style, the opening, what was counted),
 * never a judgement of the player or a feeling of the machine.
 *
 * `bye` is filled with {0} the opening, {1} the moves, {2} the engine's
 * captures, {3} its checks; a persona without its own says the shared one.
 * @module opponents-lines
 */
export const OP_LINES = {
  "zh-CN": {
    say: "{0}：{1}", bye: "本局开局：{0}，共 {1} 回合。", noOpening: "未收录的开局",
    pip: { name: "皮普", hello: "新手档，不带风格：像刚学棋的人那样下，常常漏看你的吃子。" },
    tomo: { name: "托莫", hello: "休闲档，不带风格：像下了几个月棋的人，比新手稳，仍会丢子。", bye: "本局开局：{0}，共 {1} 回合，托莫吃子 {2} 次。" },
    lina: { name: "莉娜", hello: "练习档，重原则：抢中心、出轻子、早易位。" },
    kai: { name: "凯", hello: "进步档，爱进攻：子力往你的王那边压。", bye: "本局开局：{0}；凯将军 {3} 次。" },
    ada: { name: "艾达", hello: "稳健档，不带风格：像真人那样下，比前几档稳，偶尔还会大失误。" },
    remy: { name: "雷米", hello: "扎实档，重原则：开局按三原则出子。" },
    ben: { name: "本", hello: "初级档，不带风格：等级分 1265。" },
    nico: { name: "尼可", hello: "初级+ 档，不带风格：等级分 1374，不总走最好的那一步。", bye: "本局开局：{0}；尼可吃子 {2} 次。" },
    vera: { name: "薇拉", hello: "中级− 档，不带风格：等级分 1479。", bye: "本局开局：{0}；薇拉将军 {3} 次。" },
    sol: { name: "索尔", hello: "中级档，稳健派：等级分 1630，早易位，顺势兑子进残局。" },
    leo: { name: "利奥", hello: "中级+ 档，不带风格：等级分 1755。" },
    ivy: { name: "艾薇", hello: "高级− 档，不带风格：等级分 1879。" },
    max: { name: "马克斯", hello: "高级档，不带风格：等级分 2041。", bye: "本局开局：{0}；马克斯将军 {3} 次。" },
    iris: { name: "艾瑞丝", hello: "高级+ 档，不带风格：等级分 2128。" },
    otto: { name: "奥托", hello: "专家档，不带风格：等级分 2236。", bye: "本局开局：{0}；奥托吃子 {2} 次。" },
    hugo: { name: "雨果", hello: "专家+ 档，不带风格：等级分 2358。" },
    zoe: { name: "佐伊", hello: "大师档，不带风格：等级分 2441。", bye: "本局开局：{0}；佐伊将军 {3} 次。" },
    lars: { name: "拉尔斯", hello: "大师+ 档，不带风格：等级分 2559，出手快，想得浅。" },
    nora: { name: "诺拉", hello: "强力档，不带风格：等级分 2671，比大师+ 想得深。" },
    kit: { name: "基特", hello: "强力+ 档，不带风格：等级分 2815，想得更深。", bye: "本局开局：{0}；基特吃子 {2} 次。" },
    fish: { name: "Stockfish", hello: "全力档：不设限的 Stockfish 19，每步想 1.2 秒，等级分 2889。" },
  },
  "en": {
    say: "{0}: {1}", bye: "Opening: {0}. {1} moves.", noOpening: "an opening not in the book",
    pip: { name: "Pip", hello: "Gentle, no style: plays like someone just starting out, and often misses your captures." },
    tomo: { name: "Tomo", hello: "Casual, no style: plays like someone a few months in — steadier than Gentle, still drops pieces.", bye: "Opening: {0}. {1} moves; Tomo captured {2} times." },
    lina: { name: "Lina", hello: "Practice, by the book: centre first, minor pieces out, castle early." },
    kai: { name: "Kai", hello: "Improving, attacker: keeps bringing pieces toward your king.", bye: "Opening: {0}. Kai gave check {3} times." },
    ada: { name: "Ada", hello: "Steady, no style: plays like a person — steadier than the rungs below, still blunders now and then." },
    remy: { name: "Remy", hello: "Solid, by the book: develops by the three opening principles." },
    ben: { name: "Ben", hello: "Novice, no style: rated 1265." },
    nico: { name: "Nico", hello: "Novice+, no style: rated 1374; does not always play the best move.", bye: "Opening: {0}. Nico captured {2} times." },
    vera: { name: "Vera", hello: "Intermediate−, no style: rated 1479.", bye: "Opening: {0}. Vera gave check {3} times." },
    sol: { name: "Sol", hello: "Intermediate, solid: rated 1630; castles early and steers toward quiet trades." },
    leo: { name: "Leo", hello: "Intermediate+, no style: rated 1755." },
    ivy: { name: "Ivy", hello: "Advanced−, no style: rated 1879." },
    max: { name: "Max", hello: "Advanced, no style: rated 2041.", bye: "Opening: {0}. Max gave check {3} times." },
    iris: { name: "Iris", hello: "Advanced+, no style: rated 2128." },
    otto: { name: "Otto", hello: "Expert, no style: rated 2236.", bye: "Opening: {0}. Otto captured {2} times." },
    hugo: { name: "Hugo", hello: "Expert+, no style: rated 2358." },
    zoe: { name: "Zoe", hello: "Master, no style: rated 2441.", bye: "Opening: {0}. Zoe gave check {3} times." },
    lars: { name: "Lars", hello: "Master+, no style: rated 2559; moves quickly and looks only a short way ahead." },
    nora: { name: "Nora", hello: "Strong, no style: rated 2671; looks further ahead than Master+." },
    kit: { name: "Kit", hello: "Strong+, no style: rated 2815; looks further ahead still.", bye: "Opening: {0}. Kit captured {2} times." },
    fish: { name: "Stockfish", hello: "Strongest: Stockfish 19 with no limit, 1.2 seconds a move; rated 2889." },
  },
  "ja": {
    say: "{0}：{1}", bye: "序盤：{0}。{1} 手。", noOpening: "定跡集にない序盤",
    pip: { name: "ピップ", hello: "やさしい、スタイルなし：始めたばかりの人のように指し、こちらの駒取りをよく見落とす。" },
    tomo: { name: "トモ", hello: "お気軽、スタイルなし：数か月指している人のように、やさしいより安定しているが、まだ駒を落とす。", bye: "序盤：{0}。{1} 手、トモが駒を取ったのは {2} 回。" },
    lina: { name: "リナ", hello: "練習、定跡どおり：中央、小駒の展開、早めのキャスリング。" },
    kai: { name: "カイ", hello: "上達、攻め好み：駒をあなたの王のほうへ寄せ続ける。", bye: "序盤：{0}。カイのチェックは {3} 回。" },
    ada: { name: "エイダ", hello: "堅実、スタイルなし：人間らしく指し、下の段より安定しているが、ときどき大きなミスもする。" },
    remy: { name: "レミー", hello: "手堅い、定跡どおり：序盤の三原則どおりに駒を出す。" },
    ben: { name: "ベン", hello: "初級、スタイルなし：レーティング 1265。" },
    nico: { name: "ニコ", hello: "初級+、スタイルなし：レーティング 1374。いつも最善手を指すとは限らない。", bye: "序盤：{0}。ニコが駒を取ったのは {2} 回。" },
    vera: { name: "ヴェラ", hello: "中級−、スタイルなし：レーティング 1479。", bye: "序盤：{0}。ヴェラのチェックは {3} 回。" },
    sol: { name: "ソル", hello: "中級、堅実派：レーティング 1630。早めに囲い、駒を交換して終盤へ向かう。" },
    leo: { name: "レオ", hello: "中級+、スタイルなし：レーティング 1755。" },
    ivy: { name: "アイビー", hello: "上級−、スタイルなし：レーティング 1879。" },
    max: { name: "マックス", hello: "上級、スタイルなし：レーティング 2041。", bye: "序盤：{0}。マックスのチェックは {3} 回。" },
    iris: { name: "アイリス", hello: "上級+、スタイルなし：レーティング 2128。" },
    otto: { name: "オットー", hello: "エキスパート、スタイルなし：レーティング 2236。", bye: "序盤：{0}。オットーが駒を取ったのは {2} 回。" },
    hugo: { name: "ユーゴ", hello: "エキスパート+、スタイルなし：レーティング 2358。" },
    zoe: { name: "ゾーイ", hello: "マスター、スタイルなし：レーティング 2441。", bye: "序盤：{0}。ゾーイのチェックは {3} 回。" },
    lars: { name: "ラース", hello: "マスター+、スタイルなし：レーティング 2559。指すのは速いが、読みは浅い。" },
    nora: { name: "ノーラ", hello: "強力、スタイルなし：レーティング 2671。マスター+ より深く読む。" },
    kit: { name: "キット", hello: "強力+、スタイルなし：レーティング 2815。さらに深く読む。", bye: "序盤：{0}。キットが駒を取ったのは {2} 回。" },
    fish: { name: "Stockfish", hello: "全力：制限なしの Stockfish 19、1 手 1.2 秒。レーティング 2889。" },
  },
};
