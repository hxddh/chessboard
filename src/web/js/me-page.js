/**
 * 「我的」页：四块记录、诊断、成就，和什么都还没记下时的入口卡片。
 *
 * v8-0-plan B5. The 我的 page's own renderers — carved out of app.js (F4)
 * without a change in behaviour, so the progress page has a module of its
 * own to grow in.
 *
 * Everything it needs from the app arrives in the bag handed to
 * `createMePage()` (createLibraryUI's shape); nothing here reaches back into
 * app.js.
 *
 * 19.0 S3: four blocks — the two ratings with their curves, the practice
 * calendar with its streak, the endgame camp, the badge that is next (B5's
 * 成长 was one of nine). The arithmetic is progress-metrics.js; this is the
 * drawing, and the rule that a block with nothing to show is not there.
 * 19.0 S2: and the one diagnosis — 强项 / 弱项, and what the library's games
 * add up to (it was the 棋谱 page's sheet, library-ui.js's renderer).
 * @module me-page
 */
// 19.0 S3: a chunk now (chunk-me.js) — the helpers it shares with the
// bundle come in through `d`, so the chunk carries only this page

/**
 * @param {object} d everything this module borrows from app.js
 */
import { levelText } from "./level.js";
import { shown } from "./scale.js";
import { CHESS_ACHIEVEMENTS } from "./achievements.js";
import { ChessTally as Tally, achSummary, badges } from "./tally.js";
import { ChessLearner as Learner } from "./learner.js";
import { ChessMistakes } from "./mistakes.js";

/**
 * 26.0 F: the badges, judged here — the 我的 chunk's, off the first paint
 * (app.js checkNewAchievements waits for it as it waits for the mined
 * puzzles) — from the one ledger's counters (tally.js achSummary).
 * @returns {Array<{ach: object, unlocked: boolean}>} with `.summary`
 */
export function evalBadges(st, ls, games, book, lessons, seen) {
  return badges(CHESS_ACHIEVEMENTS, achSummary(st, ls, games, book, lessons), seen);
}

