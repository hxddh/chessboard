# 26.0 · 换地基 —— 计划与落地记录

依据 [review-25.4-and-v26-plan.md](review-25.4-and-v26-plan.md)（2026-12-03，owner：第 6 节各题按推荐）。基线 25.4.0（`fa1663b`）。主题：**同一个应用，换一块能再撑一年的地基**——平台底线说实话、原生壳自持、首屏与骨架还账；新能力先做 spike，不进发布件。

不加页面、不加模式、不加常驻按钮；存档格式不变（读旧存档照旧）。

## 1 · 落地

### M0 · 发布纪律

| # | 做了什么 | 结果 |
|---|---|---|
| 阶梯 | `ladder.yml` 在 25.4.0 上整轮重测（21 档循环赛 3,198 盘，引擎 6.4 小时） | **单调**；20 对相邻里 18 对在 60–75%。越界的两对都在低端：learner 对 casual 77.3%、improver 对 learner 58.2%——25.4 的白送大子守卫（`human/pick.js` `freeTakes`）在最热的几档上抬得不均。见下「阶梯调整」 |
| 阶梯调整 | casual `temp` 4.75→4.4、`worstBias` 0.12→0.10；improver `winT` 24→20；受影响的几对在 CI 上重测（`ladder.yml` `pairs`），`opponents.js` 的等级分随新拟合更新 | 见 §3 |
| 真机 | `docs/manual-check.md`「26.0 真机核对」，连同 24.0–25.4 各节 | **待 owner 在两台机器上走**；发布闸门（第 5 条决定）在这之前拦着 `release.yml` |
| 真引擎走查 | — | 没有做（见 §4） |

### M1 · 地基

| # | 做了什么 | 在哪里 | 验收 |
|---|---|---|---|
| A | **底线 macOS 13.3**：`build.zig` 六处 `-mmacosx-version-min` 11.0 → 13.0；打包后 `Info.plist` 的 `LSMinimumSystemVersion` 写 **13.3**（13.3 带 Safari 16.4，`safari16.4` 这个构建目标与去掉 `color-mix()` 兜底才有保证）；`esbuild` 目标 `chrome111` / `safari16.4`（产物逐字节不变）；`styles.css` 九个控件 token 直接用 `color-mix()`，删掉 `@supports` 兜底块；`real-gate.mjs` 的 `PARSE_TIME_DROPS` 清空并断言保持为空；设计约束 §0 记下「不用容器查询（Safari 15）」的理由已不成立（约束本身留到换掉 `fit-row.js` 时再动） | `build.zig`、`scripts/add-pgn-doctype.sh`、`scripts/bundle.mjs`、`styles.css`、`scripts/test/real-gate.mjs`、`design.mjs`；SDK 差异 B20 | G5 系列断言；Chromium 下 4 主题 × 4 页计算样式前后 0 处差异；**macOS 13 真机待核** |
| B | **原生壳自持**：Native SDK 0.11.1 中我们编译与引用的源码（534 个文件，2,355 万字节，含许可证、WebView2 头与加载器）原样 vendor 进 `third_party/native-sdk/`，每个文件的 sha256 记在 `SHA256SUMS`；`build.zig` 默认用它；四个 workflow 不再 `npm install -g @native-sdk/cli`。打包工具 `native package` 是预编译二进制，仍按钉住的 sha512 下一个 tarball、只取出可执行文件（`scripts/fetch-native-cli.mjs`）；`sdk-diff` 对着 vendor 的原样副本核对 | `third_party/native-sdk/`、`scripts/vendor-native-sdk.mjs`、`build.zig` `sdkRoot()`、workflows、`sdk-fork.json` | `test-sdk-diff`（每个文件对 `SHA256SUMS`、不许多出文件）；CI 两个平台 `zig build test` / `zig build` / 打包自测。第一次 CI 抓到 vendor 脚本漏了 `@embedFile("icons/" ++ name ++ ".svg")` 这种拼出来的路径（52 个画布图标），脚本补上按目录收 |
| C | **WebView2 拖动区**：开 `ICoreWebView2Settings9::IsNonClientRegionSupportEnabled`，旧运行时没有这个接口就跳过。**与评估的前提不同**：Windows 上本应用用的是系统标题栏，页面自己画的「标题栏」只有窄屏（≤ 820 px）时顶部那一行导航，所以只标了它（`.rail` drag，按钮与会盖上来的面板、页面、提示、对话框 no-drag）；宽屏与 macOS 不变 | `webview2_host.cpp`（B18）、`styles.css` | **Windows 真机待核**（清单第 3 条） |
| D | **跨源隔离实验**：`-Dcross-origin-isolation`（默认关）让 zero:// 应答带 COOP / COEP；`rep-seed` 场景报告结果 | `webview2_host.cpp`、`mac_chrome.m`、`runner.zig`（B19） | **结论**：Windows `crossOriginIsolated=true`、有 `SharedArrayBuffer`；macOS `false`（WKWebView 的方案处理器给的头不生效）。Windows 打开后紧接着的重启场景 `rep-index` 连续两次 180 秒无报告；关掉之后同一场景照常通过（run 47074808121）——**挂起是 COEP 引起的**，Windows 的 automation 构建已关掉它，机制待查。**多线程引擎只在 Windows 可行，26.x 若做先查清这个挂起** |
| H | **截图门禁改握手**：页面报 `shot:x` 后等驱动程序回 `chess.selftestAck`，超时 60 秒才算失败，不再是固定 5 秒停留 | `automation-scenarios.mjs`、`selftest-scenarios.js`、`bridge.zig` | `scripts/test/automation.mjs`；CI 17 页 |
| M | `mlugg/setup-zig@v2`（声明 node20）→ `vercel-labs/setup-zig@v1`（node24），仍钉 0.16.0 | 五处 workflow | `scripts/test/ci.mjs`（读 workflow 时先把 CRLF 归一，Windows 检出下才不误报） |
| 决定 5 | **发布闸门**：`release.yml` 必填 `manual_checked`，必须等于要发的 tag；26.0 起 `manual-check.md` 里该版一节要有填好的「记录 vX.Y.Z：…」行 | `scripts/release-gate.mjs`、`release.yml` | `scripts/test/ci.mjs` |

