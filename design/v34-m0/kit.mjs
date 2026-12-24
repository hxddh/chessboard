/**
 * 34.0 M0 样稿的零件：棋盘、棋子、导航、棋谱。取自 design/v33-m0/shoot.mjs（那一份出图后就固定了）。
 */
import { MERIDA_PIECE_SVGS as P } from "../../src/web/js/pieces-merida.js";
let uid = 0;
function piece(k) {
  const i = "g" + uid++;
  let s = P[k].replace(/id="([^"]+)"/g, `id="$1${i}"`).replace(/url\(#([^)]+)\)/g, `url(#$1${i})`).replace(/width="50mm" height="50mm"/, "");
  if (k[0] === "w") return s.replace(/#1f1a17/gi, "#4b3a2d").replace(/stop-color="#fff" stop-opacity="0"/g, 'stop-color="#d9c8ae"').replace(/#fff\b/gi, "#fdf8ee");
  s = s.replace(/#fff\b/gi, "#c4b39c").replace(/#1f1a17/gi, `url(#k${i})`);
  // 黑子：左上受光，右下收暗；一整只棋子一个渐变
  return s.replace(/(<svg[^>]*>)/, `$1<linearGradient id="k${i}" gradientUnits="userSpaceOnUse" x1="12" y1="4" x2="36" y2="46"><stop stop-color="#544a43"/><stop offset=".55" stop-color="#2d2724"/><stop offset="1" stop-color="#1c1816"/></linearGradient>`);
}
function board(fen, o = {}) {
  const cells = []; for (const r of fen.split("/")) for (const c of r) /\d/.test(c) ? cells.push(...Array(+c).fill("")) : cells.push((c === c.toUpperCase() ? "w" : "b") + c.toLowerCase());
  const idx = [...Array(64).keys()]; if (o.flip) idx.reverse();
  const nm = (i) => "abcdefgh"[i % 8] + (8 - (i >> 3));
  const h = idx.map((i) => { const n = nm(i), has = (k) => (o[k] || []).includes(n); return `<i class="${(i % 8 + (i >> 3)) % 2 ? "d" : "l"}${has("last") ? " last" : ""}${has("dot") ? " dot" : ""}${has("bad") ? " bad" : ""}${has("hot") ? " hot" : ""}">${cells[i] ? piece(cells[i]) : ""}</i>`; }).join("");
  const ctr = (n) => { let x = "abcdefgh".indexOf(n[0]), y = 8 - n[1]; if (o.flip) { x = 7 - x; y = 7 - y; } return [x * 10 + 5, y * 10 + 5]; };
  let ar = ""; if (o.arrow) { const [a, b] = o.arrow.map(ctr), L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], e = [b[0] - u[0] * 4.4, b[1] - u[1] * 4.4], q = [-u[1], u[0]]; ar = `<svg class=arrow viewBox="0 0 80 80"><path d="M${a[0] + u[0] * 2.5} ${a[1] + u[1] * 2.5}L${e}" stroke="#3f7fa8" stroke-width="1.7" stroke-linecap="round" opacity=".88"/><path d="M${b[0] - u[0] * .8} ${b[1] - u[1] * .8}L${e[0] + q[0] * 2.4} ${e[1] + q[1] * 2.4}L${e[0] - q[0] * 2.4} ${e[1] - q[1] * 2.4}z" fill="#3f7fa8" opacity=".88"/></svg>`; }
  const f = [..."abcdefgh"], r = [..."87654321"]; if (o.flip) { f.reverse(); r.reverse(); }
  const co = o.co === false ? "" : `<div class=rk>${r.map((x) => `<b style="font-weight:400">${x}</b>`).join("")}</div><div class=fl>${f.map((x) => `<b style="font-weight:400">${x}</b>`).join("")}</div>`;
  return `<div class=bw><div class="board">${h}</div>${ar}${co}</div>`;
}
const fig = (n) => `<img class=fig alt="" src="data:image/svg+xml;base64,${Buffer.from(P["b" + n]).toString("base64")}">`;
const san = (m) => m.replace(/^[NBRQK]/, (c) => fig(c.toLowerCase()));
const ic = { today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>', play: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M12 4v16M4 12h16"/>', train: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/>', me: '<circle cx="12" cy="8.5" r="3.7"/><path d="M5 20c.6-3.8 3.4-5.5 7-5.5s6.400 1.700 7 5.500"/>', set: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>', hint: '<path d="M9.500 17.500h5M10.500 20.500h3M12 3.500a6 6 0 0 0-3.500 10.900c.6.5 1 1 1 1.600h5c0-.6.4-1.100 1-1.600A6 6 0 0 0 12 3.500z"/>', flag: '<path d="M6 21V4h11l-2 4 2 4H6"/>', half: '<path d="M5 9.500h14M5 14.500h14"/>', more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.400"/>', l: '<path d="m14 6-6 6 6 6"/>', r: '<path d="m10 6 6 6-6 6"/>', ll: '<path d="m12 6-6 6 6 6M18 6l-6 6 6 6"/>', rr: '<path d="m6 6 6 6-6 6M12 6l6 6-6 6"/>', book: '<path d="M12 6.500c-2-1.500-4.500-2-8-2V18c3.500 0 6 .5 8 2 2-1.500 4.500-2 8-2V4.500c-3.500 0-6 .5-8 2zM12 6.500V20"/>', out: '<path d="M12 15V4M8 8l4-4 4 4M5 14v5h14v-5"/>' };
const I = (n) => `<svg class=ic viewBox="0 0 24 24">${ic[n]}</svg>`;
const NAV = { zh: ["今天", "下棋", "训练", "我的", "设置"], en: ["Today", "Play", "Train", "Me", "Settings"], ja: ["今日", "対局", "練習", "マイ", "設定"] };
const rail = (a, lang = "zh") => `<nav>${["today", "play", "train", "me", "set"].map((k, i) => `<a class="${k === a ? "on" : ""}${k === "set" ? " end" : ""}">${I(k)}<span>${NAV[lang][i]}</span></a>`).join("")}</nav>`;
const who = (av, n, s, r = "") => `<div class=who><div class=av>${av}</div><b>${n}</b><em>${s}</em><div class=r>${r}</div></div>`;
const turn = (t) => `<i class=on-turn></i>${t}`;
const stage = (top, b, bot, side, a, lang) => `${rail(a, lang)}<main class=play><div class=col>${top}${b}${bot}</div><aside class=side>${side}</aside></main>`;
const moves = (l, cur, mark = {}) => `<div class=mv>${l.map((p, i) => `<u>${i + 1}</u>` + [0, 1].map((j) => p[j] ? `<span class="${cur === i * 2 + j ? "cur" : ""}">${san(p[j])}${mark[i * 2 + j] ? `<sup>${mark[i * 2 + j]}</sup>` : ""}</span>` : "<span></span>").join("")).join("")}</div>`;
const steps = `<div class=steps>${I("ll")}${I("l")}${I("r")}${I("rr")}</div>`;
const act = (l) => `<div class=act>${l.map(([i, t, m]) => `<button class="${m ? "main" : ""}">${I(i)}${t}</button>`).join("")}</div>`;
const tabs = (k) => `<div class=tabs>${["课程", "谜题", "开局", "残局", "名局"].map((t) => `<a class="${t === k ? "on" : ""}">${t}</a>`).join("")}</div>`;
const seg = (l, on) => `<div class=seg>${l.map((t, i) => `<a class="${i === on ? "on" : ""}">${t}</a>`).join("")}</div>`;
export { piece, board, fig, san, I, rail, who, turn, stage, moves, steps, act, tabs, seg };
