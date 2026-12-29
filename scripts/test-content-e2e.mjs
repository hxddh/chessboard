/**
 * Browser check for the two things 1.17 added: the six new endgame lessons and
 * the 实战 puzzle category.
 *
 * test-chess.mjs proves the *data* is well formed — every FEN loads, every
 * solution is legal and canonical, every claimed gain matches the line. What it
 * cannot see is whether any of it reaches the screen. This drives the real page
 * with real clicks: opens each lesson, checks the prose and the diagram render,
 * plays a wrong move and a right one, then does the same for a real-game tactic
 * including the demonstration that follows the key move.
 *
 * It also guards the emphasis renderer. The course has marked its key sentence
 * with `**…**` since 1.4 and the renderer set textContent, so every reader saw
 * the asterisks — 24 paragraphs of it, unnoticed through twelve releases,
 * because nothing ever looked at the rendered lesson.
 *
 * Needs playwright-core and a browser (see scripts/e2e-browser.mjs —
 * E2E_BROWSER=chromium|webkit picks the engine). Exits 0 with a notice when either is
 * missing, so it can sit in the suite without becoming a hard dependency —
 * except under E2E_REQUIRED=1, where a skip is a failure. The release gate
 * sets it, so "the browser tests passed" cannot mean "they never ran":
 *   node scripts/test-content-e2e.mjs
 */
import fs from "fs";
import http from "http";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "src", "web");

import { launchBrowser, ENGINE } from "./e2e-browser.mjs";
import { compileModuleSync } from "./bundle.mjs";

/** v11-0-plan U3: the kinds, runs, themes and list are under 更多练法 */
async function openPzMore(page) { await page.evaluate(() => { const f = document.getElementById("pz-more"); if (f) f.open = true; }); }

// the same data the page will load, so the test knows the right answers
const data = { console };
data.globalThis = data; data.window = data;
vm.createContext(data);
for (const f of ["chess.js", "lessons.js", "puzzles.js"]) {
  vm.runInContext(compileModuleSync(path.join(ROOT, "js", f)), data, { filename: "module" });
}
const Chess = data.Chess;
const LESSONS = data.CHESS_LESSONS;
const ENDGAME = LESSONS.filter((l) => l.part === "残局基础");
const OPENING = LESSONS.filter((l) => l.part === "开局入门");
const REAL = data.CHESS_PUZZLES.filter((p) => p.cat === "real");

const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
/** M2 review: a file held back (ms) or refused ("fail") — the advanced lessons' chunk */
const held = {};
const server = http.createServer(async (req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  if (held[p] === "fail") { res.writeHead(404); res.end(); return; }
  if (held[p]) await new Promise((r) => setTimeout(r, held[p]));
  if (p === "/js/engine-src.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end("// stub"); return; }
  try {
    const d = fs.readFileSync(path.join(ROOT, p));
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const PORT = server.address().port;

let failed = 0;
const assert = (cond, msg, extra) => {
  if (cond) console.log("ok:", msg, extra || "");
  else { failed++; console.error("FAIL:", msg, extra || ""); }
};

const browser = await launchBrowser();
console.log("引擎:", ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
await ctx.addInitScript(() => {
  localStorage.setItem("chess.settings", JSON.stringify({
    mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false }));
  localStorage.setItem("chess.panelOpen", "1");
});
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
await page.goto(`http://127.0.0.1:${PORT}/`);
await page.waitForTimeout(1000);
await page.click("#pick-cancel", { timeout: 1500 }).catch(() => {});

/**
 * Which squares hold a piece, read off the canvas.
 * Compared by luminance spread rather than against the square's own colour:
 * every cburnett piece carries a dark outline, and in the notebook theme a
 * white piece sits on a near-white square.
 */
const occupied = () => page.evaluate(() => {
  const c = document.getElementById("board"); const g = c.getContext("2d");
  const step = c.width / 8; const on = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const x = Math.round(f * step + step * 0.2), y = Math.round(r * step + step * 0.2);
    const w = Math.max(4, Math.round(step * 0.6));
    const d = g.getImageData(x, y, w, w).data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) {
      // v8-0-plan A5: the top-right corner carries a move's ✓ / ✗ badge — a
      // mark on the square, not a man on it
      const px = (i / 4) % w, py = Math.floor(i / 4 / w);
      if (px > w * 0.5 && py < w * 0.5) continue;
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      if (l < lo) lo = l; if (l > hi) hi = l;
    }
    if (hi - lo > 60) on.push("abcdefgh"[f] + (8 - r));
  }
  return on.sort().join(",");
});
const squaresOf = (fen) => {
  const rows = fen.split(" ")[0].split("/"); const out = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { out.push("abcdefgh"[f] + (8 - r)); f++; } }
  });
  return out.sort().join(",");
};
const squareAt = (s) => page.evaluate((x) => {
  const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
  const f = x.charCodeAt(0) - 97, rk = 8 - +x[1];
  const fl = document.body.classList.contains("flipped");
  const co = fl ? 7 - f : f, ro = fl ? 7 - rk : rk, z = r.width / 8;
  return { x: r.left + (co + .5) * z, y: r.top + (ro + .5) * z };
}, s);
const tap = async (s) => { const p = await squareAt(s); await page.mouse.click(p.x, p.y); await page.waitForTimeout(240); };
const move = async (a, b) => { await tap(a); await tap(b); await page.waitForTimeout(300); };
// the toast element is reused rather than re-added, so read its live text.
// 7.7 (v7-7-plan §4): a puzzle's right / wrong is said on its feedback card
// beside the board, so that is read with the toasts.
const toasts = () => page.evaluate(() => [...document.querySelectorAll(".toast, #puzzle-feedback")].map((x) => x.textContent).join(" | "));
/** a lesson demonstrates its first move on entry, and swallows a click while it does */
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    const busy = await page.evaluate(() => /演示中|Showing/.test(document.getElementById("lesson-task").textContent));
    if (!busy) break;
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(200);
};

/**
 * 9.0 S3: into 训练 at segment `seg` (course | puzzle | endgame | classic) —
 * the rail's 训练, then the switch over the panel. The old mode segment
 * ([data-mode] learn / puzzle) is gone; this is the player's way in now.
 */
async function toTrain(pg, seg) {
  const lit = () => pg.evaluate(() => {
    const row = document.getElementById("train-seg");
    const b = row && !row.hidden && row.querySelector("button[data-seg].active");
    return b ? b.dataset.seg : null;
  });
  if (!(await lit())) { await pg.click('#rail button[data-view="train"]'); await pg.waitForTimeout(300); }
  if ((await lit()) !== seg) { await pg.click('#train-seg button[data-seg="' + seg + '"]'); await pg.waitForTimeout(300); }
  // the list is drawn only while its fold is open (9.0 S3: a kind is thousands)
  if (seg === "puzzle") await openPuzzleList(pg);
  return lit();
}
async function openPuzzleList(pg) {
  const shut = await pg.evaluate(() => { const f = document.getElementById("pz-list-fold"); return !!f && !f.open; });
  if (shut) { await openPzMore(pg); await pg.click("#pz-list-fold > summary"); await pg.waitForTimeout(200); }
}

/**
 * 9.0 S1: 今天's hero card — the plan's step (or the game in progress) on a
 * board, its go button, and the plan as a list of steps. Read on the page
 * itself (the rail's 今天): it is drawn only where it is seen.
 */
async function todayHero(pg) {
  await pg.click('#rail button[data-view="home"]');
  await pg.waitForTimeout(400);
  return pg.evaluate(() => ({
    view: document.getElementById("app").getAttribute("data-view"),
    title: document.getElementById("today-hero-title").textContent.trim(),
    meta: document.getElementById("today-hero-meta").textContent.trim(),
    go: document.getElementById("today-go").textContent.trim(),
    steps: [...document.querySelectorAll("#daily-plan .daily-step")].map((li) => ({
      what: (li.querySelector(".daily-what") || {}).textContent || "",
      cur: li.classList.contains("current"), done: li.classList.contains("done") })),
  }));
}

// --- every lesson in the course -------------------------------------------
// Through 1.19 this loop ran over the opening and endgame blocks only — 16 of
// 57 lessons. The other 41 had never been opened in a real page. Extending it
// turned up no app defect, but it did turn up a limitation in THIS file:
// `occupied()` reads pieces off the canvas by luminance spread, and a stars
// lesson paints its star markers on empty squares, which read exactly like
// pieces. So the expected set for a stars task is pieces ∪ stars-not-yet-taken.
assert(await toTrain(page, "course") === "course", "9.0 S3：从导航进训练 · 课程");
await page.waitForTimeout(200);
assert(ENDGAME.length >= 8, `残局基础有 ${ENDGAME.length} 课`);
assert(OPENING.length >= 8, `开局入门有 ${OPENING.length} 课`);
assert(LESSONS.length >= 60, `课程共 ${LESSONS.length} 课,这一轮全都要点开`);

/** what the canvas should show: the men on the board plus any live star marks */
const shown = (fen, stars) =>
  [...new Set(squaresOf(fen).split(",").filter(Boolean).concat(stars))].sort().join(",");

for (const les of LESSONS) {
  const opened = await page.evaluate((want) => {
    const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
    const row = rows.find((r) => (r.textContent || "").includes(want));
    if (!row) return false;
    row.click();
    return true;
  }, les.title);
  await page.waitForTimeout(500);
  assert(opened, `${les.id}:课程列表里点得开`);
  if (!opened) continue;

  const emph = await page.evaluate(() => ({
    stars: (document.getElementById("lesson-text").textContent.match(/\*\*/g) || []).length,
    strong: document.querySelectorAll("#lesson-text strong").length,
    paras: document.querySelectorAll("#lesson-text p").length,
  }));
  assert(emph.paras === les.text.length, `${les.id}:${les.text.length} 段课文都渲染了`, `实际 ${emph.paras} 段`);
  const wantsBold = les.text.some((p) => p.includes("**"));
  assert(emph.stars === 0 && (!wantsBold || emph.strong > 0),
    `${les.id}:重点是粗体,不是一对星号`, JSON.stringify(emph));

  await settle();
  const on = await occupied();
  // a demo (27.0: only on 演示 or a second miss, never on entry) leaves the
  // board one move past the diagram, so either reading is correct
  const allowed = [];
  les.tasks.forEach((task, k) => {
    let live = task.type === "stars" ? [...(task.stars || [])] : [];
    allowed.push([`第 ${k + 1} 题`, shown(task.fen, live)]);
    const g = new Chess(task.fen);
    (task.solution || []).forEach((san, s) => {
      const mv = g.move(san)
        || g.move({ from: san.slice(0, 2), to: san.slice(2, 4), promotion: "q" });
      if (!mv) return;
      live = live.filter((sq) => sq !== mv.to); // that star has been collected
      if (task.type === "stars") {
        // the runtime hands the turn straight back, so the demo never leaves
        // the board on Black's move
        const f = g.fen().split(" "); f[1] = "w"; f[3] = "-"; g.load(f.join(" "));
      }
      allowed.push([`第 ${k + 1} 题走完第 ${s + 1} 步`, shown(g.fen(), live)]);
    });
  });
  const hit = allowed.find(([, sqs]) => sqs === on);
  assert(!!hit, `${les.id}:棋盘上摆的是这一课的局面`, hit ? hit[0] : `实际 ${on}`);
}

// 缺陷 24: the course teaches a motif once and the puzzle set holds 21 more of
// the same, with nothing joining them. The button has to appear where there is
// somewhere to go, land on a puzzle of that motif, and not exist where there is
// not — a greyed-out button here would be the P3 rule broken again.
{
  const withP = LESSONS.find((l) => l.practice === "捉双");
  const without = LESSONS.find((l) => !l.practice && l.part === "吃子与价值");
  const open = async (title) => {
    await page.evaluate((want) => {
      const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
      rows.find((r) => (r.textContent || "").includes(want))?.click();
    }, title);
    await page.waitForTimeout(400);
  };
  const btn = () => page.evaluate(() => {
    const b = document.getElementById("lesson-practice");
    return { hidden: !!b.hidden, disabled: !!b.disabled, text: b.textContent || "" };
  });

  await open(without.title);
  const off = await btn();
  assert(off.hidden, `${without.id}:没有配套题目就不显示按钮`, JSON.stringify(off));

  await open(withP.title);
  const on2 = await btn();
  assert(!on2.hidden && !on2.disabled && /\d/.test(on2.text),
    `${withP.id}:有配套题目就显示按钮,并报出题数`, JSON.stringify(on2));

  await page.evaluate(() => document.getElementById("lesson-practice").click());
  await page.waitForTimeout(700);
  const landed = await page.evaluate(() => ({
    mode: document.getElementById("app").getAttribute("data-mode"),
    goal: ["puzzle-eye", "puzzle-task", "puzzle-sub"].map((i) => document.getElementById(i)).filter((n) => !n.hidden).map((n) => n.textContent.trim()).join(" · "),
    fen: window.__chess.puzzle(),
  }));
  // 10.0 M0: the goal line no longer names the motif (it gave the answer
  // away), so the puzzle is identified by its position — one of the set the
  // button draws from, the tactics labelled with the lesson's motif
  const place = (f) => (f || "").split(" ")[0];
  const pool = data.CHESS_PUZZLES.filter((p) => p.cat === "tac" && p.motif === withP.practice).map((p) => place(p.fen));
  assert(landed.mode === "puzzle" && pool.includes(place(landed.fen)) && !landed.goal.includes(withP.practice),
    `${withP.id}:按下去落在同一母题的题目上(题面不说母题)`, JSON.stringify(landed));

  // back to the course for the checks that follow
  await toTrain(page, "course");
  await page.waitForTimeout(200);
}

// 10.0 M0: a tap task counts its taps in words of its own (点第 x 处，共 n 处),
// not as a bare (1/3) beside the lesson's dots and Today's 第 x 项
{
  const les = LESSONS.find((l) => l.tasks[0].type === "tap");
  await page.evaluate((want) => {
    const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
    rows.find((r) => (r.textContent || "").includes(want))?.click();
  }, les.title);
  await page.waitForTimeout(500);
  await settle();
  const said = await page.evaluate(() => document.getElementById("lesson-task").textContent);
  const n = les.tasks[0].steps.length;
  assert(said.endsWith("（点第 1 处，共 " + n + " 处）") && !/\(\d\/\d\)/.test(said), "10.0 M0 点格子的题按「第几处」计数", said);
}

// a wrong move on a one-answer task is refused, with that task's own hint
{
  // whichever lesson opens on a single-answer move task — naming one by id
  // meant that adding a task to the front of that lesson silently retargeted
  // this check at a task it was never written for
  const les = LESSONS.find((l) => l.tasks[0].type === "move" && l.tasks[0].goal === "one-of"
    && l.tasks[0].retry && (l.tasks[0].accept || []).length === 1);
  if (les) {
    await page.evaluate((want) => {
      const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
      rows.find((r) => (r.textContent || "").includes(want))?.click();
    }, les.title);
    await page.waitForTimeout(500);
    await settle();
    const task = les.tasks[0];
    const g = new Chess(task.fen);
    const right = task.solution[0];
    const wrong = g.moves({ verbose: true }).find((m) => m.san !== right);
    await move(wrong.from, wrong.to);
    assert((await occupied()) === squaresOf(task.fen), "走错之后局面退回原样");
    const hint = await toasts();
    assert(hint.length > 0 && hint !== "", "走错给的是这一课自己的提示", hint);
    const rm = new Chess(task.fen).moves({ verbose: true }).find((m) => m.san === right);
    await move(rm.from, rm.to);
    const advanced = await page.evaluate(() => document.getElementById("lesson-task").textContent);
    assert(!advanced.includes(les.tasks[0].prompt), "走对之后进到下一题", advanced.slice(0, 40));
  }
}

