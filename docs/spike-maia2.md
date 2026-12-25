# Maia-2 spike（26.0 M3 · I）

> 37.0 注：换成了 Maia-3 5M（docs/v37-0-plan.md），`scripts/spike/maia2/` 已从仓库移除，脚本在 v36.0.0 的标签里；Maia-1 的权重也不再随仓库。

依据 `docs/review-25.4-and-v26-plan.md` §3.4 与 §5 M3：Maia-2 转 ONNX、onnxruntime-web 单线程 wasm、在现有 `human/` 接口后面接一个后端，量四个数——包体积、每步延迟、与 Maia-1 五档的着法一致率、等级分阶梯的单调性。**spike 不进发布件**：没有改 `src/web/js/*`、`bundle.mjs` 的分块表和工作流；脚本在 `scripts/spike/maia2/`，权重、ONNX、wasm 都不进仓库（第 1 节记了大小、sha256 和来源）。

V = 本次亲手核实；U = 未核实。日期 2026-12-03。

## 0 · 结论先行

| 量 | 结果 |
|---|---|
| **体积** | fp32 ONNX 85.0 MB；可用的最小档 int8（MatMul）+ fp16 权重存储 27.3 MB；ORT wasm 14.8 MB。按现在「base64 脚本」的打包方式，安装包 **+23 MB（int8+fp16）/ +41 MB（fp16）/ +83 MB（fp32）**，即 15–18 MB → 约 **38–41 / 56–59 / 98–101 MB** |
| **延迟** | 本机 Chromium 158，ORT-web 1.31.1，无跨源隔离、单线程：**fp32 p50 44–46 ms / p95 55–65 ms；int8+fp16 p50 35–38 ms / p95 50–53 ms**。Maia-1（我们的 JS）同批局面 p50 42–43 ms / p95 82–86 ms。ORT-node 原生 fp32 p50 13 ms |
| **一致率** | 同档顶着与 Maia-1 一致 **71–75%**（2,000 局面）；Maia-1 相邻两档之间本身也只有 77–79%。对真人着法：**Maia-2 51.9%，Maia-1 52.6%**——没有更像人 |
| **单调性** | 抽样期望损失（≥ 1% 的着按概率加权）在 11 个等级桶上**严格单调**，相邻差都显著；但 **< 1100 与 ≥ 2000 都是一个桶**：600–1000、2000–2600 各自输出完全相同。21 档里 Maia 管的 12 档只能用到 1100–2000 这一段，低于 1100 仍要靠温度 |

**建议：保留 Maia-1，26.x 不换。** 理由按分量排：(1) 对真人着法的命中率没有提升（51.9% 对 52.6%，差在误差内），换来的只是「一个模型、按等级连续采样」；(2) 安装包至少翻一倍（+23 MB），而原计划里的最大好处——低档按目标等级分直接采样——Maia-2 给不了，因为 1100 以下只有一个桶；(3) WKWebView 能不能跑没验证（见第 6 节风险 1）。如果以后要做「人会怎么走按玩家自己的水平说」（§3.4 第 2 条），Maia-2 的 11 个桶比 Maia-1 的 5 个网细，届时可用 int8+fp16（27 MB）单独立项再评。

## 1 · 来源与产物（都不在仓库里）

**许可（V）**：CSSLab/maia2 `main` `f2a55e6`（2026-12-02 15:13 −0500，「State weights license in README …」），`maia2/__init__.py` 版本 0.11.0，`LICENSE` 为 MIT（Copyright (c) 2024 CSSLab）。README「License」原文：

> The Maia-2 code and the released model weights (`rapid_model.pt` and `blitz_model.pt`) are covered by the MIT License. Commercial use is permitted. You may run the models on your own server, or ship the weights or a converted copy (for example, ONNX) inside an application. If you redistribute the code or weights, retain the copyright notice and license text. Citing the paper is appreciated but not required.

同一节还写明：原版 Maia 与 Maia4All 是 GPL-3.0，Maia-3 是 AGPL-3.0（含权重）。

