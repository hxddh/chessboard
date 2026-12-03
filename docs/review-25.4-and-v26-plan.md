# 25.4.0 之后 · 下一个大版本（26.0）评估与底层组件能力盘点

写于 2026-12-03，基于 main @ fa1663b（25.4.0）。上一份评估是 [review-24.0-and-v25-plan.md](review-24.0-and-v25-plan.md)；25.x 各版落地记录在 `v25-0-plan.md` … `v25-4-plan.md`。

owner 的要求：「评估下个大版本。另外评估下底层所依赖的组件，新版本有哪些能力可以被合理且充分的利用。」

这是一份评估与建议，本身不改代码。第 6 节是要 owner 拍板的事。

**已定（2026-12-03，owner：「可以」，即第 6 节各题按推荐）**：
1. 26.0 明确声明 **macOS 13** 为底线（问题 1 的 a）；
2. **原生壳自持**：vendor Native SDK 0.11.1 的平台源码，CI 不再从 npm 拉 SDK（问题 2 的 a）；
3. **Maia-2 在 M3 做 spike**，看体积、延迟、一致率与阶梯单调性四个数再定是否进发布件（问题 3 的 a）；安装包能否涨到 50–80 MB，待 spike 数据出来再问；
4. 26.0 主题 **「换地基」**，范围按 4.2 中标「是」的各项（问题 4）；
5. 从 26.0 起，**没走本版真机清单不能触发 release**（问题 5）；
6. M0 走查与真机发现的问题，**走 25.4.x 小版本先发**（问题 6）。

---

## 0 · 结论先行

**一句话**：26.0 不该是「再加一批功能」的版本，而是**换地基**的大版本——平台底线说实话、原生壳自己接住、首屏和骨架还清欠账，再在这块地基上接入一个真正的新能力（统一的「像人」模型）。理由是上游出现了两个必须正面回应的变化，而 25.x 一路累积的欠账已经顶到线上。

**三个核心判断**：

1. **Native SDK 的下一条主线（0.20，npm `next`）不再有 WebView，也不跑 WebAssembly。** 它把 HTML/CSS/TS 预编译成原生界面，没有浏览器引擎。Stockfish（wasm）和 Maia（wasm 推断）在它上面都跑不了。0.11.x 的 `main` 自 11-09 起没有提交，仍钉 Zig 0.16.0。**结论：0.20 不是升级，是岔路；26.0 要把现在这套原生壳当成我们自己的东西来维护**（我们本来就有 `runner.zig`、`build.zig` 手抄本和 `webview2_host.cpp` 等补丁），而不是等上游。
2. **平台底线现在写的和实际的不一致。** 应用声明 macOS 11（`build.zig` 的 `-mmacosx-version-min=11.0`），但 Zig 0.16 的 std 底线已经是 **macOS 13**（0.16.0 发布说明），Zig 0.17 再提到 **macOS 15**。CI 只有 macOS 26 的 runner，11/12 从来没人跑过。**大版本正是把底线说实话的时机**：建议 26.0 明确声明 macOS 13（第 6 节问题 1）。这一步同时解锁 WebKit 16.4+：`color-mix`、`:has`、容器查询、CSS 嵌套、wasm SIMD 都变成原生可用，现在为 Safari 15 被整条丢掉的 45 条样式规则（`real-gate.mjs` `PARSE_TIME_DROPS`）不再是降级路径。
3. **最值得「充分利用」的上游新能力是 Maia-2 的许可变更**：2026-12-02 起 Maia-2 代码与权重改为 **MIT**，并明确允许把转换后的副本（如 ONNX）打包进应用；onnxruntime-web 的 wasm 后端单线程可用、可以直接喂 `wasmBinary`（zero:// 不能 fetch 也不碍事）。Maia-2 是**一个按等级分条件化的统一模型**：一个模型覆盖连续的水平，替代现在 5 个固定档位的 Maia-1 网络，也能让复盘里的「人会怎么走」按玩家自己的水平说话。代价是安装包体积（第 3.4 节）和老机器上的延迟，要先做 spike 再决定上不上发布件。

其余依赖（Stockfish、chess.js、esbuild、lc0、Node、Actions）**没有需要大版本去吃的新能力**，按第 3 节逐项处理。

