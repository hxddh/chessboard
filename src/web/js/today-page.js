/**
 * 「今天」页：问候、今天的三项进度、三门课各停在哪、最近的对局和两个等级分（9.0 S1）。
 *
 * The page the app opens on. Its first card — the one thing to do next, on
 * a board — is the coach's (trainer/today.js syncDailyUI), because the plan
 * and its sitting live there; this module draws the rest of the page from
 * what the app already keeps:
 *
 *   今天      lessons and endgames finished today, first answers to puzzles
 *             today (the rating history's stamps), games filed today — each
 *             against a small goal, with the run of practice days
 *   继续      the lesson bookmarked, the endgame last opened, the classic
 *             last opened: each named, with its unit's progress, one click
 *             back into 训练 at that segment
 *   最近对局  the last four games filed, with the rating each one moved
 *   等级分    对局等级分 and 谜题等级分, the number and its curve
 *
 * Everything is relabelled in place (7.6): the cards are index.html's, and
 * a repaint on every commit writes only what changed.
 * @module today-page
 */
import { paintMini, measureMinis } from "./mini-board.js";
import { ChessProgressMetrics as Metrics } from "./progress-metrics.js";
import { ChessProgress } from "./progress.js";
import { ChessPlanner } from "./planner.js";
import { levelText } from "./level.js";
import { shown } from "./scale.js";
import { ChessTally as Tally } from "./tally.js";

const TODAY_GOALS = Tally.TODAY_GOALS;
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const RECENT = 4;

/**
 * @param {object} d everything this module borrows from app.js
 */