**权重（V）**：`rapid_model.pt`，Google Drive `1gbC1-c7c0EQOPPAVpGWubezeEW8grVwc`（`maia2/model.py` `_MODEL_ASSETS`），279,704,570 B，sha256 `65aae8465eed5e65df66a24ea7370715579f9e5435098d06fe18bdb1e267e997`，与上游代码里写的校验和一致。文件里带了训练状态，参数 23,297,486 个；去掉只在训练时用的 side-info 头（`fc_2`）后 21,225,961 个。只转了 rapid 模型，blitz 没下载。

**转换（V）**：`scripts/spike/maia2/export_onnx.py`，torch 2.8.0+cpu、onnx 1.23.2、onnxruntime 1.32.0（Python，量化用）、onnxconverter-common 1.16.0，opset 17，`dynamo=False`。导出两次 fp32 的 sha256 相同（可复现）。

| 文件 | 字节 | gzip -9 | xz -6 | base64 再 deflate -9 | sha256 |
|---|---|---|---|---|---|
| `maia2-rapid-fp32.onnx` | 84,951,443 | 78,923,860 | 78,473,980 | 84,223,494 | `abca3907a8e035b7722c4b79fb61967b51b4bbc87bbe0825f6b5e96c14c77612` |
| `maia2-rapid-fp16.onnx`（onnxconverter 全 fp16 计算） | 42,527,851 | 39,320,475 | 38,220,532 | — | `7197cc8729f86d5da2145133a0900d9bf32e6d2bf2a315af764f442b47758d38` |
| `maia2-rapid-fp16w.onnx`（只把权重存成 fp16，加载时转回 fp32） | 42,515,202 | 39,324,408 | — | 41,810,281 | `9799b97c94e77bce55ab40368cba4f18383f505022ec220e832d600ca49abea9` |
| `maia2-rapid-int8.onnx`（MatMul/Gemm 动态 int8） | 39,275,359 | 32,510,108 | 31,997,616 | — | `741d158e8759a311f69a49b47fc94818d4114b44df9ce21b657a6450920e8eaa` |
| `maia2-rapid-int8fp16.onnx`（int8 + 其余权重 fp16 存储） | 27,296,065 | 21,346,729 | — | 24,145,741 | `e8565b94d931287604e7d0e42d0dd882d91f52a4e5b5ae904e52f39a269e0bed` |
| `maia2-rapid-int8conv.onnx`（连卷积也 int8，**不可用**） | 21,420,102 | 13,245,091 | 12,516,036 | — | `d60ed43e4a669ec9b975025e9bc4074a2c23ad4b625e6ac07d2a462f7170f126` |

**onnxruntime-web 1.31.1（V）**：npm `onnxruntime-web@1.31.1`（integrity `sha512-5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==`），另用 `onnxruntime-node@1.31.1` 做对照。

| 文件 | 字节 | gzip -9 | base64 再 deflate -9 | sha256 |
|---|---|---|---|---|
| `dist/ort-wasm-simd-threaded.wasm` | 14,848,852 | 3,799,585 | 5,857,925 | `4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d` |
| `dist/ort.wasm.bundle.min.mjs`（JS 胶水已内联） | 77,024 | 25,680 | — | `51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd` |

- **要哪个 .wasm**：1.31 的 CPU 后端只有 `ort-wasm-simd-threaded.wasm` 一种（另外三个 `.asyncify` / `.jsep` / `.jspi` 是 WebGPU/WebNN 用的，17.9–29.5 MB，不需要）。没有跨源隔离时它自己退到单线程：harness 里 `crossOriginIsolated=false`、`SharedArrayBuffer` 未定义，`env.wasm.numThreads` 被改回 1（V，Chromium）。
- **不需要 fetch**：给了 `env.wasm.wasmBinary` 后，ORT 自己一个请求也不发——harness 服务端只看到它自己取 wasm 和模型的两次请求（V）。用 `ort.wasm.bundle.min.mjs` 时胶水 `.mjs` 也不再动态 import。zero:// 只要能把字节交给页面（像现在的 base64 脚本），就够了。
- 胶水里没有 `eval` / `new Function`（V，grep）；现在的 CSP 已有 `'wasm-unsafe-eval'`，Stockfish 就靠它。
- 本地目录：`$MAIA2_DIR`（本次在会话 scratchpad 的 `maia2/`），里面 `src/`（maia2 克隆）、`venv/`、`weights/`、`onnx/`、`npm/node_modules/`。