### 现状打分（相对 24.0 评估）

| 方面 | 24.0 | 25.4 | 一句话 |
|---|---|---|---|
| 规则与对弈正确性 | ★★★★★ | ★★★★★ | 没变 |
| 说的话对不对 | ★★★★☆ | ★★★★☆ | 25.x 收了复盘口径、课程写死句；课程 / 残局走错开始讲原因 |
| 新手第一天 | ★★★☆☆ | ★★★★☆ | 25.4：会走子直接下、第 1 局复盘就有闭环 |
| 对手像不像人 | ★★★☆☆ | ★★★★☆ | 25.0 用时有了呼吸、25.4 低档不放过白送的大子；**强度阶梯没有重新实测**（`test-ladder` 未跑） |
| 前端架构 | ★★☆☆☆ | ★★☆☆☆ | `app.js` 4,584 / 4,777（25.4 拆掉编辑器才腾出来）；`tally.js` 与回合状态机两次评估都提了，**都没做** |
| 首屏预算 | ★★☆☆☆ | ★☆☆☆☆ | 807,006 / 808,000，**余 994 字节**；线在 25.0 涨过一次、25.2 降回来，又被 25.4 吃满 |
| 原生壳 | ★★★☆☆ | ★★★☆☆ | 25.4 收了文件队列、同步、WebView2 的口子；**上游停在 0.11.1，下一条线不再是 WebView** |
| 发布纪律 | ★★☆☆☆ | ★☆☆☆☆ | 24.0、25.0、25.1、25.2、25.3、25.4 **六节真机清单一节都没走过**；每版都当天做当天发 |

---

## 1 · 这次评估做了什么

| 项目 | 做法 | 结果 |
|---|---|---|
| 仓库现状 | 读 25.0–25.4 的计划与「没做的」、预算测试、依赖清单、`manual-check.md` | 第 2 节 |
| 上游 | npm registry、PyPI、ziglang.org、`git ls-remote` / 浅克隆（vercel-labs/native 两条分支、official-stockfish、CSSLab 三个仓库、lichess-org/chess-openings）、各发布说明、NuGet 上的 WebView2 头文件、caniuse / MDN BCD | 第 3 节；每条注明已核实或未核实 |
| CI | 25.4 的 PR 与发布流程 | 全绿；Windows 首张截图一次冷启动超时（已知，见 v25-1-plan §5 第 3 条） |

**局限**（要说清楚）：

- **这次没有做真引擎走查**（上一份评估做了四遍、95 张截图）。产品体验层面的判断主要来自 25.x 的落地记录与代码，不是新的眼睛。26.0 M0 应补一次（第 5 节）。
- 没有真机、没有 macOS 11/12/13 的机器，第 0 节第 2 条「11/12 跑不跑得起来」是推断，要实测。
- WebView2 自定义协议能否靠响应头做到跨源隔离（`crossOriginIsolated`），**没有找到一手资料**，只能实验。
- GitHub REST API 在这次环境里被拒，lc0 的发布附件没看。

---

## 2 · 现状与欠账

### 2.1 · 预算

| 门禁 | 现在 | 线 | 余量 |
|---|---|---|---|
| 首屏包 `bundle.js` | 807,006 B | 808,000 | **994 B** |
| `app.js` | 4,584 行 | 4,777 | 193 |
| `trainer/puzzles.js` | 989 行 | 1,000 | 11 |
| i18n | 1,402 键 × 3 | — | — |

首屏线的历史：24.0 借 3 KB → 25.0 再涨到 820,000 → 25.2 把名局挪走降到 808,000 → 25.4 拆掉编辑器腾出 5.7 KB 又被修补吃回去。**每一版都是「先借、下版还」，账一次没真正还清。**

### 2.2 · 两次评估都提了、至今没做的

