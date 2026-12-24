/**
 * 34.0 M0 · 样稿：生成页面并截图。静态图，没有应用逻辑。
 *   OUT=/some/dir ONLY='复盘' node design/v34-m0/shoot.mjs   （默认 design/v34-m0/shots，不提交）
 * 局面与着法取自一盘真下过的棋（执白对皮普，23 回合负）和那一盘的复盘结果；分数与日期是示例。
 */
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
import { launchBrowser } from "../../scripts/e2e-browser.mjs";
import { portraitSvg } from "../../src/web/js/portraits.js";
import { board, I, rail, who, turn, stage, moves, steps, act, tabs, seg, san } from "./kit.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = process.env.OUT || path.join(HERE, "shots");
fs.mkdirSync(OUT, { recursive: true });
const css = `@font-face{font-family:IV;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(HERE, "../../src/web/fonts/inter-latin-wght-normal.woff2")).toString("base64")});font-weight:100 900}` +
  fs.readFileSync(path.join(HERE, "../v33-m0/v33.css"), "utf8") + fs.readFileSync(path.join(HERE, "v34.css"), "utf8");
const pip = portraitSvg("pip"), me = I("me");
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", QD6 = "r4rk1/pp3p1p/2pq1p2/2Np1b2/8/1P3P2/P1PPB1PP/R2QK2R",
  F4 = "r4rk1/pp3p1p/2pq1p2/2Np1b2/5P2/1P6/P1PPB1PP/R2QK2R", QXC5 = "r4rk1/pp3p1p/2p2p2/2qp1b2/5P2/1P6/P1PPB1PP/R2QK2R",
  ND3 = "r4rk1/pp3p1p/2pq1p2/3p1b2/8/1P1N1P2/P1PPB1PP/R2QK2R";
