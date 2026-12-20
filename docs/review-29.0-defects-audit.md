# 29.0.0 之后：缺陷核验与取舍记录（30.0 第一批）

一份大范围升级需求（开局工作流合一、教练归因、SRS、拟人对手、桌面集成、协议深链……）先拆开：**本批只做需求第六节「已知源码缺陷」里经源码复现属实的那些**，每一条都是先写一个在修复前会失败的测试，再修。其余各节另开 PR，理由见文末。

## 1. 逐条核验

| 条目 | 核验结论 | 处理 | 测试（修前红 → 修后绿） |
|---|---|---|---|
| `bridge.zig` `pathAllowed`：主目录后连续分隔符绕过 `Library`/`AppData` 拦截 | **属实**。`~//Library/x` 截出的第一段是空串，拿空串去比 `Library` | 取主目录后第一个**非空**分量 | `zig build test`：`/Users/me//Library/…`、`C:\Users\me\\AppData\…` 等 5 条 |
| `bridge.zig` `appdataCommit` 异常退出残留 `.tmp.*` | **属实**。写、同步、改名任一步失败都留下一个文件名各不相同的 tmp | 拆出 `commitFile`，未放到位就删掉 tmp | `zig build test`：用非空目录占住 `.bak` 位置逼改名失败，检查 tmp 不在、原数据不变 |
| `build.zig` macOS `os_version_min` 与 ObjC 参数、`Info.plist` 基线不一致 | **属实**：11.0 / 13.0 / 13.3 | Zig 目标改 13.0；`sdk-fork.json` B20 登记新增块；`real-gate.mjs` G5 连这一处一起读 | `test-chess` G5 |
| `sync.zig` 429 读响应体断流时丢失状态码与 `Retry-After` | **属实**：非 `EndOfStream` 的错误一律返回「无应答」，随后立刻重连 | `bodyBroke`：429 断流仍是 429，带着 `Retry-After` | `zig build test` |
| `sync.zig` 非数字（HTTP-date）`Retry-After` | **属实**：日期形式当作「没给」，1 秒后重试 | 按服务器自己的 `Date` 头算差值；没有 `Date` 就当作「超过肯等的时长」，不再催 | `zig build test`（含 RFC 9110 的示例日期换算） |
| `sync.zig` 超时计数受休眠抖动漂移 | **属实**：`waited += 20` 累加 3,000 次，每次休眠的超出都被丢掉 | 改为读 `.awake` 时钟的实际流逝 | 没有可注入的时钟，未单独加测；既有的截止时间测试全绿 |
| Windows 超 `MAX_PATH` 时单实例唤醒缓冲不足 | **属实**：`QueryFullProcessImageNameW` 用 260 宽字符缓冲，路径更长时调用失败，唤醒不了窗口 | 两个缓冲都改为 32,768（静态存储，不压栈） | `test-chess`（native-bridge 静态断言）；`zig build -Dplatform=windows -Dtarget=x86_64-windows` 交叉编译通过 |
| `motif.js` `exploitsPin` 漏判仍可沿牵制线移动的被牵制车/后 | **属实**：要求被牵制子「一步合法着都没有」 | 改为：几何上确实牵制，且它每个落点都会被白吃 | `test-explain` |
| `motif.js` `lineTargets` 未校验攻击子自身白送、后方子受保护 | **属实**：`Bc3` 被 `…bxc3`/`…Qxc3` 白吃仍叫「串击」；被「牵制」的后顺线吃掉没保护的象仍叫「牵制」 | 攻击子会被白吃就不报；串击后方子有保护、且不比攻击子值钱，就不报 | `test-explain`；`test-learning` 母题题量下限照旧通过 |
| `play-hint.js` 两步提示忽略 UCI 欠升变字符 | **不成立**：两处都是 `promotion: u[4] \|\| "q"` | 只加一条回归断言 | `test-coach-live` |
| `play-hint.js` 吃子安全性忽略子力价值差 | **属实**（第二处）：「躲开」只要落点能被吃就算不安全，有兵保护、只有后能吃的格子也算 | 与威胁判断用同一把尺子（`underThreat`） | `test-coach-live` |
| `game-controller.js` `chunk-eco` 未加载时误判开局谱着 | **属实** | 前 16 个半回合内先等开局表，最多 1.5 秒 | 需要真引擎的对局流程，未单独加测 |
| `game-controller.js` `coachCache` 满容量整表清空 | **属实** | `makeCoachCache`：最近最少使用淘汰 | `test-coach-live` |
| `game-controller.js` 缓存未命中阻塞应着 | **按设计**：不限时对局里，对手本来就要等判完这一步（两次各 120 ms 的搜索）才走，这是 21.0 T2 的约定；限时对局不等 | 不改 | — |
| `engine.js` `analyzeInfinite` 未复位 `foreignHash` | **属实但影响小**：下一次对局搜索多发一次 `Hash`，置换表被白清一次 | 实时分析设完选项后复位 | `test-engine` |
| `lessons-adv.js` 快速来回切课未清理旧超时 | **属实**（定位在 `trainer/lessons-adv.js` 的 `want()`）：3 → 5 → 3 时，第一次的等待替第二次要的 3 号课提前放弃 | 同时只留一个等待，换课或撤销时清掉 | `test-lessons-adv`（假计时器） |
| `library-ui.js` 初始化前清除全部数据，旧列表瞬时闪现 | **闪现不成立**：在 29.0 上实测（先迁入 IndexedDB 写好摘要，再拦住分块、清除、放行，逐帧记录），一帧旧棋都没出现，因为分块启动时会丢掉头记录已不再承认的摘要。**另一处属实**：清除没有把 `libComing` 归零，也没有重画，在分块到达前页面一直停在「正在读取」，不显示空库卡片 | `libComing` 归零并立即重画 | `test-library-e2e`：清除后立刻是空库卡片（修前红）；放行后旧棋一帧也不出现（作为回归钉住） |
| `pgn-parser.js` 固定 4096 字节窗口截断合法长标签 | **属实**：超过 4096 字节的标签报「malformed tag pair」 | 在全文上用粘性正则（`y`），不切片 | `test-pgn` |
| `pgn-parser.js` 64 字节着法窗口 | **不构成缺陷**：最长的合法 SAN 也就十来个字符 | 不改 | — |
| `pgn-parser.js` 大批量导入两次全量分词 | **属实但收益小**：分词在导入耗时里占比很小（12,000 局切分 148 ms），主要开销在逐步走子的合法性校验 | 本批不改，留给棋谱入口合一那一批一起评估 | — |
| `app.js` 继续拆分、`webview2_host.cpp` 整文件拷贝成本 | 属于重构，不是缺陷 | 本批不动 | — |

