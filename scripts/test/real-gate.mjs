/**
 * 21.0 G1 / G5, and the release's checksums — the static half of the real
 * machine gate (docs/review-19.0-and-v21-plan.md §4.3, §5 G).
 *
 *   G5  the bundle's engine floor matches the oldest system the app claims:
 *       scripts/bundle.mjs targets chrome111 / safari16.4 (or older) while
 *       the packaged Info.plist says macOS 13.3 and build.zig links for 13.0
 *       (26.0; until 25.x safari15 and macOS 11.0), and styles.css uses
 *       nothing Safari 16.4 lacks unless an @supports guard says so; no
 *       module Worker. 20.0 raised the target to es2022, used color-mix()
 *       unguarded and built a module Worker, and CI's macOS 26 / Windows 2025
 *       never noticed.
 *   G1  the automation jobs walk the pages (the `pages` scenario), take the
 *       screenshots and upload them as webview-shots-<os>, whatever the result.
 *   SHA256SUMS.txt  release.yml writes one for the three packages and
 *       attaches it beside them.
 *
 * Part of scripts/test-chess.mjs, which runs every module here in order.
 */
import fs from "fs";
import path from "path";
import { assert, root, WEB_JS, GENERATED_JS } from "./harness.mjs";

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");

/**
 * The Safari whose WebKit each declared macOS floor ships with — the
 * bundle's safari target may not be newer. Keyed by the Info.plist's
 * LSMinimumSystemVersion, the line that stops an older system launching
 * the app: 13.3 → 16.4 (Ventura 13.0 shipped Safari 16.1, 13.1 16.2, 13.3
 * 16.4 — an update merely offered does not count, v8-1-plan §5). Until
 * 25.x it was { "11.0": 15 }, read off build.zig (26.0, review-25.4 §3.6).
 * Raising the floor is a row here, a target in bundle.mjs and the line in
 * add-pgn-doctype.sh, together (G5).
 */
export const SAFARI_FLOOR = { "13.3": "16.4" };
/**
 * WebView2 is evergreen; the target is the oldest Chromium the bundle may
 * assume. 111 is Safari 16.4's ES level (26.0; 100 until 25.x).
 */
export const CHROME_MAX = 111;
/** "16.4" → [16, 4] */
const ver = (v) => String(v).split(".").map(Number);
/** a ≤ b, part by part */
function verLe(a, b) {
  const x = ver(a), y = ver(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return true;
}

/**
 * CSS a Safari 16.4 WebKit does not have, and the word an @supports guard's
 * condition must name for it. 26.0: color-mix() (16.2), :has() (15.4) and
 * @container (16.0) left the list with the floor; nesting (16.5) is caught
 * by walkCss itself. `custom`: only judged in a custom property's
 * value (where an unknown function is not dropped at parse time but turns
 * the property invalid at computed time, so every var() of it is unset —
 * the 10.1 note in styles.css); `selector`: in a rule's selector; `at`: an
 * at-rule's prelude; `value`: in any declaration's value.
 */
const FEATURES = [
  { id: "light-dark", re: /light-dark\(/, where: ["value", "custom"], guard: "light-dark" },
  { id: "@starting-style", re: /^@starting-style\b/, where: ["at"], guard: "starting-style" },
  { id: "@scope", re: /^@scope\b/, where: ["at"], guard: "scope" },
];

/**
 * Unguarded uses the floor's WebKit drops whole at parse time, kept as they
 * shipped. 19.0 listed 45 — 23 `color-mix()` declarations and 22 `:has()`
 * rules that Safari 15 dropped — and the register only ever shrinks. 26.0
 * emptied it: on the 13.3 floor's Safari 16.4 both parse, so none of the 45
 * is a degradation any more. It stays empty; a new use of something the
 * floor lacks goes under @supports instead.
 */
export const PARSE_TIME_DROPS = {};

/**
 * Walk a stylesheet: every rule with its selector (or at-rule prelude), the
 * at-rules around it, and its declarations. Comments and strings are read
 * past. A `{` inside a style rule is CSS nesting (Safari 16.5) and is
 * reported as such.
 * @param {string} css
 * @returns {{rules: {prelude: string, outer: string[], decls: string[]}[], nested: string[]}}
 */
export function walkCss(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const rules = [], nested = [];
  const stack = [];
  let buf = "";
  const isStyle = (p) => p && !p.startsWith("@") && !/^(from|to|\d+(\.\d+)?%)(\s*,\s*(from|to|\d+(\.\d+)?%))*$/.test(p);
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "\"" || ch === "'") {
      const end = src.indexOf(ch, i + 1);
      buf += src.slice(i, end < 0 ? src.length : end + 1);
      i = end < 0 ? src.length : end;
      continue;
    }
    if (ch === "{") {
      // the prelude is what follows the last declaration in this block
      const at = buf.lastIndexOf(";");
      const prelude = buf.slice(at + 1).trim().replace(/\s+/g, " ");
      const top = stack[stack.length - 1];
      if (top && isStyle(top.prelude)) nested.push(top.prelude + " { " + prelude);
      if (top) top.body += buf.slice(0, at + 1);
      const rule = { prelude, outer: stack.map((s) => s.prelude), body: "" };
      stack.push(rule);
      buf = "";
    } else if (ch === "}") {
      const rule = stack.pop();
      if (!rule) { buf = ""; continue; }
      rule.body += buf;
      buf = "";
      rules.push({ prelude: rule.prelude, outer: rule.outer, decls: rule.body.split(";").map((d) => d.trim()).filter(Boolean) });
    } else buf += ch;
  }
  return { rules, nested };
}