// 19.0 T4: a lesson finished after the answer had to be shown is not ✓ —
// the card says so and 重来 starts the whole lesson again
{
  const les = LESSONS.find((l) => l.id === "decoy");
  await page.evaluate((want) => {
    const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
    rows.find((r) => (r.textContent || "").includes(want))?.click();
  }, les.title);
  await page.waitForTimeout(500);
  await settle();
  for (const [ti, task] of les.tasks.entries()) {
    await page.waitForFunction((p) => document.getElementById("lesson-task").textContent.includes(p.slice(0, 8)), task.prompt, { timeout: 8000 }).catch(() => {});
    const g = new Chess(task.fen);
    if (ti === 0) {
      const wrongs = g.moves({ verbose: true }).filter((m) => !task.accept.includes(m.san)).slice(0, 2);
      for (const w of wrongs) { await move(w.from, w.to); await page.waitForTimeout(300); }
      await settle(); // 27.0: the second miss plays the solution — watched to its end
    }
    const rm = g.moves({ verbose: true }).find((m) => m.san === task.solution[0]);
    await move(rm.from, rm.to);
    await page.waitForTimeout(1500);
  }
  const r = await page.evaluate((id) => ({
    task: document.getElementById("lesson-task").textContent,
    done: !!(JSON.parse(localStorage.getItem("chess.learn") || "{}").done || {})[id],
  }), les.id);
  assert(!r.done && r.task.includes("先不打 ✓"), "19.0 T4 看过答案做完的课不打 ✓，卡片说明为什么", JSON.stringify(r).slice(0, 160));
  await page.click("#lesson-restart");
  await page.waitForTimeout(600);
  const again = await page.evaluate(() => document.getElementById("lesson-task").textContent);
  assert(again.includes(les.tasks[0].prompt.slice(0, 8)), "19.0 T4 「重来」从这一课的第一步开始", again.slice(0, 60));
}

// 27.0 (review-26.0 §5.2) 先做后看: the course's own practice is not given
// away on entry. Through 26.0 half the lessons played their first task's
// solution the moment they opened; now the demo plays after a second miss,
// or when 演示 is pressed — and only the press is 「看了演示」 (W6).
const openLesson = async (les) => {
  await page.evaluate((want) => {
    const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
    rows.find((r) => (r.textContent || "").includes(want))?.click();
  }, les.title);
  await page.waitForTimeout(400);
};
const lessonCard = () => page.evaluate(() => ({
  task: document.getElementById("lesson-task").textContent,
  fb: (document.getElementById("lesson-fb") || {}).hidden ? "" : (document.getElementById("lesson-fb") || {}).textContent || "",
  demoing: (() => { const b = document.getElementById("lesson-demo"); return !!b && !b.hidden && b.disabled; })(),
  dot: [...document.querySelectorAll("#lesson-dots .lesson-dot")].findIndex((d) => d.classList.contains("current")),
}));
{
  // an unfinished lesson whose first task has a solution to play — the old entry demo
  const les = LESSONS.find((l) => l.id === "rook");
  await openLesson(les);
  let busy = false;
  for (let i = 0; i < 12; i++) { busy = busy || (await lessonCard()).demoing; await page.waitForTimeout(150); }
  const card = await lessonCard();
  const t0 = les.tasks[0];
  assert(!busy && !/演示中/.test(card.task) && card.task.includes(t0.prompt.slice(0, 8)) && (await occupied()) === shown(t0.fen, t0.stars),
    "27.0 先做后看：没学过的课打开时不演示本题的解，棋盘停在题目上等你走", JSON.stringify(card));
}
{
  // W6 + the merged rule: two misses play the solution, and the lesson
  // finished after it says why it has no ✓ — not 「看了答案」
  const les = LESSONS.find((l) => l.id === "decoy");
  await openLesson(les);
  const task = les.tasks[0];
  const g = new Chess(task.fen);
  const wrongs = g.moves({ verbose: true }).filter((m) => !task.accept.includes(m.san)).slice(0, 2);
  await move(wrongs[0].from, wrongs[0].to);
  const one = await lessonCard();
  await move(wrongs[1].from, wrongs[1].to);
  let two = await lessonCard();
  for (let i = 0; i < 6 && !two.demoing; i++) { await page.waitForTimeout(150); two = await lessonCard(); }
  assert(!one.demoing && two.demoing, "27.0 先做后看：错一次只给提示；连错两次才演示正解", JSON.stringify({ one, two }));
  await settle();
  for (const [ti, tk] of les.tasks.entries()) {
    await page.waitForFunction((p) => document.getElementById("lesson-task").textContent.includes(p.slice(0, 8)), tk.prompt, { timeout: 8000 }).catch(() => {});
    const rm = new Chess(tk.fen).moves({ verbose: true }).find((m) => m.san === tk.solution[0]);
    await move(rm.from, rm.to);
    await page.waitForTimeout(1500);
  }
  const end = await lessonCard();
  assert(/连错了两次/.test(end.task) && !/看了答案|看了演示/.test(end.task + end.fb) && /先不打 ✓/.test(end.task),
    "27.0 W6：应用在连错两次后给出的答案，不说成「看了答案」，只说有一步连错了两次、先不打 ✓", JSON.stringify(end));
}
{
  // pressing 演示 is looking at the answer: said so, and no ✓
  const les = LESSONS.find((l) => l.id === "goal");
  await openLesson(les);
  await page.click("#lesson-demo");
  await page.waitForTimeout(300);
  const playing = await lessonCard();
  await settle();
  for (const tk of les.tasks) {
    await page.waitForFunction((p) => document.getElementById("lesson-task").textContent.includes(p.slice(0, 8)), tk.prompt, { timeout: 8000 }).catch(() => {});
    const rm = new Chess(tk.fen).moves({ verbose: true }).find((m) => m.san === tk.solution[0]);
    await move(rm.from, rm.to);
    await page.waitForTimeout(1500);
  }
  const end = await lessonCard();
  const saved = await page.evaluate((id) => !!(JSON.parse(localStorage.getItem("chess.learn") || "{}").done || {})[id], les.id);
  assert(playing.demoing && /看了演示/.test(end.task) && !saved, "27.0 W6：主动按「演示」才算看了 —— 卡片说「看了演示」，这一课先不打 ✓", JSON.stringify({ playing: playing.demoing, end, saved }));
}
{
  // W4: in the 0.9 s between two tasks the board is still the last one's.
  // A square tapped then is the next task's tap — it used to be judged
  // against the next task and then lost to its reset (the next tap read
  // 「不是这格 —— 点击 …」), and any other click was answered for a board
  // that was about to change.
  const les = LESSONS.find((l) => l.id === "values");
  const [t0, t1] = les.tasks;
  assert(t0.type === "tap" && t1.type === "tap" && t1.fen === t0.fen, "W4：（第 15 课前两题都是点格子、同一局面）");
  await openLesson(les);
  for (const st of t0.steps) await tap(st.squares[0]);
  const p = await squareAt(t1.steps[0].squares[0]);
  await page.mouse.click(p.x, p.y); // inside the pause, as a quick player does
  await page.waitForTimeout(1400);
  const held = await lessonCard();
  assert(held.dot === 1 && held.task.includes("（点第 2 处，共 " + t1.steps.length + " 处）") && !/不是这格/.test(held.fb),
    "27.0 W4：两题之间点下的格子算在下一题上 —— 不吞、不说「不是这格」", JSON.stringify(held));
  // and a click that is no tap (the next task moves a piece) is not answered for the old board
  const les2 = LESSONS.find((l) => l.id === "squares");
  const [s0, s1] = les2.tasks;
  assert(s0.type === "tap" && s1.type === "stars", "W4：（第 2 课先点格子、再走子）");
  await openLesson(les2);
  for (const st of s0.steps) await tap(st.squares[0]);
  const q = await squareAt("a1");
  await page.mouse.click(q.x, q.y);
  const mid = await lessonCard();
  await page.waitForTimeout(1200);
  const after = await lessonCard();
  assert(!mid.fb && !after.fb && after.dot === 1 && (await occupied()) === shown(s1.fen, s1.stars),
    "27.0 W4：两题之间的其他点击不收 —— 不对着上一题的棋盘答话，下一题照常摆好", JSON.stringify({ mid, after }));
  // Codex on #147: king + bishop against a king is a finished game to chess.js
  // (insufficient material), and the click guard took that for the lesson
  // being over — the course's first piece move could not be made by hand
  for (const mv of s1.solution) await move(mv.slice(0, 2), mv.slice(2, 4));
  await page.waitForTimeout(1200);
  const walked = await lessonCard();
  assert(walked.dot === 2 || /完成|下一课/.test(walked.task), "27.0：第 2 课的象（王象对王，chess.js 判子力不足）点得动，两颗星收完这一题就过", JSON.stringify(walked));
}

// P5 的验收条件是「选得到的就有题」—— 缺陷 14 是选中之后列表一片空白。9.0 S3
// 起难度筛选（#row-puzzle-tier）和题型行都没有了，选得到的是六块「按类做题」：
// 每一块亮着的都得有题、点下去棋盘上有题、列表不空，而且亮的就是点的那块。
await toTrain(page, "puzzle");
await page.waitForTimeout(400);
{
  const tiles = await page.evaluate(() => [...document.querySelectorAll("#pz-groups button[data-group]")]
    .filter((b) => !b.hidden).map((b) => ({ g: b.dataset.group, n: (b.querySelector(".pz-tile-n") || {}).textContent || "" })));
  // 19.0 S6: five — 我的错题 went into 复习 (checked in the mines block)
  // 30.0: …and 开局 is 训练 · 开局, not a fifth tile
  assert(tiles.length === 4 && !tiles.some((x) => x.g === "mine" || x.g === "opening"),
    "9.0 S3 / 19.0 S6 / 30.0：四块按类做题，没有单独的我的错题、也没有第二个开局入口", JSON.stringify(tiles));
  for (const { g, n } of tiles.filter((x) => x.g !== "mine")) {
    await openPzMore(page); await page.click('#pz-groups button[data-group="' + g + '"]');
    let r = null;
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(150);
      r = await page.evaluate((x) => ({
        lit: [...document.querySelectorAll("#pz-groups button.active")].map((b) => b.dataset.group),
        n: document.getElementById("puzzle-list").children.length,
        task: document.getElementById("puzzle-task").textContent || "",
      }), g);
      if (r.n > 0 && !/载入|loading/i.test(r.task)) break;
    }
    const count = Number((/\d+/.exec(n) || ["0"])[0]);
    assert(count > 0 && r.n > 0 && r.lit.length === 1 && r.lit[0] === g && r.task.length > 0,
      `9.0 S3 ${g}：这一块有题（${n}），点下去列表 ${r.n} 道、棋盘上有题，亮的就是它`, JSON.stringify(r).slice(0, 160));
  }
}

// --- the real-game tactics ------------------------------------------------
// 9.0 S3: 实战 is no tab of its own any more — it is part of 战术 (win · tac ·
// real, with the Lichess tactics), and a real-game puzzle is opened from that
// tile's list.
await toTrain(page, "puzzle");
await page.waitForTimeout(400);
await openPzMore(page); await page.click('#pz-groups button[data-group="tactic"]');
await page.waitForTimeout(800);
const realRow = (name) => new RegExp("^(✓ )?\\d+\\. " + name + "$");
const realListed = () => page.evaluate((re) => [...document.querySelectorAll("#puzzle-list button[data-i]")]
  .filter((b) => new RegExp(re).test(b.textContent)).map((b) => b.textContent), realRow("实战 \\d\\d").source);
const hasTab = (await realListed()).length > 0;
assert(hasTab, "「战术」这一块里有实战题");
assert(REAL.length >= 15, `实战题有 ${REAL.length} 道`);

if (hasTab && REAL.length) {
  const listed = (await realListed()).length;
  assert(listed === REAL.length, "实战题全部出现在「战术」的列表里", `${listed}/${REAL.length}`);
  const openedReal = await page.evaluate((re) => {
    const b = [...document.querySelectorAll("#puzzle-list button[data-i]")].find((x) => new RegExp(re).test(x.textContent));
    if (b) b.click();
    return !!b;
  }, realRow(REAL[0].name).source);
  await page.waitForTimeout(500);
  assert(openedReal, `从列表里点开${REAL[0].name}`);

  const goal = await page.evaluate(() => ["puzzle-eye", "puzzle-task", "puzzle-sub"].map((i) => document.getElementById(i)).filter((n) => !n.hidden).map((n) => n.textContent.trim()).join(" · "));
  assert(/满盘\s*\d+\s*个子/.test(goal) && /净得\s*\d+\s*分/.test(goal), "题面写明子数与净得", goal.trim());
  assert(!/\{\d\}/.test(goal), "题面没有漏翻的占位符");

  // the one just opened from the list
  const p = REAL[0];
  const g = new Chess(p.fen);
  const wrong = g.moves({ verbose: true }).find((m) => m.san !== p.line[0]);
  await move(wrong.from, wrong.to);
  assert((await occupied()) === squaresOf(p.fen), "走错会被退回,棋盘不留痕");
  assert(/只有一步|不是最强/.test(await toasts()), "走错给的是实战题自己的提示", await toasts());

  const key = new Chess(p.fen).moves({ verbose: true }).find((m) => m.san === p.line[0]);
  await move(key.from, key.to);
  await page.waitForTimeout(500);
  const end = new Chess(p.fen);
  for (const san of p.line) end.move(san);
  assert((await occupied()) === squaresOf(end.fen()),
    "关键着之后自动走完演示,棋盘停在线路末端", `期望 ${squaresOf(end.fen())}`);

  // the filter is gone (9.0 S3), the tiers are not: a local puzzle's rating
  // is its tier's (puzzle-rating.js), so 实战 has to span all three
  const tiers = new Set(REAL.map((q) => {
    const loud = /[+#x]/.test(q.line[0]);
    return !loud ? "hard" : q.gain >= 5 ? "easy" : q.gain >= 3 ? "mid" : "hard";
  }));
  assert(tiers.size === 3, "实战题分得开三档难度（三档题目评级）", [...tiers].join("/"));
}

// --- the course actually reaches the screen in every language ---------------
// 1.21 added 1027 Japanese strings. Everything above runs in the default
// Chinese, so without this the whole translation could be unreachable — a
// wrong table name in app.js would leave the guards green and the screen
// English. Switch languages for real and read the lesson off the page.
{
  const kana = /[぀-ヿ]/;
  const latinWord = /[A-Za-z]{4,}/;
  // The puzzle section above left the page in puzzle mode, so the lesson panel
  // still held the last lesson opened — all three languages read back the same
  // stale Chinese and two assertions failed on the test's own mistake, not the
  // app's. Go back to learn mode first.
  await toTrain(page, "course");
  await page.waitForTimeout(300);
  for (const [lang, wants] of [["ja", "kana"], ["en", "latin"], ["zh-CN", "han"]]) {
    const switched = await page.evaluate((id) => {
      const b = document.querySelector(`button[data-lang="${id}"]`);
      if (!b) return false;
      b.click();
      return true;
    }, lang);
    assert(switched, `${lang}:界面上有这个语言的按钮`);
    if (!switched) continue;
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const rows = [...document.getElementById("lesson-list").querySelectorAll("button, .lesson-row")];
      if (rows[0]) rows[0].click();
    });
    await page.waitForTimeout(500);
    const shown = await page.evaluate(() => ({
      title: document.querySelector("#lesson-title, .lesson-title")?.textContent || "",
      body: document.getElementById("lesson-text").textContent || "",
    }));
    assert(shown.body.length > 10, `${lang}:第一课的课文渲染出来了`, JSON.stringify(shown).slice(0, 120));
    if (wants === "kana") {
      assert(kana.test(shown.body), "ja:课文里有假名,不是回退到了英文或中文", shown.body.slice(0, 80));
    }
    if (wants === "latin") {
      assert(latinWord.test(shown.body), "en:课文是英文", shown.body.slice(0, 80));
      assert(!kana.test(shown.body), "en:英文课文里不该混进假名", shown.body.slice(0, 80));
    }
    if (wants === "han") {
      assert(/[一-鿿]/.test(shown.body) && !kana.test(shown.body), "zh-CN:切回中文后课文是中文", shown.body.slice(0, 80));
    }
  }
}