## 2. 指标

| | 29.0.0 | 本批 |
|---|---|---|
| 首屏 `bundle.js` | 770,189 B | 771,620 B（+1,431 B；预算 776,000 B） |
| `app.js` 行数 | 4,292 | 4,292 |
| 静态测试 | 24 个文件、4,525 条 ok | 25 个文件（新增 `test-coach-live.mjs`）、4,545 条 ok |
| Zig 测试（`-Dplatform=null`，本容器实跑） | 101 | 104 |

## 3. 需求其余各节为什么不在这一批

每一节都会改用户看得见的行为或标定体系，各自需要独立的验收与实测，不应和缺陷修复混在同一个 diff 里：

- **心智减法**（开局入口、棋谱入口三合一、设置页瘦身、复制与右键）：改信息架构，要和截图基线（`shots.mjs`）及 `test-layout-e2e` 一起改。
- **移位开局书、SRS**：存档格式要向前兼容，需要先定迁移方式。
- **教练局面归因、Maia 先验重加权**：前者要先用 coach-audit 的方法量出现在的归因覆盖率；后者会动 21 档等级分标定，必须重跑 `measure-human` / ladder。
- **深链、CLI、签名、DMG、真实采样**：要在 macOS / Windows 真机上验证，或需要外部录音与签名私钥。
