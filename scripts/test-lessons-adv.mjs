/**
 * The advanced course part 3 (v8-2-plan T1), without a browser or an engine.
 *
 * test-chess.mjs holds the 24 lessons to every rule the rest of the course
 * keeps (legal positions, canonical SAN, goals met, three languages, the
 * README's numbers). This file checks what is particular to them:
 *
 *   1 目录    the ids trainer/lessons-adv.js keeps in the bundle are the
 *            chunk's lessons, in order; 计算 12 then 局面型 12; 3–5 steps
 *            each, every one a move the engine can judge
 *   2 核对    docs/lessons-verified.json (scripts/verify-lessons.mjs) covers
 *            every task: same position, same accepted set as the runner
 *            computes from the task today, judged ok, with a source — so a
 *            lesson edited after its check fails here until it is re-checked
 *   3 分块    the chunk is registered and names the global the shell loads;
 *            the built bundle carries the ids, not the lessons
 *   4 占位课  before the chunk arrives a placeholder has no words and no
 *            tasks (the list skips it, a start waits); reading one asks for
 *            the chunk, and once it is here the words read through
 *
 *   5 正文    14.0 E: parts 1–2 the same way — the bundle carries an
 *            index (id, part, title, task count, first position), the
 *            paragraphs and tasks are chunk-lessons-body.js, fetched on a
 *            lesson's first start
 *
 *   node scripts/test-lessons-adv.mjs
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { ROOT, loadAppModules } from "./lib/app-module.mjs";
import { CHUNKS, compileModuleSync } from "./bundle.mjs";
import { acceptedMoves, replyBetween, SOURCES } from "./verify-lessons.mjs";

let failed = 0;
const assert = (cond, msg, extra) => {
  if (cond) console.log("ok:", msg);
  else { failed++; console.error("FAIL:", msg, extra === undefined ? "" : extra); }
};

const data = loadAppModules(["src/web/js/chess.js", "src/web/js/lessons-adv-chunk.js"]);
const Chess = data.Chess;
const ADV = data.CHESS_LESSONS_ADV;
const LESSONS = ADV.lessons;

// ------------------------------------------------------------------ 1 目录
const shellSrc = fs.readFileSync(path.join(ROOT, "src/web/js/trainer/lessons-adv.js"), "utf8");
const shell = { console, Math, Date };
shell.globalThis = shell; shell.window = shell;
shell.setTimeout = (fn, ms) => setTimeout(fn, ms);
vm.createContext(shell);
vm.runInContext(compileModuleSync(path.join(ROOT, "src/web/js/trainer/lessons-adv.js")), shell);
const IDS = shell.ADV_IDS;
{
  assert(Array.isArray(IDS) && IDS.length === 24, "主包的目录有 24 课", IDS && IDS.length);
  assert(JSON.stringify(IDS) === JSON.stringify(LESSONS.map((L) => L.id)), "目录与分块里的课一一对应、顺序相同");
  const parts = LESSONS.map((L) => L.part);
  assert(parts.slice(0, 12).every((p) => p === "计算") && parts.slice(12).every((p) => p === "局面型"),
    "前 12 课是「计算」，后 12 课是「局面型」（v8-2-plan §8 第 7 条）", [...new Set(parts)].join(" / "));
  const steps = LESSONS.filter((L) => L.tasks.length < 3 || L.tasks.length > 5).map((L) => L.id + " " + L.tasks.length);
  assert(!steps.length, "每课 3–5 步", steps.join(", "));
  const odd = LESSONS.flatMap((L) => L.tasks.filter((t) => t.type !== "move" || !["one-of", "mate"].includes(t.goal)).map(() => L.id));
  assert(!odd.length, "每一步都是走子题（one-of 或 mate），引擎能判对错", odd.join(", "));
  const noEn = LESSONS.filter((L) => !ADV.en[L.id] || !ADV.ja[L.id]).map((L) => L.id);
  assert(!noEn.length, "分块里每课都带英文和日文", noEn.join(", "));
}

// ------------------------------------------------------------------ 2 核对
{
  const file = path.join(ROOT, "docs/lessons-verified.json");
  const rec = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  assert(!!rec, "docs/lessons-verified.json 存在");
  if (rec) {
    assert(rec.depth >= 18 && rec.tie <= 50, "核对的深度 ≥ 18、容差 ≤ 50 cp", rec.depth + " / " + rec.tie);
    const byId = new Map(rec.lessons.map((l) => [l.id, l]));
    let n = 0;
    const stale = [], notOk = [], noSrc = [], badSol = [], badReply = [];
    for (const L of LESSONS) {
      const r = byId.get(L.id);
      if (!r || r.tasks.length !== L.tasks.length) { stale.push(L.id + "（记录里没有或步数不同）"); continue; }
      L.tasks.forEach((t, i) => {
        n++;
        const row = r.tasks[i];
        const want = acceptedMoves(Chess, t).slice().sort().join(",");
        if (row.fen !== t.fen || row.accept.slice().sort().join(",") !== want) stale.push(L.id + "#" + i);
        if (!row.ok) notOk.push(L.id + "#" + i + " " + (row.why || []).join("; "));
        if (!row.src || row.src !== (SOURCES[L.id] || [])[i]) noSrc.push(L.id + "#" + i);
        // M2 review: the move the demo plays is one the step accepts, and the
        // opponent's reply shown between steps is the one that was checked
        const sol = new Chess(t.fen).move((t.solution || [])[0] || "");
        if (!sol || !acceptedMoves(Chess, t).includes(sol.san)) badSol.push(L.id + "#" + i + " " + (t.solution || [])[0]);
        const reply = L.tasks[i + 1] ? replyBetween(Chess, t, L.tasks[i + 1]) : null;
        if ((row.reply && row.reply.san !== reply) || (reply && !row.reply)) badReply.push(L.id + "#" + i + " " + reply + " / " + (row.reply && row.reply.san));
      });
    }
    assert(n === LESSONS.reduce((a, L) => a + L.tasks.length, 0), "记录覆盖全部 " + n + " 步");
    assert(!stale.length, "每一步的局面和「算对」的着法集合与记录相同（改了课要重跑 verify-lessons）", stale.join(", "));
    assert(!notOk.length, "记录里每一步都通过：接受的着法与引擎最佳同级，拒绝的最佳着法差得更多", notOk.join(" | "));
    assert(!noSrc.length, "每一步都记了局面出处", noSrc.join(", "));
    assert(!badSol.length, "每一步的 solution[0] 都在「算对」的着法里", badSol.join(", "));
    assert(!badReply.length, "两步之间对方的应着就是核对记录里的那一步（" + LESSONS.reduce((a, L) => a + L.tasks.filter((t, i) => L.tasks[i + 1] && replyBetween(Chess, t, L.tasks[i + 1])).length, 0) + " 处）", badReply.join(", "));
    assert(rec.summary && rec.summary.failed === 0 && rec.summary.tasks === n, "记录的汇总：0 步失败", JSON.stringify(rec.summary));
  }
}

// ------------------------------------------------------------------ 3 分块
{
  const c = CHUNKS.find((x) => x.out.endsWith("chunk-lessons-adv.js"));
  assert(!!c && c.entry === "src/web/js/lessons-adv-chunk.js" && c.global === "CHESS_LESSONS_ADV",
    "bundle.mjs 的分块表里有 chunk-lessons-adv.js（全局名 CHESS_LESSONS_ADV）");
  assert(shell.ADV_CHUNK && shell.ADV_CHUNK.file === "chunk-lessons-adv.js" && shell.ADV_CHUNK.global === "CHESS_LESSONS_ADV",
    "外壳加载的分块名与全局名与分块表一致");
  const bundle = path.join(ROOT, "src/web/js/bundle.js"), chunk = path.join(ROOT, "src/web/js/chunk-lessons-adv.js");
  if (fs.existsSync(bundle) && fs.existsSync(chunk)) {
    const b = fs.readFileSync(bundle, "utf8"), k = fs.readFileSync(chunk, "utf8");
    const words = LESSONS.map((L) => L.title).concat(LESSONS.map((L) => ADV.en[L.id].title));
    const leaked = words.filter((w) => b.includes(w));
    assert(!leaked.length, "主包里没有课文（只有 id）", leaked.slice(0, 3).join(" / "));
    assert(words.every((w) => k.includes(w)) && k.includes(LESSONS[0].tasks[0].fen), "课文与局面都在 chunk-lessons-adv.js 里（" + (Buffer.byteLength(k) / 1024).toFixed(1) + " KB）");
    assert(IDS.every((id) => b.includes('"' + id + '"')), "主包带着 24 个课程 id");
  } else {
    console.log("  (没有构建产物，跳过主包 / 分块内容的检查 —— 先 npm run build)");
  }
}

// ------------------------------------------------------------------ 4 占位课
{
  let ready = 0, opened = null;
  const adv = shell.createAdvLessons((i) => { ready++; opened = i; });
  const s0 = adv.stubs[0];
  assert(adv.stubs.length === 24 && adv.stubs.every((s, i) => s.id === IDS[i]), "24 个占位课，id 与目录相同");
  assert(s0.title === "" && s0.part === "" && s0.tasks.length === 0 && s0.text.length === 0 && !adv.ready(),
    "分块到之前：占位课没有文字、没有步（目录跳过它，开课要等）");
  await new Promise((r) => setTimeout(r, 20));
  assert(!adv.ready() && ready === 0, "取不到分块时不算到了（下次读的时候再取）");
  // the chunk arrives: the page's <script> would put this global on the window
  shell.CHESS_LESSONS_ADV = ADV;
  void s0.title; // reading the words is what asks for it
  await new Promise((r) => setTimeout(r, 20));
  assert(adv.ready() && ready === 1 && opened === -1, "读到占位课的文字就去取分块；到了以后通知重画一次");
  // a lesson started before the chunk was here opens when it arrives
  {
    let got = null;
    const late = shell.createAdvLessons((i) => { got = i; });
    late.want(100);
    await new Promise((r) => setTimeout(r, 20));
    assert(got === 100 && late.ready(), "分块没到就要开的课（第 101 课），分块一到就开它", got);
  }
  assert(s0.title === LESSONS[0].title && s0.tasks === LESSONS[0].tasks && s0.part === "计算",
    "分块到了以后，占位课的标题、课文和步都来自分块");
  assert(adv.stubs[23].part === "局面型" && adv.stubs[23].tasks.length === LESSONS[23].tasks.length, "最后一课也读得到");

  // M2 review: a wanted lesson whose chunk does not come says so — the lesson
  // standing in stays, and nothing opens later on its own
  {
    let failedN = 0, got = null;
    const bad = shell.createAdvLessons((i) => { got = i; }, () => { failedN++; });
    delete shell.CHESS_LESSONS_ADV;
    bad.want(100);
    await new Promise((r) => setTimeout(r, 20));
    assert(failedN === 1 && got === null && !bad.ready(), "要开的进阶课分块取不到：报一次失败，不开课", JSON.stringify({ failedN, got }));
    shell.CHESS_LESSONS_ADV = ADV;
    bad.ensure();
    await new Promise((r) => setTimeout(r, 20));
    assert(bad.ready() && got === -1 && failedN === 1, "…之后分块到了只重画，不再跳去那一课", got);
  }
  // 30.0: lesson 3 → 5 → 3 while the chunk is slow: only the last ask's wait
  // may give up, and only when its own ADV_WAIT_MS is out
  {
    const timers = new Map();
    let nextId = 1;
    const slow = { console, Math, Date };
    slow.globalThis = slow; slow.window = slow;
    slow.requestAnimationFrame = () => 0; // the fetch never gets going: a slow chunk
    slow.setTimeout = (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; };
    slow.clearTimeout = (id) => { timers.delete(id); };
    vm.createContext(slow);
    vm.runInContext(compileModuleSync(path.join(ROOT, "src/web/js/trainer/lessons-adv.js")), slow);
    let fails = 0;
    const adv = slow.createAdvLessons(() => {}, () => { fails++; });
    adv.want(3); adv.want(5); adv.want(3);
    const waits = [...timers.entries()].filter(([, t]) => t.ms === slow.ADV_WAIT_MS);
    assert(waits.length === 1, "30.0 来回切课：只留最后一次要课的那一个等待（" + waits.length + " 个）");
    for (const [id, t] of waits) { timers.delete(id); t.fn(); }
    assert(fails === 1, "30.0 …它到点才报一次取不到（" + fails + " 次）");
    adv.want(-1);
    assert(![...timers.values()].some((t) => t.ms === slow.ADV_WAIT_MS), "30.0 …不要课了，等待也撤掉");
  }
  assert(typeof shell.ADV_WAIT_MS === "number" && shell.ADV_WAIT_MS >= 3000 && shell.ADV_WAIT_MS <= 15000, "慢的分块等 3–15 秒就不再等（ADV_WAIT_MS " + shell.ADV_WAIT_MS + "）");

  // the words other languages read go through lazy-content's tables
  const lz = { console, Math, Date };
  lz.globalThis = lz; lz.window = lz;
  vm.createContext(lz);
  vm.runInContext(compileModuleSync(path.join(ROOT, "src/web/js/lazy-content.js")), lz);
  assert(lz.ChessLazy.langTables("en").lessonsAdv === undefined, "分块没到：没有进阶课的译文表");
  lz.CHESS_LESSONS_ADV = ADV;
  assert(lz.ChessLazy.langTables("en").lessonsAdv === ADV.en && lz.ChessLazy.langTables("ja").lessonsAdv === ADV.ja,
    "分块到了：lazy-content 把 en / ja 译文表交给查表");
}

// ------------------------------------------------------------------ 5 正文
{
  const base = loadAppModules(["src/web/js/lessons.js"]).CHESS_LESSONS;
  const bs = { console, Math, Date };
  bs.globalThis = bs; bs.window = bs;
  vm.createContext(bs);
  vm.runInContext(compileModuleSync(path.join(ROOT, "src/web/js/trainer/lessons-body.js")), bs);
  const ix = bs.lessonIndex(base);
  assert(ix.length === base.length && ix.every((x, i) => x.id === base[i].id && x.title === base[i].title && x.part === base[i].part &&
    x.n === base[i].tasks.length && x.fen0 === base[i].tasks[0].fen && x.practice === base[i].practice && !("tasks" in x) && !("text" in x)),
    "目录：每课的 id、单元、课名、母题、步数和第一步的局面，没有课文和步");
  const full = bs.createLessonBodies(base);
  assert(full.ready() && full.lessons.every((L, i) => L.tasks === base[i].tasks && L.n === base[i].tasks.length),
    "拿到的是整份课程（测试里不经打包）：一开始就齐");
  let failedN = 0, ran = 0;
  const lazy = bs.createLessonBodies(JSON.parse(JSON.stringify(ix)), () => { failedN++; });
  const L3 = lazy.lessons[3];
  assert(!lazy.ready() && L3.n === base[3].tasks.length && L3.tasks.length === 0 && L3.text.length === 0 && L3.fen0 === base[3].tasks[0].fen,
    "分块到之前：目录、步数、第一步局面都有，课文和步是空的");
  lazy.want(() => { ran++; });
  await new Promise((r) => setTimeout(r, 20));
  assert(failedN === 1 && ran === 0 && !lazy.ready(), "分块取不到：报一次失败，不开课", JSON.stringify({ failedN, ran }));
  bs.CHESS_LESSONS_BODY = loadAppModules(["src/web/js/lessons-body-chunk.js"]).CHESS_LESSONS_BODY;
  lazy.want(() => { ran++; });
  await new Promise((r) => setTimeout(r, 20));
  assert(lazy.ready() && ran === 1 && failedN === 1 && JSON.stringify(L3.tasks) === JSON.stringify(base[3].tasks) &&
    JSON.stringify(L3.text) === JSON.stringify(base[3].text), "再开一次：分块到了就开课，课文和步来自分块");
  const c = CHUNKS.find((x) => x.out.endsWith("chunk-lessons-body.js"));
  assert(!!c && c.entry === "src/web/js/lessons-body-chunk.js" && c.global === bs.BODY_CHUNK.global && c.out.endsWith(bs.BODY_CHUNK.file),
    "bundle.mjs 的分块表里有 chunk-lessons-body.js，名字与外壳加载的一致");
  const bundle = path.join(ROOT, "src/web/js/bundle.js"), chunk = path.join(ROOT, path.join("src/web/js", bs.BODY_CHUNK.file));
  if (fs.existsSync(bundle) && fs.existsSync(chunk)) {
    const b = fs.readFileSync(bundle, "utf8"), k = fs.readFileSync(chunk, "utf8");
    const prompts = base.map((L) => L.tasks[L.tasks.length - 1].prompt).filter((w) => w && w.length > 12);
    const leaked = prompts.filter((w) => b.includes(w));
    assert(!leaked.length && prompts.length > 50, "主包里没有课的步（" + prompts.length + " 课的最后一步）", leaked.slice(0, 3).join(" / "));
    assert(base.every((L) => b.includes(L.title)) && prompts.every((w) => k.includes(w)), "课名在主包，步在 " + bs.BODY_CHUNK.file);
  }
}

// ------------------------------------------------------------------ 6 不报答案
// 19.0 T4: from lesson 7 on, a tactic's prompt names the idea, not the move —
// the seven that gave the answer square (or the move) away, in all three languages
{
  const m = loadAppModules(["src/web/js/lessons.js", "src/web/js/lessons-en.js", "src/web/js/lessons-ja.js"]);
  const CASES = [["discovery", 0], ["deflect", 0], ["remove", 0], ["overload", 0], ["decoy", 0], ["interfere", 0], ["tc-decoy", 1]];
  const bad = [];
  for (const [id, ti] of CASES) {
    const L = m.CHESS_LESSONS.find((x) => x.id === id);
    if (!L || !L.tasks[ti]) { bad.push(id + " missing"); continue; }
    const task = L.tasks[ti], g = new Chess(task.fen);
    const ans = task.solution || task.accept || [];
    const sols = [].concat(ans).map((a) => { try { const mv = g.move(a, { sloppy: true }); g.undo(); return mv; } catch (e) { return null; } }).filter(Boolean);
    const words = [task.prompt, m.CHESS_LESSONS_EN[id]?.tasks?.[ti]?.prompt, m.CHESS_LESSONS_JA[id]?.tasks?.[ti]?.prompt];
    for (const w of words) {
      if (!w) { bad.push(id + " untranslated"); continue; }
      for (const mv of sols) if (w.includes(mv.to) || w.includes(mv.san.replace(/[+#]/, ""))) bad.push(id + ": " + mv.to + " in " + w.slice(0, 24));
    }
    if (!sols.length) bad.push(id + " no answer found");
  }
  assert(!bad.length, "第 7 课起的七道战术题：三种语言的提示都不写答案的落点和着法", bad.join(" | "));
}

// ------------------------------------------------------------------ 7 换段（25.4）
// An advanced lesson asked for before its chunk, then the player goes to
// 残局 or 名局: the runner's learnRuns token says it is no longer wanted, so
// the chunk's arrival only repaints (onReady(-1)) and a failure says nothing.
{
  let got = null, failedN = 0, alive = true;
  delete shell.CHESS_LESSONS_ADV;
  const a = shell.createAdvLessons((i) => { got = i; }, () => { failedN++; });
  a.want(100, () => alive);
  alive = false; // 换到了残局
  await new Promise((r) => setTimeout(r, 20));
  assert(failedN === 0 && got === null, "25.4：换段之后进阶课的分块取不到，不再提示失败", JSON.stringify({ failedN, got }));
  shell.CHESS_LESSONS_ADV = ADV;
  const b = shell.createAdvLessons((i) => { got = i; }, () => { failedN++; });
  alive = true;
  b.want(100, () => alive);
  alive = false;
  await new Promise((r) => setTimeout(r, 20));
  assert(got === -1 && b.ready(), "25.4：换段之后分块到了只重画，不把第 101 课抢回棋盘", got);
}

// ------------------------------------------------------------------ 8 分块加载器（25.4）
// chunk.js: a failed load takes its dead <script> with it; a load that never
// answers is given up after a time-out (the next call tries afresh, never
// stuck on a promise that cannot settle); a script that turns up late is harmless.
{
  const ck = { console, Math, Date, Error, Promise, Map, setTimeout, clearTimeout };
  ck.globalThis = ck; ck.window = ck;
  const head = { kids: [], appendChild(el) { el.parentNode = head; head.kids.push(el); return el; } };
  ck.document = { head, createElement: () => ({ remove() { const i = head.kids.indexOf(this); if (i >= 0) head.kids.splice(i, 1); } }) };
  vm.createContext(ck);
  vm.runInContext(compileModuleSync(path.join(ROOT, "src/web/js/chunk.js")), ck);
  const settle = (p, ms) => Promise.race([p.then((v) => ["ok", v], (e) => ["err", String(e && e.message)]), new Promise((r) => setTimeout(() => r(["pending"]), ms))]);
  // a 404
  const p1 = ck.loadChunk("chunk-x.js", "X_GLOBAL", 5000);
  const el1 = head.kids[0];
  // 39.0: it is asked for twice more before the caller is told
  const again = async () => { for (let k = 0; k < 150 && !head.kids.length; k++) await new Promise((r) => setTimeout(r, 20)); return head.kids[0]; };
  el1.onerror();
  const gone = !head.kids.length, el1b = await again();
  const quiet = await settle(p1, 10);
  if (el1b) el1b.onerror();
  const el1c = await again();
  assert(gone && el1b && el1c && el1b !== el1 && el1c !== el1b && quiet[0] === "pending", "39.0 chunk.js：没载入成的，自己再试两次才报错", JSON.stringify(quiet));
  if (el1c) el1c.onerror();
  const r1 = await settle(p1, 50);
  assert(r1[0] === "err" && !head.kids.length, "25.4 chunk.js：载入失败时拒绝，并删掉那个死掉的 <script>", JSON.stringify(r1) + " / " + head.kids.length);
  // no answer at all
  const p2 = ck.loadChunk("chunk-x.js", "X_GLOBAL", 30);
  const el2 = head.kids[0];
  assert(el2 && el2 !== el1, "25.4 chunk.js：失败之后再要，重新插一个 <script>");
  const r2 = await settle(p2, 300);
  assert(r2[0] === "err" && /timed out/.test(r2[1]) && !head.kids.length, "25.4 chunk.js：既不 onload 也不 onerror 的载入到时限就拒绝并清掉（inflight 不会永远卡住）", JSON.stringify(r2));
  const p3 = ck.loadChunk("chunk-x.js", "X_GLOBAL", 5000);
  assert(p3 !== p2 && head.kids.length === 1, "25.4 chunk.js：超时之后再要，是一次新的载入");
  // the first one turns up after its time-out: its global lands, nothing throws
  let threw = null;
  ck.X_GLOBAL = { ok: 1 };
  try { if (el2.onload) el2.onload(); } catch (e) { threw = e; }
  head.kids[0].onload();
  const r3 = await settle(p3, 50);
  const r4 = await settle(ck.loadChunk("chunk-x.js", "X_GLOBAL"), 50);
  assert(!threw && r3[0] === "ok" && r4[0] === "ok" && r4[1].ok === 1, "25.4 chunk.js：超时后才到的脚本无害，之后的调用直接拿到全局", JSON.stringify([threw && threw.message, r3, r4]));
  assert(typeof ck.CHUNK_MS === "number" && ck.CHUNK_MS >= 10000 && ck.CHUNK_MS <= 60000, "25.4 chunk.js：默认时限 10–60 秒（" + ck.CHUNK_MS + "）");
  // 39.0: …and the caller never hears of a failure the next try puts right
  head.kids.length = 0;
  const pr = ck.loadChunk("chunk-r.js", "R_GLOBAL", 5000), seat = head.kids[0];
  seat.onerror();
  const seat2 = await again();
  ck.R_GLOBAL = 7;
  seat2.onload();
  const rr = await settle(pr, 50);
  assert(rr[0] === "ok" && rr[1] === 7, "39.0 chunk.js：第二次载入成了，要它的人只等久一点", JSON.stringify(rr));
  head.kids.length = 0;
  // 27.0: one file, two globals (chunk-mined.js) — the second caller gets its own
  const pa = ck.loadChunk("chunk-two.js", "TWO_A", 5000);
  const pb = ck.loadChunk("chunk-two.js", "TWO_B", 5000);
  ck.TWO_A = { a: 1 }; ck.TWO_B = { b: 2 };
  head.kids[head.kids.length - 1].onload();
  const ra = await settle(pa, 50), rb = await settle(pb, 50);
  assert(ra[0] === "ok" && ra[1].a === 1 && rb[0] === "ok" && rb[1].b === 2, "27.0 chunk.js：同一文件的第二个全局，等同一次载入、拿到的是自己要的那个", JSON.stringify([ra, rb]));
}

if (failed) { console.error(failed + " failure(s)"); process.exit(1); }
console.log("all advanced-lesson tests passed");
// the ADV_WAIT_MS timers of the wants above would hold the process open
process.exit(0);