### M2 · 还账

| # | 做了什么 | 在哪里 | 验收 |
|---|---|---|---|
| E | **`openings.js` 挪出首屏**，满足 v25-2-plan 写下的三个前提：开局题与挖掘题同一个块（`chunk-mined.js`）一起到，`forgetRetired()` 等它、`owedNow()` 在它到之前照样数 `op-` 的欠账——开局进度不会被当成退役题删掉；对局的开局名先空、块到再补；中文名随块走。题目 id 不变（ECO + 着法 hash） | `mined-chunk.js`、`puzzle-book.js`、`eco-lookup.js`、`lazy-content.js`、`content.js`、`puzzle-openings.js`、`repertoire-ui.js`、`explorer/lazy.js` | `test-content-e2e`：块晚到 3 秒、块载入失败两种冷启动，进度与复习都在；去掉任一守卫，对应断言变红 |
| 预算 | 首屏包 807,006 → **784,805** 字节；新线 `BUNDLE_BYTES_260 = 788,000`；**历来各条线只许降不许升**，最新一条至少比 25.2 的低 20 KB | `scripts/test/first-paint.mjs` | 首屏不含开局表与中文名，只有 `mined-chunk.js` 引用 `openings.js` |
| F | **一本账收尾**：`tally.js` 是已解（总 / 按类，含题库里定级做对的题）、首答（按题去重）、今天、定级与成就计数的唯一来源，六个界面只读它。**今天页一致**：三个目标都完成就是完成——「今天的目标完成了」与「先清复习」不同时出现，复习一步改说「到期的复习还有 N 题」，没开始的计划标「这是加练」；**今天推荐的课、继续卡、课程页打开的课是同一课**（`planner.js` `nextLesson`：书签那课没做完就是它，做完了就是它之后第一节没做的；什么都没碰过的档案从定级对应的那课起） | `tally.js`、`planner.js`、`trainer/*`、`today-page.js`、`me-page.js` | `scripts/test/trainer.mjs` 一份存档各处数字相等；`test-content-e2e` 三处同一课 |
| G | **回合状态机最小切片**：`turn.js` 拥有 `engineThinking` / `coachHold` / `coachPending` 与引擎回合的几个函数，状态 idle / holding / thinking / over；三个字段在 store 上变成只读。行为不变 | `turn.js`、`game-controller.js`、`app.js` | `scripts/test/app-modules.mjs`；九个 e2e |
| — | 成就判定挪进「我的」分块（开机 2 秒后预取）：首屏再省约 0.7 KB；开机头两秒里得到的成就，提示稍晚出现 | `app.js` | — |