| 项 | 出处 | 现状 |
|---|---|---|
| `tally.js`：计数只有一处来源 | review-24.0 L1 | 只修了「首答」重复与「已解」口径；六处仍各数各的 |
| 回合状态机最小切片（`engineThinking` / `coachHold` / `maybeEngineTurn`） | review-23.0、review-24.0 L6 | 没做 |
| `openings.js`（27 KB）挪出首屏 | v25-1 §5、v25-2 R4 | 评估后不做；三个前提写在 v25-2-plan（`forgetRetired` / `owedNow` 认得「块没到」、开局名先空后补、中文名的去处） |
| 今天页一致（目标完成 vs 先清复习、推荐的课 vs 课程页的课） | review-24.0 L5 | 没做 |
| 截图门禁改成握手 | v25-1 §5 第 3 条 | 没做；25.4 发布时又冷启动超时一次 |
| Windows 多选被拆成两次取走 | v25-1 §5 第 4 条 | 要真机复现 |
| Chess.com 只下 960 的月份 `since` 不前进 | v25-1 §4 | 要改存档格式 |
| 低档 Maia「不放过白送大子」的强度影响 | v25-4 | `test-ladder` 没跑 |
| **真机清单** | 24.0 起每版 | **六节都没走** |

### 2.3 · 判断

25.x 的四个版本都是修补版（25.0 主题版 + 25.1–25.4 修补），节奏是对的，但它们共同的副作用是：**每一版都在门禁线上做事**。这不是哪一版的问题，是骨架的问题——首屏是一个大包、`app.js` 是一个大文件、计数各处自管。大版本的价值就在于可以花一整版的工期去换骨架，而不必证明「用户看得见」。

---

## 3 · 底层组件：新版本里有什么能力，怎么用

每一行：钉的版本 → 最新（日期，来源）→ 可利用的新能力 → 代价与阻碍 → 建议。V = 已核实，U = 未核实。

### 3.1 · Native SDK（vercel-labs/native）——战略风险，不是升级机会

- **钉 0.11.1 | npm latest 0.11.1**（2026-11-09，V）。`main` 自 11-09 无提交，仍钉 Zig 0.16.0（V）。
- **npm `next` = 0.20.0-next.5**（2026-11-25，分支 `next` HEAD 564fd2e，2026-12-01，V）：README 写明「不依赖浏览器、WebView 或 JavaScript 引擎」，HTML/CSS/TS 由 scriptc 预编译；仓库里**没有 WebAssembly**，Linux 只有无窗口模式（V）。
- 0.20 里倒是有我们一直想要的：`app-region: drag`、`getTitlebarAreaRect`、Worker 即原生线程、`update_url` 更新检查（只提示不安装）、SQLite 背的 IndexedDB（V）。**但没有 wasm 这一条就足以否掉。**
- 任何分支里都**没找到**：Zig 0.17 支持、zero:// 响应头（COOP/COEP）、Windows / Linux 自动更新（V；`ctate/auto-update` 等分支内容 U）。

**建议（26.0 M1）**：**把原生壳收归自持。** 具体是：
1. 把 0.11.1 中我们编译的平台源码（AppKit 宿主、`webview2_host.cpp`、`win_chrome` 相关）连同许可证 vendor 进 `third_party/native-sdk-0.11.1/`，CI 不再每次从 npm 拉 SDK（`install Native SDK CLI` 这一步 Windows 上要 3–4 分钟，且 0.11.x 一旦从 npm 下架或改 dist-tag，发布就断）。
2. `docs/sdk-fork.json` 的意义从「和上游的差异」变成「我们相对 0.11.1 改了什么」，`sdk-diff.mjs` 照旧守着。
3. 在自己的副本里直接做 0.11 永远不会做的事：WebView2 拖动区（3.3）、COOP/COEP 实验（3.3）、Zig 0.17 迁移（3.2，若决定提底线）。
4. 同时**每季度看一次上游**：若 0.11 出维护版或 0.20 补回 WebView / wasm，再评估回归上游。

不做的代价：一旦 Zig 0.16 在新 macOS / 新 Windows SDK 上出问题，我们既不能升 Zig（SDK 不支持），也没有上游可等。

### 3.2 · Zig

