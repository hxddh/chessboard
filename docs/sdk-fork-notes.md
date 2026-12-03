# 与 SDK 上游的差异（runner.zig、build.zig）

v8-2-plan F2。这个仓库有两份从 Native SDK 抄来、再自己改过的文件，外加一份原样抄来的：

**26.0 起（B，`review-25.4-and-v26-plan.md` §3.1、已定第 2 条）SDK 归我们自己维护。** 0.11.1 里这个应用编译到的源码原样 vendor 在 `third_party/native-sdk/`（它的 README 写了版本、npm 包的 integrity、挑了哪些文件、怎么更新；`SHA256SUMS` 逐个钉住），`build.zig` 默认就编它，CI 不再从 npm 拉 SDK。这份副本**一个字节都不改**：它就是下面各份 fork 对照的「上游」。要改原生壳，改的是下表里的 fork（或新开一份），登记在这里——不是去改 `third_party/native-sdk/`。

| 我们的 | 上游（`third_party/native-sdk/` 里同一路径） | 关系 |
|---|---|---|
| `src/runner.zig` | `src/app_runner/root.zig` | 0.1.0 时分叉，之后手动跟 |
| `build.zig` | `build/app.zig` | 手抄本，只留这个应用用得到的 |
| `src/window_placement.zig` | `src/app_runner/window_placement.zig` | 8.2 M4 起原样抄入（runner.zig 的恢复窗口要它，见 R15），登记表里没有差异 |
| `src/native/webview2_host.cpp` | `src/platform/windows/webview2_host.cpp` | 24.0 起抄入：关 DevTools（B16）；25.4 起新窗口请求按导航策略处理、桥消息读不到来源就丢弃（B17）；26.0 起页面 CSS 声明拖动区（B18）、跨源隔离实验的响应头（B19） |

每次升 SDK 都要拿新上游和这几份文件对 diff。0.8.0 就栽在这里：上游多编了一个源文件（`gpu_surface_renderer.cpp`），手抄本没跟上，Windows 构建链接失败（`release.yml` 的注释）。直接看 diff 是 174 块、三千多行，几乎全是有意的，真正要看的那几行淹在里面。

所以现在：

- **`docs/sdk-fork.json`** 登记每一处已知差异：上游原文、我们的文本、前后几行上游原文作锚点。按内容找位置，不按行号，上游在别处加减行不影响。
- **本文**按组说明每处差异为什么存在。每组一个编号（R01…、B01…），JSON 里每一块都标着它属于哪一组。
- **`scripts/sdk-diff.mjs`** 把登记过的差异套到上游文件上，再和我们的文件比。剩下的就是没登记的：上游的新改动，或者我们自己没登记的改动。
  - 登记过的差异如果在上游找不到原文（上游改了我们分叉的那一段），也会报出来，并给出那段上游原文前后的变化。
  - 全部登记时什么也不打印，退出码 0；有没登记的，打印出来，退出码 1；找不到 SDK 文件，退出码 2。

## 怎么用

```sh
node scripts/sdk-diff.mjs                 # 默认对照 vendor 的 third_party/native-sdk（26.0 起）
node scripts/sdk-diff.mjs <SDK 目录>      # 别的 SDK 仓库或 npm 包；也可设 NATIVE_SDK_PATH / SDK_PATH
node scripts/sdk-diff.mjs <SDK 目录> --suggest   # 另外把每个没登记的块打印成可粘贴的登记项
```

- 对 0.11.1（我们钉的版本，23.0 起；26.0 起就是 vendor 的那份）输出为空。
- `test:static`（`test-sdk-diff.mjs`）不带参数跑它一遍，`checks.yml` 的 zig 作业也跑，所以登记表和 vendor 的 SDK 不会悄悄脱节。
- `scripts/test-sdk-diff.mjs`（`test:static`，离线）：
  - `third_party/native-sdk/` 每个文件与 `SHA256SUMS` 相符、没有多出没列的文件，版本与登记表的 `sdk` 相同；不带参数的 `sdk-diff` 对它为空；
  - 从我们的文件和登记表反推出上游原文，与 vendor 的上游逐字节相同，确认跑一遍为空；
  - 再往反推出的上游里加一行，确认恰好报出那一块；
  - 改掉登记过的一行上游原文，确认报出是哪一组；
  - 本文缺了一组的说明时，确认会报出来。