**Maia-3（未重测）**：沿用评估文档 §3.4 的核实结果——CSSLab 前端用 ORT-web 1.23 跑 `maia3_simplified.onnx` 45.7 MB + `ort-wasm-simd-threaded.wasm` 11.8 MB；许可 AGPL-3.0（含权重）。比 Maia-2 的 int8+fp16 还大 18 MB，许可也没那么干净。

## 2 · 体积：安装包会涨多少

现在的 Maia-1：五个网 ungzip 后 8,692,820 B，`gen-maia-src.mjs` 转成 base64 脚本 11,590,440 B，进 zip 后约 7.0 MB（deflate -9 实测 7,008,653 B）。安装包 15–18 MB 里大约 7 MB 是它。

同样走「base64 脚本」这条路（zero:// 不能 fetch 包内文件）：

| 方案 | 模型进 zip | ORT wasm 进 zip | 去掉 Maia-1 | 净增 | 安装包约 |
|---|---|---|---|---|---|
| int8+fp16（27.3 MB） | +24.1 MB | +5.9 MB | −7.0 MB | **+23 MB** | 38–41 MB |
| fp16 存储（42.5 MB） | +41.8 MB | +5.9 MB | −7.0 MB | **+41 MB** | 56–59 MB |
| fp32（85.0 MB） | +84.2 MB | +5.9 MB | −7.0 MB | **+83 MB** | 98–101 MB |

base64 让 deflate 吃亏：wasm 直接 gzip 是 3.8 MB，base64 后 5.9 MB。若原生层能把二进制资源直接交给页面，int8+fp16 方案能再省约 5 MB。内存方面（估算，U）：页面上要先有 36 MB 的 base64 字符串，worker 里再解出 27 MB 字节、ORT 展开成 fp32 权重约 85 MB——比 Maia-1 五个网加起来大一个数量级。

## 3 · 延迟

200 局面（下面第 4 节的固定集合）× 1100 / 1500 / 1900 三个等级 = 600 次调用，先热身 10 次；计时只算 `session.run`，编码（`encode.mjs`）p50 < 0.1 ms 不计。机器：4 核 Intel Xeon @ 2.30 GHz 的云容器，**同时有其他会话在跑 E2E，负载 4–8**，所以每组跑了两遍，给出范围。

| 运行环境 | 变体 | 加载 | p50 | p95 |
|---|---|---|---|---|
| Chromium 158（Playwright headless），ORT-web wasm，单线程，无跨源隔离 | fp32 | 0.56–0.59 s | 44.0–45.7 ms | 55.4–65.0 ms |
| 同上 | fp16（全 fp16 计算） | 0.23 s | 41.2 ms | 58.6 ms |
| 同上 | fp16 存储 | 0.25 s | 42.9 ms | 53.2 ms |
| 同上 | int8 | 0.05 s | 35.9 ms | 51.8 ms |
| 同上 | int8+fp16 | 0.08–0.12 s | 35.2–38.2 ms | 50.5–53.4 ms |
| Node 22 V8，ORT-web wasm，单线程 | fp32 | 0.64–0.68 s | 48.9–49.4 ms | 68.7–72.1 ms |
| 同上 | int8+fp16 | 0.06–0.17 s | 40.9–41.4 ms | 55.8–57.9 ms |
| Node 22，onnxruntime-node 原生，1 线程 | fp32 | 0.20–0.23 s | 12.9–13.9 ms | 17.1–18.1 ms |
| 同上 | int8+fp16 | 0.07–0.09 s | 6.8–7.6 ms | 10.2–10.8 ms |
| **对照：Maia-1 1500（`maia-net.js`，Node）** | — | — | 42.4–43.4 ms | 81.7–85.7 ms |

