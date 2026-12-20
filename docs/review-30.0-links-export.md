# 30.0 第五阶段：链接、命令行、导出

参考文档：`docs/deep-links.md`（字段、规则、例子）。这里记设计取舍与验证。

## 取舍

- **链接打开 = 导入一份 PGN。** `deeplink.js linkPgn` 把链接变成 `[SetUp]/[FEN]` + 着法 +
  `[%cal]`（箭头挂在 `ply` 那一步上），交给 `io.js importPgnText`。没有第二条载入路径：
  确认、撤销、保存、复盘、棋谱库全都现成，也就不会和文件打开各走各的。
- **先全部验证再动棋盘。** 解析阶段把每一步在 chess.js 上走一遍；失败只 toast 出错字段。
  原生侧（`bridge.zig linkAllowed`）只做形状检查：scheme、≤2048、可打印 ASCII；
  语义检查只在页面一处。
- **链接不是文件。** `PendingOpen` 里链接单独存放（最多 4 条），不签发任何路径，
  `takeOpenFiles` 以 `"links"` 列表返回；旧页面只读 `paths`，向前兼容。
- **命令行参数拼成链接。** 只有一个入口要验证；第二个实例转发时也是写一行链接进
  `open-queue.txt`（链接里不可能有换行）。
- **导出在 chunk 里。** 复盘的取数与成形（`review-export.js reviewFacts / reviewData /
  reviewMarkdown / trainingPgn`）随 `chunk-report.js` 按需加载；诊断导出在 `chunk-me.js`。
  首屏只多了几个按钮的接线。
- **Markdown 每行一个整句键**（`rv.md.*`），不拼译文（8.2 F4 守卫）。诊断的 Markdown 直接读页面上
  已经渲染的句子，不另造一套说法。

## 验证

| 项 | 方式 |
| --- | --- |
| 链接解析 | `scripts/test-deeplink.mjs`：合法 10 组、拒绝 17 组（每组断言出错字段）、生成的 PGN 经应用自己的解析器读回，箭头挂在正确节点 |
| 导出 | `scripts/test-review-export.mjs`：JSON 形状与往返、null 不猜、训练 PGN 可读回且着法合法、Markdown 行与转义、`reviewFacts` 从假棋盘取数 |
| 原生 | `zig build test`：`linkAllowed`、`PendingOpen` 链接/文件分流与上限、`launchLink` 编码与拼接、`--pgn=`；Windows 目标交叉编译通过 |
| 端到端 | `test-persist-e2e.mjs`：启动时收到链接 → 局面、着法、ply、箭头都对；坏链接 → 棋盘不动、提示出错字段 |