## 升 SDK 的做法

23.0 从 0.10.1 升到 0.11.1 时是这样做的：0.11.1 的上游文件长了不少（TypeScript 视图、`-Dwebview-inspect` 等），30 条登记过的差异因为锚点上下文变了而不再匹配，另有 26 处新块。它们没有逐条手改，而是拿新上游直接和我们的文件重新 diff、每一块按旧登记里覆盖它的那一组归组（新出现的上游块归到它所在区域的组），之后 `sdk-diff` 为空、`test-sdk-diff` 能从我们的文件加登记表逐字节还原 0.11.1 的上游。下面这套步骤仍然适用于小版本。

1. 按 `third_party/native-sdk/README.md`「Updating」把新版 vendor 进来（`npm pack` 到空目录、解开，`node scripts/vendor-native-sdk.mjs <包目录>`；包里的东西一样都不运行），跑 `node scripts/sdk-diff.mjs`。
2. 每一个报出来的块，二选一：
   - **采纳**：把上游的改动抄进 `runner.zig` / `build.zig`。抄完这一块就不再报。
   - **不采纳**：用 `--suggest` 打印出登记项，粘进 `docs/sdk-fork.json`，填上所属的组（或新开一组），并在本文写明理由。
3. 「登记过的差异不再匹配」：说明上游改了我们分叉的地方。看它给出的上游前后变化，决定跟不跟。跟完以后，把那一项的 `up` / `before` / `after` 改成新上游的原文。
4. 把 `docs/sdk-fork.json` 的 `sdk` 改成新版本号，直到脚本输出为空。
5. `manifest-check.mjs --sdk` 和双平台构建照旧要绿。这个脚本只管这两个文件，不管 SDK 其余部分。

## 三类差异

- **ours**：我们有意改的，理由写在下面。
- **unused**：上游有、这个应用用不到的功能，整段不抄。理由是「清单没声明、代码不调用」。
- **lag**：分叉之后上游又改了，我们还没跟。
  - 不是有意保留的，是已知的欠账。
  - 每一条都写了影响，以及下次升级时的建议。
  - 登记它们是为了让脚本的输出只剩真正的新东西，不是认可它们。

## src/runner.zig ↔ src/app_runner/root.zig