/**
 * The uses of FEATURES in `css` no @supports around them names.
 * @returns {{id: string, where: string, at: string}[]}
 */
export function unguarded(css) {
  const { rules, nested } = walkCss(css);
  const out = nested.map((n) => ({ id: "nesting", where: "selector", at: n }));
  for (const r of rules) {
    const guards = r.outer.filter((p) => p.startsWith("@supports")).join(" ");
    for (const f of FEATURES) {
      if (guards.includes(f.guard) || (r.prelude.startsWith("@supports") && r.prelude.includes(f.guard))) continue;
      if (f.where.includes("at") && f.re.test(r.prelude)) out.push({ id: f.id, where: "at", at: r.prelude });
      if (f.where.includes("selector") && !r.prelude.startsWith("@") && f.re.test(r.prelude)) out.push({ id: f.id, where: "selector", at: r.prelude });
      for (const d of r.decls) {
        const custom = /^--[\w-]+\s*:/.test(d);
        if ((custom && f.where.includes("custom")) || (!custom && f.where.includes("value"))) {
          if (f.re.test(d)) out.push({ id: f.id, where: custom ? "custom" : "value", at: r.prelude + " { " + d });
        }
      }
    }
  }
  return out;
}

/** Every hand-written script under src/web/js (the generated bundle, chunks and engine sources left out). */
function webSources(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...webSources(p));
    else if (e.name.endsWith(".js") && !GENERATED_JS.test(e.name) && !/^maia-1.*\.js$/.test(e.name)) out.push(p);
  }
  return out;
}

