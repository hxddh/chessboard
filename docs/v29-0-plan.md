# v29.0.0 落地记录 —— 浑然一体

对应评审与决定见 [docs/review-28.0-and-v29-plan.md](review-28.0-and-v29-plan.md)。

## 1. 交付清单

### M0：地基清理与结构瘦身
- **移除结案实验 B19**：清理 `build.zig`、`src/runner.zig`、`src/main.zig`、`src/native/mac_chrome.m`、`src/native/webview2_host.cpp` 及双平台构建工作流中的 `cross_origin_isolation` / COOP / COEP 开关，并同步更新 `scripts/test/ci.mjs`。
- **收口 SDK 上游滞后项（R03 / R05 / R11 / B12）**：`src/runner.zig` 对齐 `createWithOptions`/`destroy`、`manifestImagePixelBudget`、`defer runtime.deinit()`、`.max_image_pixel_bytes`、`.gpu_surface_frame_diagnostics = false` 与 `initially_hidden`；`build.zig` 对齐 `useLlvmWorkaround`。`docs/sdk-fork.json`、`docs/sdk-fork-notes.md` 与 `docs/deps-inventory.json` 全部重新同步并通过 `sdk-diff.mjs`。
- **原生 CSS `@container side`**：`src/web/styles.css` 在 `.side` 声明 `container-type: inline-size; container-name: side;`，以 `@container side (min-width: 311px)`（360 px 外框扣除左右 24 px 内边距与 1 px 边框）取代 `fit-row.js` 的 `.side-wide` JS 切换逻辑，并更新 `docs/design-constraints.md` 与 `scripts/test/design.mjs`。
- **拆分 `board-input.js`**：将棋盘指针拖拽、右键画箭头/圆圈与滚轮翻谱从 `app.js` 抽至 [`src/web/js/board-input.js`](../src/web/js/board-input.js)，`app.js` 降至 **4,292 行**（上限 4,450 行）。

### M1：系统原生感与棋盘工艺
- **原生 chrome 桥与双平台着色**：[`src/chrome.zig`](../src/chrome.zig) 扩展 `chess.setChrome` 支持 `#RRGGBB` `bg`/`fg`/`border` 并返回 `"os":"mac"|"win"|"other"`，扩展 `chess.haptic` 支持 `align`/`level`/`generic` 三级触感。
  - **macOS**（[`src/native/mac_chrome.m`](../src/native/mac_chrome.m)、[`src/menus.zig`](../src/menus.zig)）：`window.backgroundColor` 随当前主题更新；监听 `NSWindowDidBecomeMainNotification`/`ResignMain` 切换 `html[data-inactive]`；Force Touch 三级触感（走子 `Alignment` / 吃子 `LevelChange` / 非法回弹 `Generic`）；切语言时直接热更新 `[NSApp mainMenu]` 与窗口标题（`applied:true, restartRequired:false`，免重启）。
  - **Windows**（[`src/native/win_chrome.c`](../src/native/win_chrome.c)、[`src/native/webview2_host.cpp`](../src/native/webview2_host.cpp)）：Win11 DWM 精确写入 `DWMWA_CAPTION_COLOR` (35)、`DWMWA_TEXT_COLOR` (36)、`DWMWA_BORDER_COLOR` (34)，并导出 `chess_win_chrome_custom_active()` 避免系统切换浅/深色时覆盖自定义标题栏；发布版关闭 WebView2 默认右键菜单与浏览器快捷键（`AreDefaultContextMenusEnabled(FALSE)`、`ICoreWebView2Settings3::AreBrowserAcceleratorKeysEnabled(FALSE)`）。
