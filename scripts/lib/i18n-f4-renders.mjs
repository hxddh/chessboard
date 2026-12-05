/**
 * v8-2-plan F4: what the converted sentences said before, word for word.
 *
 * Each row is one call site's new expression — a whole-sentence key read with
 * tf(), or labels put side by side with tdot() — and the three strings the
 * old concatenation of fragment keys rendered for the same values, captured
 * from the 8.2 M2 dictionaries (dab3e66) before the fragments were deleted.
 * test-chess.mjs renders every row in every language and compares: F4 was to
 * change how the text is built, not one character of what anyone reads (the
 * English "1 games" and "Wknight" included — fixing those is a wording
 * change for another day, not part of a refactor). That day was v8-3-plan
 * T4: the stats.hint.noAcc row now reads "1 game", the one English render
 * changed since; test-chess.mjs's T4 block checks the plural keys themselves.
 * v9-0-plan S6 changed two more on purpose: the puzzle rating's name
 * (谜题等级分 / パズルレーティング) and its provisional mark (「1500?」 →
 * 「1500（暂定）」), and 「部分着法按快速扫描评级」's last word. S3 deleted the
 * 复习·N tab label with the category row it sat in. v15-0-plan S1 renamed
 * the review on purpose — 分析 / 持续分析 → 复盘 / 实时引擎 (Analyse → Review,
 * 解析・検討 → 振り返り) — and with it the rows that quote those words.
 * 19.0 S6 deleted the puzzle chip's 「第 3 题 · 战术」: a puzzle has one
 * number now, the card's, and the chip names the kind alone. 19.0 S3
 * deleted 统计's four rows with the block (stats.recentAccN, stats.accLine,
 * stats.hint.acc / .noAcc). 27.0 §5.5 changed the drills' cost words on purpose:
 * win chance or a forced mate let go, never 「亏 3.2 分」 (review-26.0 W1, W8).
 *
 * Row: [id, (t, tf, tdot, diff) => text, zh-CN, en, ja]
 */