// 那一盘每一步之后白方的胜率（引擎分按产品同一条曲线换算）
const CP = [26, -50, -48, -272, -86, -91, -94, -128, -92, -118, 553, 483, 566, -25, -28, -25, 446, -106, -98, -529, -45, -313, 8, -185, -13, -213, 19, -16, 21, -233, 475, 434, 459, -254, -232, -495, -149, -637, -614, -900, -582, -631, -566, -727, -635, -1000, -1000];
const curve = (at) => { const w = 348, h = 92, y = (c) => 4 + (1 - 1 / (1 + Math.exp(-0.00368208 * c))) * (h - 8), x = (i) => i * w / (CP.length - 1), d = CP.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(c).toFixed(1)}`).join("");
  return `<div class=eye style="margin:22px 0 6px">你的胜率</div><svg viewBox="0 0 ${w} ${h}" style="width:100%;display:block;overflow:visible"><path d="${d}L${w} ${h}L0 ${h}z" fill="var(--ac)" opacity=".1"/><path d="M0 ${h / 2}H${w}" stroke="var(--ln)"/><path d="${d}" fill="none" stroke="var(--ac)" stroke-width="1.6" stroke-linejoin="round"/><circle cx="${x(at)}" cy="${y(CP[at])}" r="4.5" fill="var(--no)" stroke="var(--bg)" stroke-width="2"/></svg>`; };
const opp = (r = "") => who(pip, "皮普", "654 · 新手", r), you = (r = "") => who(me, "你", "执白", r);
const dots = (n, of = 3) => `<div class=dots>${Array.from({ length: of }, (_, i) => `<i class="${i < n ? "dn" : i === n ? "n" : ""}"></i>`).join("")}</div>`;
const fact = (t, v, c = "") => `<div class=fact>${t}<b class="${c}">${v}</b></div>`;
const playFoot = `<div class=foot>${steps}${act([["hint", "提示", 1], ["undo", "悔棋", 1], ["half", "提和"], ["flag", "认输"]])}</div>`;
const M = [["Kf2", "Na6"], ["Ke1", "Nc5"], ["Nxc5", "Qd6"], ["f4", "Qxc5"]];
const mv = (l, from, cur, mark) => moves(l, cur, mark).replace(/<u>(\d+)<\/u>/g, (_, n) => `<u>${+n + from - 1}</u>`);
const coach = (fen, o, side, r) => stage(opp(r[0]), board(fen, o), you(r[1]), side, "play");
const S = {
  "01-下棋-走完后教练说一句": ["dark", coach(QXC5, { last: ["d6", "c5"] }, `<div class=coach><div class=eye>刚才这一步</div><h2>你丢了一个马</h2><p>${san("Nc5")} 被后吃掉时，没有子保护它。</p>${fact("攻它的子", "1")}${fact("保它的子", "0", "no")}</div>${mv(M.slice(1), 15, 5, {})}${playFoot}`, ["", turn("轮到你走")])],
  "02-下棋-走之前提醒": ["dark", coach(QD6, { last: ["e6", "d6"], hot: ["c5"] }, `<div class=coach><div class=eye>走之前看一眼</div><h2>黑后盯着你的马</h2><p>它刚走到 d6。马在 c5，现在没有子保护。</p>${fact("攻它的子", "1")}${fact("保它的子", "0", "no")}</div><div class=quiet><span>开着提醒，这盘不计等级分</span><span style="color:var(--ink)">关掉提醒</span></div>${mv(M.slice(0, 3), 14, 5, {})}${playFoot}`, ["", turn("轮到你走")])],
  "03-下棋-没什么可说就不说": ["dark", coach("rnbqkbnr/ppp1pppp/8/3p4/8/7N/PPPPPPPP/RNBQKB1R", { last: ["d7", "d5"] }, `<div class=eye>A00</div><h2>阿马尔开局</h2><p>马跳到边上，离中心远。先用兵占住中心，再出子。</p>${mv([["Nh3", "d5"]], 1, 1, {})}${playFoot}`, ["", turn("轮到你走")])],
  "04-复盘-第一步": ["dark", coach(F4, { last: ["f3", "f4"], hot: ["c5"], arrow: ["d6", "c5"] }, `${dots(0)}<div class=eye>这盘只讲一件事 · 第 17 回合</div><h2>马没有保护，你走了 f4</h2><p>黑后下一步就能吃掉它。这一步让你的胜率从 84% 掉到 28%。</p>${curve(33)}${mv(M, 14, 6, { 6: "??" })}<div class=foot><div class=quiet><span>完整报告</span><span>直接看答案</span></div><div class=cta><button class=pri>自己找一步更好的</button></div></div>`, ["", ""])],
  "05-复盘-第二步": ["dark", coach(ND3, { last: ["c5", "d3"] }, `${dots(1)}<div class=eye>找到了</div><h2>${san("Nd3")}：马先退回来</h2><p>马离开后的攻击，站到 d3，由兵和象两个子保着。</p><div class=pv><span>接下来大概是</span><br>17…${san("Rfe8")}　18. ${san("Kf1")} ${san("Re7")}　19. g3</div>${mv([M[2], ["Nd3", ""]], 16, 2, { 2: "!" })}<div class=foot><div class=quiet><span>完整报告</span><span>跳到最后</span></div><div class=cta><button class=pri>再看一处同样的错</button></div></div>`, ["", ""])],
  "06-复盘-第三步": ["dark", coach(ND3, { last: ["c5", "d3"] }, `${dots(3)}<div class=eye>这盘的课上完了</div><h2>走之前先看：谁没人保</h2><div class=led><div>放进复习<b>3 道，都来自这盘</b></div><div>什么时候再考<b>今天就能做</b></div><div>这个月同样的错<b>第 3 次</b></div></div><div class=foot><div class=quiet><span>完整报告</span><span>回到终局</span></div><div class=cta><button class=pri>再来一盘</button><button class=sec>去学这一课</button></div></div>`, ["", ""])],
  "07-复盘-小窗口": ["dark w1024", coach(F4, { last: ["f3", "f4"], hot: ["c5"], arrow: ["d6", "c5"] }, `${dots(0)}<div class=eye>这盘只讲一件事 · 第 17 回合</div><h2>马没有保护，你走了 f4</h2><p>黑后下一步就能吃掉它。这一步让你的胜率从 84% 掉到 28%。</p>${mv(M.slice(2), 16, 2, { 2: "??" })}<div class=foot><div class=quiet><span>完整报告</span><span>直接看答案</span></div><div class=cta><button class=pri>自己找一步更好的</button></div></div>`, ["", ""]), { "--w": "1024px", "--h": "700px", "--bs": "544px" }],
  "08-欢迎": ["dark", `<main class=hello><div>${board(START, { co: false })}</div><div><h1>你会下棋吗？</h1><div class=lead>按你的回答安排第一件事，以后随时能改。</div>${[["没下过", "从认棋盘开始，11 节短课后下第一盘", 1], ["会走子", "先下一盘，对手也是刚会走子的"], ["常下", "做 6 道题，算出你的水平，再配对手"]].map(([a, b, on]) => `<a class="pickrow${on ? " on" : ""}"><span><b>${a}</b><small>${b}</small></span>${I("r")}</a>`).join("")}<button class=txt style="padding:0;margin-top:12px">先随便看看</button></div></main>`],
  "09-定级": ["dark", stage(who(I("train"), "定级", "第 3 题，共 6 题"), board("r1b1k1nr/pppp1ppp/2n5/4p2Q/2B1P3/2b5/PPPP1PPP/R1B1K1NR", {}), you(turn("轮到你走")), `${dots(2, 6)}<h2>白先，一步将死</h2><p>答对了下一题更难，答错了更容易。做完就知道你大概在什么水平。</p><div class=foot><div class=cta><button class=sec style="flex:1">不会，下一题</button><button class=txt>不测了</button></div></div>`, "train")],
  "10-定级-结果": ["dark", `<main class=ng><div><div class=face>${portraitSvg("lina")}</div><h2>莉娜</h2><div class=lead>850 · 重原则。出子稳，偶尔漏看一步。</div></div><div><div class=eye>6 道题做完，你的水平约</div><div class=big style="font-size:88px;margin:4px 0 20px">900</div><p style="color:var(--mu);font-size:16px;line-height:1.7;max-width:26em">第一盘配一位你有机会赢的对手。赢了，下一位更强。课和题也从这个水平开始。</p><div class=cta style="margin-top:36px"><button class=pri style="flex:none">和莉娜下一盘</button><button class=txt>换一位对手</button></div></div></main>`],
  "11-新对局": ["dark", `${rail("play")}<main class=ng><div><div class=face>${portraitSvg("tomo")}</div><h2>托莫</h2><div class=lead>743 · 休闲。像下了几个月棋，仍会丢子。</div><div class=cta style="margin-top:36px"><button class=pri style="flex:none">开始</button><button class=txt>取消</button></div></div><div><div class=h3>对手<span>跟着我的水平</span></div><div class=ppl>${"pip皮普654 tomo托莫743 lina莉娜850 kai凯922 ada艾达1029 remy雷米1181 ben本1264 nico尼可1374 vera薇拉1478 sol索尔1627 leo利奥1742 ivy艾薇1896 max马克斯2062 iris艾瑞丝2147 otto奥托2243 hugo雨果2359 zoe佐伊2441 lars拉尔斯2559 nora诺拉2669 kit基特2813 fishStockfish最强".split(" ").map((x) => /^(pip|tomo|lina|kai|ada|remy|ben|nico|vera|sol|leo|ivy|max|iris|otto|hugo|zoe|lars|nora|kit|fish)(\D+)(\d*)$/.exec(x)).map(([, id, n, r]) => `<a class="${id === "tomo" ? "on" : ""}"><i class=av>${portraitSvg(id)}</i><span>${n.replace("最强", "")}<s>${r || "最强"}</s></span></a>`).join("")}</div><div class=opt>执子${seg(["执白", "执黑", "随机"], 0)}</div><div class=opt>棋钟${seg(["关", "5", "10", "15+10", "更多"], 0)}</div><div class=opt>教练${seg(["关", "走完后说", "走之前提醒"], 1)}</div></div></main>`],
  "12-今天-从你的棋里来": ["light", `${rail("today")}<main class=page><div class=eye style="font-size:15px">12 月 25 日 · 星期五</div><div class=hero>${board(QD6, { co: false, hot: ["c5"] })}<div><div class=eye>接下来 · 约 3 分钟</div><h2>再走一次<br>昨天那步棋</h2><p>和皮普那盘，马没人保护丢了。3 道题都来自那一盘。</p><div class=cta><button class=pri style="flex:none">开始</button><button class=txt>换一件事</button></div><div class=goals>${[[0, 3, "复习"], [0, 1, "局"], [3, 0, "本月漏看保护"]].map(([a, b, t]) => `<div><b>${a}<small>${b ? " / " + b : " 次"}</small></b>${t}</div>`).join("")}</div></div></div></main>`],
  "13-练完-看见变化": ["light", stage(who(I("train"), "复习", "都做完了"), board(ND3, { last: ["c5", "d3"] }), you(), `${tabs("谜题")}<div class=eye>3 道做完，对 2 道</div><h2>没人保护的子，认出两次</h2><div class=led><div>这类题首答正确率<b>40% → 52%</b></div><div>答对的 2 道<b>明天再考</b></div><div>答错的 1 道<b>今天再做一次</b></div></div><div class=foot><div class=cta><button class=pri>下一盘试试</button><button class=sec>再练 5 道</button></div></div>`, "train")],
  "14-大屏": ["dark big1920", coach(QXC5, { last: ["d6", "c5"] }, `<div class=coach><div class=eye>刚才这一步</div><h2>你丢了一个马</h2><p>${san("Nc5")} 被后吃掉时，没有子保护它。</p>${fact("攻它的子", "1")}${fact("保它的子", "0", "no")}</div>${mv(M, 14, 7, {})}${playFoot}`, ["", turn("轮到你走")]), { "--w": "1920px", "--h": "1080px", "--bs": "908px" }],
};
const only = process.env.ONLY && new RegExp(process.env.ONLY), br = await launchBrowser(); let bad = 0;
for (const [n, [cls, html, vars = {}]] of Object.entries(S)) {
  if (only && !only.test(n)) continue;
  const vp = { width: parseInt(vars["--w"]) || 1440, height: parseInt(vars["--h"]) || 900 };
  const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: Number(process.env.DPR) || 2 }), p = await ctx.newPage();
  await p.setContent(`<!DOCTYPE html><meta charset=utf-8><style>${css}</style><body class="${cls}" style="${Object.entries(vars).map((x) => x.join(":")).join(";")}">${html}`);
  await p.evaluate(() => document.fonts.ready);
  const out = await p.evaluate(() => { const r = []; for (const e of document.querySelectorAll("body *")) { if (e.closest("svg") && e.tagName !== "svg") continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1)) r.push(e.className + ":" + (e.textContent || "").slice(0, 12)); }
    const s = document.querySelector(".side"); if (s) { const k = [...s.children], f = k.at(-1), q = k.at(-2); if (q && q.getBoundingClientRect().bottom > f.getBoundingClientRect().top + 1) r.push("右栏内容压到底部操作"); if (s.scrollWidth > s.clientWidth + 1) r.push("右栏过宽"); } return r.slice(0, 4); });
  if (out.length) { bad++; console.log("✗", n, out); }
  await p.screenshot({ path: path.join(OUT, n + ".png") }); await ctx.close();
}
await br.close(); console.log(bad ? bad + " 屏有越界" : "全部没有越界");