export async function run() {
  // --- G5: the bundle's floor, the system's floor ---------------------------
  {
    const bundle = read("scripts/bundle.mjs");
    const targets = [...bundle.matchAll(/\btarget:\s*\[([^\]]*)\]/g)].map((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    const zig = read("build.zig");
    // 30.0: the Zig target's own os_version_min too — it said 11.0 under two 13.0 flags
    const mins = [...new Set([...zig.matchAll(/-mmacosx-version-min=([\d.]+)/g)].map((m) => m[1])
      .concat([...zig.matchAll(/os_version_min = \.\{ \.semver = \.\{ \.major = (\d+), \.minor = (\d+)/g)].map((m) => m[1] + "." + m[2])))];
    // the line the system reads: the packaged Info.plist (scripts/add-pgn-doctype.sh writes it after `native package`)
    const plistMin = (/\$PB -c "Add :LSMinimumSystemVersion string ([\d.]+)"/.exec(read("scripts/add-pgn-doctype.sh")) || [])[1];
    assert(targets.length >= 3 && targets.every((t) => JSON.stringify(t) === JSON.stringify(targets[0])),
      "G5: every esbuild call in bundle.mjs names the same target (" + targets.map((t) => t.join("+")).join(" / ") + ")");
    const t = targets[0] || [];
    const chrome = t.map((x) => /^chrome(\d+)$/.exec(x)).filter(Boolean).map((m) => +m[1]);
    const safari = t.map((x) => /^safari(\d+(?:\.\d+)?)$/.exec(x)).filter(Boolean).map((m) => m[1]);
    assert(chrome.length === 1 && safari.length === 1 && chrome.length + safari.length === t.length,
      "G5: the target is one Chromium and one Safari floor, nothing else (no esNNNN that would let newer syntax through) (" + t.join(", ") + ")");
    assert(plistMin && plistMin in SAFARI_FLOOR,
      "G5: the packaged Info.plist declares LSMinimumSystemVersion, one this check knows the WebKit of (" + plistMin + ")");
    assert(mins.length === 1 && ver(mins[0])[0] === ver(plistMin)[0] && verLe(mins[0], plistMin),
      "G5: build.zig links every macOS source for one minimum, of the plist's major and not above it (" + mins.join(", ") + " vs " + plistMin + ")");
    assert(safari.length === 1 && verLe(safari[0], SAFARI_FLOOR[plistMin]) && chrome[0] <= CHROME_MAX,
      "G5: the bundle assumes no newer engine than the system floor gives: safari" + safari[0] + " ≤ safari" + SAFARI_FLOOR[plistMin] +
      " (macOS " + plistMin + "), chrome" + chrome[0] + " ≤ chrome" + CHROME_MAX);
    // …and the floor is the one the README tells a downloader
    assert(read("README.md").includes("macOS " + plistMin),
      "G5: README's download table names the floor (macOS " + plistMin + ")");
  }

  // --- G5: styles.css on the floor's Safari (16.4) -------------------------
  {
    // the scanner itself, on what it must catch and what it must let by
    const flagged = (css) => unguarded(css).map((u) => u.id + ":" + u.where);
    assert(flagged(".a { color: red; & .b { color: blue } }").join() === "nesting:selector", "G5 scanner: nesting is caught");
    assert(flagged(":root { --x: light-dark(red, blue); }").join() === "light-dark:custom", "G5 scanner: a custom property holding light-dark() is caught");
    assert(flagged("@supports (color: light-dark(red, blue)) { :root { --x: light-dark(red, blue); } }").length === 0, "G5 scanner: …and let by under its @supports");
    assert(flagged("@starting-style { .a { opacity: 0 } }").join() === "@starting-style:at" && flagged(".a { color: light-dark(red, blue) }").join() === "light-dark:value",
      "G5 scanner: @starting-style and light-dark() are caught");
    assert(flagged("@media (min-width: 1px) { .a { color: red } } @keyframes k { from { opacity: 0 } to { opacity: 1 } } .u { background: url(\"a{b}.svg\") }").length === 0,
      "G5 scanner: @media, @keyframes and a brace in a string are not nesting");
    // 26.0: what the floor gave — color-mix() (16.2), :has() (15.4), @container (16.0) — passes unguarded
    assert(flagged(":root { --x: color-mix(in srgb, red 50%, blue); } .a:has(> b) { color: red } @container (min-width: 1px) { .a { color: red } }").length === 0,
      "G5 scanner (26.0): color-mix(), :has() and @container are on the floor and pass unguarded");

    const css = read("src/web/styles.css");
    const found = unguarded(css);
    assert(found.length === 0, "G5: styles.css uses nothing Safari 16.4 lacks outside an @supports guard — no nesting, light-dark(), @starting-style, @scope (" +
      (found.length ? found.slice(0, 6).map((b) => b.id + " in " + b.at.slice(0, 90)).join(" | ") : "none") + ")");
    assert(Object.keys(PARSE_TIME_DROPS).length === 0,
      "G5 (26.0): the parse-time register stays empty — it only shrinks, and the 13.3 floor emptied it (" + JSON.stringify(PARSE_TIME_DROPS) + ")");
    // …and the Safari 15 fallbacks went with that floor: no guard is left for what 16.4 has
    const stale = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@supports[^{;]*(?:color-mix|:has|container)/g)].map((m) => m[0]);
    assert(stale.length === 0, "G5 (26.0): no @supports guard for color-mix(), :has() or container queries — the floor has them (" + stale.join(" | ") + ")");
  }

  // --- G5: no module Worker -------------------------------------------------
  {
    const offenders = [];
    for (const f of webSources(WEB_JS)) {
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(/new\s+(?:Shared)?Worker\s*\(([^;]*)/g)) {
        if (/type\s*:\s*["'`]module["'`]/.test(m[1])) offenders.push(path.relative(root, f));
      }
      if (/\btype\s*:\s*["'`]module["'`]/.test(text) && /Worker/.test(text) && !offenders.includes(path.relative(root, f))) offenders.push(path.relative(root, f) + " (an options object with type: \"module\")");
    }
    assert(offenders.length === 0, "G5: every Worker is a classic one — zero:// loads no module (" + (offenders.join(", ") || "none") + ")");
  }

  // --- G1: the automation jobs walk the pages and keep the screenshots ------
  {
    const { SCENARIO_NAMES, PAGE_STEPS } = await import("../../src/web/js/selftest-scenarios.js");
    assert(SCENARIO_NAMES.includes("pages"), "G1: the page side has a `pages` scenario");
    const views = new Set(PAGE_STEPS.map((s) => s.view));
    const segs = [...new Set(PAGE_STEPS.filter((s) => s.view === "train").map((s) => s.seg))].sort();
    assert(["home", "play", "train", "me", "settings"].every((v) => views.has(v)) && segs.join() === "classic,course,endgame,opening,puzzle" &&
      PAGE_STEPS.some((s) => s.review) && PAGE_STEPS.some((s) => s.dark),
      "G1: the walk covers 今天, 下棋, 训练's five segments, 我的, 设置, a review and the dark appearance (" + PAGE_STEPS.map((s) => s.name).join(", ") + ")");
    // 22.0 G3′: Chinese — the source language — is walked in the real WebView too, and the profile's own language put back
    const zh = PAGE_STEPS.filter((s) => /^zh-/.test(s.name));
    assert(zh.length >= 4 && zh[0].lang === "zh-CN" && ["home", "play", "train", "settings"].every((v) => zh.some((s) => s.view === v)) &&
      PAGE_STEPS.some((s) => s.lang === "restore"),
      "22.0 G3′: the walk has 今天, 下棋, 课程 and 设置 in Chinese, and restores the profile's language after them (" + zh.map((s) => s.name).join(", ") + ")");
    const driver = read("scripts/automation-scenarios.mjs");
    // 22.0 G2′ / F5: a whole-screen picture does not pass; the first launch's menu bar is held against the page's language
    assert(/!\/whole screen\/\.test\(s\.how\)/.test(driver) && /GetWindowRect/.test(driver) && /check\("F5:menu-language"/.test(driver),
      "22.0 G2′ / F5: the driver fails a whole-screen shot, captures the Windows window by its rectangle, and checks the menu bar's language");
    assert(/await scenario\("pages",/.test(driver) && /captureWindow\(app\.child\.pid, file\)/.test(driver) && /check\("G1:shot:" \+ name, s && s\.bytes > 1000 && !s\.late/.test(driver),
      "G1: automation-scenarios.mjs runs `pages`, screenshots each page from outside, and fails a missing, empty or late shot");
    assert(/screencapture/.test(driver) && /CopyFromScreen/.test(driver), "G1: the screenshots are the OS's — screencapture on macOS, CopyFromScreen on Windows");
    for (const [wf, os] of [[".github/workflows/build-macos.yml", "macos"], [".github/workflows/build-windows.yml", "windows"]]) {
      const text = read(wf);
      const job = text.slice(text.indexOf("\n  automation:\n"));
      assert(/node scripts\/automation-scenarios\.mjs "\$AUTO_EXE"[^\n]* --shots webview-shots\n/.test(job), wf + ": the scenarios step writes the screenshots to webview-shots/");
      const up = /- uses: actions\/upload-artifact@v7\n {8}if: always\(\)\n {8}with:\n {10}name: (webview-shots-\w+)\n {10}path: webview-shots\/\n/.exec(job);
      assert(up && up[1] === "webview-shots-" + os, wf + ": the screenshots are uploaded as webview-shots-" + os + ", pass or fail (" + (up && up[1]) + ")");
    }
  }

  // --- 21.0: SHA256SUMS.txt beside the three packages -----------------------
  {
    const rel = read(".github/workflows/release.yml").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    const step = (name) => rel.indexOf("- name: " + name + "\n");
    const at = step("checksums");
    const body = at < 0 ? "" : rel.slice(at, rel.indexOf("\n      - ", at + 1));
    assert(at > step("both packages are here") && at < rel.indexOf("gh release create"),
      "release.yml: the checksums step comes after the packages are checked in dist/ and before the release is drafted");
    assert(/working-directory: dist\n/.test(body) &&
      /sha256sum Chessboard-macOS-arm64\.zip Chessboard-macOS-arm64\.dmg Chessboard-Windows-x64\.zip > SHA256SUMS\.txt\n/.test(body) &&
      /sha256sum -c SHA256SUMS\.txt/.test(body),
      "release.yml: SHA256SUMS.txt holds the three packages by their bare names (checkable in a download folder), and is checked once written");
    assert(/\*SHA256SUMS\.txt\*\) ;; \*\) echo "missing SHA256SUMS\.txt"; exit 1;;/.test(rel), "release.yml: the drafted release is checked for SHA256SUMS.txt");
  }
}