export function createMePage(d) {
  const {
    Icons, evalAch, libPlayedAt, loadStats, store, t, tf, Library, LIB_MIN_GAMES, drawRatingTrend, libEcoName,
    Endgames, Metrics, tdot, chartTokens, owedNow, Srs, ratingLabel, ratingTip, diag, exportText, playNext, pieceSrc, paintMini,
    histOf, setPortrait, Chess,
  } = d;

  function renderAchievements() {
    const el = document.getElementById("ach-body");
    if (!el) return;
    // 19.0 S1: above the library's buttons — not rebuilt under a press (see invalidate)
    if (store.ui.pointerPressed) { if (!growth.ach) growth.ach = setTimeout(() => { growth.ach = 0; renderAchievements(); }, 100); return; }
    const res = evalAch();
    const got = res.filter((r) => r.unlocked).length;
    const was = document.getElementById("ach-all");
    const wasOpen = !!(was && was.open);
    el.replaceChildren();
    const head = document.getElementById("ach-count");
    if (head) head.textContent = got + "/" + res.length;

    // A new player used to open this and see fourteen padlocks in a row: no
    // grouping, and nothing to say which one is one game away versus seventy
    // puzzles away. Unlocked ones come first, then the locked ones ordered by
    // how close they are, and the closest gets called out by name.
    const frac = (r) => {
      if (!r.ach.progress) return 0.5; // no counter: neither near nor far
      const [done, total] = r.ach.progress(res.summary);
      return total > 0 ? Math.min(1, done / total) : 0;
    };
    const unlocked = res.filter((r) => r.unlocked);
    const locked = res.filter((r) => !r.unlocked).sort((a, b) => frac(b) - frac(a));
    // 22.0 B2: the badge within reach follows the level. A player the
    // placement has sent past the rules lessons (planner.js lessonFrom: 1100
    // and up) was still told the next thing to earn was 「完成第 1 课」.
    const placed = Tally.placement(store.session.puzzleState);
    const past = !!placed && placed.r >= 1100;
    const next = locked.find((r) => !(past && r.ach.id === "first-lesson")) || locked[0];
    if (next) {
      const tip = document.createElement("div");
      tip.className = "ach-next";
      const nm = next.ach.nameKey ? t(next.ach.nameKey) : next.ach.name;
      const desc = next.ach.descKey ? t(next.ach.descKey) : next.ach.desc;
      tip.textContent = tf("ach.nextOf", [nm, desc]);
      el.appendChild(tip);
    }
    // 12.0 F: one grid of medals — earned ones first, then the rest by how
    // close they are — each the badge's own icon (lit when earned, faint with
    // its progress drawn round it when not), the name under it. 15.0 S3: the
    // page shows the one that is next; the fifteen fold under 「全部 15 枚」
    const grid = () => { const g = document.createElement("div"); g.className = "ach-grid"; return g; };
    if (next) { const one = grid(); renderAchRows([next], res, one); el.appendChild(one); }
    const all = document.createElement("details");
    all.className = "ach-all"; all.id = "ach-all";
    all.open = wasOpen || !next;
    const sum = document.createElement("summary");
    sum.className = "setting-summary";
    sum.textContent = tf("ach.all", [res.length]);
    const g = grid();
    renderAchRows(unlocked.concat(locked), res, g);
    all.append(sum, g);
    el.appendChild(all);
  }

  /**
   * The records page, before there is anything to record: what it will hold,
   * and the ways to begin — a first game, or the games played elsewhere.
   * 33.0: that alone (styles.css .me-first), not a sentence over four empty
   * cards. The buttons are the library's own and the board's.
   */
  function renderRecordEntry() {
    invalidate();
    const box = document.getElementById("record-empty");
    if (!box) return;
    box.hidden = hasRecord();
    if (box.hidden) return;
    paintMini(document.getElementById("me-first-board"), "8/8/8/8/8/8/8/4K3 w - - 0 1", { pieceSrc, set: store.ui.pieceSet });
    if (box.dataset.wired) return;
    box.dataset.wired = "1";
    const to = (id, f) => { document.getElementById(id).onclick = f; };
    to("me-first-game", () => playNext());
    to("me-first-import", () => document.getElementById("lib-import").click());
    to("me-first-sync", () => document.getElementById("lib-sync").click());
  }

  /**
   * 37.0: 最近对局 — the last four games as the boards they ended on, with
   * who it was against, the result and your accuracy. It was five lines of
   * text, each 「胜 · 艾达 · 执白」 over a date: the same line every time, for
   * games one remembers by how they looked. A card opens its game.
   */
  const RECENT = 4;
  const ends = new Map(); // record id → {fen, last}
  function endOf(rec) {
    if (ends.has(rec.id)) return ends.get(rec.id);
    const g = new Chess();
    g.load_pgn(rec.pgn || "", { sloppy: true });
    const h = g.history({ verbose: true }), m = h[h.length - 1], e = { fen: g.fen(), last: m ? m.from + m.to : "" };
    if (rec.id) ends.set(rec.id, e);
    return e;
  }
  function renderRecent() {
    const body = document.getElementById("hist-body");
    if (!body) return;
    const recs = (store.session.histCache || []).slice(0, RECENT);
    const of = recs.map((r) => histOf(r));
    const key = JSON.stringify([recs.map((r) => [r.id, r.acc]), of, store.ui.pieceSet]);
    if (body.dataset.key === key) return; // not rebuilt under a press for a commit that changed nothing here
    body.dataset.key = key;
    body.replaceChildren(...recs.map((rec, i) => {
      const { res, name, label, when } = of[i], e = endOf(rec);
      const mk = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text != null) n.textContent = text; return n; };
      const b = mk("button", "hc");
      b.type = "button"; b.dataset.hist = String(i);
      const acc = typeof rec.acc === "number" ? tf("hist.acc", [rec.acc]) : "";
      b.setAttribute("aria-label", tdot(label, when, acc));
      const bd = mk("span", "mini-board"), pic = mk("span", "hc-pic"), txt = mk("span", "hc-txt");
      bd.setAttribute("aria-hidden", "true"); pic.setAttribute("aria-hidden", "true");
      setPortrait(pic, rec);
      txt.append(mk("b", "", name), mk("span", "hc-sub", when));
      const out = mk("span", "hc-res");
      out.append(mk("b", rec.result === "win" ? "r-win" : "", res), mk("span", "hc-sub", acc ? rec.acc + "%" : ""));
      if (acc) out.title = acc;
      b.append(bd, pic, txt, out);
      paintMini(bd, e.fen, { last: e.last, flip: rec.color === "b", pieceSrc, set: store.ui.pieceSet });
      return b;
    }));
  }

  function renderAchRows(rows, res, el) {
    for (const r of rows) {
      const b = document.createElement("div");
      b.className = "ach-item" + (r.unlocked ? " got" : "");
      b.title = r.ach.descKey ? t(r.ach.descKey) : r.ach.desc;
      const ic = document.createElement("span");
      ic.className = "ach-ic";
      ic.appendChild(Icons.icon(r.ach.icon));
      const nm = document.createElement("span");
      nm.className = "ach-nm";
      nm.textContent = r.ach.nameKey ? t(r.ach.nameKey) : r.ach.name;
      b.append(ic, nm);
      // a locked counting badge draws how far along it is round its medal,
      // and says it — "12/53" (the puzzle set nearly doubled in 1.6, and
      // "solve every mate" silently got longer with nothing to show for it)
      if (!r.unlocked && r.ach.progress) {
        const [done, total] = r.ach.progress(res.summary);
        if (total > 0 && done < total) {
          ic.style.setProperty("--p", String(Math.round((100 * done) / total)));
          const pg = document.createElement("span");
          pg.className = "ach-pg num";
          pg.textContent = done + "/" + total;
          b.appendChild(pg);
        }
      }
      el.appendChild(b);
    }
  }

  /**
   * Is anything recorded that this page shows?
   *
   * v8-0-plan §5 taught the entry card about the library — with 500 imported
   * games on this page it still opened on 「现在还空着」. It still counted
   * only three things (the library, the engine games, a badge), and the page
   * draws more than that: one wrong first answer to a puzzle puts a rating
   * and a calendar day on it, under a card saying nothing had happened yet
   * (B5). Everything the page draws from, then.
   */
  function hasRecord() {
    const st = store.session.puzzleState || {};
    const prog = store.session.progress || {};
    return (store.session.library || []).length > 0 || loadStats().games.length > 0 ||
      Tally.first(st).solve + Tally.first(st).miss > 0 ||
      (Array.isArray(st.rhist) && st.rhist.length > 0) ||
      Object.keys(prog.weeks || {}).length > 0 || Object.keys(prog.days || {}).length > 0 ||
      evalAch().some((r) => r.unlocked);
  }

  // --- the blocks (v8-0-plan B5, 19.0 S3) --------------------------------------
  //
  // Drawn while the page shows, and then at most every 250 ms: a library
  // pass re-renders the record once a ply, and the diagnosis read here walks
  // every game. Hidden, the canvases have no width to draw at, so nothing is
  // drawn until the page opens (shell.js show → onShow).
  const growth = { timer: null, ach: 0 };
  const shownNow = () => store.ui.view === "me";
  function invalidate(now) {
    if (!shownNow()) return;
    if (now) { clearTimeout(growth.timer); growth.timer = null; renderGrowth(); return; }
    if (growth.timer) return;
    // 19.0 S1: the library's buttons are under these blocks now — a block
    // that comes or goes while a pointer is down would move the button being
    // pressed, and WebKit drops that click (7.6); it waits for the release
    const tick = () => {
      if (store.ui.pointerPressed) { growth.timer = setTimeout(tick, 100); return; }
      growth.timer = null;
      if (shownNow()) renderGrowth();
    };
    growth.timer = setTimeout(tick, 250);
  }

  /** The days something happened: games (here and imported), first answers, daily sessions. */
  function activity(stats) {
    const st = store.session.puzzleState || {};
    const prog = store.session.progress || {};
    const stamps = stats.games.map((g) => g.t)
      .concat((store.session.library || []).filter((g) => g.side).map(libPlayedAt))
      .concat((Array.isArray(st.rhist) ? st.rhist : []).map((h) => Number(h.t)))
      .concat(Object.keys(prog.days || {}).map((k) => new Date(k + "T12:00:00").getTime()));
    return Metrics.dayCounts(stamps);
  }

  const byId = (id) => document.getElementById(id);
  /** A level, its figure large and the words round it small (33.0): the same text either way. */
  const setBig = (node, s) => {
    if (!node || node.textContent === s) return;
    const x = /\d[\d–-]*/.exec(s);
    if (!x) { node.textContent = s; return; }
    const b = document.createElement("b");
    b.textContent = x[0];
    node.replaceChildren(s.slice(0, x.index), b, s.slice(x.index + x[0].length));
  };
  const setTxt = (node, s) => { if (node && node.textContent !== s) node.textContent = s; };

  /**
   * The puzzle rating, once a first answer has moved it, its curve, and the
   * reviews owed with tomorrow's share (6.0, v6-plan Q3.1 / Q3.3 — the 做题战绩
   * heading's line, before 19.0 S3 took the rows under it away).
   */
  let pzCurve = null; // drawn once both columns stand: drawn first, it was drawn for the width of one
  function renderPzRating() {
    const head = byId("me-pz-head"), meta = byId("rating-meta"), rcv = byId("trend-rating");
    const st = store.session.puzzleState || {};
    const hist = Array.isArray(st.rhist) ? st.rhist : [];
    const owed = owedNow();
    const tomorrow = Math.max(0, Srs.dueCount(st.missed || {}, Date.now() + 86400000) - owed);
    const parts = [];
    if (hist.length) parts.push(ratingLabel());
    if (owed || tomorrow) parts.push(tf("rec.due", [owed, tomorrow]));
    head.hidden = !parts.length;
    setTxt(head.querySelector("h2"), t(hist.length ? "rec.rating" : "pz.review")); // 34.0: no rating yet, no such heading
    setBig(meta, tdot(...parts));
    meta.title = hist.length ? ratingTip() : "";
    rcv.hidden = hist.length < 2;
    pzCurve = rcv.hidden ? null : () => drawRatingTrend(rcv, hist.map((h) => h.r));
    return !head.hidden;
  }

  function renderGrowth() {
    const rs = byId("sec-ratings");
    if (!rs) return;
    const stats = loadStats();
    // the two ratings: shown before drawn — a hidden canvas has no width to draw at
    rs.hidden = false;
    const pz = renderPzRating();
    // the engine-game rating: v8-0-plan B4 files one per game (Metrics.ratingAfter)
    const series = Metrics.gameRatingSeries(stats.games, 60);
    // 24.0 (review-23.0 W3): the level from the first rated game on, as 今天
    // and the result card show it (暂定 included); the curve from the second
    const showRating = series.length >= 1;
    byId("me-rating-head").hidden = !showRating;
    byId("me-rating").hidden = series.length < 2;
    // 38.0: whose scale this is
    // 42.0: on the number itself — the line under it stood for good, and pushed this curve below its neighbour's
    byId("me-rating-meta").title = t("me.scale");
    if (showRating) {
      setBig(byId("me-rating-meta"), levelText(stats.rating || series[series.length - 1], tf));
      if (series.length >= 2) drawRatingTrend(byId("me-rating"), series.map((p) => shown(p.r)));
    }
    rs.hidden = !pz && !showRating;
    if (pzCurve) pzCurve();
    // the calendar and its streak
    const grid = Metrics.heatGrid(activity(stats), Date.now(), Metrics.HEAT_WEEKS);
    const cs = byId("sec-cal"), cal = byId("me-cal");
    cs.hidden = grid.active === 0;
    if (grid.active) {
      setTxt(byId("me-cal-meta"), tf("me.calMeta", [grid.cur, grid.best]));
      cal.setAttribute("aria-label", tf("aria.cal", [grid.weeks, grid.active]));
      drawHeat(cal, grid);
    }
    renderDiag();
  }

  /**
   * The calendar: a column per week, Monday on top, one square a day. The
   * squares take the canvas's height, or less where the width runs out.
   */
  function drawHeat(cv, grid) {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    const k = chartTokens(document);
    const gap = 3 * dpr;
    const cell = Math.max(2 * dpr, Math.min((H - 6 * gap) / 7, (W - (grid.weeks - 1) * gap) / grid.weeks));
    const max = Math.max(1, ...grid.cells.map((c) => c.n));
    for (const c of grid.cells) {
      // three steps of --chart-now over a faint empty square of --chart-line
      ctx.fillStyle = c.n ? k.now : k.line;
      ctx.globalAlpha = c.n ? 0.35 + 0.65 * Math.ceil((c.n / max) * 3) / 3 : 0.15;
      ctx.fillRect(c.col * (cell + gap), c.row * (cell + gap), cell, cell);
    }
    ctx.globalAlpha = 1;
  }

  // --- 诊断 (19.0 S2) ------------------------------------------------------------
  //
  // One place: the same diagnosis was the 棋谱 page's 看诊断 sheet, and here
  // twice more as 跨局指标 and 失误按阶段. 强项 / 弱项 read the puzzle themes
  // with it; the library part is drawn from its sample floor up.

  function renderDiag() {
    const sec = byId("sec-diag"), box = byId("diag-lib"), swEl = byId("me-sw");
    if (!sec || !box || !swEl) return;
    // strengths and weaknesses, at the diagnosis's own floor
    const sw = Metrics.strengths((store.session.puzzleState || {}).themes, Library.diagnose(store.session.library, LIB_MIN_GAMES));
    swEl.hidden = !(sw.strong.length || sw.weak.length);
    if (!swEl.hidden) renderStrengths(swEl, sw);
    const mt = renderMetrics(byId("me-habits"));
    // v8-1-plan T5: any source with enough (the row picks which)
    const enough = diag.count() >= LIB_MIN_GAMES;
    box.hidden = !enough;
    sec.hidden = swEl.hidden && !mt && !enough;
    if (!enough) return;
    diag.prep(() => invalidate(true));
    const el = byId("lib-diag");
    renderDiagnosisInto(el);
    fitDiagColumn(el);
  }

  /** Every reviewed game with a "you": imported and claimed, or played here (which files its figures, review/analysis.js). */
  function gameFacts() {
    const out = [];
    for (const g of store.session.library || []) {
      if (g.side && g.an) out.push(Metrics.factsOf({ side: g.side, outcome: g.outcome, fen: g.fen, clk: g.clk, tc: g.tc, scalars: g.an.scalars, tags: g.an.tags }));
    }
    for (const g of loadStats().games) {
      if (Number.isFinite(g.hi)) out.push(Metrics.factsOf({ side: g.color, outcome: g.result, hi: g.hi, lo: g.lo, ck: g.ck }));
    }
    return out;
  }

  /**
   * 37.0: 化优为胜 · 逆境求生 · 时间紧 — measured since 8.0 and shown nowhere
   * since 19.0. Each only from its floor up (a rate over three games is
   * noise), and each says what to do about it where there is something to do.
   */
  function renderMetrics(el) {
    if (!el) return false;
    const m = Metrics.crossGame(gameFacts()), pct = (x) => Math.round(x * 100) + "%", out = [];
    const add = (id, rate, text, next) => {
      const b = document.createElement("div");
      b.className = "me-mt-i"; b.dataset.metric = id;
      const h = document.createElement("h3"), v = document.createElement("b"), p = document.createElement("p");
      h.className = "me-sw-h"; h.textContent = t("me.m." + id);
      v.className = "num"; v.textContent = rate;
      p.className = "hint"; p.textContent = text;
      b.append(h, v, p);
      if (next) {
        const a = document.createElement(next.pick ? "button" : "p");
        a.className = "hint" + (next.pick ? " hint-link diag-train" : "");
        if (next.pick) { a.type = "button"; a.dataset.diagPick = JSON.stringify(next.pick); }
        a.textContent = next.text;
        b.append(a);
      }
      out.push(b);
    };
    const c = m.convert, r = m.resil, k = m.clock;
    if (c.rate != null) add("convert", pct(c.rate), tf("me.m.convertV", [c.n, c.won]), c.rate < 0.75 ? { text: t("diag.trainEnd"), pick: { kind: "train", phase: "end" } } : null);
    if (r.rate != null) add("resil", pct(r.rate), tf("me.m.resilV", [r.n, r.won + r.drawn, r.won]));
    if (k.rate != null) add("clock", pct(k.rate), tf("me.m.clockV", [k.press.n, k.press.b, pct(k.calmRate || 0)]),
      k.press.n >= 20 && k.rate >= 2 * (k.calmRate || 0) && k.press.b > 1 ? { text: t("me.m.clockNext") } : null);
    el.hidden = !out.length;
    el.replaceChildren(...out);
    return out.length > 0;
  }

  function renderStrengths(el, sw) {
    const eco = (x) => { const n = libEcoName(x.id, x.name); return n ? x.id + " " + n : x.id; };
    const name = (x) => (x.kind === "theme" ? t("pzt." + x.id) : x.kind === "motif" ? t("motif." + x.id) : eco(x));
    const val = (x) => (x.kind === "theme" ? tf("me.sw.theme", [x.r]) : x.kind === "motif" ? tf("me.sw.motif", [x.n])
      : tf("me.sw.eco", [Math.round(x.score * 100), x.n]));
    el.replaceChildren();
    for (const [key, rows] of [["me.strong", sw.strong], ["me.weak", sw.weak]]) {
      if (!rows.length) continue;
      const col = document.createElement("div");
      const h = document.createElement("h3");
      h.className = "me-sw-h";
      h.textContent = t(key);
      col.appendChild(h);
      for (const x of rows) col.appendChild(meRow(name(x), val(x)));
      el.appendChild(col);
    }
  }

  /** A label and its value that wrap rather than cut — three languages. */
  function meRow(k, v) {
    const row = document.createElement("div");
    row.className = "me-row";
    const a = document.createElement("span");
    a.className = "me-k";
    a.textContent = k;
    const b = document.createElement("span");
    b.className = "me-v num";
    b.textContent = v;
    row.append(a, b);
    return row;
  }

  /** What `diagnose()` found, in sentences (7.0–18.0 the dialog's; library-ui.js). */
  function renderDiagnosisInto(el) {
    el.replaceChildren();
    // v8-1-plan T5: the games of the source row (导入的 until the chunk is in)
    const view = diag.view();
    const charts = diag.charts();
    const d = Library.diagnose(view.games, LIB_MIN_GAMES);
    const para = (text, cls) => {
      const p = document.createElement("p");
      p.className = cls || "hint";
      p.textContent = text;
      el.appendChild(p);
    };
    const row = (kText, vText, pick, full) => {
      const r = document.createElement(pick ? "button" : "div");
      r.className = "stat-row" + (pick ? " stat-row-link" : "");
      if (pick) {
        r.type = "button";
        r.dataset.diagPick = JSON.stringify(pick);
        r.title = t("diag.openThese");
      }
      const k = document.createElement("span");
      k.className = "stat-k";
      k.textContent = kText;
      // `full` for a name that will not fit the name track: it is cut with an
      // ellipsis there, so the whole of it goes on `title` (7.3 B3). Only the
      // rows carrying data — an opening's name — need it; the fixed labels fit.
      if (full) k.title = kText;
      const v = document.createElement("span");
      v.className = "stat-v num";
      v.textContent = vText;
      r.append(k, v);
      el.appendChild(r);
    };
    // v7-plan §6.2: 「每一条都必须点到一个可执行的下一步；没有下一步的统计
    // 不写进这一页」。7.0 写了统计，一条下一步都没接上。These three are the
    // rows that name a subset of games, so each one is a door to that subset.
    const pickPara = (text, cls, pick) => {
      const p = document.createElement(pick ? "button" : "p");
      p.className = (cls || "hint") + (pick ? " hint-link" : "");
      if (pick) { p.type = "button"; p.dataset.diagPick = JSON.stringify(pick); }
      p.textContent = text;
      el.appendChild(p);
    };
    // 31.0 §3.4: a slice the diagnosis names, as a training door — the
    // player's own drills from it; none, and there is no door (the end
    // phase falls back on the endgame camp, which always has positions)
    const ecoById = new Map((store.session.library || []).map((g) => [g.id, g.eco || ""]));
    const trainDoor = (sel, label) => {
      const n = ChessMistakes.slice(store.session.mines, sel, (id) => ecoById.get(id), (store.session.puzzleState || {}).solved).length;
      if (n) pickPara(tf("diag.trainMines", [label, n]), "hint diag-train", Object.assign({ kind: "train" }, sel));
      else if (sel.phase === "end") pickPara(t("diag.trainEnd"), "hint diag-train", { kind: "train", phase: "end" });
    };
    if (view.note) para(view.note);
    if (!d.enough) { para(tf("lib.needMore", [d.need - d.have, d.have, d.need])); return; }
    para(tf("diag.from", [d.games]));
    row(t("diag.record"), tf("diag.wld", [d.outcome.win, d.outcome.loss, d.outcome.draw]));
    if (d.acc != null) row(t("diag.acc"), d.acc + "%");
    const phaseName = {
      opening: tf("diag.phaseOpening", [Library.OPENING_UNTIL]),
      middle: t("diag.phaseMiddle"),
      end: t("diag.phaseEnd"),
    };
    for (const k of ["opening", "middle", "end"]) {
      const p = d.phase[k];
      if (p.acpl == null) continue;
      row(phaseName[k], tdot(tf("diag.acpl", [p.acpl]), tf("diag.badRate", [Math.round((p.badRate || 0) * 1000) / 10])));
    }
    if (charts) charts.drawPhaseChart(el, d, phaseName);
    if (d.weakestPhase) {
      const best = ["opening", "middle", "end"].map((k) => d.phase[k].acpl).filter((n) => n != null);
      para(tf("diag.weakest", [phaseName[d.weakestPhase], d.phase[d.weakestPhase].acpl,
        d.phase[d.weakestPhase].acpl - Math.min(...best)]), "hint warn");
      trainDoor({ phase: d.weakestPhase }, phaseName[d.weakestPhase]);
    } else {
      para(t("diag.noWeakest"));
    }
    const peakAxes = charts && charts.drawPeakChart(el, view.games);
    // the chart is not the only place its numbers appear (v7-3-plan §4B)
    if (peakAxes) para(tf("diag.peakRange", [1, peakAxes.last, peakAxes.max]));
    if (d.peak) {
      pickPara(tf("diag.peak", [d.peak.move, d.peak.n]), "hint",
        { kind: "peak", value: d.peak.move, label: tf("diag.pickPeak", [d.peak.move]) });
    }
    if (d.motifs.length) {
      row(t("diag.motifs"), "");
      for (const m of d.motifs.slice(0, 6)) {
        row(t("motif." + m.motif), tf("diag.motifN", [m.n]),
          { kind: "motif", value: m.motif, label: tf("diag.pickMotif", [t("motif." + m.motif)]) });
      }
      // 27.0 §5.3: the same motif in time — the recent games against the ones
      // before (learner.js, the same games read the same way: 今天's sentence
      // quotes these numbers). This week's focus motif, else the top one.
      const lm = Learner.model(view.games, LIB_MIN_GAMES);
      const fm = (((store.session.puzzleState || {}).focus || {}).items || []).find((it) => it.kind === "motif" && d.motifs.some((x) => x.motif === it.motif));
      const k = fm ? fm.motif : d.motifs[0].motif, tr = Learner.trend(lm, k);
      if (tr || !lm.enough) para(tr ? tf("lm.trend", [t("motif." + k), tr.before[0], tr.before[1], tr.after[0], tr.after[1]]) : tf("lm.thin", [lm.have, lm.need]));
      // 31.0 §3.4: and the motif itself, as training (today.js's motif step)
      pickPara(tf("diag.trainMotif", [t("motif." + k)]), "hint diag-train", { kind: "train", motif: k });
    }
    if (d.ecos.length) {
      row(t("diag.ecos"), "");
      if (charts) charts.drawEcoChart(el, d.ecos);
      for (const e of d.ecos.slice(0, 6)) {
        const name = libEcoName(e.eco, e.name);
        row(e.eco + (name ? " " + name : ""),
          tf("diag.ecoRow", [e.n, Math.round((e.score || 0) * 100)]),
          { kind: "eco", value: e.eco, label: tf("diag.pickEco", [e.eco + (name ? " " + name : "")]) },
          true);
      }
      // 31.0 §3.4: the opening that scores worst (and was played at least
      // three times), as training — the drills mined from its games
      const weak = d.ecos.filter((e) => e.n >= 3 && (e.score || 0) < 0.5).sort((a, b) => (a.score || 0) - (b.score || 0))[0];
      if (weak) { const nm = libEcoName(weak.eco, weak.name); trainDoor({ eco: weak.eco }, weak.eco + (nm ? " " + nm : "")); }
    }
  }

  /**
   * v8-0-plan §5: one value column as wide as the widest value in it, up to
   * two thirds of the block — measured, because the values are sentences
   * whose length depends on the language and the numbers.
   */
  function fitDiagColumn(el) {
    el.style.removeProperty("--stat-v-w");
    const vs = [...el.querySelectorAll(".stat-v")];
    if (!vs.length || !el.clientWidth) return;
    for (const v of vs) v.style.whiteSpace = "nowrap";
    // scrollWidth is rounded; the extra pixel keeps a 152.4px value on one line
    const need = Math.max(...vs.map((v) => v.scrollWidth)) + 1;
    for (const v of vs) v.style.removeProperty("white-space");
    const cap = Math.floor(el.clientWidth * 2 / 3);
    el.style.setProperty("--stat-v-w", Math.min(need, cap) + "px");
    // a narrow window can cut a fixed label too; it keeps itself on title
    for (const k of el.querySelectorAll(".stat-k")) {
      if (k.scrollWidth > k.clientWidth && !k.title) k.title = k.textContent;
    }
  }

  // --- 30.0: the diagnosis taken away, for a reader or a program -----------
  // The Markdown is the page's own sentences, read off what renderDiag drew
  // (nothing said there that the page does not say); the JSON is the numbers
  // they come from — library.js diagnose() as it is, and the strengths.

  function diagnosisData() {
    const view = diag.view();
    return {
      format: "chessboard.diagnosis", version: 1,
      diagnosis: Library.diagnose(view.games, LIB_MIN_GAMES),
      strengths: Metrics.strengths((store.session.puzzleState || {}).themes, Library.diagnose(store.session.library, LIB_MIN_GAMES)),
    };
  }

  function diagnosisMarkdown() {
    const out = [];
    const head = document.querySelector("#sec-diag .side-h");
    out.push("# " + (head ? head.textContent : ""), "");
    for (const col of document.querySelectorAll("#me-sw > div")) {
      const h = col.querySelector("h3");
      if (h) out.push("## " + h.textContent, "");
      for (const r of col.querySelectorAll(".me-row")) out.push("- " + r.querySelector(".me-k").textContent + ": " + r.querySelector(".me-v").textContent);
      out.push("");
    }
    const el = byId("lib-diag");
    for (const c of el ? el.children : []) {
      if (c.matches(".stat-row")) {
        const k = c.querySelector(".stat-k").textContent, v = c.querySelector(".stat-v").textContent;
        if (v) out.push("- " + k + ": " + v);
        else out.push("", "### " + k, "");
      } else if (!c.matches("canvas, svg, figure, .diag-train") && c.textContent.trim()) out.push("", c.textContent.trim(), "");
    }
    return out.filter((x, i, a) => x || a[i - 1]).map((x) => x + "\n").reduce((a, x) => a.concat(x), "");
  }

  function wireDiagExport() {
    const stamp = () => { const n = new Date(); const p = (x) => String(x).padStart(2, "0"); return n.getFullYear() + p(n.getMonth() + 1) + p(n.getDate()); };
    const md = byId("diag-export-md"), js = byId("diag-export-json");
    if (md) md.onclick = () => exportText("chess-diagnosis-" + stamp() + ".md", diagnosisMarkdown(), "text/markdown", t("diag.exportTitle"));
    if (js) js.onclick = () => exportText("chess-diagnosis-" + stamp() + ".json", JSON.stringify(diagnosisData(), null, 2) + "\n", "application/json", t("diag.exportTitle"));
  }
  wireDiagExport();

  // a canvas drawn at one width and shown at another is blurred or cut
  window.addEventListener("resize", () => invalidate());

  /**
   * v8-1-plan T2: 残局训练营 — progress by theme and what is due
   * (trainer/endgames.js draws it). 9.0 S3: a record; the way in is 训练 · 残局.
   */
  function renderEndgames() {
    if (Endgames) Endgames.renderMe();
  }

  return {
    renderAchievements, renderRecordEntry, renderEndgames, renderRecent,
    /** 19.0 S3: the puzzle rating moved (an answer) — and S2: the diagnosis's source row changed */
    renderRatings: () => invalidate(), renderDiag: () => invalidate(true),
    /** The page is opening (shell.js): draw it at the size it opens at. */
    // 22.0 F7: the entry card is asked again each time the page opens — a placement
    // finished a minute ago had left 「现在还空着」 standing over its own rating
    onShow: () => { renderRecordEntry(); renderAchievements(); invalidate(true); renderEndgames(); },
  };
}