- **视觉与交互原生细节**：
  - 四大主题全部声明 `color-scheme` 与细窄主题滚动条；`.modal` 与 `.move-menu` 使用统一设计系统动效 token（`--dur-base` / `--dur-quick` / `--ease`）。
  - 对话框按钮顺序按 `html[data-os="win"]` 自动镜像：macOS 取消在左 / 主操作在右；Windows 主操作在左 / 取消在右。
  - 窗口失焦（`html[data-inactive]`）时仅静默导航激活态与次工具按钮，棋盘保持完全清晰。
  - [`src/web/js/board.js`](../src/web/js/board.js) 新增 `arrowGeometry`：马的箭头呈两格先行的圆角 L 形折线，多箭头同落点时自动回退箭头尖端；拖拽走子以整数对齐 `cellRect()` 高亮合法落点格。
  - [`src/web/js/board-input.js`](../src/web/js/board-input.js) 新增 `createWheelStepper` 棋盘滚轮/触控板防惯性翻谱；[`src/web/js/tip.js`](../src/web/js/tip.js) 为棋盘顶部核心操作按钮提供带 `<kbd>` 键帽的主题快捷提示。

### M2：教学教练闭环补完
- **名局猜着教练解说与因果标线**：[`src/web/js/trainer/guess.js`](../src/web/js/trainer/guess.js) 缓存 `Engine.analyze` 的分数与主变，在猜出 `?`/`??` 时复用 `explainMistake` + `causeShapes`，在反馈与最差一手给出文字原因并同步画出红色反击箭头与受击圈。
- **残局守和失手提醒**：[`src/web/js/trainer/lessons.js`](../src/web/js/trainer/lessons.js) 导出 `egSlipped(before, now, goal)`，同时覆盖胜局转和与理论和棋（守和）转败，走偏时给出 `eg.slipDraw`/`eg.slipDrawWhy` 说明与 `slipShapes` 因果红线（悔棋时自动清除）。
- **实时护栏缓存与开局跳过**：[`src/web/js/game-controller.js`](../src/web/js/game-controller.js) 按 FEN 缓存最近 200 个评估结果并在前 16 半着跳过已知 ECO 开局谱着，减少重复引擎算力消耗。

### M3：按谱过招与 Lichess 云评估加速
- **按谱过招**：[`src/web/js/repertoire.js`](../src/web/js/repertoire.js) 新增 `pickSparReply(lines, sans, rng)`，[`src/web/js/repertoire-ui.js`](../src/web/js/repertoire-ui.js)、[`src/web/js/game-controller.js`](../src/web/js/game-controller.js) 与 [`src/web/js/turn.js`](../src/web/js/turn.js) 打通 `store.session.sparBook`：点「按谱过招」从第 1 步开始对弈，对手按你的开局书分支加权应着；走完线路或偏离开局书时给出单次轻提示（`rep.sparOut`）并无缝交回引擎继续对局。
- **Lichess `evals=true` 加速**：[`src/sync.zig`](../src/sync.zig) 开启 `evals=true`；[`src/web/js/pgn-parser.js`](../src/web/js/pgn-parser.js) 新增 `parseEvalTag` 与 `evalsOf`（保留注释原文不动）；[`src/web/js/review-pass.js`](../src/web/js/review-pass.js) 新增 `cloudSkipMask` 并在标准扫描（`budget <= 200`）跳过云评估双侧均平稳（胜率跌落 `< 3.5`）的局面，对所有波动/失误局面及「精析」仍完整运行本地 Stockfish 与深化；[`src/web/js/review/analysis.js`](../src/web/js/review/analysis.js)、[`src/web/js/library.js`](../src/web/js/library.js) 与 [`src/web/js/library-ui.js`](../src/web/js/library-ui.js) 全面接入。

### 首屏包与代码规模
- **手写题库按需分块**：将 `puzzles.js`（25 KB）并入 `chunk-mined.js`（`mined-chunk.js`），与挖掘题库和内置开局书同步按需载入。
- `src/web/js/bundle.js`：**770,189 字节**（752.1 KB，低于 29.0 新红线 776,000 字节，比 v28.0.0 的 780,846 字节再降 10.7 KB）。
- `src/web/js/app.js`：**4,292 行**（低于 4,450 行上限 158 行，比 v28.0.0 再降 127 行）。
- 三语界面键：**1,449 条**（较 v28.0.0 新增 4 条，zh-CN / en / ja 逐键齐备、全角标点通过）。