- **钉 0.16.0 | 最新 0.17.1**（ziglang.org 2026-11-02，V）。没有 0.17.2。
- 0.17 的好处：`zig build` 的配置与执行分进程（重建更快、BSP）、缓存重做、增量编译（主要 x86_64-linux）、LLVM 22（V）。**对我们的发布件没有用户看得见的收益**，主要是构建体验。
- 0.17 的代价：std 底线 **macOS 15**（`lib/std/Target.zig`，V）；语法破坏性改动（数组 `**`、`void{}`、errdefer 捕获、`std.zon.parse`、`OptimizeMode` 改名），本仓库约 20 处 `build.zig` + ≥ 7 处 `src`，SDK 副本约 350 处（依赖清单旧数）。
- **更正依赖清单**：0.16 的底线已经是 macOS 13（0.16.0 发布说明，V），不是我们声明的 11。

**建议**：26.0 **不升 Zig**，但**把底线声明改成 macOS 13**（与 0.16 一致，第 6 节问题 1）。Zig 0.17 + macOS 15 留到 27.0 再议：macOS 15 底线会挡掉 2019–2020 年及更早仍在 13/14 上的 Mac，是大决定，现在没有收益逼着做。

### 3.3 · WebView2（Windows 宿主）——有两项可以「充分利用」

- **SDK 稳定版 1.0.4370.26**（2026-11-21，V；预发布 1.0.4392）。头文件里可用（V）：
  - **`ICoreWebView2Settings9::IsNonClientRegionSupportEnabled`** + `NonClientRegionChanged`：页面用 CSS `app-region: drag / no-drag` 声明标题栏可拖区域。这正是依赖清单 `stillMissing` 的第一条（「WebView 页面声明可拖区域」）。**建议 26.0 采用**：我们自己画标题栏，现在 Windows 上靠 `WM_NCHITTEST` 按视图标签判断，换成页面声明后，标题栏里的按钮与空白的边界由 CSS 说了算，和 macOS 侧的交通灯区域同一份标记。代价小（自持的 `webview2_host.cpp` 里一个设置 + 一个事件）。
  - `ICoreWebView2CustomSchemeRegistration`（`TreatAsSecure`、`AllowedOrigins`）：zero:// 可以注册成安全上下文。
  - `NewWindowRequestedEventArgs3`、`DragStarting`、`SaveAs`、`CreateWebFileSystemFileHandle`：目前没有对应需求，记下。
- **SharedArrayBuffer / 跨源隔离：U。** 没有 API；自定义协议在 `WebResourceRequested` 里补 COOP/COEP 能否让页面 `crossOriginIsolated`，没有一手资料，一个旧问答说不行。**建议 26.0 只做一个实验**（两个平台各一天）：成了，Stockfish 多线程 lite（1.6 MB，19.0 已有）与 ORT 多线程都能用，复盘速度按核数翻倍；不成就明确记下、不再提。

### 3.4 · Maia（像人的对手与「人会怎么走」）——最值得投入的新能力

- **Maia-1**：权重自 2020 年没变（V）。我们现在用 1100–1900 五个 lc0 网络，wasm 自写推断。
- **Maia-2**（`CSSLab/maia2` v0.11.0）：**2026-12-02 起代码与权重 MIT，明确允许把转换后的副本（如 ONNX）放进应用**（README，V）。一个模型、输入里带双方等级分，输出该水平的人类着法分布与胜率。
- **Maia-3**：AGPL-3.0，5M / 23M / 79M 三档，PyTorch UCI（V）。CSSLab 自己的前端曾用 onnxruntime-web 1.23 在浏览器里跑 `maia3_simplified.onnx`（45.7 MB）+ `ort-wasm-simd-threaded.wasm`（11.8 MB），12-02 把对局改成服务器跑，浏览器内分析代码还在（V）。与 GPL-3.0 结合的许可解读：U（GPLv3 §13 允许与 AGPL 结合，需要确认）。
- **onnxruntime-web 1.31.1**（2026-10-26，V）：没有跨源隔离时自动退到单线程；接受 `env.wasm.wasmBinary`，不需要 fetch（V，1.23 包内核对）。wasm SIMD 需要 Safari 16.4+，即实际 macOS 13+——**又一个和「底线定 13」对上的理由**。WebGPU 后端在 WKWebView 只在 macOS 26 默认开，不依赖；WebNN 未正式发布，不依赖。