// --- 为你出一题:三级阶梯在真页面上各走一级 ---------------------------------
// picker.js 的纯函数有单测;这里按的是真按钮 —— 读到的存档、跳到的题、说出
// 的理由,三样都得对得上。每一级用「只有这一级的条件为真」的存档进门,所以
// toast 说的理由不可能靠巧合对。
{
  const openWith = async (puzzles) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
    await ctx.addInitScript((pz) => {
      localStorage.setItem("chess.settings", JSON.stringify({
        mode: "puzzle", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
      localStorage.setItem("chess.panelOpen", "1");
      if (pz) localStorage.setItem("chess.puzzles", JSON.stringify(pz));
    }, puzzles);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errs.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForTimeout(1000);
    return { ctx, page };
  };
  // 19.0 S6: 为你出一题 is no button of the puzzle panel's (下一题 runs its
  // rule past a puzzle); 今天's 题 card is the pick from a standing start
  const smart = async (page) => {
    await page.evaluate(() => document.getElementById("today-puzzle").click());
    await page.waitForTimeout(500);
    return page.evaluate(() => ({
      toast: document.getElementById("toast").textContent.trim(),
      cat: JSON.parse(localStorage.getItem("chess.puzzles")).cat,
      task: (document.getElementById("puzzle-task") || {}).textContent || "",
    }));
  };

  // 复习级:欠着一题,推荐必须先还债
  {
    const { ctx, page } = await openWith({ v: 1, idv: 2, solved: {}, missed: { "w-hangq": { s: 0, n: 1 } }, cat: "m1" });
    const r = await smart(page);
    assert(r.cat === "review" && /先清复习/.test(r.toast), "欠着复习时,按钮把人带进复习队列", r.toast);
    assert(/还欠 1 题/.test(r.toast), "……而且说清了欠几题", r.toast);
    await ctx.close();
  }
  // 弱项级:def 三次全错的存档,推荐落在防守
  {
    const { ctx, page } = await openWith({ v: 1, idv: 2, solved: {}, missed: {}, cat: "m1",
      tally: { def: { miss: 3, solve: 0 }, m1: { miss: 0, solve: 4 } } });
    const r = await smart(page);
    assert(r.cat === "def" && /防守.*错得最多/.test(r.toast), "错误率最高的类别被点名(防守)", r.toast);
    await ctx.close();
  }
  // 探索级:没有任何历史,推荐去覆盖最少的类别,并说明是探索
  {
    const { ctx, page } = await openWith(null);
    const r = await smart(page);
    assert(/没怎么练过/.test(r.toast), "没有数据时说的是「去没练过的地方」,不是假装知道弱项", r.toast);
    assert(r.cat && r.cat !== "review", "……并真的切到了一个具体类别(" + r.cat + ")");
    await ctx.close();
  }
}

// --- 做题战绩:推荐的记忆终于看得见,而且两张嘴说同一个类别 ------------------
{
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "puzzle", langId: "zh-CN", sideTab: "record", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "m1",
      tally: { def: { miss: 3, solve: 0 }, m1: { miss: 0, solve: 4 } } }));
  });
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1000);
  // 19.0 S3: the tally's rows left 我的 (four blocks); the memory they drew is
  // still the picker's, and 为你出一题 still speaks from it
  const tally = await pg.evaluate(() => ({ body: !!document.getElementById("puzzle-tally-body"), head: !!document.getElementById("puzzle-tally-head") }));
  assert(!tally.body && !tally.head, "19.0 S3: 「我的」上没有做题战绩这一节了", JSON.stringify(tally));
  // the other mouth: the toast names the category the record says is weakest
  // 9.0: the tally is on 我的, 为你出一题 on 训练 · 谜题
  await toTrain(pg, "puzzle");
  await pg.evaluate(() => document.getElementById("today-puzzle").click()); // 19.0 S6: 今天's 题 card is 为你出一题
  await pg.waitForTimeout(500);
  const toast2 = await pg.evaluate(() => document.getElementById("toast").textContent.trim());
  assert(/防守.*错得最多/.test(toast2), "推荐 toast 说的是错得最多的那一类(防守:失手 3、解出 0)", toast2);
  await ctx2.close();
}
// 空 tally:整节不出现
{
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "ai", langId: "zh-CN", sideTab: "record", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg = await ctx2.newPage();
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1000);
  // 19.0 S3: was 「做题战绩」 — the puzzle rating's line in 等级分 is what is left of it
  await pg.click('#rail button[data-view="me"]').catch(() => {});
  await pg.waitForTimeout(600);
  assert(await pg.evaluate(() => document.getElementById("me-pz-head").hidden && document.getElementById("sec-ratings").hidden),
    "没有任何作答记录时,谜题等级分一行不画,等级分整块也不画");
  await ctx2.close();
}

// --- 执黑背谱:同一条谱换把椅子 ---------------------------------------------
// 静态守卫盯的是源码形状;这里验的是真棋盘上的三件事:执黑时棋盘翻转且白方
// 谱着已经走出、应错被退回并有教练说法、整条线应完只写 `:b` 键 —— 白方进度
// 一格不动。第一条线的期望着法由测试自己从 ECO 书推出,和应用同一来源。
{
  for (const f of ["openings.js", "drills.js"]) {
    vm.runInContext(compileModuleSync(path.join(ROOT, "js", f)), data, { filename: "module" });
  }
  const rows = data.ChessDrills.orderDrills(data.ChessDrills.drillLines(data.CHESS_OPENINGS)
    .map(([eco, nameId, seq]) => ({ eco, nameId, seq, line: seq.split(" ") })), data.CHESS_OPENING_NAMES);
  const first = rows[0];
  const firstId = data.ChessDrills.drillId(first.eco, first.seq);
  // the canvas reader labels cells as if unflipped, so on a flipped board a
  // real square shows up under its point-mirrored name
  const mirror = (sqs) => sqs.split(",").map((s) =>
    "abcdefgh"[7 - (s.charCodeAt(0) - 97)] + (9 - +s[1])).sort().join(",");

  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "puzzle", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "op" }));
  });
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1000);

  const occ = () => pg.evaluate(() => {
    const c = document.getElementById("board"); const g = c.getContext("2d");
    const step = c.width / 8; const on = [];
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = Math.round(f * step + step * 0.2), y = Math.round(r * step + step * 0.2);
      const w = Math.max(4, Math.round(step * 0.6));
      const d = g.getImageData(x, y, w, w).data;
      let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        // v8-0-plan A5: the top-right corner is a move's ✓ / ✗ badge, not a man
        const px = (i / 4) % w, py = Math.floor(i / 4 / w);
        if (px > w * 0.5 && py < w * 0.5) continue;
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        if (l < lo) lo = l; if (l > hi) hi = l;
      }
      if (hi - lo > 60) on.push("abcdefgh"[f] + (8 - r));
    }
    return on.sort().join(",");
  });
  const tapB = async (s) => { // black chair: the board is flipped
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1];
      const co = 7 - f, ro = 7 - rk, z = r.width / 8;
      return { x: r.left + (co + .5) * z, y: r.top + (ro + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(240);
  };
  const moveB = async (a, b) => { await tapB(a); await tapB(b); await pg.waitForTimeout(420); };

  // the side row exists in the op category, White in front
  const seg = await pg.evaluate(() => {
    const row = document.getElementById("row-op-side");
    return { shown: !!row && !row.hidden,
      active: document.querySelector("#op-side-seg button.active")?.dataset.side };
  });
  assert(seg.shown && seg.active === "w", "开局类有「执方」一行,默认执白", JSON.stringify(seg));

  // sit down on Black's side: board flips and White's book move is already out
  await pg.click('#op-side-seg button[data-side="b"]');
  await pg.waitForTimeout(600);
  const g2 = new Chess(); g2.move(first.line[0]);
  assert(await occ() === mirror(squaresOf(g2.fen())),
    "执黑开题:棋盘翻转,白方第一着已经走出", `期望镜像 ${first.line[0]}`);
  const taskB = await pg.evaluate(() => ["puzzle-eye", "puzzle-task", "puzzle-sub"].map((i) => document.getElementById(i)).filter((n) => !n.hidden).map((n) => n.textContent.trim()).join(" · "));
  assert(/执黑/.test(taskB), "题面写明这是执黑练习", taskB.trim());

  // a wrong reply is taken back, with the coach naming why
  // not any book reply either: the tree takes every book move (7.6), and after
  // 1.e4 the first legal reply a Black could pick may well be one of them
  const bookReplies = new Set(data.CHESS_OPENINGS.map((r) => r[2].split(" "))
    .filter((sans) => sans[0] === first.line[0] && sans[1]).map((sans) => sans[1]));
  const wrong = g2.moves({ verbose: true }).find((m) => m.san !== first.line[1] && !bookReplies.has(m.san));
  await moveB(wrong.from, wrong.to);
  assert(await occ() === mirror(squaresOf(g2.fen())), "应错被退回,棋盘不留痕");
  // 7.7: on the puzzle's feedback card (a cross, 再想想, the coach's reason)
  const why = await pg.evaluate(() => document.getElementById("puzzle-fb-sub").textContent.trim());
  assert(why.length > 4, "应错有教练的说法,不是无声拒绝", why);

  // answer the whole line: each Black book move, White's reply plays itself.
  // White's reply is weighted among the book's children (6.0), so it is read
  // off the board rather than assumed to be the line's; Black answers with a
  // book move from wherever that leads, until the book runs out (a leaf).
  const walked = [first.line[0]];
  const bookNext = () => {
    const nx = [];
    for (const [, , seq] of data.CHESS_OPENINGS) {
      const sans = seq.split(" ");
      if (sans.length > walked.length && walked.every((x, i) => sans[i] === x)) nx.push(sans[walked.length]);
    }
    return nx.includes(first.line[walked.length]) ? first.line[walked.length] : nx[0];
  };
  for (let guard = 0; guard < 40; guard++) {
    const san = bookNext();
    if (!san) break;
    const m = g2.moves({ verbose: true }).find((x) => x.san === san);
    await moveB(m.from, m.to);
    g2.move(san); walked.push(san);
    if (!bookNext()) break;
    // White's reply plays itself after a pause, and WebKit on CI can be
    // slower than the fixed wait (#85): poll until the board has moved on
    // from the position Black just made, rather than reading it once
    const mine = mirror(squaresOf(g2.fen()));
    let seen = await occ();
    for (let t = 0; t < 40 && seen === mine; t++) { await pg.waitForTimeout(100); seen = await occ(); }
    // the reply by name, from the board's live region (announceLastMove):
    // occupancy alone cannot tell two captures by the same piece apart —
    // after …Nxe4, 9.Nxe4 and 9.Nxf7 both leave g5 and land on an occupied
    // square, and guessing the wrong one lost the line (CI, #85)
    const said = ((await pg.evaluate(() => document.getElementById("board-live")?.textContent || "")).trim().split(/\s+/).pop() || "");
    const legal = g2.moves();
    const reply = legal.includes(said) && (() => { const t = new Chess(g2.fen()); t.move(said); return mirror(squaresOf(t.fen())) === seen; })() ? said
      : legal.find((w) => { const t = new Chess(g2.fen()); t.move(w); return mirror(squaresOf(t.fen())) === seen; });
    if (!reply) break;
    g2.move(reply); walked.push(reply);
  }
  // The solve is recorded once the line's last move has landed: poll for it
  // (up to 4 s) instead of trusting one fixed pause. White's replies are weighted among the book's children, so the walk can
  // leave the puzzle's own line (after 1.e4 e5 2.Nf3 Nc6 it may go 3.Bb5).
  // Then the app credits the line actually played (the leaf's drill, and any
  // shorter drill the path completed) — so the key to expect is the opened
  // puzzle's only if the walk stayed on its line; otherwise any Black key.
  const stayed = first.line.every((san, i) => i >= walked.length || walked[i] === san);
  const credited = (a) => a && a.solved && (stayed ? !!a.solved[firstId + ":b"]
    : Object.keys(a.solved).some((k) => k.endsWith(":b") && a.solved[k]));
  let after = null;
  for (let t = 0; t < 40; t++) {
    await pg.waitForTimeout(100);
    after = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
    if (credited(after)) break;
  }
  assert(credited(after), "应完整条线,解出记在 `:b` 键上" + (stayed ? "" : "(白方应着离开了这道题的线,记在实际走完的那条线上)"), walked.join(" "));
  assert(!after.solved[firstId], "……白方那把椅子的进度一格没动");

  // back on White's side: no pre-played move, and the row is op-only (P3)
  await pg.click('#op-side-seg button[data-side="w"]');
  await pg.waitForTimeout(600);
  assert(await occ() === squaresOf(new Chess().fen()), "切回执白:初始局面,没有预走的着");
  // 7.6 (Codex on #79): the tree accepts any book move, so the player can
  // finish on a leaf shorter than any drill (e.g. 1.b4 is a whole book line).
  // That leaf is no drill of its own: the credit has to land on the drill that
  // was opened, or it is counted nowhere — not in 背下来 N/M, not by the plan
  const firstMoves = new Map();
  for (const [, , seq] of data.CHESS_OPENINGS) {
    const sans = seq.split(" ");
    const k = sans[0];
    if (!firstMoves.has(k)) firstMoves.set(k, []);
    firstMoves.get(k).push(sans.length);
  }
  const leaf = [...firstMoves].find(([m, lens]) => m !== first.line[0] && lens.every((n) => n === 1));
  if (leaf) {
    const lm = new Chess().moves({ verbose: true }).find((x) => x.san === leaf[0]);
    const tapW = async (s) => {
      const p = await pg.evaluate((x) => {
        const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
        const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
        return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
      }, s);
      await pg.mouse.click(p.x, p.y);
      await pg.waitForTimeout(240);
    };
    await tapW(lm.from); await tapW(lm.to);
    await pg.waitForTimeout(700);
    const st = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
    const known = new Set(rows.map((r) => data.ChessDrills.drillId(r.eco, r.seq)));
    const credited = Object.keys(st.solved).filter((k) => !k.endsWith(":b"));
    assert(credited.length === 1 && credited[0] === firstId && known.has(credited[0]),
      `走到比任何一题都短的书上叶子（1.${leaf[0]}），记账落在开题的那道题上，不是一个谁也数不到的 id`,
      JSON.stringify(credited));
    // back to the start for what follows
    await pg.click('#op-side-seg button[data-side="w"]');
    await pg.waitForTimeout(600);
  }
  // 30.0 心智减法: the one 开局 entry is 训练's segment; the puzzles' kinds step aside
  assert(await pg.evaluate(() => { const b = document.querySelector('#train-seg button[data-seg="opening"]'); return b.classList.contains("active") && !document.querySelector('#pz-groups button[data-group="opening"]') && getComputedStyle(document.getElementById("pz-groups-sec")).display === "none"; }),
    "9.0 S3 × 30.0：背谱时亮的是「训练 · 开局」，题型块里没有第二个「开局」，也不摆出来");
  await pg.click('#train-seg button[data-seg="puzzle"]'); await pg.waitForTimeout(400);
  await openPzMore(pg); await pg.click('#pz-groups button[data-group="mate"]');
  await pg.waitForTimeout(400);
  assert(await pg.evaluate(() => document.getElementById("row-op-side").hidden),
    "别的题型里「执方」这一行不存在（换到杀棋）");
  await ctx2.close();
}