| 组 | 类 | 内容与理由 |
|---|---|---|
| R01 | unused | **记录库、SQLite、钥匙串、文件访问根目录**。<br>上游按 app.zon 的 `capabilities` 在 comptime 决定开不开 `RecordStore` / `RelationalStore` / 凭据，并给 `file_access` 算出应用目录。<br>我们的清单不声明 `store` / `sqlite` / `credentials`，存档走自己的 `chess.appdata*`（v7-plan §7.1），所以这些分支、`relational_migrations` 导入和 `resolved_options` 都不抄。 |
| R02 | unused | **会话录制与回放**（`NATIVE_SDK_SESSION_RECORD/REPLAY`）、**启动计时**（`launch_timing.lap`）。<br>这些是 SDK 的确定性回放与性能诊断工具，服务于画布应用。我们是 WebView 应用，用不上。<br>同一块里有我们加的 `publishRuntime`（R07）。 |
| R03 | lag | **平台对象的分配**。<br>上游 0.10 起用 `createWithOptions` 在堆上建平台包装、`destroy` 按闩锁释放：工作线程的 channel wake 拿着包装的地址，被放弃的 wake 可能在栈帧退出后才执行。我们还是栈上的 `initWithOptions` / `deinit`。<br>影响：我们自己的异步桥（v8-1-plan N1）在 `onStop` 里先 `close()`，等进行中的 wake 返回（有上限）；`main()` 在有工作线程未归时直接 `exit`。这条路径已经防住了。剩下的风险只在 SDK 自己的 channel wake 上，我们不用那条路。<br>建议：下次升级时照上游改（0.11.1 在这里与 0.10.1 相同）。 |
| R04 | lag | **trace 过滤**。<br>我们：在 `StdoutTraceSink` 里过滤，写进日志文件的不过滤；`-Dtrace=events`（默认）时什么都打。<br>上游：`FilteredTraceSink` 包住扇出后的全部输出；events 档只留 `runtime.event`。<br>影响：开发时 stdout 更吵，发布件不受影响。<br>建议：下次升级时跟上游（0.11.1 未变）。 |
| R05 | lag | **Runtime 的三项设置**：<br>· `max_image_pixel_bytes`：读 app.zon `images`，我们没有这一段，取 Runtime 默认值，和上游不声明时相同；<br>· `gpu_surface_frame_diagnostics = false`：我们不传，Runtime 默认 true，但我们没有 gpu_surface 视图，无影响；<br>· 退出时 `runtime.deinit()`：归还字体和媒体纹理，我们不调用。进程随即退出，只少一次释放。<br>上游另有 `pub const app_assets`，我们不用。<br>建议：下次升级时跟上游，代价很小（0.11.1 未变）。 |
| R06 | ours | **安全策略从 app.zon 读**：`.security` / `.permissions`，以及外链放行列表。`RunOptions.security` 是可空的，null 表示用清单。<br>同时在 exe 里滤掉 `http://` 开发 origin，除非 `-Ddev-origins`（v6-plan D6）。<br>1.20 之前 main.zig 手写一份 origin 列表，和清单两份并存。<br>`manifest-check.mjs` 第 2 节守着「不许传空字面量盖掉清单」。 |
| R07 | ours | **`RunOptions.runtime_slot`**（v8-1-plan N2）。<br>桥处理函数拿不到 Runtime，而 `chess.openPgn` / `chess.saveText` 要用它在原生侧弹文件对话框。runner 在 `run` 之前把 Runtime 填进这个槽，结束时清空。 |
| R08 | ours | **只有注释与字段顺序不同**。<br>`AppInfo` 里 `declares_tray`、`dock_visible`、更新源三项写了我们为什么接上，23.0 起 `webview_inspection` 也多一段注释（字段本身与上游逐字相同）；`icon_path` 的上游注释没抄。行为与上游相同。 |
| R09 | ours | **窗口标题跟启动语言**（Q1.6）。<br>调用处给的 `window_title` 是启动语言的标题；app.zon 的 `.title` 是中文的。Runtime 初始化后没有改标题的接口，所以在这里覆盖第一个窗口的标题。 |
| R10 | unused | **场景优先应用的 `.shell` 启动窗口**。<br>上游从 `.shell.windows[0]` 读启动窗口的外观，以及 `RunOptions` 里直接给的 `default_frame` / `restore_*` / `initial_placement`。另外还有主题包 `theme` / `theme_accent`。<br>我们的窗口全部来自 app.zon `.windows`，没有 `.shell`，也不用画布主题，所以这几段都不抄。 |
| R11 | lag | **窗口 `.show`**。<br>我们读 app.zon 窗口的 `show` 键（`immediate` / `on_first_present`）；上游 0.10.1 读 `initially_hidden`（布尔）。app.zon 两者都没写，结果都是 immediate。<br>同一块里有我们给 `initial_placement` 和 0.6.2 新字段写的注释。<br>建议：下次升级时改成上游的键名，`manifest-check` 会检查键名有人读（0.11.1 仍读 `initially_hidden`）。 |
| R12 | ours | **`MenuStorage` / `fromManifest` 是 pub**（Q1.6）。<br>非中文启动语言时，main.zig 要据此做一份本地化菜单；它的测试也要拿清单菜单和翻译表对照。 |
| R13 | lag | **辅助函数的先后顺序与措辞**。分叉时的旧排版，没有跟上游重排。<br>`windowLabel` 等函数位置不同、几处注释措辞不同，`manifestStringField` 没有上游的 null 分支（app.zon 没有写 null 的字符串字段）。<br>`dock_visible` 的编译期报错是我们改成中文的。<br>行为相同。 |
| R14 | ours | **上游自己的两个测试不抄**。它们断言的是 SDK 测试用清单里的值（`example.com` 的更新源、`app.refresh` 命令）；拿我们的 app.zon 编译会失败。<br>web 层的三个判断（`manifestHasWebContent` / `manifestWebDeclaration` / `webLayerEnabled` 与编译期检查）放在文件末尾，内容与上游相同，注释略短。 |
| R15 | ours | **恢复窗口位置**（8.2 M4 起照上游；F2 登记时是 lag）。<br>上游：`window_placement.applySavedWindow` 换上保存的 frame，同时把 `initial_placement` 标成 `.restored`。8.1 及以前我们只换 frame，`initial_placement` 留在 `.default`。<br>8.1 实际表现：SDK 的 `AppInfo.inferLegacyExplicitOrigin` 把原点不为 (0,0) 的 `.default` 当成写死的位置（`.explicit`），所以位置多半是碰巧回来的；保存在 (0,0) 的窗口仍是 `.default`，macOS 主机把它居中到主屏（`appkit_host.m` 的 `centerOnPrimary`）。F2 登记时写的「每次都居中」漏看了这层推断。另外 `.explicit` 与 `.restored` 在 macOS 上换算外框、夹进屏幕的方式不同（后者按最终标题栏换算），只有走 `.restored` 才是上游测过的那条路。<br>现在：`prepareStateStore` 与上游逐行相同，`window_placement.zig` 原样抄入（`files` 里第三对，`sdk-diff` 同样盯着）。剩下的差异只有文件末尾我们自己的测试：用 null 平台走一遍「首次启动 → 保存 → 再启动」，断言主机拿到 `.restored`（原点 (140,90) 与 (0,0) 各一次），并顺带跑 `window_placement.zig` 自带的测试。修之前这条测试是红的（拿到 `.explicit`）。<br>真机核对：`docs/manual-check.md`「8.2 真机路线（30 分钟）」macOS 第 6 步（X1）。 |
| R16 | ours | **`pub const automation_build`**（8.2 M4 评审修正）。<br>应用模块（main.zig 及其拆出的文件）没有 `build_options`，`-Dautomation` 只到 runner。automation 驱动的两个接缝（`CHESS_SELFTEST_SCENARIO`、`CHESS_SYNC_BASE`，bridge.zig `seamsOpen`）要在编译期就随它关掉：发布件不带 automation，什么环境变量都打不开；普通自检（只设 `CHESS_SELFTEST=1`）照旧。<br>放在 runner 里转出一行，build.zig 不用动。<br>11.0 W 在同一处加了 `pub const mac_shell`：`-Dplatform=null` 在 Mac 上构建时 OS 仍是 macOS，但 `build.zig` 只在 macOS 平台分支编译 `mac_chrome.m`，所以 main.zig / chrome.zig 按平台而不是按 OS 决定是否调用它。<br>12.0 N 同样加了 `pub const win_shell`，给 chrome.zig 决定是否调用 `win_chrome.c`。 |

