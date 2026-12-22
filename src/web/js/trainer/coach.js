/**
 * 本周重点与学习者模型在今天页上的那一半 — a chunk (chunk-coach.js).
 *
 * 27.0 §5.3 / §5.6: the learner model (learner.js) and the week's focus
 * (focus.js) are not first-paint code. trainer/today.js keeps the plan, its
 * card and the call sites; this is what they call once it is here:
 *
 *   本周重点   composed once a week from the diagnosis, its card with the
 *              rows crossed out by dose (v10-0-plan T3), and — new — the one
 *              sentence that says it worked: the focus motif missed at half
 *              the rate or less in the recent games (learner.js better);
 *   起步       before the twenty games, what the first ones already say
 *              (25.4), with the drills counted as they are due (27.0 W2);
 *   弱项       what the plan's weakness step is drawn from: the motif the
 *              recent games still miss (learner.js weakest), the diagnosis's
 *              top motif only while the model has too few games;
 *   复盘       the key moment's line for the focus motif (learner.js recentOf).
 *
 * Until it arrives the card waits (hidden) and the plan has no focus step,
 * the endgame card's rule on the same page. Everything it borrows arrives in
 * the bag createTodayUI() was given, plus the plan's own jump.
 * @module trainer/coach
 */
import { ChessFocus as Focus } from "../focus.js";
import { ChessLearner as Learner } from "../learner.js";

/**
 * @param {object} d trainer/today.js's bag, with `dailyJump`, `tdot` and `Tally` (the bundle's: imported here, tdot.js would bring i18n.js's dictionary into the chunk and tally.js a second copy)
 */