// --- 错题自炼:自己的失着变成题,在真页面上走一遍 ----------------------------
// 挖题函数是纯的,单测直接喂分析数组;这里验的是「已入库的错题」在界面上的
// 全部承诺:没有错题时标签不存在(P3),有则出现;题面写明实战走了什么、亏了
// 多少;重蹈覆辙和一般走错各有各的说法;做对写 solved、做错进复习队列;执黑
// 的错题棋盘翻转 —— 全部骑在现成轨道上。
{
  // a real position pair so every move in the drill is a legal chess fact
  const gW = new Chess(); // start: "played e4 (??), engine wanted Nf3" — synthetic but legal
  const wFen = gW.fen();
  gW.move("e4");
  const bFen = gW.fen(); // black to move after 1.e4: "played e5, engine wanted c5"
  const MINES_FIXTURE = [
    { id: "mine:t1", cat: "mine", fen: wFen, solution: ["Nf3"], played: "e4", loss: 350, ply: 4, t: 1700000000000 },
    { id: "mine:t2", cat: "mine", fen: bFen, solution: ["c5"], played: "e5", loss: 210, ply: 5, t: 1700000000000, side: "b" },
  ];

  // no mines: the tab must not exist (P3 — absent, not greyed)
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
    await ctx2.addInitScript(() => {
      localStorage.setItem("chess.settings", JSON.stringify({
        mode: "puzzle", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
      localStorage.setItem("chess.panelOpen", "1");
    });
    const pg = await ctx2.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(900);
    // 19.0 S6: no 我的错题 tile — the drills are 复习's. With neither, 复习
    // says how it fills and leaves the puzzle on the board alone
    const empty = await pg.evaluate(() => {
      const before = document.getElementById("puzzle-task").textContent;
      document.getElementById("pz-review").click();
      return { tile: !!document.querySelector('#pz-groups button[data-group="mine"]'),
        same: document.getElementById("puzzle-task").textContent === before };
    });
    await pg.waitForTimeout(200);
    const said = await pg.evaluate(() => document.getElementById("toast").textContent);
    assert(!empty.tile && empty.same && /会进复习/.test(said),
      "19.0 S6: 没有「我的错题」这一块；没有错题时点复习说明来历，不换题", JSON.stringify(empty) + " " + said);
    await ctx2.close();
  }

  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript((mines) => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "puzzle", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.mines", JSON.stringify({ v: 1, list: mines }));
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "mine" }));
  }, MINES_FIXTURE);
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(900);

  const tapAt = async (s, flipped) => {
    const p = await pg.evaluate(([x, fl]) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1];
      const co = fl ? 7 - f : f, ro = fl ? 7 - rk : rk, z = r.width / 8;
      return { x: r.left + (co + .5) * z, y: r.top + (ro + .5) * z };
    }, [s, !!flipped]);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(240);
  };
  const mv2 = async (a, b, fl) => { await tapAt(a, fl); await tapAt(b, fl); await pg.waitForTimeout(360); };
  // 7.7 (v7-7-plan §4): the drill's verdict is on the feedback card
  const toastText = () => pg.evaluate(() => document.getElementById("puzzle-feedback").textContent.trim());

  // the tab exists, the first drill is served, and the goal names the sin
  // 19.0 S6: the personal drills are 复习's — its card is lit while they are on the board
  const seg = await pg.evaluate(() => ({ active: document.getElementById("pz-review").classList.contains("active"),
    tile: !!document.querySelector('#pz-groups button[data-group="mine"]') }));
  assert(seg.active && !seg.tile, "有错题时做的是「复习」里的错题（复习亮着，没有单独的「我的错题」）", JSON.stringify(seg));
  const goal = await pg.evaluate(() => ["puzzle-eye", "puzzle-task", "puzzle-sub"].map((i) => document.getElementById(i)).filter((n) => !n.hidden).map((n) => n.textContent.trim()).join(" · "));
  // 27.0 (review-26.0 W8): no 「当时亏 3.5 分」 — pawns, on the card that says a rating's 分
  assert(/e4/.test(goal) && /更强/.test(goal) && !/3\.5|亏/.test(goal),
    "题面写明实战走了 e4，不再写「当时亏 3.5 分」", goal.trim());
  await openPuzzleList(pg);
  const listNames = await pg.evaluate(() => {
    return document.getElementById("puzzle-list").textContent;
  });
  assert(/错题 11-1[45] · 第 3 手/.test(listNames), "题名是日期加手数,不是编造的棋名", listNames.slice(0, 60));

  // repeating the game's move gets its own message; another wrong move the generic one
  await mv2("e2", "e4");
  assert(/实战里走坏的那一手/.test(await toastText()), "重蹈覆辙被单独点名", await toastText());
  // 25.1 (review-25.0 §5): this page's engine is a stub that never boots, so
  // another move cannot be judged — it is taken back and not counted wrong
  // (through 25.0 it was 「更强的一手」, a miss and a rating loss, untried)
  const missesBefore = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")).missed["mine:t1"]);
  await mv2("d2", "d4");
  await pg.waitForTimeout(400);
  assert(/判断不了/.test(await toastText()), "25.1：引擎起不来时，另一步判断不了，就说判断不了", await toastText());
  const unjudged = await pg.evaluate(() => ({ fen: window.__chess.puzzle(), missed: JSON.parse(localStorage.getItem("chess.puzzles")).missed["mine:t1"] }));
  assert(/ w /.test(unjudged.fen) && JSON.stringify(unjudged.missed) === JSON.stringify(missesBefore),
    "25.1：判断不了的那一步撤回，不另记一次错", JSON.stringify(unjudged));
  // with an engine that answers (the test seam), a weaker move is the generic wrong
  await pg.evaluate(() => {
    const E = window.__chess.engine; let n = 0;
    E.isReady = () => true;
    // verifyAlt asks after the stored best, then after the offered move: the
    // second leaves the side to move four pawns up
    E.analyze = (fen) => Promise.resolve({ cp: n++ % 2 ? 400 : 0, mate: null, turn: fen.split(" ")[1], best: null });
  });
  await mv2("d2", "d4");
  assert(/更强的一手/.test(await toastText()), "一般走错说的是「引擎另有更强一手」", await toastText());
  // …and both wrongs queued it for review
  let st = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
  assert(!!st.missed["mine:t1"], "走错的错题进了复习队列");

  // the right move solves it and says so in the mine voice
  await mv2("g1", "f3");
  assert(/找回了这一手/.test(await toastText()), "做对的话音是「找回了这一手」", await toastText());
  st = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
  assert(st.solved["mine:t1"] === true, "解出写进 solved,和普通题同一条轨");

  // the black drill flips the board — same rails as the black opening drills
  await pg.click("#puzzle-next");
  await pg.waitForTimeout(500);
  const occ2 = await pg.evaluate(() => {
    const c = document.getElementById("board"); const g = c.getContext("2d");
    const step = c.width / 8; const on = [];
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = Math.round(f * step + step * 0.2), y = Math.round(r * step + step * 0.2);
      const w = Math.max(4, Math.round(step * 0.6));
      const d = g.getImageData(x, y, w, w).data;
      let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        // v8-0-plan A5: the top-right corner is a move's ✓ / ✗ badge, not a man
        const px = (i / 4) % w, py = Math.floor(i / 4 / w);
        if (px > w * 0.5 && py < w * 0.5) continue;
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        if (l < lo) lo = l; if (l > hi) hi = l;
      }
      if (hi - lo > 60) on.push("abcdefgh"[f] + (8 - r));
    }
    return on.sort().join(",");
  });
  const mirror = (sqs) => sqs.split(",").map((s) =>
    "abcdefgh"[7 - (s.charCodeAt(0) - 97)] + (9 - +s[1])).sort().join(",");
  assert(occ2 === mirror(squaresOf(bFen)), "执黑的错题棋盘翻转,局面就是失着前那一刻");
  // v8-0-plan B1: the hover hint (grabbableAt) admitted White's men only, so
  // over a black drill — and every black Lichess puzzle to come — the pawn
  // you are meant to move showed the plain arrow, not the grab hand. Then
  // solve it by dragging.
  {
    const at = (s) => pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (7 - f + .5) * z, y: r.top + (7 - rk + .5) * z };
    }, s);
    const a = await at("c7"), b = await at("c5");
    await pg.mouse.move(a.x - 3, a.y - 3); await pg.mouse.move(a.x, a.y, { steps: 2 });
    const cursor = await pg.evaluate(() => document.getElementById("board").style.cursor);
    assert(cursor === "grab", "执黑错题:鼠标移到黑兵上是「抓手」", cursor);
    await pg.mouse.down();
    await pg.mouse.move(a.x + 6, a.y + 6, { steps: 3 });
    await pg.mouse.move(b.x, b.y, { steps: 6 }); await pg.mouse.up();
    await pg.waitForTimeout(600);
  }
  assert(/找回了这一手/.test(await toastText()), "执黑错题照样能解——拖子也行", await toastText());
  await ctx2.close();
}

// --- v10-0-plan T5 / T2: 今天 for a new profile, and a mistake that is due --
{
  const at = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
    await ctx.addInitScript(init);
    const pg = await ctx.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(900);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    return { ctx, pg };
  };
  // F. nothing played, solved or learnt: one thing — the first lesson — and
  // invitations where the numbers would be
  {
    const { ctx, pg } = await at(() => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", soundOn: false }));
    });
    const h = await todayHero(pg);
    const page = await pg.evaluate(() => ({
      list: document.getElementById("daily-plan").hidden,
      rg: document.getElementById("today-r-game").textContent, note: document.getElementById("today-r-note").hidden,
      contHead: document.getElementById("today-cont-h").textContent,
      cv: [...document.querySelectorAll(".today-rating canvas")].filter((c) => !c.hidden).length,
      bars: [...document.querySelectorAll("#today-cont .today-c:not([hidden]) .today-bar")].map((b) => b.dataset.n),
    }));
    // 32.0: …and where it leads, the first whole game — nothing else
    assert(h.title === "学一节新课" && page.list && !h.steps.length && /再学 11 课就能下棋/.test(h.meta),
      "T5 / 32.0:新档案的今天只有一件事(第 1 课),写着离第一盘棋还有几课", JSON.stringify(h));
    // 22.0 B1: one level, and before there is one, how to get it
    assert(page.rg === "下完一盘就有" && page.note && page.cv === 0,
      "T5 / 22.0 B1:还没有水平数时写怎么得到,只此一行,不画横线和平线", JSON.stringify(page));
    // 22.0 A2: nothing begun — the block is 「从这里开始」, not 「继续」, and each card says 还没开始
    assert(page.contHead === "从这里开始" && page.bars.length >= 2 && page.bars.every((n) => n === "还没开始"),
      "T5 / 22.0 A2:一张都没开始时这一栏叫「从这里开始」,卡上写「还没开始」,不写 0/7", JSON.stringify([page.contHead, page.bars]));
    await ctx.close();
  }
  // M. a drill from yesterday's game, due: the review step says which move of which game
  {
    const { ctx, pg } = await at(() => {
      const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(12, 0, 0, 0);
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", soundOn: false }));
      localStorage.setItem("chess.mines", JSON.stringify({ v: 1, list: [{ id: "mine:t5", cat: "mine",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", solution: ["Nf3"], played: "e4", loss: 350, ply: 44, t: d.getTime() }] }));
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: { "mine:t5": { s: 0, n: 1, due: 0, ivl: 0 } }, cat: "m1" }));
      // 41.0: …of a game that is there: with none played this is a first week, whose one thing is not listed
      localStorage.setItem("chess.stats", JSON.stringify({ v: 2, games: [{ id: "y", t: d.getTime(), diff: "easy", style: "off", color: "w", result: "loss", moves: 2, pgn: "1. e4 e5 *", ending: "" }] }));
    });
    const h = await todayHero(pg);
    assert(h.title === "再走一次昨天那步棋" && /昨天那局第 23 步的失误/.test(h.meta) && h.steps.length >= 2 && h.steps.length <= 3,
      "T2 / T5:到期的错题排在第一,写明是昨天那局第 23 步;最多三件", JSON.stringify(h));
    const dots = await pg.evaluate(() => [...document.querySelectorAll("#daily-plan .daily-dot")].map((x) => x.textContent));
    // 41.0: the list is the day's three, whole, the current one among them (it began at 2 before)
    assert(dots.length >= 2 && dots.join() === dots.map((_, i) => String(i + 1)).join(), "T5 / 41.0:三件事写序号,从 1 起,不像单选框", JSON.stringify(dots));
    await ctx.close();
  }
  // N. 26.0 F (review-24.0 L5 / N16): one rule for 今天 — 41.0: the plan is the
  // goal, and there is no other beside it; and one next lesson — the plan's, the
  // 继续 card's and the one 训练 · 课程 opens are the same. Red before: 「先清复习
  // 1 题」 beside 「今天的目标完成了」, and 课程 reopened the finished 第 3 课.
  const homeAndCourse = async (pg) => {
    const h = await todayHero(pg);
    const home = await pg.evaluate(() => ({
      tally: document.getElementById("today-streak").textContent,
      text: document.getElementById("page-home").textContent,
      card: document.querySelector('#today-cont .today-c[data-seg="course"] b').textContent.trim(),
      plan: document.getElementById("daily-plan").textContent + " " + document.getElementById("today-hero-meta").textContent }));
    await pg.click('#rail button[data-view="train"]');
    await pg.waitForTimeout(500);
    const last = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.learn") || "{}").last);
    return { h, home, last };
  };
  {
    const { ctx, pg } = await at(() => {
      const now = Date.now(), old = now - 3 * 864e5;
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", soundOn: false }));
      localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: { howtomove: now, rook: old, bishop: old }, ord: 2, last: 2 }));
      localStorage.setItem("chess.stats", JSON.stringify({ v: 2, games: [{ id: "g1", t: now, diff: "normal", color: "w", result: "win", moves: 30, pgn: "1. e4 e5" }] }));
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: { "w-hangq": { s: 0, n: 1 } }, cat: "m1",
        rhist: [1, 2, 3, 4, 5].map((i) => ({ t: now - i * 1000, r: 1500 })) }));
    });
    const { h, home, last } = await homeAndCourse(pg);
    assert(new RegExp("^0/" + h.steps.length).test(home.tally) && h.title === "先清复习 1 题" && !h.steps.some((x) => x.done) && !/目标|加练/.test(home.text),
      "26.0 F (L5) / 41.0:今天只有一本账——列出来的几件事就是目标,没有另一套说「完成了」", JSON.stringify({ h, tally: home.tally }));
    assert(/第 4 课/.test(home.card) && /第 4 课/.test(home.plan) && last === 3,
      "26.0 F (L5):今天推荐的课、继续卡上的课、课程页打开的课是同一课(第 4 课)", JSON.stringify({ card: home.card, plan: home.plan, last }));
    await ctx.close();
  }
  {
    // a placed player who has begun no lesson: the course opens where the plan starts them (planner.js lessonFrom)
    const { ctx, pg } = await at(() => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", soundOn: false }));
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "grp:tactic",
        placed: { r: 1600, at: Date.now() - 864e5 }, rating: { r: 1600, rd: 150, vol: 0.06 }, rhist: [{ t: Date.now() - 864e5, r: 1600, place: true, n: 6 }] }));
    });
    const { home, last } = await homeAndCourse(pg);
    const n = /第 (\d+) 课/.exec(home.card);
    assert(!!n && Number(n[1]) > 1 && last === Number(n[1]) - 1,
      "26.0 F (L5):定级后的继续卡与课程页打开同一课(不是第 1 课)", JSON.stringify({ card: home.card, last }));
    await ctx.close();
  }
}