## build.zig ↔ build/app.zig

| 组 | 类 | 内容与理由 |
|---|---|---|
| B01 | ours | **SDK 按路径引用**。<br>`-Dnative-sdk-path` 加上 `nativeSdkPath()`。上游 `build/app.zig` 是给 zig 包依赖用的，用 `dep.path()`。<br>两种写法引用的是同一批源文件。`manifest-check.mjs --sdk` 逐个核对平台源文件、系统库、框架都在。<br>26.0 B：默认路径从 npm 全局安装的 `@native-sdk/cli` 换成 vendor 的 `third_party/native-sdk`；`sdkRoot()` 把相对路径按 build.zig 所在目录解析成绝对路径（不随 `zig build` 的当前目录走），`zig build package` 交给 CLI 的 `NATIVE_SDK_PATH` 与 `zig build run` 的 WebView2Loader 目录都用这个绝对路径（原来对绝对路径再 `pathFromRoot` 一次是错的，只是 CI 从不走这两步）。 |
| B02 | ours | **一个应用自己的 `build()`**。<br>上游是给别的应用调用的构建库：`addApp` / `addAppArtifacts` / `addMobileLib`，还有 `native test` 的分析对象、`model-contract`、`appModule`。我们直接写一个 `build()`，模块装配只有 runner 与 main 两个。<br>上游文件头的说明与几个 import 也随之不要。 |
| B03 | unused | **TypeScript core、服务进程、移动端库、终端会话、SQLite 源码**。<br>上游按应用目录里有没有 `src/core.ts` 等决定编译 TypeScript core、ScriptC 运行时、服务进程归档、iOS/Android 库、ghostty 终端，以及 `sqlite3.c`。<br>这个应用一样都没有。 |
| B04 | ours | **`PlatformOption` 的 `null` 写成 `@"null"`**。抄写时的写法，两者在 Zig 0.16 里等价。 |
| B05 | ours | **构建选项**：<br>· `-Dmanifest`：macOS 用派生清单，只多 `close_policy`；<br>· `-Dcross-origin-isolation`（26.0 D）：选项本身登记在 B19，传进 `BuildOptionValues` / `buildOptionsModule` 与两处 `linkPlatform` 调用的那几行落在本组和 B02 / B06 原来的块里；<br>· `-Ddev-origins`：见 R06；<br>· `-Dpackage-target`；<br>· `-Dwebview-inspect`（23.0，照上游 0.11 #690）：`?bool`，不给时跟 exe 的构建模式（Debug 开、ReleaseFast 关），我们多写了一段注释；<br>· `BuildOptionValues` / `buildOptionsModule`：开发 exe 与打包 exe 各一份，只差 `dev_origins`；<br>· `optimizeMode` 让 run/dev 默认 Debug、package 默认 ReleaseFast。 |
| B06 | ours | **`frontend-build` / `dev` / `package` 步骤**。<br>`frontend/dist` 由 `scripts/sync-dist.mjs` 从 `src/web` 同步（D12）；`zig build dev` 走 `native dev`；`zig build package` 走 `native package`，并把同一个 SDK 路径传给 CLI。<br>上游对应的是服务进程安装与 TypeScript 测试模块。 |
| B07 | lag | **链接搜索路径的位置**。<br>（`linkPlatform` 的签名在本组的块里：24.0 多了 `inspect`，26.0 多了 `coi`，见 B16 / B19。）<br>上游把框架路径、库路径、rpath 抽进 `addPlatformLinkSearchPaths`，好让 TypeScript 应用的缓存对象与最终链接共用。我们写在 `linkPlatform` 里，内容相同。<br>同一块里，`linkPlatform` 上方关于 `-fno-sanitize=builtin` 的说明我们没抄（只是注释，标志本身两边一样）。 |
| B08 | ours | **只有注释不同**。<br>为什么链 CoreMedia / ScreenCaptureKit / CoreVideo、iphlpapi / ws2_32 / advapi32、Direct2D / DirectWrite，Windows 子系统，WebKitGTK / WebView2 存根。我们的注释写的是这个应用为什么也要链它们，上游的写的是功能。 |
| B09 | ours | **Windows exe 嵌入 SDK 的应用清单**（8.2 M4 起照上游；F2 登记时是 lag）。<br>`exe.win32_manifest = assets/native-sdk.manifest`：那份清单声明通用控件 v6 和「按显示器 DPI 感知（PerMonitorV2，旧系统退到 `dpiAware true/pm`）」。8.1 及以前没有它，进程对 DPI 不感知，缩放不是 100% 的显示器上 Windows 把整个窗口按位图拉伸，文字和棋盘发虚；原生消息框也是旧样式。<br>现在：注释与上游逐字相同，差异只剩 SDK 路径的写法（`nativeSdkPath(…)` 对 `dep.path(…)`，同 B01）。交叉编译的 PE 里多了一个 `.rsrc` 节，只有一项 `RT_MANIFEST` #1（1,752 字节，与 SDK 文件逐字节相同）；修之前 exe 没有资源目录，图标随包放在旁边（`native package` 的 `app-icon.ico`），不在 exe 里，所以没有图标、版本信息可被挤掉。<br>`manifest-check.mjs --sdk` 加了一条：SDK 的 `build/app.zig` 嵌的清单文件，我们也得嵌。<br>真机核对：`docs/manual-check.md`「8.2 真机路线（30 分钟）」Windows 第 6 步（X2）。 |
| B10 | ours | **CEF 的复制与检查脚本**：排版不同，macOS 缺件时多打印几行提示。我们不用 Chromium 引擎，这几段只在 `-Dweb-engine=chromium` 时生效。 |
| B11 | ours | **从 app.zon 推断 web 层**。<br>我们用一个只读 web 相关字段的精简解析（`@embedFile("app.zon")`），自己写 `resolveWebLayer` / `parseWebEngine` / `parseWebLayer`。<br>上游用 `web_layer_contract`，并顺带读权限、`persist`、服务包、图片预算、更新开关等，那些只服务于 B03 和 R05 里我们没有的功能。<br>上游「更新与 Chromium 引擎不能同时开」的配置期检查也在这一组：我们两者都没开。 |
| B12 | lag | **x86_64 强制 LLVM 后端**（`useLlvmWorkaround`）。<br>Zig 0.16 的自研 x86_64 后端会错编 SysV 调用约定里浮点参数多的 C 函数，只影响 x86_64 的 Debug 构建。我们的发布件是 ReleaseFast（本来就走 LLVM）；Windows 是另一套调用约定；macOS 发布件是 arm64。<br>影响：只可能出现在 x86_64 Linux/macOS 的 Debug 开发构建上。<br>建议：下次升级时照抄（一行；0.11.1 的函数体逐字相同）。 |
| B13 | ours | **`zig build test` 另跑 runner 模块的测试**（8.2 M4）。<br>`src/runner.zig` 是独立模块（`runner_mod`），应用的测试二进制以 `main.zig` 为根，从来不跑它里面的测试。R15 的测试与 `window_placement.zig` 自带的测试要在 runner 模块里才拿得到 `prepareStateStore`，所以加一个以 `runner_mod` 为根的测试。上游对应的是 `native test` 的分析对象，见 B05。 |
| B14 | ours | **应用自己的 macOS 窗口外壳**（11.0 W）。<br>SDK 0.10.1 的拖动区只给它自己的画布控件用，WKWebView 盖住标题栏后网页里无法声明可拖动区域。`src/native/mac_chrome.m` 由我们自己编译（只在 macOS 分支，带 `-fobjc-arc`），链 WebKit：标题栏透明、内容通到顶，WebView 上方一条 28 pt 的原生拖动条，窗口外观跟主题（`chess.setChrome`）。<br>上游没有对应的东西；SDK 哪天有了网页拖动区，就整组删掉、改用 SDK 的。 |
| B15 | ours | **应用自己的 Windows 窗口外壳**（12.0 N）。<br>SDK 的 Windows 主机（0.10.1、0.11.1 相同）只让标准标题栏**跟随系统**的深浅（`applyStandardTitlebarColorScheme` 写 immersive dark mode），应用不能自己指定，也没有 Mica：系统是浅色时，深色主题（木、夜）下标题栏是一条亮边。注意系统切换深浅色时 SDK 会重写这个属性，盖掉我们按棋盘主题设的值，直到下一次 `chess.setChrome`。`src/native/win_chrome.c` 由我们自己编译（只在 Windows 分支），`chess.setChrome` 时把本进程的顶层窗口设成 immersive dark mode（跟主题明暗），并在 Windows 11 上把系统背景设成 Mica；dwmapi 运行时加载，不加链接依赖，Windows 10 上 Mica 那一步失败就跳过。<br>上游哪天有了窗口外观的接口，就整组删掉、改用 SDK 的。 |
| B20 | ours | **macOS 底线 13.0**（26.0 A，`review-25.4-and-v26-plan.md` §3.6，owner 已定 1）。<br>`linkPlatform` 里 AppKit 主机（`.system`）与 CEF 主机（`.chromium`）两处编译参数的 `-mmacosx-version-min=11.0` 改成 13.0，与 Zig 0.16 std 的实际底线一致；上游 0.11.1 仍写 11.0。我们自己的 `mac_chrome.m`（B14）同一处参数也是 13.0，算在 B14 里；ScreenCaptureKit 弱链接旁的注释改写算在 B08。启动底线（`LSMinimumSystemVersion` 13.3）不在这份文件里，在 `scripts/add-pgn-doctype.sh`，`real-gate.mjs` G5 把三者绑在一起。 |