`app.js`：4,584 → **4,406** 行（上限从 4,777 降到 **4,450**）。

### M3 · 新能力 spike（不进发布件）

**Maia-2**（MIT，2026-12-02）：转 ONNX、onnxruntime-web 1.31.1 单线程。四个数（详见 [spike-maia2.md](spike-maia2.md)）：

| | 结果 |
|---|---|
| 体积 | 最小可用（int8 + fp16 存储）27.3 MB + ORT wasm 14.9 MB；安装包约 38–41 MB（现在 15–18 MB）；要显示概率得用 42.5 MB 的版本 |
| 延迟 | Chromium 单线程 p50 35–46 ms，和现在的 Maia-1（42 ms）相当；WebKit 与老 Mac 没量 |
| 像不像人 | 2,000 个真实局面里猜中人类着法 51.9%，Maia-1 52.6%——持平 |
| 单调 | 按概率采样的期望损失随等级严格下降；但只有 11 个等级桶（<1100 … ≥2000），21 档里 10 档分不开，低档仍要靠温度 |

**结论：26.x 不换，继续 Maia-1。** 不更像人、包大一倍以上、两端没有分辨率，WebKit 里 ORT 的共享内存还没验证。

## 2 · 没做的

- 真机（全部）、真引擎走查：见 §4。
- Windows 上开跨源隔离后重启挂起的原因。
- 一组题的「已解 N」仍只数已载入那一档的题库题（要存每道题库题的类别，改存档格式）。
- JS 里给 Safari 14/15 的几处兼容写法（`audio.js` 回调、`eval-graph.js` 的 `:focus-visible` 兜底、`library-page.js` 的注释）留到下一次清理。
- 打包工具仍从 npm 下一个钉住的二进制（约 3.5 MB）；完全离开 npm 要么 vendor 两个平台的二进制（约 7 MB），要么自己写打包。
- Zig 0.17 / macOS 15、多线程引擎、chess.js 1.x：按评估不做。

## 3 · 预算与测量

- 首屏包 784,805 / 788,000 字节；`app.js` 4,406 / 4,450 行；`trainer/puzzles.js` 985 / 1,000 行。
- 阶梯：`docs/measured.json` `ladder`。25.4.0 整轮 3,198 盘之后调了三轮（CI 上只重测受影响的几对，其余沿用）：
  - 第一轮 casual `temp` 4.75→4.4、`worstBias` 0.12→0.10，improver `winT` 24→20：casual 对 beginner 66%，但 learner 对 casual 75.5%、improver 对 learner 57.0%；
  - 第二轮 learner `temp` 4.6→4.95：learner 对 casual 72.8%，improver 对 learner 仍 57.2%（`winT` 几乎不动它）；
  - 第三轮 improver `temp` 4.7→4.3：**20 对相邻全在 60–75%**，低端 beginner 573 · casual 703 · learner 858 · improver 940 · steady 1030（casual 68.0%、learner 71.2%、improver 61.6%、steady 62.9%）。
  - 全梯重新定标，`opponents.js` 的等级分与对手开场白里引用的数一并更新；「不一步送子」的机器人对 casual 35%、对 improver 16%（`noviceScore`，5×20），区间按 ±3σ 重定。

## 4 · 局限

- 这一版的大部分改动只能在 CI 和真机上确认：Zig 与原生代码本环境不能编译，WebKit 没有装。CI（macOS 与 Windows 的构建、单测、automation、打包自测）是绿的之后才算数。
- 发布要先走真机清单（第 5 条决定），所以 26.0.0 的发布要等 owner。