// --- 今天的训练 + 进步:教练排课在真页面上走一步,进步区按数据显隐 ----------
{
  // A. 有欠账的存档:课表第一步是清复习,真解掉那题后课表自己前进
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: { "w-hangq": { s: 0, n: 1 } }, cat: "m1" }));
    // 41.0: past the first week, whose one road is not listed
    localStorage.setItem("chess.stats", JSON.stringify({ v: 2, games: [{ id: "y", t: Date.now() - 2 * 864e5, diff: "easy", style: "off", color: "w", result: "loss", moves: 2, pgn: "1. e4 e5 *", ending: "" }] }));
  });
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(900);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});

  // 9.0 S1: the plan is 今天's hero card; its go button (#today-go) starts it
  const h0 = await todayHero(pg);
  assert(h0.view === "home" && h0.go === "开始" && h0.steps.length >= 2 && h0.steps[0].cur && !h0.steps.some((x) => x.done),
    "开工前:今天的主卡片按钮是「开始」,三件事里第一件是当前这件,一件都没算做完", JSON.stringify(h0));
  assert(/^先清复习 1 题$/.test(h0.title) && /到期的复习/.test(h0.meta) && h0.steps[0].what === "复习 1 题",
    "第一步永远是欠账(41.0:主卡片说要做什么,列表里是同一件)", JSON.stringify(h0));
  await pg.click("#today-go");
  await pg.waitForTimeout(700);
  const st1 = await pg.evaluate(() => ({
    mode: JSON.parse(localStorage.getItem("chess.settings")).mode,
    cat: JSON.parse(localStorage.getItem("chess.puzzles")).cat,
    view: document.getElementById("app").getAttribute("data-view"),
  }));
  assert(st1.mode === "puzzle" && st1.cat === "review" && st1.view === "train", "点「开始」真的把人带到训练 · 复习队列", JSON.stringify(st1));
  // solve the one owed puzzle (w-hangq: Rxd6) — the queue empties, the plan advances
  const tapP = async (s) => {
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(240);
  };
  await tapP("d2"); await tapP("d6");
  await pg.waitForTimeout(600);
  const h2 = await todayHero(pg);
  const step2 = h2.title;
  assert(h2.go === "接着做" && h2.steps[0].done && h2.steps[1].cur && !/复习/.test(step2),
    "清完欠账,课表自己走到第二步(今天的按钮成了「接着做」)", JSON.stringify(h2));
  await pg.click('#rail button[data-view="train"]');
  await pg.waitForTimeout(400);
  // 7.6 §3g: the prominent 下一题 on the solved puzzle follows the plan. The
  // review queue is empty now, and 7.5 answered 下一题 there with 「复习清空了」
  // and 一步杀 — the plan's second step (上一课新的) was never reached from it.
  assert(await pg.evaluate(() => document.getElementById("puzzle-next").classList.contains("primary")),
    "解出之后「下一题」是那个醒目的按钮");
  await pg.click("#puzzle-next");
  // (its page is a chunk of its own: waited for, not timed)
  await pg.waitForFunction(() => { const b = document.getElementById("pz-end-go"); return !!b && !!b.offsetParent; }, null, { timeout: 10000 }).catch(() => {});
  // 34.0: the review's last page stands between, and its one main button is the plan's next step
  assert(await pg.evaluate(() => { const b = document.getElementById("pz-end-go"); return !!b && !!b.offsetParent && b.classList.contains("primary"); }),
    "34.0 复习这一步做完:先是收尾页,主按钮去计划的下一步");
  await pg.click("#pz-end-go");
  await pg.waitForTimeout(700);
  const st2 = await pg.evaluate(() => ({
    mode: JSON.parse(localStorage.getItem("chess.settings")).mode,
    cat: JSON.parse(localStorage.getItem("chess.puzzles")).cat,
  }));
  assert(/学一节新课/.test(step2) ? st2.mode === "learn" : st2.cat !== "m1",
    "计划进行中,「下一题」进的是计划的下一步(" + step2 + "),不是一步杀", JSON.stringify(st2));
  await ctx2.close();

  // B. 进步区:没有数据整节不画;种入两周的档案就出现,数字如实
  const ctx3 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx3.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "ai", langId: "zh-CN", sideTab: "record", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg3 = await ctx3.newPage();
  await pg3.goto(`http://127.0.0.1:${PORT}/`);
  await pg3.waitForTimeout(900);
  // 19.0 S3: 「进步」 left 我的 — not there with data or without
  assert(await pg3.evaluate(() => !document.getElementById("trend-head") && !document.getElementById("trend-acc")),
    "「进步」这一节不在「我的」上了(19.0 S3)");
  await ctx3.close();

  const ctx4 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx4.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "ai", langId: "zh-CN", sideTab: "record", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    // two ISO weeks of defence answers around "now", plus mined/redeemed this week
    const now = Date.now(), W = 7 * 86400000;
    const wk = (t) => { // the app's own weekKey algorithm, restated for the seed
      const d = new Date(t);
      const th = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 3);
      const j4 = new Date(th.getFullYear(), 0, 4);
      const n = 1 + Math.round(((th - j4) / 86400000 - 3 + ((j4.getDay() + 6) % 7)) / 7);
      return th.getFullYear() + "-W" + String(n).padStart(2, "0");
    };
    const weeks = {};
    weeks[wk(now - W)] = { cats: { def: { m: 2, s: 2 } }, mined: 0, red: 0 };
    weeks[wk(now)] = { cats: { def: { m: 0, s: 3 } }, mined: 3, red: 1 };
    localStorage.setItem("chess.progress", JSON.stringify({ v: 1, weeks, days: {} }));
    // three analysed games for the sparkline
    localStorage.setItem("chess.stats", JSON.stringify({ v: 2, games: [
      { id: "g1", t: now - 3 * W, diff: "normal", color: "w", result: "loss", moves: 40, pgn: "1. e4 e5", acc: 62 },
      { id: "g2", t: now - W, diff: "normal", color: "w", result: "win", moves: 40, pgn: "1. e4 e5", acc: 71 },
      { id: "g3", t: now, diff: "normal", color: "w", result: "win", moves: 40, pgn: "1. e4 e5", acc: 78 },
    ] }));
  });
  const pg4 = await ctx4.newPage();
  pg4.on("pageerror", (e) => errs.push(e.message));
  await pg4.goto(`http://127.0.0.1:${PORT}/`);
  await pg4.waitForTimeout(900);
  // 19.0 S3: 「进步」 went (its rows and its accuracy line); the weeks it read
  // are still kept, and the calendar draws the days with answers in them
  await pg4.click('#rail button[data-view="me"]');
  await pg4.waitForFunction(() => { const e = document.getElementById("sec-cal"); return !!e && !e.hidden; }, null, { timeout: 10000 }).catch(() => {});
  const trend = await pg4.evaluate(() => ({ gone: !document.getElementById("trend-head"),
    weeks: Object.keys((JSON.parse(localStorage.getItem("chess.progress") || "{}").weeks) || {}).length,
    cal: !document.getElementById("sec-cal").hidden }));
  assert(trend.gone && trend.weeks === 2 && trend.cal, "19.0 S3: 没有「进步」一节;两周的记录还在,日历照画", JSON.stringify(trend));
  await ctx4.close();
}

// --- 摸得到的复盘:悬停着法,棋盘跟着;移开,回到原位 -------------------------
// 曲线拖拽与 PV 悬停需要分析数据(无头起不了引擎,由源码守卫+单测盯);着法
// 列表的悬停预览只要有棋谱就能验:双人局走两步,悬停第一步 —— 棋盘显示第一
// 步后的局面而光标一格没动;移开 —— 棋盘立刻回到第二步后。
{
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood", autoFlipPvp: false }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(900);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});

  const tap2 = async (s) => {
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(220);
  };
  const occ2 = () => pg.evaluate(() => {
    const c = document.getElementById("board"); const g = c.getContext("2d");
    const step = c.width / 8; const on = [];
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = Math.round(f * step + step * 0.2), y = Math.round(r * step + step * 0.2);
      const w = Math.max(4, Math.round(step * 0.6));
      const d = g.getImageData(x, y, w, w).data;
      let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        // v8-0-plan A5: the top-right corner is a move's ✓ / ✗ badge, not a man
        const px = (i / 4) % w, py = Math.floor(i / 4 / w);
        if (px > w * 0.5 && py < w * 0.5) continue;
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        if (l < lo) lo = l; if (l > hi) hi = l;
      }
      if (hi - lo > 60) on.push("abcdefgh"[f] + (8 - r));
    }
    return on.sort().join(",");
  });

  await tap2("e2"); await tap2("e4");
  await tap2("e7"); await tap2("e5");
  const g2 = new Chess(); g2.move("e4");
  const afterOne = squaresOf(g2.fen());
  g2.move("e5");
  const afterTwo = squaresOf(g2.fen());
  assert(await occ2() === afterTwo, "双人局走了 1. e4 e5,棋盘停在第二步后");

  await pg.hover('#move-list button[data-i="1"]');
  await pg.waitForTimeout(250);
  assert(await occ2() === afterOne, "悬停第一步:棋盘显示那一步之后的局面");
  const cur = await pg.evaluate(() =>
    document.querySelector("#move-list .current")?.dataset.i || "");
  assert(cur === "2", "……而落子光标一格没动(current 仍在第 2 步)", cur);

  await pg.mouse.move(40, 40);
  await pg.waitForTimeout(250);
  assert(await occ2() === afterTwo, "移开指针:棋盘立刻回到落子处,不留预览");
  await ctx2.close();
}

// --- 6.1(复查):以将杀 / 逼和局面开局的 [FEN] 必须能导入 ------------------
//
// 6.1 把 ChessEditor.validate 接进了 PGN 导入,用来挡住 chess.js 会接受的
// 不可能局面。但 validate 还有一条只属于编辑器的规则:没有合法着法就拒绝——
// 摆一个已经结束的局面在编辑器里确实没意义,而一份从将杀局面起始的研究文件,
// 或一局已经下完的棋,是再正常不过的 PGN,6.1 之前一直导得进来。
//
// 走拖放这条真实入口:#pgn-open 在折叠起来的面板里,点不到,而拖放和它进的是
// 同一个 importPgnText。盯的是产品行为,不是 app.js 的源码形状。
{
  const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  const pg = await ctx3.newPage();
  pg.on("pageerror", (e) => errs.push("import-fen: " + e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/index.html`);
  await pg.waitForSelector("#board");
  await pg.waitForTimeout(600);

  const boardOf = () => pg.evaluate(() => {
    const c = document.getElementById("board"); const g = c.getContext("2d");
    const step = c.width / 8; const on = [];
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = Math.round(f * step + step * 0.2), y = Math.round(r * step + step * 0.2);
      const w = Math.max(4, Math.round(step * 0.6));
      const d = g.getImageData(x, y, w, w).data;
      let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        // v8-0-plan A5: the top-right corner is a move's ✓ / ✗ badge, not a man
        const px = (i / 4) % w, py = Math.floor(i / 4 / w);
        if (px > w * 0.5 && py < w * 0.5) continue;
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        if (l < lo) lo = l; if (l > hi) hi = l;
      }
      if (hi - lo > 60) on.push("abcdefgh"[f] + (8 - r));
    }
    return on.sort().join(",");
  });
  const drop = async (name, text) => {
    // 不用 new DataTransfer() / new DragEvent():两者在 WebKit 上不一定能构造,
    // 而处理器只读 ev.dataTransfer.files[0],一个普通对象就够,两个引擎都能跑
    await pg.evaluate(({ name, text }) => {
      const ev = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", {
        value: { files: [new File([text], name, { type: "application/x-chess-pgn" })] },
      });
      window.dispatchEvent(ev);
    }, { name, text });
    await pg.waitForTimeout(1200);
  };
  const studyPgn = (fen) => [
    '[Event "Study"]', '[Site "?"]', '[Date "????.??.??"]', '[Round "?"]',
    '[White "?"]', '[Black "?"]', '[Result "1-0"]',
    '[SetUp "1"]', `[FEN "${fen}"]`, "", "1-0", "",
  ].join("\n");

  const MATE_FEN = "7k/5KQ1/8/8/8/8/8/8 b - - 0 1";
  await drop("mate.pgn", studyPgn(MATE_FEN));
  assert(await boardOf() === squaresOf(MATE_FEN),
    "将杀局面的 [FEN] 导进来了,棋盘就是文件里那三个子", await boardOf());

  // 而编辑器那条真正的守卫没被削弱:不可能的局面照样挡在门外,棋盘一动不动
  await drop("two-kings.pgn", studyPgn("4k3/8/8/8/8/8/8/K3K3 w - - 0 1"));
  assert(await boardOf() === squaresOf(MATE_FEN),
    "两个白王的 [FEN] 仍被拒,棋盘停在上一份文件上", await boardOf());
  await ctx3.close();
}

// --- 7.6:导入的棋局,结果只说结果,对阵栏用棋谱里的名字 ---------------------
// [Result "1-0"] 只记了谁赢,没记为什么;状态栏原来写「黑方认输」—— 编出来的
// 原因。对阵栏原来写「玩家 1 / 玩家 2」,文件里明明有 [White] / [Black]。
{
  const ctx5 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx5.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg = await ctx5.newPage();
  pg.on("pageerror", (e) => errs.push("import-result: " + e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/index.html`);
  await pg.waitForSelector("#board");
  await pg.waitForTimeout(600);
  const drop = async (text) => {
    await pg.evaluate((text) => {
      const ev = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", {
        value: { files: [new File([text], "g.pgn", { type: "application/x-chess-pgn" })] },
      });
      window.dispatchEvent(ev);
    }, text);
    await pg.waitForTimeout(1000);
    if (await pg.isVisible("#confirm-ok")) { await pg.click("#confirm-ok"); await pg.waitForTimeout(800); }
  };
  const seen = () => pg.evaluate(() => ({
    status: (document.getElementById("status") || {}).textContent || "",
    w: document.getElementById("white-role").textContent,
    b: document.getElementById("black-role").textContent,
  }));
  await drop('[Event "Club"]\n[White "Anderssen"]\n[Black "Kieseritzky"]\n[Result "1-0"]\n\n1. e4 e5 2. f4 exf4 1-0\n');
  let s = await seen();
  assert(/1-0/.test(s.status) && /白方胜/.test(s.status) && !/认输/.test(s.status),
    "导入的 1-0:状态栏只说「1-0 · 白方胜」,不编一个认输的原因", s.status);
  assert(s.w === "Anderssen" && s.b === "Kieseritzky",
    "对阵栏用棋谱里的 White / Black 名字", JSON.stringify(s));
  await drop('[Event "?"]\n[White "?"]\n[Black "?"]\n[Result "1/2-1/2"]\n\n1. d4 d5 1/2-1/2\n');
  s = await seen();
  assert(/½-½/.test(s.status) && !/协议/.test(s.status),
    "导入的和棋同样只说结果,不说「协议和棋」", s.status);
  assert(s.w === "玩家 1" && s.b === "玩家 2", "名字是「?」的棋谱,退回玩家 1 / 玩家 2", JSON.stringify(s));
  await ctx5.close();
}

// 顶栏与题面,同屏两处,不说同一句话 (7.3 B4)
// 7.2 的顶栏 chip 直接返回 puzzleGoalText():
//   顶栏  「实战里你走了 d3 —— 找出更强的一手 · 当时亏 3.2 分」
//   题面  「第 1 题 · 实战里你走了 d3 —— 找出更强的一手 · 当时亏 3.2 分 · 评级 1500」
// 一字不差。现在顶栏说哪一类(19.0 S6: 不再说第几题),题面说目标、细节与来源。
// 三语各跑一遍:重复是从一句共用的文案里来的,不是从中文里来的。
{
  const MINE = [{ id: "mine:a", cat: "mine",
    fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    solution: ["Ng5"], played: "d3", loss: 320, ply: 6, t: 1758200000000,
    rev: { budget: 200, src: "lib" }, from: { kind: "lib", id: "g0" }, motif: "fork" }];
  for (const lang of ["zh-CN", "en", "ja"]) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: lang });
    await ctx.addInitScript(([l, mines]) => {
      localStorage.setItem("chess.settings", JSON.stringify({
        mode: "puzzle", langId: l, sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.mines", JSON.stringify({ v: 1, list: mines }));
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "mine" }));
    }, [lang, MINE]);
    const pg = await ctx.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1000);
    const seen = await pg.evaluate(() => ({
      chip: (document.getElementById("status") || {}).textContent || "",
      task: (document.getElementById("puzzle-task") || {}).textContent || "",
    }));
    assert(seen.chip.length > 0 && seen.task.length > 0,
      lang + ":顶栏与题面都有字", JSON.stringify(seen));
    assert(!seen.task.includes(seen.chip) && !seen.chip.includes(seen.task),
      lang + ":顶栏不是题面的一截,题面也不是顶栏的一截", JSON.stringify(seen));
    // 再严一点:任意 8 个字的连续片段都不该同时出现在两处。整句相同只是
    // 最刺眼的那种重复,半句相同一样是同屏读两遍。
    //
    // 这一条在 CI 上抓到过一个真的:英文里顶栏是「Puzzle 1」,题面末尾是
    // 「Puzzle 1500」—— 一个是第几题,一个是这道题的评级,两个毫不相干的数
    // 戴着同一个名词并排站着(三语都这样,英文最糟,两串字面上就是前缀关系)。
    // 评级的那个名字已经改成 Rated / 评级 / レーティング,叫它本来是的东西。
    const shared = (() => {
      const N = 8;
      for (let i = 0; i + N <= seen.chip.length; i++) {
        const frag = seen.chip.slice(i, i + N);
        if (seen.task.includes(frag)) return frag;
      }
      return "";
    })();
    assert(!shared, lang + ":两处没有 8 字以上的重叠" + (shared ? "(「" + shared + "」)" : ""),
      JSON.stringify(seen));
    // 19.0 S6: 顶栏只说哪一类 —— 「第几题」删了,一道题只有一个编号(题面的)
    assert(!/\d/.test(seen.chip) && seen.chip.length > 0, lang + ":顶栏只报哪一类,不另报第几题", seen.chip);
    // 这里原本还断言「题面上没有四位数的评级」—— 写错了。B1 定下的规则是
    // 背谱类(op / rep)不进评级,**别的都进**,错题也在内(isRatedCat =
    // !isOpeningCat)。错题的题面本来就该带着它的评级,7.2 起的既有断言也是
    // 这么钉的。这条是照着计划文档里一句顺带的话写的,不是照着规则写的。
    await ctx.close();
  }
}