**能带来什么**（这是第 0 节第 3 条的展开）：
1. 对手：21 档里 Maia 部分从「5 个固定网络 + 温度」变成「按目标等级分直接采样」，档位之间不再有跳变，和对手页的等级分是同一个数。
2. 复盘：「人会怎么走」按**玩家自己的水平**说，而不是固定 1500 左右的网络——「和你同水平的人 7 成会走 …」比「Maia 1500 认为」有用得多。
3. 低档「像人地犯错」的分布更真实，可能可以去掉 25.4 加的白送大子守卫这种补丁。

**代价**：Maia-2 转 ONNX 后的体积要实测（Maia-3 5M 级约 20 MB 量级，simplified 版 45.7 MB）+ ORT wasm（SIMD 单线程版约 10 MB 量级）。现在安装包 15–18 MB，**可能翻到 50–80 MB**。推断延迟在老 Mac 上要量。

**建议**：26.0 **M3 做 spike，不承诺上发布件**：Maia-2 转 ONNX、ORT wasm 单线程、在现有 `human/` 接口后面加一个后端；量三件事——包体积、M1 / Intel 老机器每步延迟、与 Maia-1 五档在同一批局面上的着法一致率和 `test-ladder` 的单调性。数据好就在 26.x 换掉 Maia-1，数据不好就记下数字、留着 Maia-1。**优先 Maia-2（MIT，许可最干净）**，Maia-3 只在许可确认后再看。

### 3.5 · Stockfish

- **上游最新发布仍是 sf_19**（2026-09-05，V）；dev 已到 2026-11-30，新网络 `nn-cffaa7088d7d`。SF 19 起官方有 `wasm32` 与 `wasm32-relaxed-simd` 目标，**都带 `-pthread`**，要 SharedArrayBuffer（V）。master 加了 wasm 上的 SIMD128 滑子攻击（V）。
- **npm stockfish 19.0.1**（2026-10-10，V）：只换了 Emscripten 胶水，`module.exports` 不再收 `wasmBinary`，zero:// 下会退到 fetch 而失败（依赖清单已记）。小网络仍是 `nn-61e7af4bb97d`。
- relaxed SIMD：**没有任何 Safari 支持**（V）。

**建议**：**26.0 不动引擎**。若 3.3 的跨源隔离实验成功，再评估「官方 wasm32 多线程 + 底线 macOS 13 的 SIMD」作为 26.x 的分析加速；等 SF 20 / stockfish.js 20 再复查。

### 3.6 · 浏览器底线（WKWebView）——随第 6 节问题 1 一起定

| 底线 | 解锁（Safari 版本，V） | 对我们 |
|---|---|---|
| macOS 13（Safari 16.4+ 起） | wasm SIMD 16.4、CSS 嵌套 16.5、容器查询 16.0、`color-mix` 16.2、`:has` / `<dialog>` 15.4；macOS 13 可装 Safari 18 时还有 popover 17、View Transitions 18（U：13 能装 18） | `real-gate.mjs` 的 45 条「Safari 15 整条丢掉」不再是降级；`styles.css` 可以去掉 `@supports` 守卫；ORT / 引擎可用 SIMD；设计约束 §4「不用容器查询（Safari 15）」可以重新评估 |
| macOS 14 | Safari 26 的特性 | 没有我们急需的 |
| macOS 15 | 与 Zig 0.17 一致；锚点定位完整 | 留到 27.0 |
| WebGPU | 只在 macOS 26 默认开 | 不依赖 |

注意：**提底线本身不需要改任何代码就能发**（只改声明、Info.plist 与 `esbuild` 的 `safari15` 目标），真正的收益在之后逐步删守卫、用新特性。`G5` 系列测试（`target` 与系统底线的对应）要一起改。

### 3.7 · 其余

