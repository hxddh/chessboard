/**
 * The sheet breakpoint and when the wide layout is used.
 *
 * Part of scripts/test-chess.mjs, which runs every module here in order.
 */
import fs from "fs";
import path from "path";
import { assert, root, allAppSource } from "./harness.mjs";

export async function run() {
  // --- 7.3: the sheet breakpoint is one string, asked of the browser ---------
  //
  // The narrow-portrait layout exists in CSS (a media query) and the app has to
  // know when it is in force (the onboarding must not end by raising a sheet
  // over the board). Two copies of "560px" in two languages is exactly the kind
  // of pair that drifts, so app.js asks `matchMedia` with the *same query text*
  // — and this asserts the two strings really are the same one.
  {
    const appSrc = allAppSource;
    const cssSrc = fs.readFileSync(path.join(root, "src/web/styles.css"), "utf8");
    const m = /const SHEET_QUERY = "([^"]+)"/.exec(appSrc);
    assert(!!m, "app.js 把那条媒体查询写成一个具名常量");
    if (m) {
      assert(cssSrc.includes("@media " + m[1]),
        "……而样式表里就是同一条查询，一字不差（" + m[1] + "）");
    }
    // 用它的地方只有一处：引导结束时要不要把面板打开
    assert((appSrc.match(/panelCoversBoard\(\)/g) || []).length >= 2,
      "定义它、并且真的有人用它 —— 常量本身不是护栏");
  }

  // --- 33.0: one landscape layout, worked out in the stylesheet ----------------
  // 36.0: the board has the window's height, and the players stand at the head
  // and the foot of the column beside it. 33.0 had set the board at .912 of
  // what two strips left — four fifths of the window. The lengths are #app's:
  // this checks the formulas are the ones measured here, and what they give at
  // the sizes windows come in, the board never under 96% of the height where
  // there is width for it.
  {
    const cssSrc = fs.readFileSync(path.join(root, "src/web/styles.css"), "utf8");
    const flat = cssSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
    const num = (re) => { const m = re.exec(flat); return m ? Number(m[1]) : NaN; };
    const k = { top: num(/--bd-top: (\d+)px/), foot: num(/--bd-foot: (\d+)px/), rail: num(/--rail-w: (\d\d)px; --nav-h: 0px/), pad: num(/--nav-h: 0px; --stage-pad: (\d+)px/),
      rail2: num(/max-width: 1199px\) \{ :root \{ --rail-w: (\d+)px/), pad2: num(/max-width: 1199px\) \{ :root \{ --rail-w: \d+px; --stage-pad: (\d+)px/) };
    assert(Object.values(k).every(Number.isFinite), "36.0：布局用到的长度样式表里都有（" + JSON.stringify(k) + "）");
    for (const f of ["--side-w: clamp(284px, 0.255 * var(--pv-w), 460px);", "--gap: clamp(24px, 0.024 * var(--pv-w), 40px);",
      "--bd-h: calc(var(--pv-h) - var(--bd-top) - var(--bd-foot));",
      "--bd: min(var(--pv-w) - 2 * var(--stage-pad) - var(--gap) - var(--col), var(--bd-h));",
      "--lead: max(var(--stage-pad), (var(--pv-w) - var(--bd) - var(--gap) - var(--col)) / 2);",
      "#app.panel-open { --col: var(--side-w); }"])
      assert(flat.includes(f), "36.0：样式表里就是这一条 —— " + f);
    assert(!/"pv-wide"|\.pv-wide|WIDE_MIN|boardEdges/.test(allAppSource + flat), "33.0：第三栏和决定它的代码都不在了");
    assert(!/data-size|--bd-k/.test(flat) && !/BOARD_SIZES|dataset\.size/.test(allAppSource), "36.0：棋盘只有一种大小，「标准 / 最大」和它的代码都不在了");
    const clamp = (a, v, b) => Math.min(b, Math.max(a, v));
    for (const [w, h, least] of [[1024, 720, 0.86], [1200, 828, 0.91], [1280, 720, 0.96], [1366, 700, 0.96], [1440, 820, 0.96], [1512, 890, 0.96], [1728, 1030, 0.96], [1920, 1010, 0.96], [2560, 1360, 0.96]]) {
      const small = w < 1200, pv = w - (small ? k.rail2 : k.rail), pad = small ? k.pad2 : k.pad;
      const side = clamp(284, 0.255 * pv, 460), gap = clamp(24, 0.024 * pv, 40);
      const bd = Math.min(pv - 2 * pad - gap - side, h - k.top - k.foot), lead = Math.max(pad, (pv - bd - gap - side) / 2);
      assert(bd >= least * h && lead + bd + gap + side + pad <= pv + 0.5,
        `36.0：${w}×${h} 棋盘 ${Math.round(bd)}，窗口高度的 ${Math.round(100 * bd / h)}%（要 ≥ ${100 * least}%），一栏 ${Math.round(side)}，都在窗口里`);
    }
  }
}