// --- 7.5 §3:开局书外的开局,族名也说中文 -----------------------------------
// 1.e4 c5 2.Bc4 是 B20 Sicilian Defense: Bowdler Attack,开局书没有这条线。
// 以前侧栏整条显示英文;7.5 起族名本地化;22.0 B5 起没有译名的变例不再接在后面。表是按需加载的分块,
// 所以等它到了再读。
{
  const ctx5 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx5.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood", autoFlipPvp: false }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg = await ctx5.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(900);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
  const tap5 = async (s) => {
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(220);
  };
  await tap5("e2"); await tap5("e4");
  await tap5("c7"); await tap5("c5");
  await tap5("f1"); await tap5("c4");
  let line = "";
  for (let i = 0; i < 30; i++) {
    line = await pg.evaluate(() => document.getElementById("opening-line").textContent);
    if (/B20/.test(line) && /西西里/.test(line)) break;
    await pg.waitForTimeout(150);
  }
  assert(/^B20[\s·]*西西里防御$/.test(line.trim()), "开局书外的 B20:族名说中文;22.0 B5:变例没有译名时不夹英文", line);
  await ctx5.close();
}

// --- v8-0-plan F5:分块之后,首帧仍是存下的语言 ------------------------------
// 英文、日文(字典 + 课文题名开局名)和挖掘题都搬出了 bundle.js。index.html
// 先跑 chunk-boot.js,按存下的设置把要用的分块写在 bundle.js 前面。这里在
// DOMContentLoaded 那一刻读页面 —— bundle 同步跑完、任何「晚到再补」都还没
// 发生的时刻:那时标题和界面字若还是中文,就是闪了一帧错的语言。
{
  const han = /[一-鿿]/;
  for (const [lang, mode, want] of [
    // 16.0 V: and the default set's pieces, Merida, in every case
    ["en", "puzzle", ["chunk-lang-en.js", "chunk-mined.js", "chunk-merida.js"]],
    ["ja", "pvp", ["chunk-lang-en.js", "chunk-lang-ja.js", "chunk-merida.js"]],
    ["zh-CN", "pvp", ["chunk-merida.js"]],
  ]) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c.addInitScript(([l, m]) => {
      localStorage.setItem("chess.settings", JSON.stringify({
        mode: m, langId: l, sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
      localStorage.setItem("chess.panelOpen", "1");
      document.addEventListener("DOMContentLoaded", () => {
        const res = performance.getEntriesByType("resource").map((r) => r.name.split("/").pop());
        window.__dcl = {
          title: document.title,
          lang: document.documentElement.lang,
          // the rail's labels: the first [data-i18n] on the page is the
          // rail's 今天 now, and in Japanese that is all kanji (今日) — the
          // rail as a whole says whether the words are the saved language's
          undo: [...document.querySelectorAll("#rail [data-i18n]")].map((e) => e.textContent).join(" / "),
          chunks: res.filter((n) => /^chunk-/.test(n)),
          mined: !!window.MINED_PUZZLES,
          pz: (document.getElementById("puzzle-progress") || {}).textContent || "",
        };
      });
    }, [lang, mode]);
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1500);
    const r = await pg.evaluate(() => Object.assign({}, window.__dcl, {
      later: performance.getEntriesByType("resource").map((e) => e.name.split("/").pop()).filter((n) => /^chunk-/.test(n)),
      pzLater: (document.getElementById("puzzle-progress") || {}).textContent || "",
    }));
    assert(r.lang === lang, `F5 ${lang}:DOMContentLoaded 时 <html lang> 已经是 ${lang}`, r.lang);
    if (lang === "zh-CN") assert(han.test(r.title), "F5 zh-CN:首帧标题是中文", r.title);
    else if (lang === "en") assert(!han.test(r.title) && !han.test(r.undo), "F5 en:首帧标题和界面字没有一帧中文", r.title + " / " + r.undo);
    // 日文也写汉字,看假名
    else assert(/[぀-ヿ]/.test(r.title) && /[぀-ヿ]/.test(r.undo), "F5 ja:首帧标题和界面字已是日文", r.title + " / " + r.undo);
    // which chunks, not in what order: WebKit lists two script fetches that
    // start together in the other order from Chromium (CI, #85)
    const early = r.chunks.filter((n) => n !== "chunk-boot.js").sort();
    assert(JSON.stringify(early) === JSON.stringify([...want].sort()),
      `F5 ${lang}/${mode}:首帧前取的分块正好是要用的那几个`, early.join(", ") || "(无)");
    if (mode === "puzzle") {
      assert(r.mined && r.pz === r.pzLater, "F5:以做题模式启动,挖掘题在首帧前就在,题数不会在首帧后跳一下", r.pz + " → " + r.pzLater);
    } else {
      assert(!r.mined && r.later.includes("chunk-mined.js"), "F5:其余模式首帧不带挖掘题,首帧后才取", r.later.join(", "));
    }
    await c.close();
  }
}

// Codex on #85: a language whose chunk is still on its way must not land
// after the player has already picked another one. Red before: 日本語 (slow
// chunk) then back to 中文 — the Japanese load finished last and switched the
// page, and the saved setting, to Japanese.
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  await c.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
  });
  const pg = await c.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.route(/chunk-lang-(en|ja)\.js/, async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1200);
  await pg.evaluate(() => document.querySelector('#lang-seg button[data-lang="ja"]').click());
  await pg.waitForTimeout(100);
  await pg.evaluate(() => document.querySelector('#lang-seg button[data-lang="zh-CN"]').click());
  await pg.waitForTimeout(2500);
  const r = await pg.evaluate(() => ({ lang: document.documentElement.lang,
    saved: JSON.parse(localStorage.getItem("chess.settings") || "{}").langId }));
  assert(r.lang === "zh-CN" && r.saved === "zh-CN", "F5:换到还在加载的语言后又换回中文,晚到的分块不再把界面切过去", JSON.stringify(r));
  await c.close();
}

// --- v8-0-plan §5: 暂定评级标「暂定」(9.0 S6 之前是「?」),开局题从常见开局开始 -------------------
// Red before §5: the record page printed 「1104 ±200」 for a rating two
// answers old, and the opening list began at A01 Nimzo-Larsen (1.b3).
{
  for (const [rd, want, label] of [[200, "1104（暂定）", "暂定"], [60, "1104", "稳定"]]) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c.addInitScript((d) => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "puzzle", langId: "zh-CN", sideTab: "record", soundOn: false }));
      localStorage.setItem("chess.panelOpen", "1");
      const now = Date.now();
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "m1",
        tally: { m1: { miss: 1, solve: 2 } }, rating: { r: 1104, rd: d, vol: 0.06 }, ratedAt: now, rhist: [{ t: now - 1000, r: 1180 }, { t: now, r: 1104 }] }));
    }, rd);
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1000);
    await pg.click('#rail button[data-view="me"]').catch(() => {});
    await pg.waitForTimeout(300);
    const meta = await pg.evaluate(() => (document.getElementById("rating-meta") || {}).textContent || "");
    const m = /^\s*(\S+)/.exec(meta);   // 19.0 S3: the block's heading says 谜题等级分; its line starts with the figure
    assert(!!m && m[1] === want, `§5 ${label}评级(RD ${rd})写作「${want}」`, meta);
    await c.close();
  }
  // the opening list opens on the Italian Game, not on 1.b3
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  await c.addInitScript(() => {
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "puzzle", langId: "zh-CN", soundOn: false }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, solved: {}, missed: {}, cat: "op" }));
  });
  const pg = await c.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1000);
  await openPuzzleList(pg);
  const first = await pg.evaluate(() => {
    const cur = document.querySelector("#puzzle-list .lesson-item.current");
    return cur ? cur.textContent.trim() : "";
  });
  assert(/^1\. C50 意大利开局/.test(first), "§5 开局题默认第一道是意大利开局", first);
  await c.close();
}

// --- Codex on #88: a retired puzzle's review is not a debt for ever ----------
// caf32fa retired 22 mined puzzles with no migration: a profile that had
// missed one kept it in `missed`, owedNow() counted it and the 复习 list
// (which resolves ids against the book) dropped it — a review step in
// today's plan nothing could serve. Red before: 「先清复习 2 题」, and after
// the one live review was solved the plan still sat on the review step.
{
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
  await ctx2.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify({
      mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, cat: "m1",
      solved: { "mn-201-60-17": true, "m1-smother": true, "lc-00008": true },
      missed: { "mn-201-5-62": { s: 0, n: 1 }, "w-hangq": { s: 0, n: 1 } },
      pr: { "mn-201-5-62": { r: 1300, rd: 90, vol: 0.06 } } }));
  });
  const pg = await ctx2.newPage();
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1200);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
  const stored = () => pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
  const st0 = await stored();
  assert(!st0.missed["mn-201-5-62"] && !st0.solved["mn-201-60-17"] && !(st0.pr || {})["mn-201-5-62"],
    "#88: 退役题的复习、已解、评级记录在载入时清掉并存回", JSON.stringify(st0.missed));
  assert(!!st0.missed["w-hangq"] && st0.solved["m1-smother"] && st0.solved["lc-00008"],
    "#88: 还在书里的题、Lichess 题（分段按需加载）不动", JSON.stringify(st0.solved));
  const h1 = await todayHero(pg);
  assert(/^先清复习 1 题$/.test(h1.title), "#88: 今天的主卡片只欠还在书里的那 1 题", JSON.stringify(h1));
  await pg.click("#today-go");
  await pg.waitForTimeout(700);
  await openPuzzleList(pg);
  const task = await pg.evaluate(() => ({
    cat: JSON.parse(localStorage.getItem("chess.puzzles")).cat,
    list: [...document.querySelectorAll("#puzzle-list .lesson-item")].length,
  }));
  assert(task.cat === "review" && task.list === 1, "#88: 复习类别端上来的就是那 1 题", JSON.stringify(task));
  const tapP = async (s) => {
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(240);
  };
  await tapP("d2"); await tapP("d6"); // w-hangq: Rxd6
  await pg.waitForTimeout(600);
  const h2 = await todayHero(pg);
  assert(h2.go === "接着做" && /学一节新课/.test(h2.title), "#88: 解掉那 1 题，课表离开复习这一步", JSON.stringify(h2));
  // a reload does not bring the retired ids back
  await pg.reload();
  await pg.waitForTimeout(1200);
  const st1 = await stored();
  assert(!st1.missed["mn-201-5-62"] && !st1.solved["mn-201-60-17"], "#88: 重开之后退役题也没回来");
  await ctx2.close();
}

// --- 26.0 E: the opening book left the first paint — progress survives it ---
// openings.js rides chunk-mined.js now (mined-chunk.js). v25-2-plan's first
// prerequisite: until that chunk joins, an opening drill's id is "not here
// yet", never "retired" — forgetRetired() must not judge it, owedNow() still
// counts its review. The second: the game's opening name is empty until the
// book is here, then filled (no other name first). Two cold starts: the
// chunk held back 3 s, and the chunk that never comes. Ids are the app's
// own: drills.js drillId(eco, moves), from the same book.
{
  const rows = data.ChessDrills.orderDrills(data.ChessDrills.drillLines(data.CHESS_OPENINGS)
    .map(([eco, nameId, seq]) => ({ eco, nameId, seq })), data.CHESS_OPENING_NAMES);
  const idOf = (r) => data.ChessDrills.drillId(r.eco, r.seq);
  const W = idOf(rows[0]), B = idOf(rows[1]) + ":b", M = idOf(rows[2]);
  const GONE = "op-Z99-retired";   // an id no book line makes: retired once the book is here
  const seed = (extra) => ({ v: 1, idv: 2, cat: "m1",
    solved: { [W]: true, [B]: true, [GONE]: true, "m1-smother": true },
    missed: { [M]: { s: 0, n: 1 } },
    pr: {}, ...extra });
  async function coldStart(how) {
    const c = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
    await c.addInitScript((st) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, view: "play" }));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.puzzles", JSON.stringify(st));
    }, seed());
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push("26.0 E " + how + ": " + e.message));
    let release = null;
    const held = new Promise((r) => { release = r; });
    await pg.route(/chunk-mined\.js/, async (route) => {
      if (how === "fails") { await route.abort(); return; }
      await held;
      await route.continue();
    });
    // a held script holds the load event too: wait for the page, not for it
    await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
    await pg.waitForTimeout(1000);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    return { c, pg, release };
  }
  const stored = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem("chess.puzzles")));
  const kept = (st) => !!(st.solved[W] && st.solved[B] && st.missed[M]);
  const tap = async (pg, s) => {
    const p = await pg.evaluate((x) => {
      const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
      const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
      return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
    }, s);
    await pg.mouse.click(p.x, p.y);
    await pg.waitForTimeout(200);
  };
  const line = (pg) => pg.evaluate(() => { const e = document.getElementById("opening-line"); return { hidden: e.hidden, text: e.textContent.trim() }; });

  // (a) the chunk arrives late
  {
    const { c, pg, release } = await coldStart("late");
    // the plan counts the opening drill's review before the book is here, as it does a mined id's
    const h0 = await todayHero(pg);
    assert(/^先清复习 1 题$/.test(h0.title), "26.0 E(a)：块没到时，开局题的复习照样记账", JSON.stringify(h0));
    // a move or two while the book is not here: the ECO table may come, the name may not
    await pg.click('#rail button[data-view="play"]');
    await pg.waitForTimeout(500);
    await tap(pg, "e2"); await tap(pg, "e4"); await tap(pg, "e7"); await tap(pg, "e5");
    await pg.waitForTimeout(1500);
    const before = await pg.evaluate(() => ({ book: !!window.CHESS_OPENINGS, mined: !!window.MINED_PUZZLES, eco: !!window.ECO_BY_KEY }));
    const st0 = await stored(pg);
    const n0 = await line(pg);
    assert(!before.book && !before.mined, "26.0 E(a)：块压着时，开局书和挖掘题都还没到", JSON.stringify(before));
    assert(kept(st0) && st0.solved[GONE], "26.0 E(a)：块没到时，开局题的已解、待复习一条不删（退役判定也不做）", JSON.stringify(st0));
    assert(n0.text === "", "26.0 E(a)：块没到时，对局下方的开局名是空的（不先显示别的名字）", JSON.stringify(n0));
    release();
    await pg.waitForTimeout(1500);
    const st1 = await stored(pg);
    assert(kept(st1), "26.0 E(a)：块到了，开局进度还在（白、黑两把椅子与待复习）", JSON.stringify(st1));
    assert(!st1.solved[GONE], "26.0 E(a)：…书里真没有的 op- 号这时才当退役题清掉", JSON.stringify(Object.keys(st1.solved)));
    const n1 = await line(pg);
    assert(!n1.hidden && /^C\d\d(\n| · )\S/.test(n1.text), "26.0 E(a)：块到了，开局名补上", JSON.stringify(n1));
    await c.close();
  }

  // (b) the chunk never comes; then a launch where it does
  {
    const { c, pg } = await coldStart("fails");
    await pg.waitForTimeout(2500);
    const st0 = await stored(pg);
    assert(kept(st0) && st0.solved[GONE], "26.0 E(b)：块载入失败，开局进度一条不删", JSON.stringify(st0));
    const h0 = await todayHero(pg);
    assert(/^先清复习 1 题$/.test(h0.title), "26.0 E(b)：块载入失败，复习仍记着（不当退役题抹掉）", JSON.stringify(h0));
    // the next launch has the chunk
    await pg.unroute(/chunk-mined\.js/);
    await pg.reload();
    await pg.waitForTimeout(2000);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    const st1 = await stored(pg);
    assert(kept(st1) && !st1.solved[GONE], "26.0 E(b)：下一次启动块到了，开局进度还在，退役号清掉", JSON.stringify(st1));
    // the review the plan counted is one the 复习 list can serve now
    await todayHero(pg);
    await pg.click("#today-go");
    await pg.waitForTimeout(700);
    await openPuzzleList(pg);
    const task = await pg.evaluate(() => ({
      cat: JSON.parse(localStorage.getItem("chess.puzzles")).cat,
      list: [...document.querySelectorAll("#puzzle-list .lesson-item")].map((li) => li.textContent.trim()),
    }));
    assert(task.cat === "review" && task.list.length === 1 && /^\d\. [A-E]\d\d /.test(task.list[0]),
      "26.0 E(b)：复习端上来的就是那道开局题", JSON.stringify(task));
    await c.close();
  }
}