- Chromium 里浏览器的顶着与 Node 原生完全一致（fp32、fp16、int8+fp16 都是 600/600；int8 598/600）。
- wasm 比原生慢 3.5–6 倍，主要是单线程且没有原生的 AVX 内核；但和我们自己的 Maia-1 JS 推断在同一个量级，p95 还更稳。对手每步本来就有 350–1000 ms 的 `minMs`，延迟不是障碍。
- **WebKit：没量成**。Playwright 的 WebKit 2359 能下载，但本机缺 `libgtk-4`、`libgraphene`、`libgstgl` 等系统库；装系统依赖（`playwright install-deps webkit`）在本会话被拒。M1 / Intel 老 Mac 的数字也还没有，需要真机。

## 4 · 一致率与对真人着法

局面来自仓库自己的 `scripts/fixtures/human-positions.json`（Lichess 开放库 CC0，2017-01 / 2018-01 / 2019-01，限时 ≥ 3 分钟、双方都在该档、每局取第 10–59 手中的一个局面，附真人实际走的着）：每档 400，共 2,000。「200 局面集」是每档均匀取 40。Maia-2 取该档中点（1100 档用 1150），双方同等级；Maia-1 用该档的网，给它最多 8 个历史局面（和 app 一样）。

**同档顶着一致（Maia-2 对 Maia-1）**

| 档 | 2,000 局面 | 200 局面 |
|---|---|---|
| 1100 | 72.6% | 76.5% |
| 1300 | 73.8% | 74.0% |
| 1500 | 74.7% | 74.0% |
| 1700 | 75.1% | 75.0% |
| 1900 | 71.6% | 71.0% |

参照：Maia-1 自己相邻两档的顶着一致率是 77–79%，隔一档 73–74%，隔两档约 68%。也就是说 Maia-2 在同档上和 Maia-1 的差别，略大于 Maia-1 相邻两个网之间的差别。一致率矩阵的走向是对的（Maia-2@1100 对 Maia-1 1900 只有 64.9%，Maia-2@1900 对 Maia-1 1100 只有 62.2%），但两头都往中间靠：Maia-2@1100 最像的是 Maia-1 1300（74.4%），Maia-2@1900 最像的是 Maia-1 1700（74.6%）。这和第 5 节「区间窄」是同一件事。

**对真人着法（move matching，同 `measure-human.mjs` 的口径）**

| 档（各 400） | Maia-1 | Maia-2 fp32 | Maia-2 int8+fp16 |
|---|---|---|---|
| 1100 | 51.5% | 48.5% | 48.8% |
| 1300 | 54.8% | 54.0% | 55.0% |
| 1500 | 50.8% | 54.5% | 51.8% |
| 1700 | 52.5% | 49.5% | 48.8% |
| 1900 | 53.3% | 53.0% | 52.3% |
| **合计** | **52.6%** | **51.9%** | **51.3%** |

Maia-1 这一列与 `docs/measured.json` `human.maia` 逐档相同，说明管线没走样。每档 400 个局面的标准误约 2.5 个百分点，两者在误差内打平。两点会偏向 Maia-2 却仍没赢：样本里 2019-01 那三分之一落在 Maia-2 的训练区间（2018-05 至 2023-11）内；样本含 3 分钟起的快棋，而这里用的是 rapid 模型（blitz 模型没测）。

**ONNX 与 Python 一致（V）**：`parity.mjs` 拿 `encode.mjs` + ORT 的顶着去对 Maia-2 自己的 Python（`ref_torch.py`，直接调 `maia2.inference.preprocessing`）。fp32：ORT-node 2,000 局面 × 11 个桶 = 22,000 次全部相同，概率最大差 0；ORT-web 1,100 次全部相同。量化的代价：

