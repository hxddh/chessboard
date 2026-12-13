# v28.0.0 落地记录 —— 教练在棋盘上

对应评审与决定见 [docs/review-27.0-and-v28-plan.md](review-27.0-and-v28-plan.md)。

## 1. 交付清单

### M0：统一母题口径与补齐 v27 接缝
- **统一失误母题分类**：[`explain.js`](../src/web/js/explain.js) 新增 `mistakeMotifOf`（先读对方反击线 `explainMistake` + `explainMotif`，含 `hanging` / `fork` / `backRank` / `mateThreat` 等；无 PV 时回退 1-ply `motifOf`），[`review/analysis.js`](../src/web/js/review/analysis.js)、[`library-ui.js`](../src/web/js/library-ui.js)、[`mistakes.js`](../src/web/js/mistakes.js) 与 [`trainer/content.js`](../src/web/js/trainer/content.js) 全面对齐。
- **本机诊断点得开**：`library-ui.js` `libPickPly` 同时读取 `g.an.mx`，所有被诊断计数的本机对局均可定位到对应失误着。
- **今天页弱项不再死胡同**：[`trainer/today.js`](../src/web/js/trainer/today.js) 的母题跳转在错题本为空时依次回落到 `MOTIF_THEME`（`goTheme`）与 `MOTIF_LESSON`；[`trainer/coach.js`](../src/web/js/trainer/coach.js) 把对应主题题库首答也计入母题练习计数。
- **定级阶段体验清理**：[`trainer/puzzle-hint.js`](../src/web/js/trainer/puzzle-hint.js)、[`trainer/puzzle-modes.js`](../src/web/js/trainer/puzzle-modes.js)、[`trainer/puzzles.js`](../src/web/js/trainer/puzzles.js) 定级中把 H 按钮标为「跳过」、隐藏重复进度、隐藏随机 Lichess 题号、答错时短暂停顿并画出答案箭头。
- **暂定等级分快速调档 + 不重复建议**：[`opponents-ui.js`](../src/web/js/opponents-ui.js) 暂定阶段差距 ≥ 2 档时当盘即挪 1 档；[`app.js`](../src/web/js/app.js) 在开启「跟着我的水平」时不再重复弹出升降档建议。

### M1：实时教练护栏与两段式教练提示
- **实时失着提醒**：[`game-controller.js`](../src/web/js/game-controller.js) 用 `coachJudge` 替换旧 `coachWorthChecking` / `coachLoss`，按 `Review.WIN_BLUNDER`（胜率跌 ≥ 20%）统一判定；不计时对局停顿 4 秒期间通过 `ChessExplain.causeShapes` 画出红色反击箭头与受击红圈，提示条说明对方威胁且传 `best: null` 绝不剧透你的最佳着。
- **两段式教练提示（对局 + 残局对齐）**：[`play-hint.js`](../src/web/js/play-hint.js) 新增 `hintReason`（一步杀 / 战术母题 / 保子 / 易位 / 出子 / 吃子），按第一下 H 圈出要动的子并说明不剧透的方向理由，第二下给出着法与精简标签；[`trainer/lessons.js`](../src/web/js/trainer/lessons.js) `learnHint` 同步改为同款两段式。