// --- 25.2 (Codex on #141): 名局 opened from another mode, its chunk slower than
// the default lesson's body. switchMode("learn") starts that lesson; when its
// body arrived first it replaced the lesson state and the classic request was
// dropped — the page stayed on 课程. Saved on 名局, entered from the rail.
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  await c.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, view: "play", trainSeg: "classic" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: {}, ord: 2, last: 5, cl: 2 }));
  });
  const pg = await c.newPage();
  pg.on("pageerror", (e) => errs.push("classic-late: " + e.message));
  await pg.route(/chunk-classics-more\.js/, async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(800);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
  await pg.click('#rail button[data-view="train"]');
  let got = null;
  for (let t = 0; t < 8000; t += 200) {
    got = await pg.evaluate(() => ({ seg: (document.querySelector("#train-seg button.active") || { dataset: {} }).dataset.seg || null,
      cur: (document.querySelector("#lesson-list .lesson-item.current") || { dataset: {} }).dataset.c || null }));
    if (got.seg === "classic" && got.cur === "2") break;
    await pg.waitForTimeout(200);
  }
  assert(got.seg === "classic" && got.cur === "2", "25.2：名局的块比课文慢时，从别的模式进名局，仍打开书签上的第三局（不落在课程上）", JSON.stringify(got));
  await c.close();
}
// …and when the chunk does not come at all (Codex on #142): the request had
// superseded the default lesson, so nothing was open and 课程 did nothing
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  await c.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, view: "play", trainSeg: "classic" }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: {}, ord: 2, last: 5, cl: 2 }));
  });
  const pg = await c.newPage();
  pg.on("pageerror", (e) => errs.push("classic-fail: " + e.message));
  await pg.route(/chunk-classics-more\.js/, (route) => route.abort());
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(800);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
  await pg.click('#rail button[data-view="train"]');
  const title = () => pg.evaluate(() => document.getElementById("lesson-title").textContent);
  let t1 = "";
  for (let t = 0; t < 8000 && !/^第 6 课/.test(t1); t += 200) { t1 = await title(); await pg.waitForTimeout(200); }
  assert(/^第 6 课/.test(t1), "25.2：名局的块载入失败时，退回书签上的课（第 6 课），不是一片空白", t1);
  await c.close();
}

// --- review-25.2 §1: the trainer's other chunks wait by the same rule.
// While one loads, the switch shows the segment asked for (it lit 课程 and saved
// it); a lesson picked meanwhile is not taken over on arrival; a chunk that
// fails opens the lesson. 名局猜着's runner and the endgame camp.
{
  const seg25 = async (settings, chunkRe, how) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c.addInitScript((st) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("chess.settings", JSON.stringify(st));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: {}, ord: 2, last: 5, cl: 2 }));
    }, settings);
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push("seg25: " + e.message));
    await pg.route(chunkRe, async (route) => {
      if (how === "abort") { await route.abort(); return; }
      await new Promise((r) => setTimeout(r, 3000)); await route.continue();
    });
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(800);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    const look = () => pg.evaluate(() => ({ seg: (document.querySelector("#train-seg button.active") || { dataset: {} }).dataset.seg || null,
      title: document.getElementById("lesson-title").textContent, saved: JSON.parse(localStorage.getItem("chess.settings") || "{}").trainSeg }));
    return { c, pg, look };
  };
  const base = { mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false, view: "play" };
  // 名局猜着: the runner's chunk is slow; the switch says 名局 meanwhile, and 课程 picked then stays
  {
    const { c, pg, look } = await seg25(Object.assign({}, base, { trainSeg: "classic", classicMode: "guess" }), /chunk-guess\.js/, "slow");
    await pg.click('#rail button[data-view="train"]');
    await pg.waitForTimeout(1200);
    const mid = await look();
    assert(mid.seg === "classic" && mid.saved === "classic", "25.2 复核：猜着的块还没到时，顶栏亮的是名局、存下的也是名局（不洗回课程）", JSON.stringify(mid));
    await pg.click('#train-seg button[data-seg="course"]');
    await pg.waitForTimeout(3500);
    const end = await look();
    assert(end.seg === "course" && /^第 6 课/.test(end.title), "25.2 复核：等猜着时改点课程，块到了也不接管（还在第 6 课）", JSON.stringify(end));
    await c.close();
  }
  // …and the runner's chunk fails: the lesson the wait superseded opens
  {
    const { c, pg, look } = await seg25(Object.assign({}, base, { trainSeg: "classic", classicMode: "guess" }), /chunk-guess\.js/, "abort");
    await pg.click('#rail button[data-view="train"]');
    let v = null;
    for (let t = 0; t < 8000; t += 200) { v = await look(); if (/^第 6 课/.test(v.title)) break; await pg.waitForTimeout(200); }
    assert(/^第 6 课/.test(v.title), "25.2 复核：猜着的块载入失败时退回书签上的课，不是一片空白", JSON.stringify(v));
    await c.close();
  }
  // 残局: the camp's chunk is slow; the switch says 残局 meanwhile, and 课程 picked then stays
  {
    const { c, pg, look } = await seg25(Object.assign({}, base, { trainSeg: "endgame" }), /chunk-endgames\.js/, "slow");
    await pg.click('#rail button[data-view="train"]');
    await pg.waitForTimeout(1200);
    const mid = await look();
    assert(mid.seg === "endgame" && mid.saved === "endgame", "25.2 复核：残局的块还没到时，顶栏亮的是残局、存下的也是残局", JSON.stringify(mid));
    await pg.click('#train-seg button[data-seg="course"]');
    await pg.waitForTimeout(3500);
    const end = await look();
    assert(end.seg === "course" && /^第 6 课/.test(end.title), "25.2 复核：等残局时改点课程，块到了也不接管（还在第 6 课）", JSON.stringify(end));
    await c.close();
  }
}

// --- 25.4: hot switches inside 学习, and the segment a relaunch comes back to.
// A lesson on the board, 残局 picked while its chunk loads: the switch shows
// 残局 (it lit 课程 — learnSeg read the lesson first — and saved 课程); 课程
// picked meanwhile calls the wait off and the lesson stays. Restarted in
// 学习 on 残局, the camp opens (startLearn always opened 课程 and saved it).
// An advanced lesson waiting for its chunk does not take the board back
// from 残局 when the chunk comes.
{
  const open25 = async (settings, learn, route) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c.addInitScript(([st, ln]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("chess.settings", JSON.stringify(st));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.learn", JSON.stringify(ln));
    }, [settings, learn]);
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push("seg254: " + e.message));
    if (route) await pg.route(route, async (r) => { await new Promise((x) => setTimeout(x, 3000)); await r.continue(); });
    // not "load": a held chunk requested before it would hold the load event too
    await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
    await pg.waitForTimeout(800);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    const look = () => pg.evaluate(() => ({ seg: (document.querySelector("#train-seg button.active") || { dataset: {} }).dataset.seg || null,
      title: document.getElementById("lesson-title").textContent, eg: document.querySelectorAll("#lesson-list button[data-eg]").length,
      saved: JSON.parse(localStorage.getItem("chess.settings") || "{}").trainSeg }));
    const until = async (fn, ms = 6000) => { let v; for (let t = 0; t < ms; t += 150) { v = await look(); if (fn(v)) return v; await pg.waitForTimeout(150); } return v; };
    return { c, pg, look, until };
  };
  const base = { mode: "learn", langId: "zh-CN", sideTab: "play", soundOn: false, view: "train" };
  // hot switch: 课程 → 残局 (slow) → back to 课程
  {
    const { c, pg, look, until } = await open25(Object.assign({}, base, { trainSeg: "course" }), { v: 1, done: {}, ord: 2, last: 5 }, /chunk-endgames\.js/);
    let v = await until((x) => /^第 6 课/.test(x.title));
    assert(/^第 6 课/.test(v.title), "25.4：(学习里先开着第 6 课)", v.title);
    await pg.click('#train-seg button[data-seg="endgame"]');
    await pg.waitForTimeout(500);
    v = await look();
    assert(v.seg === "endgame" && v.saved === "endgame", "25.4：棋盘上有课时点残局，块还没到：顶栏亮残局、存下的也是残局（不被课程劫回）", JSON.stringify(v));
    await pg.click('#train-seg button[data-seg="course"]');
    await pg.waitForTimeout(300);
    const mid = await look();
    await pg.waitForTimeout(3500);
    v = await look();
    assert(mid.seg === "course" && v.seg === "course" && /^第 6 课/.test(v.title) && v.saved === "course",
      "25.4：等残局时点回课程，直接取消等待：还在第 6 课，块到了也不接管", JSON.stringify({ mid, v }));
    await c.close();
  }
  // cold start into 学习 on 残局
  {
    const { c, until } = await open25(Object.assign({}, base, { trainSeg: "endgame" }), { v: 1, done: {}, ord: 2, last: 5 });
    const v = await until((x) => x.seg === "endgame" && x.eg > 0 && !/^第 6 课/.test(x.title));
    assert(v.seg === "endgame" && v.eg > 0 && !/^第 6 课/.test(v.title) && v.saved === "endgame",
      "25.4：在残局退出、重开：回到残局（不是课程），设置里的段也不被改写", JSON.stringify(v));
    await c.close();
  }
  // …and on 名局
  {
    const { c, pg, until } = await open25(Object.assign({}, base, { trainSeg: "classic" }), { v: 1, done: {}, ord: 2, last: 5, cl: 2 });
    const v = await until((x) => x.seg === "classic" && !/^第 6 课/.test(x.title) && !!x.title, 8000);
    const cur = await pg.evaluate(() => (document.querySelector("#lesson-list .lesson-item.current") || { dataset: {} }).dataset.c || null);
    assert(v.seg === "classic" && cur === "2" && v.saved === "classic", "25.4：在名局退出、重开：回到名局的第三局", JSON.stringify(Object.assign({ cur }, v)));
    await c.close();
  }
  // an advanced lesson waiting for its chunk, then 残局: the chunk's arrival does not take the board back
  {
    held["/js/chunk-lessons-adv.js"] = 5000;
    const { c, pg, look, until } = await open25(Object.assign({}, base, { trainSeg: "course" }), { v: 1, done: {}, ord: 2, last: 100 });
    let v = await until((x) => /^第 96 课/.test(x.title));
    assert(/^第 96 课/.test(v.title), "25.4：(书签在第 101 课，块没到时先站着第 96 课)", v.title);
    await pg.click('#train-seg button[data-seg="endgame"]');
    v = await until((x) => x.seg === "endgame" && x.eg > 0 && !/^第 9/.test(x.title));
    await pg.waitForTimeout(5000);
    const end = await look();
    assert(v.seg === "endgame" && end.seg === "endgame" && !/第 101 课/.test(end.title),
      "25.4：等进阶课的块时换到残局，块到了也不把第 101 课抢回来", JSON.stringify(end));
    delete held["/js/chunk-lessons-adv.js"];
    await c.close();
  }
}

// --- 9.0 S3: 训练's segments — each its own catalog, each where it was left;
// 名局 is one list of the forty, read or guessed by a switch ------------------
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
  await c.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("chess.settings", JSON.stringify({ mode: "pvp", langId: "zh-CN", sideTab: "play", soundOn: false }));
    localStorage.setItem("chess.panelOpen", "1");
    localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: {}, ord: 2, last: 5 }));
  });
  const pg = await c.newPage();
  pg.on("pageerror", (e) => errs.push("segs: " + e.message));
  await pg.goto(`http://127.0.0.1:${PORT}/`);
  await pg.waitForTimeout(1000);
  await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
  const look = () => pg.evaluate(() => {
    const cur = document.querySelector("#lesson-list .lesson-item.current");
    const sw = document.getElementById("classic-mode");
    return {
      seg: (document.querySelector("#train-seg button.active") || { dataset: {} }).dataset.seg || null,
      title: document.getElementById("lesson-title").textContent,
      // 10.0 M0: a classic's players are the line over the board; the card's
      // title is where it was played (or, guessing, what you are doing)
      game: document.getElementById("lesson-title").dataset.strip || "",
      head: document.getElementById("lesson-list-h").textContent,
      n: { i: document.querySelectorAll("#lesson-list button[data-i]").length, c: document.querySelectorAll("#lesson-list button[data-c]").length,
        gs: document.querySelectorAll("#lesson-list button[data-gs]").length, eg: document.querySelectorAll("#lesson-list button[data-eg]").length },
      cur: cur ? { c: cur.dataset.c, gs: cur.dataset.gs, i: cur.dataset.i, text: cur.textContent.replace(/^✓ /, "") } : null,
      sw: sw.hidden ? null : (sw.querySelector("button.active") || { dataset: {} }).dataset.cmode,
    };
  });
  const until = async (fn, ms = 4000) => { let v; for (let t = 0; t < ms; t += 150) { v = await look(); if (fn(v)) return v; await pg.waitForTimeout(150); } return v; };
  const settings = () => pg.evaluate(() => JSON.parse(localStorage.getItem("chess.settings") || "{}"));

  await toTrain(pg, "course");
  let v = await until((x) => /^第 6 课/.test(x.title));
  assert(v.seg === "course" && /^第 6 课/.test(v.title) && v.n.i > 90 && !v.n.c && !v.n.gs && !v.n.eg && /^全部 \d+ 课$/.test(v.head) && v.sw === null,
    "S3 课程:从书签上的第 6 课开始,目录只有课程,名局的开关不在", JSON.stringify(v));
  await pg.evaluate(() => document.querySelector('#lesson-list button[data-i="8"]').click());
  v = await until((x) => /^第 9 课/.test(x.title));
  assert(/^第 9 课/.test(v.title), "S3 课程:目录里点开第 9 课", v.title);

  await pg.click('#train-seg button[data-seg="classic"]');
  // the thirty more are a chunk: the list is the forty once it is in
  v = await until((x) => x.seg === "classic" && !!x.cur && x.n.c === 40, 8000);
  assert(v.seg === "classic" && v.sw === "read" && v.n.c === 40 && !v.n.i && !v.n.gs && !v.n.eg && /全部 40 局/.test(v.head) && v.cur.c === "0" && v.game === v.cur.text,
    "S3 名局:默认读谱,目录是 40 局(没有课、没有猜着的第二份),从第一局读起", JSON.stringify(v));
  await pg.evaluate(() => document.querySelector('#lesson-list button[data-c="2"]').click());
  v = await until((x) => x.cur && x.cur.c === "2");
  const game2 = v.cur.text;
  assert(v.cur.c === "2" && v.game === game2, "S3 名局:点开第三局,读的就是它", JSON.stringify(v));

  // the switch: the same game, guessed — then read again
  await pg.click('#classic-mode button[data-cmode="guess"]');
  // the guess runner is a chunk: its title is written once it is here
  v = await until((x) => x.sw === "guess" && x.cur && x.cur.gs === "2" && /猜/.test(x.title));
  assert(v.sw === "guess" && v.n.gs === 40 && !v.n.c && v.cur.gs === "2" && v.cur.text === game2 && v.game === game2 && /猜/.test(v.title) && !v.title.includes(game2.split(" – ")[0]),
    "S3 名局:开关拨到猜着,还是这一局,改成猜着", JSON.stringify(v));
  assert((await settings()).classicMode === "guess", "S3 名局:猜着存进设置", JSON.stringify(await settings()));
  await pg.click('#classic-mode button[data-cmode="read"]');
  v = await until((x) => x.sw === "read" && x.cur && x.cur.c === "2");
  assert(v.sw === "read" && v.cur.c === "2" && v.game === game2, "S3 名局:拨回读谱,还是这一局,读谱", JSON.stringify(v));

  // each segment where it was left
  await pg.click('#train-seg button[data-seg="course"]');
  v = await until((x) => x.seg === "course" && /^第 9 课/.test(x.title));
  assert(v.seg === "course" && /^第 9 课/.test(v.title) && v.n.i > 90 && !v.n.c && v.sw === null, "S3:切回课程,接着第 9 课", JSON.stringify(v));
  await pg.click('#train-seg button[data-seg="puzzle"]');
  await pg.waitForTimeout(500);
  const pz = await pg.evaluate(() => ({ mode: document.getElementById("app").getAttribute("data-mode"), view: document.getElementById("app").getAttribute("data-view"),
    learn: !document.getElementById("sec-learn").hidden, picker: !document.getElementById("pz-groups-sec").hidden }));
  assert(pz.mode === "puzzle" && pz.view === "train" && !pz.learn && pz.picker, "S3:谜题这一段是做题,换了面板", JSON.stringify(pz));
  await pg.click('#train-seg button[data-seg="classic"]');
  v = await until((x) => x.seg === "classic" && x.cur && x.cur.c === "2");
  assert(v.cur && v.cur.c === "2" && v.game === game2, "S3:做完题再回名局,还是第三局", JSON.stringify(v));
  const lk = await pg.evaluate(() => JSON.parse(localStorage.getItem("chess.learn")));
  assert(lk.last === 8 && lk.cl === 2, "S3:learn 键记着课程的书签和名局的那一局", JSON.stringify({ last: lk.last, cl: lk.cl }));

  // guessed, then left: back after a reload, 名局 still guesses that game
  await pg.click('#classic-mode button[data-cmode="guess"]');
  await until((x) => x.sw === "guess");
  await pg.click('#train-seg button[data-seg="course"]');
  await until((x) => x.seg === "course");
  assert((await settings()).trainSeg === "course", "S3:设置里记着在训练的哪一段", JSON.stringify(await settings()));
  await pg.click('#rail button[data-view="home"]');
  await pg.waitForTimeout(300);
  await pg.reload();
  await pg.waitForTimeout(1200);
  await pg.click('#rail button[data-view="train"]');
  v = await until((x) => x.seg === "course" && /^第 9 课/.test(x.title));
  assert(v.seg === "course" && /^第 9 课/.test(v.title), "S3:重开以后从导航进训练,回到离开时的课程第 9 课", JSON.stringify(v));
  await pg.click('#train-seg button[data-seg="classic"]');
  // the guess runner is a chunk: its title is written once it is here
  v = await until((x) => x.sw === "guess" && x.cur && x.cur.gs === "2" && /猜/.test(x.title));
  assert(v.sw === "guess" && v.cur && v.cur.gs === "2" && /猜/.test(v.title), "S3:重开以后名局还是猜着、还是第三局", JSON.stringify(v));
  await c.close();
}