## src/native/webview2_host.cpp ↔ src/platform/windows/webview2_host.cpp

| 组 | 类 | 内容与理由 |
|---|---|---|
| B16 | ours | **WebView2 主机的副本：没有检查能力的构建关掉 DevTools**（24.0，`review-23.0-and-v24-plan.md` §2.2）。<br>SDK 0.11 的 `webview_inspection`（#690）只接进了 macOS 主机；Windows 主机从不碰 `ICoreWebView2Settings`，WebView2 的默认是 DevTools 开，所以 23.0 及以前的 Windows 发布件按 F12 就能打开 DevTools、改页面和存档。<br>我们编译这份副本而不是 SDK 的：`get_CoreWebView2` 之后多一段 `put_AreDevToolsEnabled(FALSE)`，用 `#ifndef CHESS_WEBVIEW_INSPECTION` 包住；`build.zig` 的 `linkPlatform` 多一个 `inspect` 参数（与 runner 的 `webview_inspection` 同一规则：`-Dwebview-inspect`，不给时 Debug 开、发布关），开时传这个宏。文件头加了出处与 Apache-2.0 说明。`"gpu_surface_renderer.h"` 仍从 SDK 目录取（加了一条 include 路径）。<br>`build.zig` 里对应的三行改动登记在它们原来所在的组里（linkPlatform 的签名与两处调用、编译这份副本的那一行）。<br>上游哪天让 `webview_inspection` 也管 WebView2，就整组删掉、改回编译 SDK 的文件。<br>真机核对：`docs/manual-check.md`「24.0 真机核对」。 |
| B17 | ours | **新窗口请求按导航策略处理；桥消息读不到来源就丢弃**（25.4，评审 25.3 §3）。<br>上游只挂了 `NavigationStarting`：`window.open`、`target=_blank`、中键点链接走的是 `NewWindowRequested`，没人处理时 WebView2 自己开一个弹窗，绕过 `allowed_origins` / `external_links`。我们多挂一个 `add_NewWindowRequested`（`ICoreWebView2NewWindowRequestedEventHandler` 的 IID 照 `WebView2.h` 补在那排 GUID 后面，`WebView2HandlerIid` 多一个特化）：一律 `put_Handled(TRUE)`、不给 `NewWindow`，所以永远不出弹窗；只有 `external_links` 是 `open` 且网址在允许列表里时才交给系统浏览器，与 `NavigationStarting` 的写法一致。`app.zon` 是 `deny`，所以什么也不开。<br>`WebMessageReceived` 里上游先把来源设成 `"zero://inline"`，`get_Source` 失败才不改它——而 `zero://inline` 在我们的 `allowed_origins` 里，读不到来源反倒成了最受信任的来源。改成读不到就丢掉这条消息（fail closed）。<br>上游哪天自己处理了新窗口、或 `get_Source` 失败不再落到受信来源，就删掉对应的块。<br>真机核对：`docs/manual-check.md`「25.4 真机核对」。 |