| 依赖 | 钉 → 最新 | 新能力 | 建议 |
|---|---|---|---|
| chess.js | 0.13.4 → 1.4.0（2025-06，V） | Zobrist hash、null move、`setTurn`、peggy PGN（V） | **不升**：本地已有 `fide.js` / 局面键，13 个模块引用、API 破坏性改动 |
| lc0 | v0.32.1 稳定、v0.33.0-rc0（V） | onnx-coreml 等后端，无浏览器运行时 | 不相关 |
| esbuild | 0.28.2 = 最新（V） | — | 不动；底线改 macOS 13 时 `target` 改 `safari16.4` |
| Playwright | 1.64.0 → 1.65.2（2026-12-01，Chromium 159 / WebKit 27.2，V） | 1.65 起操作等元素不是 `inert`（应用在用 `inert`） | **单独 PR 直接到 1.65.2**，带一整轮 e2e，不跟功能走 |
| Node | 26 → 26.14.0 LTS（V） | `fs.mkstemp`、`subprocess.timedOut` | CI 浮动版本自动跟上；测试脚本可用 `timedOut` 简化超时处理，不急 |
| GitHub Actions | `actions/*` 均已最新大版本（V） | — | **`mlugg/setup-zig@v2` 仍声明 node20（V）**，换成 `vercel-labs/setup-zig@v1`（node24，SDK 自己的 CI 在用）；5 处，单独提交 |
| Lichess 题库 | 2026-10-02 导出 → 2026-12-01（V） | 新题 | 可选刷新，走 `import-puzzles.mjs` 的现有流程 |
| Lichess 对局库 / chess-openings | 2026-08 / 3ba6b20 → 2026-11 / 48a8c0e（V，开局表只改了脚本） | — | 不动 |
| Syzygy（浏览器内） | — | 3–4 子 WDL 数百 KB（U） | 不做；残局营已有离线核对 |

---

## 4 · 26.0 的主题与候选

### 4.1 · 主题建议：「换地基」

**同一个应用，换一块能再撑一年的地基。** 用户看得见的变化少而准（第 4.3 节），主要工期花在：平台底线说实话、原生壳自持、首屏与骨架还账，最后在新地基上试接 Maia-2。

为什么是大版本：提 macOS 底线是对用户的破坏性变化（macOS 11/12 不再支持——即使它们现在很可能本来就跑不起来），值得一个大版本号去说清楚。

### 4.2 · 候选与取舍

| # | 做什么 | 规模 / 风险 | 用户看得见 | 进 26.0？ |
|---|---|---|---|---|
| A | 底线声明改 macOS 13；`esbuild` target 改 `safari16.4`；删 `@supports` 守卫与 `PARSE_TIME_DROPS` 登记册；设计约束 §4 容器查询一条重评 | 小 / 中（要在 macOS 13 上实测一次） | 低（老系统用户看得见：不再支持） | **是（M1）** |
| B | 原生壳自持：vendor 0.11.1 平台源码，CI 不再拉 npm SDK | 中 / 中 | 否 | **是（M1）** |
| C | WebView2 `IsNonClientRegionSupportEnabled` + CSS `app-region`；macOS 侧同一份标记 | 小 / 低 | 中（Windows 标题栏拖动更准） | **是（M1）** |
| D | COOP/COEP 跨源隔离实验（两个平台） | 小 / 实验 | 否（成了才有后续） | **是（M1，实验）** |
| E | 首屏还账：`openings.js` 按 v25-2 的三个前提迁出；目标余量 ≥ 20 KB，并把「线只降不升」写进测试 | 中 / 中（牵动开局题与复习） | 否 | **是（M2）** |
| F | `tally.js` 一本账收尾 + 今天页一致（review-24.0 L1 / L5） | 中 / 低 | **高** | **是（M2）** |
| G | 回合状态机最小切片；`app.js` 净减 ≥ 150 行 | 中 / 中高 | 否 | **是（M2）** |
| H | 截图门禁改握手；Windows 多选复现 | 小 / 低 | 否 | 是（M2） |
| I | Maia-2 ONNX spike（3.4） | 中 / 实验 | 否（spike） | **是（M3，不进发布件）** |
| J | Zig 0.17 + macOS 15 | 大 / 高 | 否 | **否**，27.0 再议 |
| K | 多线程 Stockfish / ORT | 中 | 高（复盘快） | 视 D 的结果，26.x |
| L | chess.js 1.x、Syzygy、WebGPU | — | — | **否** |
| M | Playwright 1.65.2、setup-zig 换源、题库刷新 | 小 | 否 | 是，各自单独 PR，不跟里程碑 |

### 4.3 · 用户看得见的部分（26.0 的发布说明大致会写什么）

