/**
 * The personas' names and opening lines, in the three languages (v8-0-plan
 * B4). Content, like a lesson's text, not interface: it ships in the
 * opponents chunk (opponents-chunk.js) rather than in the first-paint
 * dictionary, and scripts/test-chess.mjs holds it to what the dictionary
 * checks hold keys to — every persona in every language, and 7.8's rule:
 * the lines state facts (the rung, the style), never a judgement of the
 * player or a feeling of the machine. What they say at the end of a game is
 * end-lines.js's.
 *
 * `{r}` is the rung's rating (37.0: read from opponents.js, not typed here a
 * second time — two of the three languages had fallen behind the ladder).
 * @module opponents-lines
 */
export const OP_LINES = {
  "zh-CN": {
    say: "{0}：{1}",
    pip: { name: "皮普", hello: "新手档，不带风格：像刚学棋的人那样下，常常漏看你的吃子。" },
    tomo: { name: "托莫", hello: "休闲档：像下了几个月棋，仍会丢子。" },
    lina: { name: "莉娜", hello: "练习档，重原则：抢中心、出轻子、早易位。" },
    kai: { name: "凯", hello: "进步档，爱进攻：子力往你的王那边压。" },
    ada: { name: "艾达", hello: "稳健档，不带风格：像真人那样下，比前几档稳，偶尔还会大失误。" },
    remy: { name: "雷米", hello: "扎实档，重原则：开局按三原则出子。" },
    ben: { name: "本", hello: "初级档，不带风格：等级分 {r}。" },
    nico: { name: "尼可", hello: "初级+ 档，不带风格：等级分 {r}，不总走最好的那一步。" },
    vera: { name: "薇拉", hello: "中级− 档，不带风格：等级分 {r}。" },
    sol: { name: "索尔", hello: "中级档，稳健派：等级分 {r}，早易位，顺势兑子进残局。" },
    leo: { name: "利奥", hello: "中级+ 档，不带风格：等级分 {r}。" },
    ivy: { name: "艾薇", hello: "高级− 档，不带风格：等级分 {r}。" },
    max: { name: "马克斯", hello: "高级档，不带风格：等级分 {r}。" },
    iris: { name: "艾瑞丝", hello: "高级+ 档，不带风格：等级分 {r}。" },
    otto: { name: "奥托", hello: "专家档，不带风格：等级分 {r}。" },
    hugo: { name: "雨果", hello: "专家+ 档，不带风格：等级分 {r}。" },
    zoe: { name: "佐伊", hello: "大师档，不带风格：等级分 {r}。" },
    lars: { name: "拉尔斯", hello: "大师+ 档，不带风格：等级分 {r}。" },
    nora: { name: "诺拉", hello: "强力档，不带风格：等级分 {r}。" },
    kit: { name: "基特", hello: "强力+ 档，不带风格：等级分 {r}。" },
    fish: { name: "Stockfish", hello: "全力档：不设限的 Stockfish 19，每步想 1.2 秒，等级分 {r}。" },
  },
  "en": {
    say: "{0}: {1}",
    pip: { name: "Pip", hello: "Gentle, no style: plays like someone just starting out, and often misses your captures." },
    tomo: { name: "Tomo", hello: "Casual: plays like someone a few months in, and still drops pieces." },
    lina: { name: "Lina", hello: "Practice, by the book: centre first, minor pieces out, castle early." },
    kai: { name: "Kai", hello: "Improving, attacker: keeps bringing pieces toward your king." },
    ada: { name: "Ada", hello: "Steady, no style: plays like a person — steadier than the rungs below, still blunders now and then." },
    remy: { name: "Remy", hello: "Solid, by the book: develops by the three opening principles." },
    ben: { name: "Ben", hello: "Novice, no style: rated {r}." },
    nico: { name: "Nico", hello: "Novice+, no style: rated {r}; does not always play the best move." },
    vera: { name: "Vera", hello: "Intermediate−, no style: rated {r}." },
    sol: { name: "Sol", hello: "Intermediate, solid: rated {r}; castles early and steers toward quiet trades." },
    leo: { name: "Leo", hello: "Intermediate+, no style: rated {r}." },
    ivy: { name: "Ivy", hello: "Advanced−, no style: rated {r}." },
    max: { name: "Max", hello: "Advanced, no style: rated {r}." },
    iris: { name: "Iris", hello: "Advanced+, no style: rated {r}." },
    otto: { name: "Otto", hello: "Expert, no style: rated {r}." },
    hugo: { name: "Hugo", hello: "Expert+, no style: rated {r}." },
    zoe: { name: "Zoe", hello: "Master, no style: rated {r}." },
    lars: { name: "Lars", hello: "Master+, no style: rated {r}." },
    nora: { name: "Nora", hello: "Strong, no style: rated {r}." },
    kit: { name: "Kit", hello: "Strong+, no style: rated {r}." },
    fish: { name: "Stockfish", hello: "Strongest: Stockfish 19 with no limit, 1.2 seconds a move; rated {r}." },
  },
  "ja": {
    say: "{0}：{1}",
    pip: { name: "ピップ", hello: "やさしい、スタイルなし：始めたばかりの人のように指し、あなたの駒取りをよく見落とす。" },
    tomo: { name: "トモ", hello: "お気軽：数か月指している人のように指し、まだ駒をただで取られる。" },
    lina: { name: "リナ", hello: "練習、定跡どおり：中央、小駒の展開、早めのキャスリング。" },
    kai: { name: "カイ", hello: "上達、攻め好み：駒をあなたのキングのほうへ寄せ続ける。" },
    ada: { name: "エイダ", hello: "堅実、スタイルなし：人間らしく指し、下の段より安定しているが、ときどき大きなミスもする。" },
    remy: { name: "レミー", hello: "手堅い、定跡どおり：序盤の三原則どおりに駒を出す。" },
    ben: { name: "ベン", hello: "初級、スタイルなし：レーティング {r}。" },
    nico: { name: "ニコ", hello: "初級+、スタイルなし：レーティング {r}。いつも最善手を指すとは限らない。" },
    vera: { name: "ヴェラ", hello: "中級−、スタイルなし：レーティング {r}。" },
    sol: { name: "ソル", hello: "中級、堅実派：レーティング {r}。早めにキャスリングし、駒を交換して終盤へ向かう。" },
    leo: { name: "レオ", hello: "中級+、スタイルなし：レーティング {r}。" },
    ivy: { name: "アイビー", hello: "上級−、スタイルなし：レーティング {r}。" },
    max: { name: "マックス", hello: "上級、スタイルなし：レーティング {r}。" },
    iris: { name: "アイリス", hello: "上級+、スタイルなし：レーティング {r}。" },
    otto: { name: "オットー", hello: "エキスパート、スタイルなし：レーティング {r}。" },
    hugo: { name: "ユーゴ", hello: "エキスパート+、スタイルなし：レーティング {r}。" },
    zoe: { name: "ゾーイ", hello: "マスター、スタイルなし：レーティング {r}。" },
    lars: { name: "ラース", hello: "マスター+、スタイルなし：レーティング {r}。" },
    nora: { name: "ノーラ", hello: "強力、スタイルなし：レーティング {r}。" },
    kit: { name: "キット", hello: "強力+、スタイルなし：レーティング {r}。" },
    fish: { name: "Stockfish", hello: "全力：制限なしの Stockfish 19、1 手 1.2 秒。レーティング {r}。" },
  },
};