| 变体 | 顶着与 torch 相同 | 顶着概率最大偏差 |
|---|---|---|
| fp16（全 fp16 计算） | 99.96% | 0.0036 |
| fp16 存储 | 99.95% | 0.0015 |
| int8 | 95.5% | 0.127 |
| int8+fp16 | 95.5% | 0.128 |
| int8 连卷积 | 84.0% | 0.593 |

int8 改掉的 4.5% 顶着多是两三个着法概率本来就接近的局面，对真人命中率只差 0.6 个百分点；卷积也量化就不能用了。

## 5 · 单调性：能不能撑 21 档

`mono.mjs`：200 局面，Elo 600–2600 每 100 一档（双方同等级），用仓库里的 Stockfish 19 lite（`scripts/lib/sf-node.mjs`，深度 12，每个局面新 hash，`searchmoves` 单独算每着）。损失 = 最佳着分 − 该着分（走子方视角，封顶 1000 cp）。三个口径：顶着；前三着按概率加权；**抽样**——所有 ≥ 1% 的着按概率加权，即 `pick.js` 温度 1 时实际会下的分布。

| 条件 | 顶着损失 | 前三加权 | 抽样期望损失 | 顶着 ≥ 200 cp |
|---|---|---|---|---|
| Maia-2 @ 600–1000（同一个桶） | 68.3 | 84.8 | 104.8 | 9.0% |
| @1100 | 54.0 | 74.7 | 89.8 | 7.0% |
| @1200 | 53.4 | 71.9 | 85.6 | 6.5% |
| @1300 | 50.9 | 68.5 | 81.9 | 5.5% |
| @1400 | 48.7 | 66.5 | 78.8 | 5.0% |
| @1500 | 47.8 | 65.6 | 77.3 | 4.5% |
| @1600 | 50.4 | 63.7 | 73.9 | 5.0% |
| @1700 | 51.4 | 62.9 | 72.3 | 5.0% |
| @1800 | 50.8 | 62.5 | 70.6 | 4.5% |
| @1900 | 51.4 | 61.4 | 69.9 | 5.0% |
| @2000–2600（同一个桶） | 48.7 | 61.0 | 69.2 | 4.5% |
| Maia-1 1100 | 62.7 | 88.1 | 107.5 | 7.0% |
| Maia-1 1300 | 55.5 | 78.0 | 96.0 | 5.5% |
| Maia-1 1500 | 57.0 | 77.6 | 92.0 | 6.0% |
| Maia-1 1700 | 59.5 | 75.8 | 89.4 | 5.5% |
| Maia-1 1900 | 54.6 | 73.6 | 85.9 | 5.0% |
| 真人实际着 | 90.5 | — | — | 11.0% |

- **抽样期望损失与前三加权都严格单调**（11 个桶，没有一处倒挂）。相邻两桶的配对差（同一批局面）：15.0±2.3、4.2±0.6、3.7±0.6、3.1±0.6、1.5±0.3、3.4±0.7、1.7±0.3、1.7±0.3、0.7±0.2、0.7±0.4 cp——除最后一步外都在 3 个标准误以上。int8+fp16 版结果几乎相同（期望损失 104.2 → 68.6，同样没有倒挂）。
- **顶着损失不单调**：1500 以上在 47.8–51.4 之间来回（1600、1700、1900 倒挂）。只看最可能的那一着，1500 以上的条件几乎不再改变它。
- **区间窄**：1100 → 1900 抽样期望损失只差 19.9±3.0 cp，和 Maia-1 五个网之间的 21.6±5.3 cp 差不多。Maia-2 在同一标称等级下下得更好（1100 档 89.8 对 107.5）。
- **两头是平的**：`map_to_category` 只有 `<1100`、1100–1199 … 1900–1999、`≥2000` 共 11 个桶，600 与 1000 输入完全一样，2000 与 2600 也一样。现在 21 档里用 Maia 的 12 档（`engine.js` 的 `beginner` 到 `hardminus`）有 6 档在 1100 以下靠 Maia-1 1100 + 高温度 + 混 Stockfish 做出来，换成 Maia-2 这部分照旧要靠温度；`hard` 以上本来就是纯 Stockfish。所以 Maia-2 能替换的只是 1100–2000 那一段，从 5 个网变 11 个桶。