export const F4_RENDERS = [
  ["live.empty", (t, tf, tdot, diff) => tdot("e4", t("live.empty")),
    "e4 · 空格", "e4 · empty", "e4 · 空きマス"],
  ["live.pieceW", (t, tf, tdot, diff) => tdot("e4", tf("live.pieceW", [t("piece.n")])),
    "e4 · 白马", "e4 · Wknight", "e4 · 白ナイト"],
  ["live.pieceB", (t, tf, tdot, diff) => tdot("e4", tf("live.pieceB", [t("piece.k")])),
    "e4 · 黑王", "e4 · Bking", "e4 · 黒キング"],
  ["live.focused", (t, tf, tdot, diff) => tdot(t("live.focused"), "e4"),
    "棋盘已聚焦 · e4", "Board focused · e4", "盤にフォーカス · e4"],
  ["live.selectedN", (t, tf, tdot, diff) => tf("live.selectedN", ["e2", 2]),
    "已选中 e2 · 2 个落点", "Selected e2 · 2 legal moves", "選択 e2 · 2 手が指せます"],
  ["preview.esc", (t, tf, tdot, diff) => tdot(t("board.previewPv"), t("board.previewEsc")),
    "预览 · 引擎变化 · Esc 返回实战", "Preview · engine line · Esc returns to the game", "プレビュー · エンジンの読み筋 · Esc で対局に戻る"],
  ["chrome.hint", (t, tf, tdot, diff) => tdot(t("chrome.hint"), "Nf3"),
    "提示 · Nf3", "Hint · Nf3", "ヒント · Nf3"],
  ["hist.todayAt", (t, tf, tdot, diff) => tf("hist.todayAt", ["09:41"]),
    "今天 09:41", "today 09:41", "今日 09:41"],
  ["hist.yesterdayAt", (t, tf, tdot, diff) => tf("hist.yesterdayAt", ["23:05"]),
    "昨天 23:05", "yesterday 23:05", "昨日 23:05"],
  ["hist.label", (t, tf, tdot, diff) => tdot(t("hist.win"), t("diff.normal"), t("hist.black")),
    "胜 · 中级 · 执黑", "Win · Intermediate · as Black", "勝ち · 中級 · 黒番"],
  ["ach.unlocked", (t, tf, tdot, diff) => tdot(t("ach.unlocked"), "NAME"),
    "成就解锁 · NAME", "Achievement unlocked · NAME", "実績を獲得 · NAME"],
  ["st.editing", (t, tf, tdot, diff) => tdot(t("st.editing"), t("st.editingReady")),
    "编辑局面中 · 可开始对局", "Editing position · ready to play", "局面を編集中 · 対局開始できます"],
  ["learn.lessonN", (t, tf, tdot, diff) => tf("learn.lessonN", [97]),
    "第 97 课", "Lesson 97", "第 97 課"],
  ["st.replayAt", (t, tf, tdot, diff) => tf("st.replayAt", [4, 31]),
    "复盘 4/31", "Review 4/31", "振り返り 4/31"],
  ["st.check", (t, tf, tdot, diff) => tdot(t("turn.white"), t("turn.check")),
    "白方走子 · 将军！", "White to move · Check!", "白番 · チェック！"],
  ["st.checkQuiet", (t, tf, tdot, diff) => tdot(tdot(t("turn.black"), t("turn.check")), tf("st.quietMoves", [41])),
    "黑方走子 · 将军！ · 41 回合无进展", "Black to move · Check! · 41 moves without progress", "黒番 · チェック！ · 41 手 進展なし"],
  ["slots.what", (t, tf, tdot, diff) => tdot(t("mode.ai"), diff("normal")),
    "人机 · 中级", "Engine · Intermediate", "エンジン · 中級"],
  ["idle.ready", (t, tf, tdot, diff) => tdot(t("idle.ready"), t("idle.vsHuman")),
    "准备开始 · 双人同屏", "Ready · two players, one screen", "準備完了 · 1 画面で 2 人"],
  ["msg.export.doneN", (t, tf, tdot, diff) => tf("msg.export.doneN", ["game.pgn"]),
    "已导出 game.pgn", "Exported game.pgn", "書き出しました game.pgn"],
  ["msg.export.doneAtN", (t, tf, tdot, diff) => tf("msg.export.doneAtN", ["/tmp/game.pgn"]),
    "已导出到 /tmp/game.pgn", "Exported to /tmp/game.pgn", "書き出し先： /tmp/game.pgn"],
  ["msg.export.doneDl", (t, tf, tdot, diff) => tf("msg.export.doneDl", ["game.pgn"]),
    "已导出 game.pgn —— 在下载文件夹里", "Exported game.pgn — in your downloads folder", "書き出しました game.pgn — ダウンロードフォルダーにあります"],
  ["msg.import.doneN", (t, tf, tdot, diff) => tf("msg.import.doneN", [tf("mm.moveCount.other", [23])]),
    "已导入 23 回合", "Imported 23 moves", "読み込みました 23 手"],
  ["msg.analysis.kept", (t, tf, tdot, diff) => tf("msg.analysis.kept", [17]),
    "已停止复盘 · 保留前 17 步结果", "Review stopped · kept the first 17 plies", "振り返りを中止しました · 最初の 17 手分を残しました"],
  // 25.0 (review-24.0 N5): the count is the key moments' — a deliberate change of words
  ["msg.analysis.doneMoments", (t, tf, tdot, diff) => tdot(tf("msg.analysis.doneMoments", [3]), tf("msg.mined", [2]), "", "", t("msg.analysis.deepStopped")),
    "复盘完成 · 3 个关键时刻 · 收进 2 道错题 · 加深已停止，部分着法只做了快速评估", "Review complete · 3 key moments · 2 mistakes banked as drills · deeper check stopped, some moves graded on the quick scan", "振り返り完了 · キーモーメント 3 個 · 失着 2 件をドリルに収録 · 深掘りは中止、一部の手はクイックスキャンで評価"],
  ["lm.doneNext", (t, tf, tdot, diff) => tf("lm.doneThen", [t("lm.tapNext")]),
    "完成！点「下一课」继续", "Done! Tap “Next lesson” to continue", "できました！ 「次のレッスン」で進みましょう"],
  ["lm.doneEg", (t, tf, tdot, diff) => tf("lm.doneThen", [t("eg.allDone")]),
    "完成！训练营的残局都做过了，也没有到期的复习", "Done! Every endgame tried, and no review due", "できました！ すべてのエンドゲームに挑戦済み、期限の復習もありません"],
  ["lm.tip2", (t, tf, tdot, diff) => tf("lm.tip2", [t("lm.mated"), t("eg.queued")]),
    "被将死了 —— 重来。已排进复习", "Checkmated — start over. Added to your reviews", "メイトされました —— やり直し。復習に追加しました"],
  ["learn.doneOf", (t, tf, tdot, diff) => tf("learn.doneN", [12, 120]),
    "完成 12/120", "Done 12/120", "完了 12/120"],
  ["lesson.title", (t, tf, tdot, diff) => tdot(tf("learn.lessonN", [3]), "P", "T"),
    "第 3 课 · P · T", "Lesson 3 · P · T", "第 3 課 · P · T"],
  ["aria.lessonDotsOf", (t, tf, tdot, diff) => tf("aria.lessonDotsOf", [2, 3]),
    "本课进度 2/3", "Lesson progress 2/3", "レッスンの進み具合 2/3"],
  ["study.ofNote", (t, tf, tdot, diff) => tf("study.ofNote", [5, "e4", "note"]),
    "第 5 手 · e4 —— note", "Move 5 · e4 —— note", "5 手目 · e4 —— note"],
  ["study.ofNoNote", (t, tf, tdot, diff) => tf("study.ofNoNote", [5, "e4"]),
    "第 5 手 · e4 （这一手没有注释）", "Move 5 · e4 (no note on this move)", "5 手目 · e4 （この手に注釈はありません）"],
  ["pz.moveN", (t, tf, tdot, diff) => "  " + tf("pz.moveN", [6]),
    "  6回合", "  6 moves", "  6手"],
  ["pz.mine.repeatWhy", (t, tf, tdot, diff) => tf("pz.mine.repeatWhy", ["WHY"]),
    "这正是实战里走坏的那一手 —— WHY", "That is exactly the move that lost the game its edge —— WHY", "それこそ実戦で形勢を失った一手です —— WHY"],
  ["pz.mine.strongerCost", (t, tf, tdot, diff) => tf("pz.mine.strongerCost", [tf("rt.cost", [55, 40])]),
    "引擎在这里另有更强的一手 —— 胜率从 55% 降到约 40%", "The engine has a stronger move here —— Win chance: 55% → about 40%", "ここではエンジンにより強い一手があります —— 勝率 55% → 約 40%"],
  ["pz.mine.strongerMate", (t, tf, tdot, diff) => tf("pz.mine.strongerCost", [t("rt.mate")]),
    "引擎在这里另有更强的一手 —— 错过了杀棋", "The engine has a stronger move here —— A forced mate was missed", "ここではエンジンにより強い一手があります —— 詰みを逃しています"],
  ["pz.mine.alsoFine", (t, tf, tdot, diff) => tf("pz.mine.alsoFine", ["Nf3", 52, 55]),
    "Nf3 也成立 —— 胜率 52%（最佳着 55%）", "Nf3 works too — win chance 52% (the best move 55%)", "Nf3 でも成立します —— 勝率 52%（最善手 55%）"],
  ["pz.mine.why2", (t, tf, tdot, diff) => tf("pz.mine.whyLine", ["Nf3", "e5 Nc3"]),
    "Nf3 之后大致是 e5 Nc3。", "After Nf3 the line runs roughly e5 Nc3.", "Nf3 のあとはおおむね e5 Nc3 と進みます。"],
  ["pz.goalMine", (t, tf, tdot, diff) => tf("pz.goalMine", ["d3"]),
    "实战里你走了 d3 —— 找出更强的一手", "In the game you played d3 — find the stronger move", "実戦では d3 と指しました —— より強い一手を探してください"],
  ["rt.cost", (t, tf, tdot, diff) => tf("rt.cost", [55, 40]),
    "胜率从 55% 降到约 40%", "Win chance: 55% → about 40%", "勝率 55% → 約 40%"],
  ["pz.idea", (t, tf, tdot, diff) => tdot(t("pz.idea"), "IDEA"),
    "思路 · IDEA", "Idea · IDEA", "狙い · IDEA"],
  ["pz.catNo", (t, tf, tdot, diff) => tf("pz.catNo", [t("pz.cat.tac"), 12]),
    "战术 #12", "Tactics #12", "戦術 #12"],
  ["ach.nextOf", (t, tf, tdot, diff) => tf("ach.nextOf", ["NAME", "DESC"]),
    "下一个够得着的：NAME · DESC", "Closest to done: NAME · DESC", "いちばん近いのは：NAME · DESC"],
  ["an.winPct", (t, tf, tdot, diff) => tf("an.winPct", [53]),
    "胜率 53%", "Win 53%", "勝率 53%"],
  ["an.live", (t, tf, tdot, diff) => tdot(t("act.live"), tf("an.depthN", [18])),
    "实时引擎 · 深度 18", "Live engine · Depth 18", "エンジン常時表示 · 深さ 18"],
  ["an.pv", (t, tf, tdot, diff) => tdot(t("an.pv"), tf("an.depthN", [22])),
    "引擎 · 深度 22", "Engine · Depth 22", "エンジン · 深さ 22"],
  ["act.stopAt", (t, tf, tdot, diff) => tf("act.stopAt", ["12/40"]),
    "停止 12/40", "Stop 12/40", "中止 12/40"],
  ["curve.atScore", (t, tf, tdot, diff) => tf("curve.atScore", [0, "+0.3"]),
    "第 0 着 +0.3", "Ply 0 +0.3", "0 手目 +0.3"],
  ["rec.rating", (t, tf, tdot, diff) => tdot(tf("ui.pair", [t("rec.rating"), tf("rating.prov", [1500])]), tf("rec.due", [2, 1])),
    "谜题等级分 1500（暂定） · 复习到期 2 · 明天 1", "Puzzle rating 1500 (provisional) · Reviews due 2 · tomorrow 1", "パズルレーティング 1500（暫定） · 復習の期限 2 · 明日 1"],
  ["opp.level", (t, tf, tdot, diff) => tf("ui.pair", [t("diff.normal"), 1400]),
    "中级 1400", "Intermediate 1400", "中級 1400"],
  ["lib.sfPlayer", (t, tf, tdot, diff) => tf("lib.sfPlayer", [t("diff.normal")]),
    "Stockfish (中级)", "Stockfish (Intermediate)", "Stockfish (中級)"],
  ["eg.group", (t, tf, tdot, diff) => tdot(t("eg.camp"), tf("ui.pair", ["G", "2/6"])),
    "残局训练营 · G 2/6", "Endgame camp · G 2/6", "エンドゲーム道場 · G 2/6"],
  ["rep.export", (t, tf, tdot, diff) => tdot(t("rep.title"), t("color.black")),
    "我的开局书 · 执黑", "My repertoire · Black", "自分の定跡書 · 黒"],
  ["lib.analysedQueued", (t, tf, tdot, diff) => tdot(tf("lib.analysed", [5]), tf("lib.queued", [2])),
    "已复盘 5 局 · 待复盘 2 局", "5 reviewed · 2 queued", "振り返り済み 5 局 · 振り返り待ち 2 局"],
  // M3 评审: the four sites F4's guard did not see (library-ui.js libraryLabel,
  // app.js 「上一盘」, trainer/puzzles.js's solved card, repertoire-ui.js drills)
  ["lib.label", (t, tf, tdot, diff) => tdot(t("hist.win"), "rival" || t("lib.unknownFoe"), !"w" && "me"),
    "胜 · rival", "Win · rival", "勝ち · rival"],
  // 14.0 A1: a game not claimed names both players, White first
  ["lib.labelNoSide", (t, tf, tdot, diff) => tdot("1/2-1/2", tf("lib.pair", ["hxddh", "rival"])),
    "1/2-1/2 · hxddh 对 rival", "1/2-1/2 · hxddh – rival", "1/2-1/2 · hxddh 対 rival"],
  ["idle.last", (t, tf, tdot, diff) => tdot(tdot(t("hist.win"), t("diff.normal"), t("hist.black")), tf("hist.todayAt", ["09:41"])),
    "胜 · 中级 · 执黑 · 今天 09:41", "Win · Intermediate · as Black · today 09:41", "勝ち · 中級 · 黒番 · 今日 09:41"],
  ["pz.fb.sub", (t, tf, tdot, diff) => tdot(t("pz.doneMate"), "#12", ""),
    "解出 · #12", "Solved · #12", "正解 · #12"],
  ["rep.drillName", (t, tf, tdot, diff) => tf("ui.pair", ["C20", t("rep.unnamed")]),
    "C20 自己的线", "C20 Your own line", "C20 自分の変化"],
  // the review picture's wider separator (report.js)
  ["rv.dot", (t, tf, tdot, diff) => ["Italian Game", tf("mm.plies", [40])].join(t("rv.dot")),
    "Italian Game  ·  40 着", "Italian Game  ·  40 moves", "Italian Game  ·  40 手"],
];
