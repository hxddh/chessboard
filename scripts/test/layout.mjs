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
  // Through 32.0 a wide window grew a third column on the left, decided in
  // play-layout.js, and the board was whatever height the window had. Now the
  // board and one column stand together in the middle at every landscape size,
  // and the lengths are #app's: this checks the formulas are the ones measured
  // here, and what they give at the acceptance sizes — a board that lost no
  // more than the air it was given, and nothing wider than its window.
  {
    const cssSrc = fs.readFileSync(path.join(root, "src/web/styles.css"), "utf8");
    const flat = cssSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
    const num = (re) => { const m = re.exec(flat); return m ? Number(m[1]) : NaN; };
    const k = { strip: num(/--strip-h: (\d+)px/), air: num(/--air: (\d+)px/), scale: num(/--bd-k: (\.\d+)/),
      rail: num(/--rail-w: (\d\d)px; --nav-h: 0px/), pad: num(/--nav-h: 0px; --stage-pad: (\d+)px/) };
    assert(Object.values(k).every(Number.isFinite), "33.0：布局用到的长度样式表里都有（" + JSON.stringify(k) + "）");
    for (const f of ["--side-w: clamp(284px, 0.255 * var(--pv-w), 420px);", "--gap: clamp(24px, 0.038 * var(--pv-w), calc(2 * 32px));",
      "--bd-h: calc(var(--bd-k) * (var(--pv-h) - 2 * var(--strip-h) - 4px));",
      "--bd: min(var(--pv-w) - 2 * var(--stage-pad) - var(--gap) - var(--side-w), var(--bd-h));",
      "--lead: max(var(--stage-pad), (var(--pv-w) - var(--bd) - var(--gap) - var(--side-w)) / 2);",
      'html[data-size="max"] { --bd-k: 1; --air: 2px; }'])
      assert(flat.includes(f), "33.0：样式表里就是这一条 —— " + f);
    assert(!/"pv-wide"|\.pv-wide|WIDE_MIN|boardEdges/.test(allAppSource + flat), "33.0：第三栏和决定它的代码都不在了");
    const clamp = (a, v, b) => Math.min(b, Math.max(a, v));
    for (const [w, h] of [[1024, 768], [1200, 900], [1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]]) {
      const pv = w - k.rail, side = clamp(284, 0.255 * pv, 420), gap = clamp(24, 0.038 * pv, 64);
      const free = pv - 2 * k.pad - gap - side, high = h - 2 * k.strip - 4;
      const std = Math.min(free, k.scale * high), max = Math.min(free, high);
      const lead = Math.max(k.pad, (pv - std - gap - side) / 2);
      assert(std >= 0.9 * max && std + 2 * (k.strip + k.air) <= h && lead + std + gap + side + k.pad <= pv + 0.5,
        `33.0：${w}×${h} 棋盘 ${Math.round(std)}（最大 ${Math.round(max)}），一栏 ${Math.round(side)}，两样居中、都在窗口里`);
    }
  }
}