### M2：零剧透课程、延伸练题、谜题反驳与复盘因果标注
- **课程首错零剧透（方案 A）**：[`trainer/lessons.js`](../src/web/js/trainer/lessons.js) 第一次走错只输出棋盘事实（`moveFact` / `whyOf`）与按目标生成的不剧透方向引导（`nonSpoilerNudge`），第二次走错或看演示时才揭示完整解说与答案。静态守卫已写入 [`scripts/lib/lesson-demo-guard.mjs`](../scripts/lib/lesson-demo-guard.mjs)。
- **课程延伸练题扩面**：[`trainer/puzzle-book.js`](../src/web/js/trainer/puzzle-book.js) 新增 `LESSON_THEME` 映射，把具备「接着练」入口的课程从 7 课扩到 **59/120 课**（全部指向经验证的主题题库，保留原有 7 课手写 `tac` 题链路与无题概念课隐藏按钮规则）。
- **谜题走错反驳 + 解完步进条与母题总结**：[`trainer/puzzle-mine.js`](../src/web/js/trainer/puzzle-mine.js) 与 [`trainer/puzzles.js`](../src/web/js/trainer/puzzles.js) 在非冲刺、非开局题走错时先做 1-ply 同步反驳（送一步杀 / 送子白吃），引擎就绪时再异步给出不剧透的反驳原因；多步题解完统一展示可点击的「题面 + 每步」步进条与经证明的母题标签。
- **复盘因果标注**：[`review/retry.js`](../src/web/js/review/retry.js) 导出 `causeShapes(ply)`，[`review/moments.js`](../src/web/js/review/moments.js) 在关键时刻展开「为什么」时把红色反击箭头与受击圈同步绘上棋盘。

### M3：Maia 对手多样性与续下闭环
- **新增 `solid` 稳健派风格 + 阶梯实测重拟合（ladder 5）**：[`persona.js`](../src/web/js/persona.js) 新增 `solid` 风格（早易位、稳固中心、有利/均势兑子简化）；[`opponents.js`](../src/web/js/opponents.js) 与 [`opponents-lines.js`](../src/web/js/opponents-lines.js) 为 `sol`（中级档）开启 `solid` 风格，经 `scripts/test-ladder.mjs` 实测（97 局新对局 + 3,158 局沿用对局，共 3,255 局写入 [`docs/measured.json`](measured.json)），`sol` 从 1570 抬升至 **1630**，20/20 相邻步长全部落在 60–75%（`normalminus → normal` 70.5%，`normal → normalplus` 67.5%，解决了 v27 中级→中级+ 逼近 74.8% 的边缘步长）。实测同时发现，在 Maia 1500 档叠加 `greedy` / `attacker` 会带来 +169 / +98 Elo 跳档并打破 60–75% 步长不变量，因此 `nico`（1374）与 `vera`（1479）保持默认无风格，所有风格仍可在自定义对手中自由组合。
- **Maia 开局多样性**：[`human/pick.js`](../src/web/js/human/pick.js) 与 [`engine.js`](../src/web/js/engine.js) 在前 6 个半着对低温度 Maia 档位（1374–1879）仅在主流人类着法（`p >= 0.12`）范围内将温度缓升至 `1.15`，自然覆盖西西里、法兰西、卡罗康、e5、d5、Nf6 等开局，不引入怪着或失误。
- **两条续下闭环**：[`game-controller.js`](../src/web/js/game-controller.js) 新增统一 `playOnFrom`，复盘「再试一次」找对更佳着后在 [`review/retry.js`](../src/web/js/review/retry.js) 提供次按钮「从这步接着下」（`[SetUp]` 自动记为不计等级分）；[`repertoire-ui.js`](../src/web/js/repertoire-ui.js) 有谱时提供「从开局书和电脑下」。

### 首屏包与代码规模
- **按需分包 `chunk-io.js`**：新增 [`io-lazy.js`](../src/web/js/io-lazy.js)，将非首屏的 PGN / 学习数据 / 整份档案读写（`io.js` + `learning.js`）拆入 `chunk-io.js`（23.3 KB），共享主包单例不重复打包。
- `src/web/js/bundle.js`：**780,846 字节**（762.5 KB，低于 788,000 字节红线 7.1 KB，比 v27.0.0 的 783,221 字节更轻）。
- `src/web/js/app.js`：**4,419 行**（低于 4,450 行上限 31 行）。
- 三语界面键：**1,445 条**（较 v27.0.0 新增 28 条，zh-CN / en / ja 逐键齐备、全角标点通过）。
