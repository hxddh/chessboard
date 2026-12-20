/**
 * 30.0 心智减法: what a right-click gets (copy-menu.js menuFor) and how a
 * copied engine line is written (numberLine), on a small fake DOM.
 *
 * Run: node scripts/test-copy-menu.mjs
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { compileModuleSync } from "./bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(compileModuleSync(path.join(root, "src/web/js/copy-menu.js")), ctx, { filename: "copy-menu.js" });
const { menuFor, numberLine, pgnTo, READING } = ctx;

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}

// --- a fake DOM: enough of closest() / contains() for the selectors used ---
function simpleMatch(el, sel) {
  const m = /^([a-z]+)?(#[\w-]+)?((?:\.[\w-]+)*)(\[[\w-]+(?:='[^']*')?\])?$/.exec(sel.trim());
  if (!m) throw new Error("fake DOM cannot read " + sel);
  if (m[1] && el.tag !== m[1]) return false;
  if (m[2] && el.id !== m[2].slice(1)) return false;
  if (m[3]) for (const c of m[3].split(".").filter(Boolean)) if (!el.cls.includes(c)) return false;
  if (m[4]) {
    const a = /^\[([\w-]+)(?:='([^']*)')?\]$/.exec(m[4]);
    if (!(a[1] in el.attrs)) return false;
    if (a[2] !== undefined && el.attrs[a[1]] !== a[2]) return false;
  }
  return true;
}
function matches(el, sel) {
  return sel.split(",").some((one) => {
    const parts = one.trim().split(/\s+/);
    if (!simpleMatch(el, parts[parts.length - 1])) return false;
    if (parts.length === 1) return true;
    for (let p = el.parentElement; p; p = p.parentElement) if (simpleMatch(p, parts[0])) return true;
    return false;
  });
}
function node(tag, opts = {}, kids = []) {
  const el = { nodeType: 1, tag, id: opts.id || "", cls: opts.cls || [], attrs: opts.attrs || {}, parentElement: null, children: kids };
  for (const k of kids) k.parentElement = el;
  el.closest = (sel) => { for (let e = el; e; e = e.parentElement) if (matches(e, sel)) return e; return null; };
  el.contains = (o) => { for (let e = o; e; e = e.parentElement) if (e === el) return true; return false; };
  return el;
}
const text = (parent) => ({ nodeType: 3, parentElement: parent });

const lessonP = node("p");
const lesson = node("div", { id: "lesson-text" }, [lessonP]);
const field = node("textarea", { id: "an-text" });
const chip = node("button", { cls: ["pv-chip"] });
const pvRow = node("div", { cls: ["pv-row"] }, [chip]);
const live = node("div", { id: "live-line" }, [pvRow]);
const blank = node("div", { cls: ["stage"] });
const board = node("canvas", { id: "board" });
const aboutDd = node("dd", { id: "about-version" });
const about = node("div", { id: "about-modal" }, [node("dl", {}, [aboutDd])]);
const editable = node("div", { attrs: { contenteditable: "true" } });
node("body", {}, [lesson, field, live, blank, board, about, editable]);

const none = { isCollapsed: true, anchorNode: null, toString: () => "" };
const sel = (anchor, s = "Develop the knight") => ({ isCollapsed: false, anchorNode: anchor, toString: () => s });

assert(menuFor(field, none) === "native", "a text field gets the system's menu (cut / copy / paste)");
assert(menuFor(editable, none) === "native", "…and so does a contenteditable");
assert(menuFor(lessonP, sel(text(lessonP))) === "native", "a selection inside the lesson text, clicked on: the system's menu (Copy)");
assert(menuFor(lessonP, none) === "none", "…the same text with nothing selected: no menu (no 重新载入 from a stray right-click)");
assert(menuFor(lessonP, sel(text(lessonP), "   ")) === "none", "…a selection of nothing but spaces is no selection");
assert(menuFor(blank, sel(text(lessonP))) === "none", "a right-click away from the selection: no menu");
assert(menuFor(aboutDd, sel(text(aboutDd), "30.0.0")) === "native", "the version in 关于 can be selected and copied (#about-modal dd)");
assert(menuFor(chip, none) === "line" && menuFor(pvRow, none) === "line", "an engine line: this app's 复制这条线");
assert(menuFor(board, none) === "none" && menuFor(blank, none) === "none", "the board and blank space: no menu");
assert(menuFor(text(lessonP), sel(text(lessonP))) === "native", "a text node as the target reads as its element");
assert(menuFor(null, none) === "none", "no target: no menu, no throw");

assert(numberLine("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ["e4", "e5", "Nf3"]) === "1. e4 e5 2. Nf3",
  "a line from the start: 1. e4 e5 2. Nf3");
assert(numberLine("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 12", ["Qd7", "Rfe1", "h6"]) === "12... Qd7 13. Rfe1 h6",
  "Black to move: 12... Qd7 13. Rfe1 h6");
assert(numberLine("8/8/8/8/8/8/8/8 w - - 0", ["Kb2"]) === "1. Kb2", "a FEN with no move number counts from 1");
assert(numberLine("x w - - 0 7", []) === "", "no moves: nothing to copy");

// 30.0: the move list's 「复制到此处的 PGN」
assert(pgnTo("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ["e4", "e5", "Nf3"]) === "1. e4 e5 2. Nf3 *",
  "PGN up to a move from the start: the moves and *, no tags needed");
{
  const fen = "8/8/8/4k3/8/8/4K3/4R3 w - - 0 40";
  const p = pgnTo(fen, ["Re4+"]);
  assert(p === '[SetUp "1"]\n[FEN "' + fen + '"]\n\n40. Re4+ *', "from a set-up position: SetUp and FEN, then the numbered moves (" + JSON.stringify(p) + ")");
}
assert(pgnTo("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", []) === "*", "no moves: an empty game, still PGN");

// the regions the CSS makes selectable are the regions READING names
{
  const css = fs.readFileSync(path.join(root, "src/web/styles.css"), "utf8");
  const block = /\/\* 30\.0 心智减法: text written to be read[\s\S]*?\*\/\s*([^{]+)\{\s*user-select: text/.exec(css);
  const cssSel = block ? block[1].split(",").map((s) => s.trim()).filter(Boolean).sort().join() : "";
  const jsSel = READING.split(",").map((s) => s.trim()).sort().join();
  assert(!!block && cssSel === jsSel, "styles.css makes selectable exactly the regions copy-menu.js reads as text (" + cssSel + ")");
}

// Windows: the shell no longer turns the web view's menus off — the page decides
{
  const host = fs.readFileSync(path.join(root, "src/native/webview2_host.cpp"), "utf8");
  assert(!/put_AreDefaultContextMenusEnabled\(FALSE\)/.test(host) && /put_AreDevToolsEnabled\(FALSE\)/.test(host),
    "webview2_host.cpp: DevTools still off in a release, the right-click menu left to the page");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("copy-menu: all passed");