// --- v8-2-plan T1: 进阶课程第三部 24 课，三种语言各走一遍 --------------------
// The 24 lessons are a chunk (chunk-lessons-adv.js), so none of them is in the
// course walk above, which reads lessons.js. Here each language gets a fresh
// page: wait for the chunk to put the two new parts in the list, then open
// every lesson by its title in that language, read its words off the page,
// play every step's answer on the board, and see the lesson marked done. The
// first lesson also takes a wrong move and must answer with that language's
// retry hint. zh-CN starts with nothing done; through 26.0 each lesson then
// opened with its demo, and since 27.0 none does (先做后看) — the skip stays
// for a demo that does play.
{
  const advData = { console };
  advData.globalThis = advData; advData.window = advData;
  vm.createContext(advData);
  for (const f of ["chess.js", "lessons-adv-chunk.js"]) {
    vm.runInContext(compileModuleSync(path.join(ROOT, "js", f)), advData, { filename: "module" });
  }
  const ADV = advData.CHESS_LESSONS_ADV;
  const AdvChess = advData.Chess;
  assert(ADV && ADV.lessons.length === 24, "T1:分块里有 24 课");
  const plain = (s) => String(s).replace(/\*\*/g, "");
  const words = (lang, L) => (lang === "zh-CN" ? L : Object.assign({}, ADV[lang][L.id], { tasks: ADV[lang][L.id].tasks }));
  // The three languages walk side by side, a page each: the time is the
  // runner's 900 ms between steps, not work, and 219 steps one after another
  // added seven minutes to a suite CI runs as a single job (v8-2-plan V4).
  await Promise.all(["zh-CN", "en", "ja"].map(async (lang) => {
    const c3 = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c3.addInitScript((id) => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "learn", langId: id, sideTab: "play", soundOn: false }));
      localStorage.setItem("chess.panelOpen", "1");
    }, lang);
    const pg = await c3.newPage();
    pg.on("pageerror", (e) => errs.push(lang + ": " + e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1000);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    const tapQ = async (s) => {
      const p = await pg.evaluate((x) => {
        const cv = document.getElementById("board"), r = cv.getBoundingClientRect();
        const f = x.charCodeAt(0) - 97, rk = 8 - +x[1], z = r.width / 8;
        return { x: r.left + (f + .5) * z, y: r.top + (rk + .5) * z };
      }, s);
      await pg.mouse.click(p.x, p.y);
      await pg.waitForTimeout(200);
    };
    /** a demo, if one plays (27.0: never on entry), is skipped by a click on the board */
    const skipDemo = async () => {
      for (let i = 0; i < 20; i++) {
        const busy = await pg.evaluate(() => { const b = document.getElementById("lesson-demo"); return !!b && !b.hidden && b.disabled; });
        if (!busy) return;
        await tapQ("a1");
        await pg.waitForTimeout(300);
      }
    };
    const first = words(lang, ADV.lessons[0]).title;
    let listed = false;
    for (let i = 0; i < 40 && !listed; i++) {
      listed = await pg.evaluate((t) => [...document.querySelectorAll("#lesson-list button")].some((b) => b.textContent.endsWith(t)), first);
      if (!listed) await pg.waitForTimeout(150);
    }
    assert(listed, `T1 ${lang}:分块到了以后，目录里出现进阶课程`);
    const parts = await pg.evaluate(() => [...document.querySelectorAll("#lesson-list .lesson-part")].map((h) => h.textContent));
    for (const grp of ["cl", "po"]) {
      const L = ADV.lessons.find((x) => x.id.startsWith(grp));
      // 9.0 S3: a unit's head carries its progress (「计算 0/12」)
      assert(parts.some((h) => h === words(lang, L).part || h.startsWith(words(lang, L).part + " ")), `T1 ${lang}:目录里有「${words(lang, L).part}」这一部分`, parts.join(" | "));
    }
    let walked = 0;
    for (const [li, L] of ADV.lessons.entries()) {
      const W = words(lang, L);
      const opened = await pg.evaluate((t) => {
        const b = [...document.querySelectorAll("#lesson-list button")].find((x) => x.textContent.endsWith(t));
        if (!b) return false;
        b.click();
        return true;
      }, W.title);
      if (!opened) { assert(false, `T1 ${lang} ${L.id}:目录里点得开`); continue; }
      await pg.waitForTimeout(400);
      const shown = await pg.evaluate(() => ({
        title: document.getElementById("lesson-title").textContent,
        body: document.getElementById("lesson-text").textContent,
        paras: document.querySelectorAll("#lesson-text p").length,
      }));
      const textOk = shown.title.includes(W.title) && shown.paras === W.text.length && shown.body.includes(plain(W.text[0]).slice(0, 12));
      let stepsOk = true, why = "";
      for (const [ti, t] of L.tasks.entries()) {
        await skipDemo();
        const prompt = await pg.evaluate(() => document.getElementById("lesson-task").textContent);
        if (!prompt.includes(W.tasks[ti].prompt)) { stepsOk = false; why = `第 ${ti + 1} 步提示「${prompt.slice(0, 30)}」`; }
        const g = new AdvChess(t.fen);
        if (li === 0 && ti === 0) {
          // a wrong move first: taken back, with this language's retry hint
          const wrong = g.moves({ verbose: true }).find((m) => !(t.accept || []).includes(m.san) && !m.promotion);
          await tapQ(wrong.from); await tapQ(wrong.to);
          await pg.waitForTimeout(300);
          // 22.0 A3: said under the task it was a try at, not in a toast below the board
          const { said, toasted, gap } = await pg.evaluate(() => {
            const fb = document.getElementById("lesson-fb"), task = document.getElementById("lesson-task"), toast = document.getElementById("toast");
            return { said: fb && !fb.hidden ? fb.textContent : "", toasted: toast.classList.contains("show") ? toast.textContent : "",
              gap: fb && task ? Math.round(fb.getBoundingClientRect().top - task.getBoundingClientRect().bottom) : null };
          });
          // 28.0 M2 (Option A): first miss shows a non-spoiling nudge under the task card instead of spoiling W.tasks[0].retry
          assert(said.length > 0 && !said.includes(W.tasks[0].retry), `28.0 ${lang}:第一次走错只给不剧透提示，不提前泄题`, said.slice(0, 60));
          assert(!toasted.includes(said) && gap !== null && gap >= 0 && gap <= 24,
            `22.0 A3 ${lang}:这句话写在任务卡正下方(相距 ${gap} px),不再另出浮条`, toasted.slice(0, 60));
          await skipDemo();
        }
        const mv = g.move(t.solution[0]);
        await tapQ(mv.from); await tapQ(mv.to);
        await pg.waitForTimeout(ti + 1 < L.tasks.length ? 1100 : 400);
      }
      const done = await pg.evaluate((id) => ({
        dots: document.getElementById("lesson-dots").classList.contains("complete"),
        saved: !!((JSON.parse(localStorage.getItem("chess.learn") || "{}").done || {})[id]),
      }), L.id);
      if (textOk && stepsOk && done.dots && done.saved) walked++;
      else assert(false, `T1 ${lang} ${L.id}:课文、每一步和完成标记`, JSON.stringify({ textOk, stepsOk, why, done, title: shown.title.slice(0, 40) }));
    }
    assert(walked === 24, `T1 ${lang}:24 课逐课走完 —— 课文、每一步的提示与答案、完成标记（${walked}/24）`);
    const marks = await pg.evaluate((titles) => titles.filter((t) =>
      [...document.querySelectorAll("#lesson-list button")].some((b) => b.textContent.endsWith(t) && b.textContent.startsWith("✓"))).length,
    ADV.lessons.map((L) => words(lang, L).title));
    assert(marks === 24, `T1 ${lang}:目录里 24 课都打上了 ✓`, marks);
    const prog = await pg.evaluate(() => document.getElementById("learn-progress").textContent);
    assert(/24\/120/.test(prog), `T1 ${lang}:进度按 120 课算，完成 24`, prog);
    await c3.close();
  }));
  // The course's first 96 done: the home page's 下一步建议 names lesson 97 —
  // a placeholder until the chunk is here — and its button opens that lesson,
  // the jump 今天的训练 makes too (dailyJump). The jump asks for a lesson
  // whose tasks may not have arrived; it has to open once they do.
  {
    const c4 = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c4.addInitScript((ids) => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "ai", langId: "zh-CN", sideTab: "play", soundOn: false, view: "home" }));
      localStorage.setItem("chess.panelOpen", "1");
      const done = {};
      for (const id of ids) done[id] = true;
      localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done, ord: 2, last: 95 }));
    }, LESSONS.map((L) => L.id));
    const pg = await c4.newPage();
    pg.on("pageerror", (e) => errs.push("home: " + e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1000);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    // 9.0 S1: 今天's hero is the plan's step — 学一节新课, the course's next
    // lesson — and its go opens it; the 继续 card then names it, read from the chunk
    const want = "第 97 课 · " + ADV.lessons[0].title;
    const hero = await pg.evaluate(() => ({ view: document.getElementById("app").getAttribute("data-view"),
      title: document.getElementById("today-hero-title").textContent, meta: document.getElementById("today-hero-meta").textContent }));
    assert(hero.view === "home" && /学一节新课/.test(hero.title) && hero.meta.includes(want),
      "T1 / 22.0 A2:前 96 课都学完，今天的主卡片是「学一节新课」，并写明是第 97 课", JSON.stringify(hero));
    await pg.click("#today-go");
    let title = "";
    for (let i = 0; i < 40 && !title.includes(ADV.lessons[0].title); i++) {
      await pg.waitForTimeout(150);
      title = await pg.evaluate(() => document.getElementById("lesson-title").textContent);
    }
    assert(title.includes("第 97 课") && title.includes(ADV.lessons[0].title), "T1:点「开始」打开的就是第 97 课，题名读自分块", title);
    await pg.click('#rail button[data-view="home"]');
    let line = "";
    for (let i = 0; i < 40 && !line.includes(want); i++) {
      await pg.waitForTimeout(150);
      line = await pg.evaluate(() => (document.querySelector('#today-cont .today-c[data-seg="course"] b') || {}).textContent || "");
    }
    assert(line.includes(want), "T1:回到今天，「继续」的课程卡写着第 97 课和分块里的题名", line.slice(0, 60));
    await c4.close();
  }
  // M2 review: the bookmark on lesson 101, the chunk slow and then refused —
  // 学习 used to be a blank page meanwhile, and for good on a 404
  for (const mode of [2500, "fail"]) {
    held["/js/chunk-lessons-adv.js"] = mode;
    const c5 = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-CN" });
    await c5.addInitScript(() => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "ai", langId: "zh-CN", sideTab: "play", soundOn: false, view: "play" }));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.learn", JSON.stringify({ v: 1, done: {}, ord: 2, last: 100 }));
    });
    const pg = await c5.newPage();
    pg.on("pageerror", (e) => errs.push("adv " + mode + ": " + e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
    await pg.waitForTimeout(1000);
    await pg.click("#pick-cancel", { timeout: 1500 }).catch(() => {});
    await pg.click('.rail-btn[data-view="train"]');
    await pg.waitForTimeout(600);
    const look = () => pg.evaluate(() => ({ title: document.getElementById("lesson-title").textContent,
      list: document.querySelectorAll("#lesson-list button[data-i]").length, head: document.getElementById("lesson-list-h").textContent,
      seg: (document.querySelector("#train-seg button.active") || { dataset: {} }).dataset.seg,
      toast: (document.getElementById("toast") || {}).textContent || "",
      last: JSON.parse(localStorage.getItem("chess.learn") || "{}").last }));
    const w = await look();
    // 9.0 S3: 训练 opens on 课程; its catalog is the course's 96 lessons that are in
    assert(/^第 96 课/.test(w.title) && w.seg === "course" && w.list === 96 && /全部 96 课/.test(w.head) && w.last === 100,
      "M2 T1:书签在第 101 课、分块" + (mode === "fail" ? "取不到" : "还没到") + "时，学习页先开第 96 课和目录，书签不动", JSON.stringify(w).slice(0, 160));
    if (mode === "fail") {
      // 39.0: said once the load has been tried again, twice (chunk.js)
      for (let k = 0; k < 30 && !/进阶课程没能载入/.test(w.toast); k++) { await pg.waitForTimeout(100); w.toast = (await look()).toast; }
      assert(/进阶课程没能载入/.test(w.toast), "M2 T1:分块取不到，提示一句", w.toast);
    } else {
      let t = "";
      for (let i = 0; i < 40 && !t.includes("第 101 课"); i++) { await pg.waitForTimeout(150); t = await pg.evaluate(() => document.getElementById("lesson-title").textContent); }
      assert(t.includes("第 101 课") && t.includes(ADV.lessons[4].title), "M2 T1:分块一到就开书签上的第 101 课", t);
    }
    await c5.close();
  }
  delete held["/js/chunk-lessons-adv.js"];
}

// --- 14.0 A1: 「已解 x/N」 is the category's, and N does not move -----------
// It counted the whole book — the mined set, your mistakes, your repertoire —
// so the same category read 1386, 1391 and 15523 on three launches. With
// and without three of your own mistakes in the book, 一步杀 is the same N,
// and that N is 一步杀's.
{
  const progOf = async (mines) => {
    const c = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "zh-CN" });
    await c.addInitScript((ms) => {
      localStorage.setItem("chess.settings", JSON.stringify({ mode: "puzzle", langId: "zh-CN", sideTab: "play", soundOn: false, appearance: "dark", boardId: "wood" }));
      localStorage.setItem("chess.panelOpen", "1");
      localStorage.setItem("chess.puzzles", JSON.stringify({ v: 1, idv: 2, cat: "m1", solved: {}, missed: {} }));
      if (ms.length) localStorage.setItem("chess.mines", JSON.stringify({ v: 1, list: ms }));
    }, mines);
    const pg = await c.newPage();
    pg.on("pageerror", (e) => errs.push(e.message));
    await pg.goto(`http://127.0.0.1:${PORT}/`);
    await pg.waitForTimeout(1500);
    const r = await pg.evaluate(() => ({ prog: (document.getElementById("puzzle-progress") || {}).textContent || "",
      m1: window.__chess && window.__chess.puzzlesInCat ? window.__chess.puzzlesInCat("m1").length : null }));
    await c.close();
    return r;
  };
  const mine = (i) => ({ id: "mine-a1-" + i, cat: "mine", fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", solution: ["a1a8"], name: "x" });
  const a = await progOf([]), b = await progOf([mine(1), mine(2), mine(3)]);
  const n = (r) => Number((/\/(\d+)/.exec(r.prog) || [])[1]);
  assert(n(a) > 0 && n(a) === n(b) && (a.m1 == null || n(a) === a.m1),
    "14.0 A1:「已解 x/N」数的是这一类（一步杀）的题，多了自己的错题也不变", JSON.stringify({ a, b }));
}

assert(errs.length === 0, "全程零 JS 异常", errs.join(" | "));
await browser.close();
server.close();
console.log(failed ? `\n${failed} 项未通过` : "\nall passed");
process.exit(failed ? 1 : 0);
