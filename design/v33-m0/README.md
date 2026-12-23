# 33.0 M0 方向样稿

22 屏静态图，**先看画面，认可后再动产品代码**。没有应用逻辑；等级分、日历、对局记录是示例数据，课文、开局说明、残局说明多取自 32.0.0，个别句子做了缩写。

    node design/v33-m0/shoot.mjs              # 截图到 design/v33-m0/shots（不提交）
    ONLY='下棋' OUT=/some/dir node design/v33-m0/shoot.mjs

脚本顺带检查有没有元素越出窗口、右栏内容有没有压到底部操作。样式在 `v33.css`，不进安装包。
棋子由 Merida（GPLv2+，见 `src/web/js/pieces-merida.js`）改色得到。计划在 `docs/v33-0-plan.md`。