## 6 · 风险

1. **WKWebView 能不能跑没验证（U）**。ORT 1.31 只剩 threaded 这一份 wasm，胶水里无条件 `new WebAssembly.Memory({shared: true})`。Chromium 在无跨源隔离时允许，实测可用；WebKit 是否允许，本次因系统库缺失没跑成，必须在 macOS 13+ 真机上试。不行的话只能自己从源码编一份不带线程的 wasm，等于自己维护 ORT 构建。
2. **体积**：最少 +23 MB，安装包翻一倍以上；内存高峰 base64 + 字节 + fp32 展开约 150 MB（估算）。
3. **没有历史**：Maia-2 只看当前局面，不知道重复局面（Maia-1 的 112 平面里有）；25.4 刚给「人会怎么走」补的重复局面处理对它没用。
4. **等级分口径**：训练的等级分是 Lichess rapid（或 blitz），与对手页的等级分、`engine.js` 的 `elo` 不是一把尺子，要重新标定；1100 以下与 2000 以上没有分辨率。
5. **int8 改了 4.5% 的顶着**：作为对手问题不大；作为「人会怎么走」说出口的百分比，int8 的概率偏差最高 0.13，要用 fp16 存储（42.5 MB）才稳。
6. **CSP / worker**：现在 Maia worker 是 blob 里的经典脚本，ORT 是 ES 模块；要么开 module worker 再 `import` zero:// 下的脚本，要么构建时把 ORT 打成 IIFE 拼进 worker 源码。ORT 自己的 proxy worker 要关掉（`env.wasm.proxy = false`），否则它会 `new Worker(import.meta.url)`，`worker-src blob:` 不放行。

## 7 · `human/` 后端要做什么（编码与接口）

**Maia-2 的输入**（`maia2/utils.py` `board_to_tensor`、`inference.py` `preprocessing`，`encode.mjs` 用纯 JS 重写，与 torch 逐着一致）：

- **棋盘** `float32 [N,18,8,8]`：0–5 白方兵马象车后王，6–11 黑方；12 轮到谁走（白 = 全 1）；13–16 易位权 K Q k q；17 吃过路兵格。格子下标 a1 = 0、h8 = 63（`plane*64 + rank*8 + file`）。**只有当前局面**，没有历史、没有 50 回合计数。
- **翻转**：黑方走时整盘做 python-chess 的 `Board.mirror()`——上下翻、换颜色、换易位权、过路兵格换行——让走子方永远是「白」；读回的着法再翻回来。所以平面 12 在推断时永远是 1。
- **吃过路兵格**：训练数据经 `board.fen()`，只在真能吃时才写；我们的 `Chess` 双步后总写。`encode.mjs` 只在有合法的吃过路兵时才置这一平面（`ref_torch.py` 也先过一遍 python-chess，两边一致）。
- **等级分**：`elo_self`、`elo_oppo` 各一个 `int64 [N]`，是 0–10 的桶号（`<1100`、1100–1199、…、1900–1999、`≥2000`），在模型里各查一个 128 维嵌入，拼起来进注意力的 query。**对手的等级分也是输入**——这是 Maia-1 没有的：电脑对手可以按「我 1500、你 1200」来下。
- **着法表**：1,880 个 UCI（`moves.json`，由 `get_all_possible_moves` 导出）：每格上后和马的走法，加白方 7→8 的 4 种升变（含 `n`）。易位写成 `e1g1`（不是 lc0 的王吃车），升变马要写出来（lc0 不写）。
- **合法着掩码**：输出 `policy [N,1880]` 是原始 logit，把不合法的置 −∞ 再 softmax；`value [N]` 约在 −1…1，`/2+0.5` 是走子方得分（Python 里再翻成白方视角）。导出时去掉了只在训练用的 side-info 头。