export function createCoach(d) {
  const {
    ALL_PUZZLES, Icons, LIB_MIN_GAMES, Library, Progress, Shell, Srs, Tally, bookWaits,
    el, loadStats, puzzlesInCat, savePuzzleState, setSideTab, startPuzzleAt, store, switchMode,
    sync, t, tf, tdot, ecoName, diagAll, diagCount, dailyJump,
  } = d;

  /**
   * 25.4 (一本账): the player's analysed games, imported and 本机 alike — a
   * game played here and reviewed counts toward the twenty as one imported
   * does. Cheap on purpose: a 本机 game is analysed when its record has its
   * accuracy (library-local.js localAnalysis).
   */
  function analysedAll() {
    let local = 0;
    try { local = loadStats().games.filter((g) => g && Number.isFinite(g.acc)).length; } catch (_) { local = 0; }
    return store.session.library.filter((g) => g.an && g.side).length + local;
  }

  /**
   * The learner model over the diagnosis's own games (diagAll — imported and,
   * once the library chunk is in, 本机), at the diagnosis's floor. Asked for on
   * every repaint of 今天, so kept for two seconds while the games it was
   * drawn from are the same in number.
   */
  const memo = { key: "", at: 0, m: null };
  function model() {
    let mx = 0;
    try { for (const g of loadStats().games) mx += g && Array.isArray(g.mx) ? g.mx.length + 1 : 0; } catch (_) { mx = -1; }
    const key = diagCount() + "|" + store.session.library.length + "|" + mx;
    const now = Date.now();
    if (memo.m && memo.key === key && now - memo.at < 2000) return memo.m;
    memo.m = Learner.model(diagAll(), LIB_MIN_GAMES);
    memo.key = key;
    memo.at = now;
    return memo.m;
  }

  /**
   * 今天的计划's weakness, from the games (27.0 §5.3): the motif the recent
   * games still miss and are not missing less (`gameMotif`, with its count);
   * while the model has fewer than the twenty, the diagnosis's top motif —
   * the same call the diagnosis page makes, at the same floor, so the coach
   * never says what the diagnosis would refuse to (`libMotif`, 7.1 / 25.4).
   * Neither, and the plan falls back on the puzzle record.
   */
  function weakFromGames() {
    const m = model();
    if (m.enough) return { gameMotif: Learner.weakest(m), libMotif: null };
    if (analysedAll() < LIB_MIN_GAMES) return { gameMotif: null, libMotif: null };
    const dg = Library.diagnose(diagAll(), LIB_MIN_GAMES);
    return { gameMotif: null, libMotif: dg.enough && dg.motifs.length ? dg.motifs[0].motif : null };
  }

  /**
   * 27.0 W2: how many of the banked drills the review serves today — due,
   * not merely banked. 「错题已排进今天的复习」 said so of all six while three
   * were solved and due in three days.
   */
  function minesDue() {
    const missed = store.session.puzzleState.missed || {}, now = Date.now();
    const due = {};
    for (const m of store.session.mines) if (m && missed[m.id] != null) due[m.id] = missed[m.id];
    return Srs.dueCount(due, now);
  }
  /** 25.4: what the first games already say (focus.js early). */
  const earlyNow = () => Focus.early(analysedAll(), store.session.mines, LIB_MIN_GAMES);
  /** The early row's second line: how many of the drills are due today (W2). */
  function earlyWhy(e) {
    if (!e.mines) return t("early.why.clean");
    const due = minesDue();
    return due >= e.mines ? t("early.why.mines") : due ? tf("early.why.due", [due]) : t("early.why.later");
  }
  /**
   * 25.4: the line the review's toast adds on the first game and the fifth —
   * the loop made visible on day one: the drills are queued for today, and
   * at five a first lean, said to be a thin sample.
   */
  function earlyNote() {
    const e = earlyNow();
    if (e.games === 1) return e.mines ? earlyWhy(e) : "";
    if (e.games === Focus.EARLY_LEAN && e.lean) return tf("early.lean", [t("motif." + e.lean), e.games, LIB_MIN_GAMES]);
    return "";
  }

  // --- v10-0-plan T3: 本周重点 (focus.js) --------------------------------------

  const inFamily = (p, f) => p.cat === "op" && Focus.familyOf(p.eco) === f;
  /** The counters a focus item is measured on. */
  function focusCounters() {
    const st = store.session.puzzleState;
    const eg = store.session.learnState.eg;
    // 27.0 (R3): an opening line's family is in its id (drills.js drillId), so
    // the count needs no book — counted off the loaded list, it read 0 until
    // chunk-mined.js joined and an item started then was done on arrival
    const byMotif = Object.assign({}, Tally.attempts(st.mtally));
    const th = st.themes || {};
    const thN = (k) => (th[k] ? (th[k].solve || 0) + (th[k].miss || 0) : 0);
    for (const [m, k] of [["hanging", "hanging"], ["backRank", "backRank"], ["discoveredAttack", "discoveredAttack"],
      ["promotion", "promotion"], ["mateThreat", "def"]]) {
      byMotif[m] = (byMotif[m] || 0) + thN(k);
    }
    return { byMotif, egDone: Object.keys((eg && eg.done) || {}).length,
      opSolved: (f) => Tally.opSolved(st, f) };
  }
  /** This week's focus — composed once a week from the diagnosis, then kept with the puzzle state. */
  function weekFocus() {
    const st = store.session.puzzleState;
    // what diagAll() can see right now: 本机 entries arrive with the library
    // chunk, and a week asked before they did is asked again once they have
    const have = diagCount();
    const r = Focus.weekOf(st.focus, Progress.weekKey(Date.now()), () => Library.diagnose(diagAll(), LIB_MIN_GAMES),
      { opDrills: (f) => ALL_PUZZLES.filter((p) => inFamily(p, f)).length }, focusCounters(), have);
    // 26.0 E: kept only once the opening drills have joined (chunk-mined.js) —
    // a week composed before that has no drill to offer for a weak opening
    if (r.fresh && ALL_PUZZLES.some((p) => p.cat === "op")) { st.focus = r.focus; savePuzzleState(); }
    return r.focus;
  }
  /** The week's items, each with how far into it the counters are (`at`). */
  function focusNow() {
    const f = weekFocus(), c = focusCounters();
    return { need: f.need || 0, items: f.items.map((it) => Object.assign({}, it, { at: Focus.progressOf(it, f.base, c) })) };
  }
  function focusLabel(it) {
    if (it.kind === "motif") return tf("focus.motif", [t("motif." + it.motif), it.n]);
    if (it.kind === "endgame") return tf("focus.endgame", [it.n]);
    return tf("focus.opening", [tdot(it.eco, ecoName(it.eco, it.name)), it.n]);
  }
  function focusWhy(it) {
    if (it.kind === "opening") return tf("focus.why.opening", [Math.round(it.score * 100)]);
    return t("focus.why." + it.kind);
  }
  /** Into the training a focus item names. */
  function focusJump(it) {
    if (it.kind === "motif") return dailyJump({ kind: "motif", motif: it.motif });
    if (it.kind === "endgame") { Shell.openTrain("endgame"); return true; }
    const st = store.session.puzzleState;
    st.cat = "op";
    savePuzzleState();
    if (store.session.mode !== "puzzle") switchMode("puzzle");
    // 27.0 (R2): the lines are chunk-mined.js's — before it is here the list
    // is empty and the first drill of any family opened; once it is, the
    // family the card names (bookWaits runs this after the mode's own start)
    if (bookWaits(() => focusJump(it))) return true;
    const list = puzzlesInCat("op").filter((p) => p.eco);
    const at = list.findIndex((p) => inFamily(p, it.family) && !st.solved[p.id]);
    startPuzzleAt("op", Math.max(0, at >= 0 ? at : list.findIndex((p) => inFamily(p, it.family))));
    setSideTab("play", { top: true });
    sync();
    return true;
  }

  /**
   * 27.0 §5.3: did the focus work — a motif of the week's missed at half the
   * rate or less in the recent games than in the ones before (learner.js
   * better). The one sentence, or "" when the numbers do not say so.
   */
  function outcome(items) {
    const m = model();
    for (const it of items) {
      const b = it.kind === "motif" ? Learner.better(m, it.motif) : null;
      if (b) return tf("lm.better", [t("motif." + it.motif), b.before[0], b.before[1], b.after[0], b.after[1]]);
    }
    return "";
  }
  /**
   * 31.0 §3.2: the trends under the card — each motif of the week, the
   * opening and the endgame, prior ten games → latest ten, one line each
   * (learner.js trends). A motif whose outcome() line already says it halved
   * is not said twice.
   */
  function trendLines(items, said) {
    const motifs = items.filter((it) => it.kind === "motif").map((it) => it.motif);
    const halved = said ? items.find((it) => it.kind === "motif" && Learner.better(model(), it.motif)) : null;
    return Learner.trends(model(), motifs).filter((x) => !(halved && x.kind === "motif" && x.key === halved.motif)).map((x) => {
      const name = x.kind === "motif" ? t("motif." + x.key) : t(x.key === "end" ? "diag.phaseEnd" : "lm.phaseOpening");
      return tf("lm.trend." + x.dir, [name, x.before[0], x.before[1], x.after[0], x.after[1]]);
    });
  }
  /** 今天's 本周重点 card: the items, crossed out when done; or how many games it still wants. */
  function weekLine() {
    const w = Learner.weeks(diagAll(), Date.now());
    if (!w) return [];
    const n = (x) => String(Math.round(x * 10) / 10);
    return [tf("week." + w.dir, [w.games, n(w.per), n(w.was)])];
  }
  function renderFocus() {
    const sec = el("today-focus-sec"), ol = el("today-focus");
    if (!sec || !ol) return;
    const f = focusNow();
    // 25.4: before the twenty, the card is not empty from the first game on —
    // the drills it banked, a first lean from the fifth, then what is still wanted
    const e = f.items.length ? null : earlyNow();
    const rows = f.items.length ? f.items : !e.games ? [] : [
      { kind: "early", n: e.mines, why: earlyWhy(e) },
      ...(e.lean ? [{ kind: "lean", motif: e.lean, n: e.leanN }] : []),
      ...(e.need ? [{ kind: "need", n: e.need, have: e.games }] : []),
    ];
    sec.hidden = !rows.length;
    // the outcome, a line under the list (made here, like the review's rv-work)
    let note = el("today-focus-note");
    if (!note) { note = document.createElement("p"); note.id = "today-focus-note"; note.className = "hint today-focus-note"; ol.after(note); }
    const said = f.items.length ? outcome(f.items) : "";
    // 32.0: the week in one sentence, first, better or worse alike
    const lines = weekLine().concat(said ? [said] : []).concat(f.items.length ? trendLines(f.items, said) : []);
    note.hidden = !lines.length;
    const nsig = JSON.stringify(lines);
    if (note.dataset.sig !== nsig) {
      note.dataset.sig = nsig;
      note.replaceChildren(...lines.map((l) => { const s = document.createElement("span"); s.className = "focus-trend"; s.textContent = l; return s; }));
    }
    const sig = JSON.stringify(rows) + "|" + store.ui.langId;
    if (ol.dataset.sig === sig) return;
    ol.dataset.sig = sig;
    ol.replaceChildren(...rows.map((it, i) => {
      const li = document.createElement("li");
      const soft = it.kind === "need" || it.kind === "early" || it.kind === "lean";
      const done = !soft && it.at >= it.n;
      li.className = "daily-step" + (done ? " done" : "");
      const row = document.createElement("button");
      row.type = "button";
      row.className = "daily-row";
      row.dataset.focus = String(i);
      row.onclick = () => (it.kind === "need" ? Shell.go("me")   // 19.0 S1: the library is on 我的
        : it.kind === "early" ? (it.n ? dailyJump({ kind: "review" }) : Shell.go("me"))
        : it.kind === "lean" ? dailyJump({ kind: "motif", motif: it.motif }) : focusJump(it));
      const dot = document.createElement("span");
      dot.className = "daily-dot";
      dot.setAttribute("aria-hidden", "true");
      if (done) dot.appendChild(Icons.icon("check"));
      else dot.textContent = String(i + 1);
      const txt = document.createElement("span");
      txt.className = "daily-txt";
      const what = document.createElement("span");
      what.className = "daily-what";
      what.textContent = it.kind === "need" ? tf("focus.need", [it.n]) : it.kind === "early" ? tf(it.n ? "early.mines" : "early.clean", [it.n])
        : it.kind === "lean" ? tf("early.leanRow", [t("motif." + it.motif)]) : focusLabel(it);
      const why = document.createElement("span");
      why.className = "daily-why";
      why.textContent = it.kind === "need" ? tdot(t("focus.why.need"), it.have + "/" + LIB_MIN_GAMES)
        : it.kind === "early" ? it.why
        : it.kind === "lean" ? tf("early.why.lean", [it.n]) : tdot(focusWhy(it), done ? t("focus.done") : it.at + "/" + it.n);
      txt.append(what, why);
      const arrow = document.createElement("span");
      arrow.className = "daily-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.appendChild(Icons.icon("chevron-right"));
      row.append(dot, txt, arrow);
      li.appendChild(row);
      return li;
    }));
  }

  /**
   * 27.0 §5.3: the review's line under a key moment whose motif is one of
   * this week's — the game joined to the longer run: 「这一类你最近 10 盘错了
   * 2 次」. "" for any other motif, or before there are ten games to say it of.
   * The motif is the one the game's record filed for that move (`mx`, the
   * key the model counts), else the coach's reason's (`guess`).
   */
  function momentLine(ply, guess) {
    let motif = guess;
    try {
      const rec = store.game.recordedId ? loadStats().games.find((g) => g.id === store.game.recordedId) : null;
      const x = rec && Array.isArray(rec.mx) ? rec.mx.find((e) => Array.isArray(e) && e[0] === ply) : null;
      if (x && x[1]) motif = x[1];
    } catch (_) { /* the guess, then */ }
    if (!motif || !focusNow().items.some((it) => it.kind === "motif" && it.motif === motif)) return "";
    const r = Learner.recentOf(model(), motif);
    return r ? tf("lm.km", [r.games, r.n]) : "";
  }

  return { focusNow, focusLabel, focusWhy, focusJump, renderFocus, earlyNote, weakFromGames, momentLine };
}