- 计数处处一致：已解、今天、首答、成就是同一个数（F）。
- 今天页不再一边说「目标完成」一边让你「先清复习」，课程页打开的就是今天推荐的那课（F）。
- Windows 标题栏的拖动区域更准（C）。
- 支持的系统：macOS 13 及以上、Windows 10/11（A）。
- 若 D 成功：复盘明显变快（K，可能在 26.1）。

---

## 5 · 里程碑

| 里程碑 | 内容 | 门槛 | 能否单独发 |
|---|---|---|---|
| **M0 · 发布纪律** | 真机走 24.0–25.4 六节清单（约 1 小时，两台机器）；补一次真引擎走查（四遍新档案，同 review-24.0 §1）；`test-ladder` 跑一次（25.4 的守卫）；`deps-inventory.json` 按第 3 节更新 | 清单记进 `manual-check.md`；走查发现的问题分级 | 不发（修补走 25.4.x） |
| **M1 · 地基** | A、B、C、D；M 里的 setup-zig 换源 | macOS 13 真机启动；CI 不再拉 npm SDK；`sdk-diff` 绿；D 写出结论 | 否 |
| **M2 · 还账** | E、F、G、H | 首屏余量 ≥ 20 KB；`app.js` ≤ 4,450；六处计数单测相等 | **是，26.0.0 在这里发** |
| **M3 · 新能力 spike** | I（Maia-2）；若 D 成功，K 的原型 | 体积 / 延迟 / 一致率 / 阶梯单调性四个数 | spike 不进发布件；结论决定 26.x |

**明确不做**：新页面、新模式、Zig 0.17、chess.js 1.x、WebGPU / WebNN、换到 SDK 0.20。

**节奏建议**：M2 发布前必须有 M0 的真机记录；从 26.0 起，**发布流程里加一步「本版真机清单已走」的人工勾选**（release.yml 的 `workflow_dispatch` 加一个必填输入），不走就不让发——六节欠下来，说明靠自觉不够。

---

## 6 · 要你拍板的

1. **macOS 底线**：**a 26.0 明确声明 macOS 13（推荐）**——与 Zig 0.16 的实际底线一致，解锁 WebKit 16.4+ 与 wasm SIMD；b 保持声明 11，但在 M0 找一台 11/12 实测，跑不起来再改；c 直接 macOS 15（随 Zig 0.17，挡掉更多老机器）。
2. **原生壳**：**a 自持 0.11.1（vendor 平台源码，推荐）**；b 继续每次从 npm 拉 0.11.1，等上游。
3. **Maia-2**：**a M3 做 spike、看数据再定（推荐）**；b 直接列入 26.0 发布件；c 不碰，继续 Maia-1。另：若 spike 数据好，**安装包涨到 50–80 MB 能否接受？**
4. **26.0 主题**：**「换地基」（推荐）**，范围按 4.2 的「是」；还是你更想要一个以新功能为主的大版本（那 E、F、G 会继续往后拖）？
5. **发布闸门**：从 26.0 起，没走真机清单不能触发 release（推荐）？
6. **M0 的修补**：走查与真机发现的问题，走 25.4.x 小版本先发（推荐），还是攒进 26.0？

---

## 附录 · 原始记录

- 上游核对的原始报告与克隆在评估时的临时目录（`upstream-report.md`），没有进仓库；第 3 节已逐条转写并标注 V / U。
- 关键一手来源：`npm view @native-sdk/cli dist-tags time`（latest 0.11.1、next 0.20.0-next.5）；vercel-labs/native `next` 分支 `README.md`、`supported.md`、`updates.md`；Zig 0.16.0 / 0.17.0 发布说明与 0.17.1 `lib/std/Target.zig`；official-stockfish `sf_19` 发布说明、Makefile、`evaluate.h`；CSSLab/maia2 README（2026-12-02）、CSSLab/maia3 README、maia-platform-frontend 提交 ba43a8b；NuGet Microsoft.Web.WebView2 1.0.4370.26 的 `WebView2.h`；npm onnxruntime-web 1.31.1；caniuse / MDN BCD；Lichess `list.txt` 与题库 `Last-Modified`。