export function createTodayPage(d) {
  const {
    doc, store, t, tf, tdot, Chess, pieceSrc, LESSONS, lessonText, Endgames, CLASSICS, classicsTotal, classicsEnsure, classicText,
    loadStats, historyGames, historyLabel, historySub, loadHistoryRecord, drawRatingTrend,
    Shell, playNext, smartPuzzle,
  } = d;
  const $ = (id) => doc.getElementById(id);
  const put = (node, s) => { if (node && node.textContent !== s) node.textContent = s; };
  const mini = (node, fen, last) => paintMini(node, fen || START, { last, pieceSrc, set: store.ui.pieceSet });

  /** What was done today: lessons and endgames finished, first answers, games (26.0 F: the one ledger's, tally.js). */
  const counts = (now) => Tally.today(store.session.puzzleState, store.session.learnState, loadStats().games, now);

  function renderHead(now) {
    const h = new Date(now).getHours();
    put($("home-h"), t(h < 5 || h >= 18 ? "today.evening" : h < 12 ? "today.morning" : "today.afternoon"));
    let date = "";
    try {
      date = new Intl.DateTimeFormat(store.ui.langId || "zh-CN", { month: "long", day: "numeric", weekday: "long" }).format(new Date(now));
    } catch (_) { date = new Date(now).toDateString(); }
    put($("today-date"), date);
  }

  function renderProgress(now) {
    const c = counts(now), done = c.done;
    for (const ring of doc.querySelectorAll("#today-rings .today-ring")) {
      const k = ring.dataset.k;
      const goal = TODAY_GOALS[k];
      const n = Math.min(c[k], goal);
      // 18.0 R6: past the goal it reads the count alone — 「2/1」 read as a mistake
      put(ring.querySelector("b"), c[k] > goal ? String(c[k]) : c[k] + "/" + goal);
      ring.style.setProperty("--p", String(Math.round((n / goal) * 100)));
      ring.classList.toggle("done", c[k] >= goal);
    }
    // v11-0-plan U1: the rings already say what is left (「题 2/5」); the line
    // under them said it again in a sentence. It speaks only when the day is done
    // — and then the plan's card calls itself extra (trainer/today.js goalsMet)
    const note = $("today-prog-note");
    if (note) { note.hidden = !done; if (done) put(note, t("today.allDone")); }
    const run = ChessProgress.streak(ChessProgress.coerce(store.session.progress), now);
    const streak = $("today-streak");
    if (streak) {
      streak.hidden = run < 2;
      if (run >= 2) put(streak, tf("daily.streak", [run]));
    }
  }
  /** A classic's position some way in, for its card (the start is the same forty times). */
  const classicFen = new Map();
  function fenOfClassic(i) {
    if (classicFen.has(i)) return classicFen.get(i);
    const c = CLASSICS[i];
    let fen = START;
    try {
      const g = new Chess();
      if (c && g.load_pgn(c.pgn, { sloppy: true })) {
        const n = g.history().length;
        for (let k = n; k > Math.min(n, 24); k--) g.undo();
        fen = g.fen();
      }
    } catch (_) { /* the start, then */ }
    classicFen.set(i, fen);
    return fen;
  }

  function card(seg) { return doc.querySelector('#today-cont .today-c[data-seg="' + seg + '"]'); }
  /** `part`: how far into the one on the card, 0–1 (26.0 F: a lesson half done is begun, not 还没开始) */
  function fillCard(node, fen, meta, title, done, total, part = 0) {
    if (!node) return;
    mini(node.querySelector(".mini-board"), fen);
    put(node.querySelector("small"), meta);
    put(node.querySelector("b"), title);
    const bar = node.querySelector(".today-bar");
    if (bar) {
      bar.style.setProperty("--p", String(total ? Math.round(((done + part) / total) * 100) : 0));
      // v10-0-plan T5: not begun is an invitation, not an empty bar and 0/7
      bar.classList.toggle("fresh", !done && !part);
      bar.dataset.n = done || part ? done + "/" + total : t("today.notStarted");
    }
  }

  function renderContinue() {
    const ls = store.session.learnState || {};
    // 课程: THE next lesson (planner.js nextLesson — the plan's and the course
    // page's too: 18.0 R6, 19.1 F6 and 26.0 F), with its unit's progress
    const dn = ls.done || {};
    const placed = Tally.placement(store.session.puzzleState);
    const first = ChessPlanner.isFirst(store.session.puzzleState, loadStats().games, store.session.library, dn);
    // 32.0: a first week has one thing to do, and the card above says it —
    // three more doors (课程 · 残局 · 名局) were a choice a beginner cannot make
    const sec = $("today-cont").closest("section");
    if (sec) sec.hidden = first;
    const nx = ChessPlanner.nextLesson(LESSONS, ls, placed ? placed.r : null, first);
    const li = nx >= 0 ? nx : Math.max(0, Math.min(ls.last || 0, LESSONS.length - 1));
    const L = LESSONS[li];
    if (L) {
      const lt = lessonText(L);
      const unit = LESSONS.filter((x) => x.n && lessonText(x).part === lt.part);
      const done = unit.filter((x) => dn[x.id]).length;
      const cc = card("course");
      if (cc) cc.dataset.li = li;
      // 26.0 F (N16): a step done in it is progress — 「还没开始」 under a lesson half done was not true
      const at = ls.at && ls.at.id === L.id && !dn[L.id] && L.tasks ? Math.min(1, (ls.at.ti || 0) / L.tasks.length) : 0;
      fillCard(cc, L.fen0, tdot(t("train.course"), lt.part),
        tf("today.lessonN", [li + 1, lt.title]), done, unit.length, at);
    }
    // 残局: the camp is a chunk — asked for here, drawn when it is in
    const eg = card("endgame");
    if (Endgames.ready()) {
      // 18.0 R6: once the one left is done, the next not done (the camp
      // itself reopens on the one left, 9.0 S3; a tap here moves it on)
      const at = Endgames.resumeId(), id = at && Endgames.state().done[at] && Endgames.next(at) || at;
      if (eg) eg.dataset.eg = id || "";
      const it = id && Endgames.item(id);
      const L2 = id && Endgames.lesson(id);
      if (it && L2) {
        fillCard(eg, it.fen, L2.part, L2.title, Endgames.doneCount(it.g), Endgames.groupSize(it.g));
      }
    } else Endgames.ensure();
    if (eg) eg.hidden = !Endgames.ready();
    // 名局: the game last opened, and how many of the forty were guessed through
    const ci = Math.max(0, Math.min(ls.cl || 0, CLASSICS.length - 1));
    const c = CLASSICS[ci];
    // 25.2: the catalog is a chunk now; until it is in the card waits, as the
    // endgame card does (its arrival repaints)
    const cc = card("classic");
    if (cc) cc.hidden = !c;
    if (!c && classicsEnsure) classicsEnsure();
    if (c) {
      const tx = classicText(c);
      const gs = ls.gs || {};
      const total = classicsTotal ? classicsTotal() : CLASSICS.length;
      // counted from the records, not the loaded list: until the chunk is in,
      // CLASSICS holds ten of the forty and a game guessed among the other
      // thirty went missing from the count (Codex on #113)
      fillCard(card("classic"), fenOfClassic(ci), tdot(t("train.classic"), String(c.year)),
        tx.white + " – " + tx.black, Math.min(total, Object.keys(gs).filter((k) => gs[k]).length), total);
    }
    renderContHead();
  }

  /**
   * 33.0: a first week's road — the eleven lessons before a first game, one
   * mark each (planner.js FIRST_WEEK) — in the place of the three doors a
   * beginner is not shown yet (32.0).
   */
  function renderPath() {
    const sec = $("today-path"), pips = $("today-pips");
    if (!sec || !pips) return;
    const dn = (store.session.learnState || {}).done || {}, road = ChessPlanner.FIRST_WEEK;
    sec.hidden = !$("today-cont").closest("section").hidden;
    if (sec.hidden) return;
    const n = road.filter((id) => dn[id]).length;
    put($("today-path-h"), tf("today.path", [road.length]));
    put($("today-path-n"), n + "/" + road.length);
    if (pips.childElementCount !== road.length) pips.replaceChildren(...road.map(() => doc.createElement("i")));
    [...pips.children].forEach((i, k) => i.classList.toggle("done", !!dn[road[k]]));
  }

  /** 22.0 A2: 「继续」 only over something begun; a profile that has begun none of the three reads 「从这里开始」. */
  function renderContHead() {
    const begun = [...doc.querySelectorAll("#today-cont .today-c:not([hidden]) .today-bar")].some((b) => !b.classList.contains("fresh"));
    const h = $("today-cont-h"), key = begun ? "today.continue" : "today.startHere";
    // 23.0 (review-22.0 §3.1-8): the key goes on the element too, so a change
    // of language (I18n.apply re-reads data-i18n) keeps 「从这里开始」 instead
    // of putting back the 「继续」 index.html starts with
    if (h) h.dataset.i18n = key;
    put(h, t(key));
  }

  function renderGames() {
    const list = $("today-games");
    if (!list) return;
    const games = historyGames().slice(0, RECENT);
    // the rating each game moved: its own after, less the one before it
    const all = loadStats().games.filter((g) => Number.isFinite(Metrics.ratingAfter(g))).sort((a, b) => a.t - b.t);
    const delta = (g) => {
      const i = all.indexOf(g);
      return i > 0 ? shown(Metrics.ratingAfter(g)) - shown(Metrics.ratingAfter(all[i - 1])) : null;
    };
    const sig = games.map((g) => g.id + ":" + g.t).join() + "|" + store.ui.langId;
    $("today-games-empty").hidden = games.length > 0;
    if (list.dataset.sig === sig) return;
    list.dataset.sig = sig;
    list.replaceChildren(...games.map((g) => {
      const li = doc.createElement("li");
      const res = doc.createElement("span");
      res.className = "today-res " + (g.result || "draw");
      res.textContent = t(g.result === "win" ? "hist.win" : g.result === "loss" ? "hist.loss" : "hist.draw");
      const who = doc.createElement("span");
      who.className = "today-who";
      const name = doc.createElement("b");
      name.textContent = historyLabel(g);
      const sub = doc.createElement("small");
      sub.textContent = historySub(g);
      who.append(name, sub);
      const dr = doc.createElement("span");
      const dv = delta(g);
      dr.className = "today-d num" + (dv != null && dv < 0 ? " neg" : "");
      dr.textContent = dv == null ? "" : (dv > 0 ? "+" : dv < 0 ? "−" : "±") + Math.abs(Math.round(dv));
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "tool-txt";
      b.textContent = t("today.review");
      b.onclick = () => { loadHistoryRecord(g); };
      li.append(res, who, dr, b);
      return li;
    }));
  }

  function renderRatings() {
    // v10-0-plan T5: a rating not yet earned says how to earn it — no dash,
    // no flat line, no 1500 nobody has played for
    // 22.0 B1: one level. A played game's rating; before the first game, the
    // placement's (the puzzle rating), marked as borrowed; before either, how
    // to get one. The two used to stand side by side — 1775 beside 1331, and
    // nothing to say which of them you were.
    const b = $("today-r-game"), cv = $("today-r-game-cv"), note = $("today-r-note");
    const series = Metrics.gameRatingSeries(loadStats().games, 60);
    const st = store.session.puzzleState || {};
    // 23.0 (§3.1-9): only the placement makes the puzzle rating a stand-in for
    // the player's level — puzzles solved without one are not "provisional by placement"
    const placed = !series.length && !!(Tally.placement(st) || {}).rated;
    const ys = series.map((p) => shown(p.r));
    // 24.0 (review-23.0 W3): the same words as the result card — 暂定 while the
    // game rating is provisional — and, after a resignation, that it was a loss
    const stats = loadStats(), last = stats.games[stats.games.length - 1];
    // 32.0: before the first game, the level that game will start from (level.js)
    // — the puzzle rating stood here 300 higher, and the first game "lost" it
    put(b, series.length || placed ? levelText(series.length ? stats.rating || series[series.length - 1] : d.seed(), tf) : t("today.rGameNone"));
    if (b) b.classList.toggle("today-invite", !series.length && !placed);
    const why = placed ? t("today.rFromPz") : series.length && last && last.ending === "resigned" && last.result === "loss" && last.ra != null ? t("go.resignLoss") : "";
    if (note) { note.hidden = !why; put(note, why); }
    if (cv) cv.hidden = ys.length < 2;
    if (cv && cv.clientWidth && ys.length > 1) drawRatingTrend(cv, ys);
  }

  function render() {
    measureMinis(doc.querySelectorAll(".mini-board"));
    const now = Date.now();
    renderHead(now);
    renderProgress(now);
    renderContinue();
    renderPath();
    renderGames();
    renderRatings();
    // 18.0 T: a profile with no game and no rating yet has nothing for this
    // row to show — two large cards of invitations were half of a new
    // player's 今天; the row comes with the first game or the first puzzle
    const row = $("today-games").closest(".today-row");
    if (row) row.hidden = !historyGames().length && !loadStats().games.length && !((store.session.puzzleState || {}).rhist || []).length;
  }

  function wire() {
    // 15.0 S2: the three side doors are a ⋯ menu; it shuts on a choice, a
    // click elsewhere, or Escape, as a menu does
    const more = $("today-more");
    if (more) {
      more.addEventListener("click", (ev) => { if (ev.target.closest(".an-more-menu button")) more.open = false; });
      doc.addEventListener("pointerdown", (ev) => { if (more.open && !more.contains(ev.target)) more.open = false; });
      more.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && more.open) { more.open = false; more.querySelector("summary").focus(); } });
    }
    const nw = $("today-new");
    // v11-0-plan U2: straight into the game (game-controller.js playNext)
    if (nw) nw.onclick = () => playNext();
    // …and 为你出一题, the puzzle page's own pick, without stopping on its segment
    const pz = $("today-puzzle");
    if (pz) pz.onclick = () => { Shell.openTrain("puzzle"); smartPuzzle(); };
    const all = $("today-all-games");
    // 19.0 S1: the games are on 我的, under the record
    if (all) all.onclick = () => { Shell.go("me"); const sec = $("sec-library"); if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "start" }); };
    const cont = $("today-cont");
    if (cont) cont.onclick = (ev) => {
      const b = ev.target.closest(".today-c[data-seg]");
      if (!b) return;
      // 18.0 R6: the card may look past a finished bookmark — open what it shows
      const k = b.dataset;
      if (k.li) store.session.learnState.last = +k.li;
      if (k.eg) Endgames.state().last = k.eg;
      Shell.openTrain(k.seg);
    };
  }

  return { render, wire, counts };
}
