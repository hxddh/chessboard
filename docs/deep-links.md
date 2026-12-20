# chessboard: 链接、命令行与导出

给别的程序用的三个口子：**打开**（链接、命令行）和**导出**（复盘、诊断）。
都不联网，不经第三方；链接里的每一步都在本机走一遍，走不通就整条拒绝。

## 1. 链接

```
chessboard://open?fen=<FEN>&moves=<着法>&ply=<n>&arrows=<箭头>&view=<视图>
```

| 字段 | 含义 | 缺省 |
| --- | --- | --- |
| `fen` | 起始局面（百分号编码） | 标准开局 |
| `moves` | SAN 或 UCI，空格（`%20`）或逗号分隔，从起始局面依次走 | 无 |
| `ply` | 停在第几个半着：0 是起始局面，`end` 是最后 | 最后 |
| `arrows` | `e2e4,g1f3:r`——起止格，冒号后颜色 `g r y b` | 无（无颜色为绿） |
| `view` | `board`：摆上棋盘；`review`：摆上并跑一遍复盘 | `board` |

规则（`src/web/js/deeplink.js`，单测 `scripts/test-deeplink.mjs`）：

- 整条不超过 2048 字节；最多 600 步、16 个箭头；
- 不认识的字段、重复的字段、坏的百分号编码、不合法的 FEN（含缺王）、走不通的一步、
  越界的 `ply`、离盘或原地的箭头、别的视图——整条拒绝，棋盘不动，提示说出是哪一项；
- `+` 是 SAN 的将军，不是空格（自己解析查询串，不用 URLSearchParams）；
- 打开走的是与 .pgn 文件相同的导入：棋盘上有未下完的对局会先问；打开后可撤销、可保存、可复盘。

例：

```
chessboard://open?moves=e4%20e5%20Nf3%20Nc6%20Bb5&arrows=b5c6:r
chessboard://open?fen=8%2F8%2F8%2F4k3%2F8%2F8%2F4P3%2F4K3%20w%20-%20-%200%201&view=board
chessboard://open?moves=e2e4,e7e5,g1f3&ply=2&view=review
```

### 注册

- **macOS**：`scripts/add-pgn-doctype.sh` 在 Info.plist 写 `CFBundleURLTypes`（scheme `chessboard`），
  打包时执行。`open "chessboard://open?…"` 即可。应用收 `kAEGetURL`（`src/native/mac_chrome.m`）。
- **Windows**：zip 里的 `register-pgn.cmd` 同时登记 `.pgn` 与 `chessboard:`（HKCU，不要管理员）；
  `register-pgn.cmd /u` 撤销。浏览器或 `start chessboard://open?…` 会把链接作为参数交给 exe。

已经开着一个窗口时，第二次启动把链接写进 `open-queue.txt` 交给第一个窗口（与 .pgn 同一条路），
页面每 1.5 秒或回到前台时取。

## 2. 命令行（Windows）

```
chessboard.exe --fen="<FEN>" --moves="e4 e5 Nf3" --ply=2 --arrows=g1f3:g --view=board
chessboard.exe --pgn=C:\games\club.pgn
chessboard.exe C:\games\club.pgn
```

`--fen= --moves= --ply= --arrows= --view=` 由 `src/main.zig` 拼成一条上面的链接
（`bridge.zig launchLink`，百分号编码），检查与打开同上。`--pgn=<文件>` 等同于把文件作为参数
（只认 `.pgn`，规则同双击打开）。不认识的 `--xxx` 忽略。

## 3. 导出

### 复盘（「更多」里的「导出复盘文字 / 导出复盘数据」）

- **JSON**（`*.review.json`）：`format: "chessboard.review"`, `version: 1`。
  `tags`（PGN 标签 + 开局 ECO/名）、`startFen`、`accuracy {w,b}`、`mistakes`（? / ?? 的半着号）、
  `moves[]`：`ply, moveNo, side, san, fenBefore, grade, evalBefore, evalAfter, best, why`，
  以及 `trainingPgn`。评估单位是厘兵、白方视角，杀棋记为 ±(10000 − 10·n)。
  缺的事实是 `null`，从不猜。`why` 是复盘里那句解释（教练只在能证明时才说，见
  `docs/review-30.0-coach.md`）。
- **Markdown**（`*.review.md`）：对局、准确率、每个错着（评估前后、更好的一步、原因）、
  全部着法表，末尾是训练 PGN。
- **训练 PGN**：每个错着一局，`[SetUp "1"] [FEN …]` 从走错之前的局面开始，唯一的一步是更好的那步，
  原因作注释。存成 `.pgn` 拖回窗口（或「导入」进棋谱库、开局谱），就变成练习。
  这是给外部程序（包括代理）的回路：读 JSON，挑选或改写，写回 PGN。

### 诊断（我的 · 诊断「导出文字 / 导出数据」）

- **JSON**：`format: "chessboard.diagnosis"`, `version: 1`；`diagnosis` 是 `library.js diagnose()`
  的原样输出（局数、战绩、准确率、三阶段 ACPL 与失误率、母题、开局、失误高峰），`strengths` 是强项/弱项。
- **Markdown**：页面上显示的那些句子与行，原样。

格式变化时 `version` 加一；读者先看 `format` 与 `version`。