## 26.0 加的两组（WebView2 主机与跨源隔离）

| 组 | 类 | 内容与理由 |
|---|---|---|
| B18 | ours | **页面用 CSS 声明拖动区**（26.0 C，评估 §3.3）。<br>`get_CoreWebView2` 之后、关 DevTools 那段（B16）的后面，向 `ICoreWebView2Settings` 要 `ICoreWebView2Settings9`（IID 照 `WebView2.h` 补在 B17 那排 GUID 后面），拿到就 `put_IsNonClientRegionSupportEnabled(TRUE)`：页面上 `app-region: drag` 的地方由 WebView2 当成标题栏——拖动窗口、双击最大化、右键系统菜单；`no-drag` 从中挖掉。运行时太旧、没有这个接口就什么也不做，页面的标记被忽略，和 25.x 一样只有系统标题栏能拖。vendor 的 WebView2 头文件（1.0.2903.40）里有这个接口，没有另外声明。<br>和 SDK 自己的 `WM_NCHITTEST` 不冲突：那一套只管画布标记（`hidden_titlebar` / 无边框窗口），我们的窗口是系统标题栏，它不介入；它照旧是那类窗口的答案。<br>页面一侧（`styles.css` 窄屏一段）：窄屏（≤ 820px）时顶部导航那一行（`.rail`）是 drag，导航按钮和可能盖到那一行的东西（面板、页面、toast、存储提示、对话框、着法菜单）是 no-drag——Chromium 按文档顺序把后来的 no-drag 从前面的 drag 里挖掉，盖在上面却没标的元素会在那一行里点不到。宽屏没有自己的标题栏，不标。WKWebView 不认这个属性；Mac 的拖动条是原生的（B14）。<br>真机核对：`docs/manual-check.md`「26.0 真机核对」。 |
| B19 | ours | **跨源隔离（COOP/COEP）实验**（26.0 D，评估 §3.3：没有一手资料说自定义协议加响应头能不能让页面 `crossOriginIsolated`，只能试）。<br>`-Dcross-origin-isolation`（默认关，B05 的选项）打开时：Windows 主机的 `webResourceResponse` 给每个应答多加 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`（`CHESS_CROSS_ORIGIN_ISOLATION` 宏，和 B16 的宏同一种传法）；macOS 的 SDK 文件一个字不改——`mac_chrome.m` 在 `main.zig` 启动时把 SDK 的 `NativeSdkAssetSchemeHandler -webView:startURLSchemeTask:` 包一层，交给它一个替身任务，把它给出的无头 `NSURLResponse` 换成带这两个头的 `NSHTTPURLResponse`（200、类型与长度不变）。`runner.zig` 为此多转出一个 `cross_origin_isolation`（R16 同一处）。<br>只有 CI 的两个 automation 构建打开；`rep-seed` 场景把页面的 `crossOriginIsolated`、`typeof SharedArrayBuffer`、`isSecureContext`、`origin` 写进报告，驱动程序打印成 note、写进作业摘要，不判对错，应用里没有任何东西依赖它。结论记进 `docs/manual-check.md`「26.0 真机核对」。成了，26.x 再评估多线程引擎（评估 §3.5 / K）；不成就删掉这一组。<br>**结果（2026-12-03，PR #145 的 CI）**：Windows（WebView2，origin `https://native-sdk-app.localhost`）`crossOriginIsolated=true`、`SharedArrayBuffer` 可用；macOS（WKWebView，`zero://app`）`crossOriginIsolated=false`、没有 `SharedArrayBuffer`——方案处理器给的头不起作用。Windows 打开后，紧接着的重启场景 `rep-index` 页面 180 秒一份报告都没有，连续两次（run 47064283805），所以 Windows 的 automation 构建先关掉；关掉后同一场景通过（run 47074808121），挂起确实是 COEP 引起的，机制待查；macOS 的留着（不生效，但编译和包装那一层都跑得到）。多线程只在 Windows 可行，26.x 若要做得先查清这个挂起。 |

## 数字（登记于 0.11.1）

- **36 组、193 块**：ours 25 组、unused 4 组、lag 7 组（26.0 加了 B18、B19、B20；25.4 加了 B17；24.0 加了 B16；23.0 按 0.11.1 重新切块；0.10.1 时是 31 组 177 块）。块数以 `test-sdk-diff` 的输出为准。
- **runner.zig**：16 组，96 块，上游 1,424 行对我们 907 行。
- **build.zig**：17 组，上游 3,191 行对我们 812 行。
- **window_placement.zig**：没有差异。
- **webview2_host.cpp**：4 组（B16–B19），10 块，上游 8,095 行，我们 8,177 行。
- 23.0 唯一采纳的上游改动是 `webview_inspection`（#690）：`build.zig` 的 `-Dwebview-inspect`（B05）与 `runner.zig` appInfo 的同名字段（R08 只登记我们多写的那段注释）。0.10.1 的 macOS 主机无条件打开 WKWebView 的检查器，所以 22.0 及以前的发布件都能被检查；0.11.1 默认关，跟 exe 的构建模式走。