**接口**（对着 `human/worker.js` `createHuman` 现在给出的东西）：

| 现在（Maia-1） | Maia-2 后端 |
|---|---|
| `load(band)`：按档载入一个 1.7 MB 的网 | `load()`：只有一个模型，第一次调用时把 ORT wasm 与模型交给 worker（`env.wasm.wasmBinary`、`InferenceSession.create(bytes)`，int8+fp16 加载 0.1 s，fp32 0.6 s） |
| `policy(band, fens, legal, ms)` → `{pol:[{uci,p}], ms}` | 同签名可保持：`band` 当作 `elo_self`；只用 `fens` 的最后一个；新增可选 `oppElo`（缺省 = `band`）。返回同样按概率排序的 `[{uci, p}]`，`pick.js` 的抽样、`freeTakes`、`guard*` 不用动 |
| `BANDS: [1100…1900]` | 不再是 5 个离散值；`engine.js` 各档的 `maia:` 可以直接写目标等级分，但 1100 以下仍需 `temp` |
| worker 里 `maiaCore`（lc0 解析、112 平面、自写卷积） | worker 里 `encode.mjs` 的三个函数 + ORT；`maia-net.js`、`lc0-tables.js` 可删（换掉时） |

`runtime.mjs` 的 `policy(fen, legal, eloSelf, eloOppo)` 就是这个后端在 Node 里的原型，`agree.mjs` / `mono.mjs` 都经它调用。

## 8 · 复现

```sh
# 一次性准备（都在 $MAIA2_DIR，不进仓库）
uv venv -p 3.12 $MAIA2_DIR/venv
VIRTUAL_ENV=$MAIA2_DIR/venv uv pip install --index-url https://download.pytorch.org/whl/cpu "torch==2.8.*"
VIRTUAL_ENV=$MAIA2_DIR/venv uv pip install onnx onnxruntime onnxconverter-common chess einops gdown pyyaml numpy pandas tqdm requests "pyzstd<0.20"
git clone https://github.com/CSSLab/maia2 $MAIA2_DIR/src        # f2a55e6
# rapid_model.pt：gdown 1gbC1-c7c0EQOPPAVpGWubezeEW8grVwc → $MAIA2_DIR/weights/
(cd $MAIA2_DIR/npm && npm init -y && npm install --ignore-scripts onnxruntime-web@1.31.1 onnxruntime-node@1.31.1)

$MAIA2_DIR/venv/bin/python -I scripts/spike/maia2/export_onnx.py $MAIA2_DIR/src $MAIA2_DIR/weights/rapid_model.pt $MAIA2_DIR/onnx
node scripts/spike/maia2/positions.mjs 400 > $MAIA2_DIR/pos2000.json
$MAIA2_DIR/venv/bin/python -I scripts/spike/maia2/ref_torch.py $MAIA2_DIR/src $MAIA2_DIR/weights/rapid_model.pt $MAIA2_DIR/pos2000.json $MAIA2_DIR/ref2000.json

export MAIA2_DIR
node scripts/spike/maia2/parity.mjs $MAIA2_DIR/ref2000.json 2000 node   # ONNX 对 torch（约 12 分钟/变体）
node scripts/spike/maia2/bench-node.mjs fp32,int8fp16 40               # Node 延迟
node scripts/spike/maia2/bench-browser.mjs chromium fp32,int8fp16 40   # 浏览器延迟（webkit 需系统库）
node scripts/spike/maia2/agree.mjs 400 fp32                            # 一致率与真人命中（约 10 分钟）
node scripts/spike/maia2/mono.mjs 40 12 fp32                           # 单调性（约 4 分钟）
```

这些脚本不在 `run-static.mjs`、CI 或打包里，`MAIA2_DIR` 没设时直接报错退出。
