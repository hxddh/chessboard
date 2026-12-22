/**
 * The opponents on screen (v8-0-plan B4): the persona cards in the new-game
 * dialog, the engine's strip, the persona's opening and end-of-game lines,
 * the rating line on the result card, and the engine's draw offer.
 *
 * Every node here is built once, at mount, and after that only relabelled
 * and toggled in place — 7.6's rule: nothing under a button is rebuilt
 * between its pointerdown and its pointerup. The draw offer's bar is static
 * markup in index.html for the same reason.
 *
 * The rules (which persona, which rating, when to resign) are opponents.js;
 * this file only shows them. Everything it borrows from app.js arrives in
 * the bag handed to createOpponentsUI(), as settings-ui.js does it.
 * @module opponents-ui
 */
import { Opponents } from "./opponents.js";
import { ChessRating } from "./rating.js";
import { levelText } from "./level.js";
import { OP_LINES } from "./opponents-lines.js";

/**
 * @param {object} d what this module borrows from app.js
 */
/** 9.0 S2: how many opponent cards the dialog shows at once (8 through 18.0). */
const SHOWN = 5;

export function createOpponentsUI(d) {
  const { doc, store, t, tf, tdot, setText, repaint, saveSettings, diffName } = d;
  const el = (id) => doc.getElementById(id);
  /** the personas' words (opponents-lines.js), in the interface's language */
  const L = () => OP_LINES[d.lang()] || OP_LINES["zh-CN"];
  const fill = (s, v) => s.replace(/\{(\d)\}/g, (_, i) => String(v[i]));
  const nameOf = (p) => L()[p.id].name;

  // --- the dialog's cards -------------------------------------------------

  /** The persona the dialog's draft (or, outside it, the settings) names. */
  function pickNow() {
    const ng = store.ui.newGame;
    return ng ? { difficulty: ng.difficulty, personaId: ng.personaId }
      : { difficulty: store.session.difficulty, personaId: store.session.personaId };
  }

  function mount() {
    const grid = el("op-grid");
    if (!grid || grid.childElementCount) return;
    // the fold widens the grid to the whole ladder (paint)
    const fold = el("ng-custom");
    if (fold) fold.addEventListener("toggle", () => paint());
    // 19.0 S5: 全部 — the whole ladder, the same as opening 更多选项
    const all = el("op-all");
    if (all) all.onclick = () => { if (fold) { fold.open = true; paint(); } };
    // 27.0 (review-26.0 §5.4): 跟着我的水平 — back to the matched rung
    const auto = el("op-auto");
    if (auto) auto.onclick = () => { const ng = store.ui.newGame; if (ng) { autoInto(ng); repaint(); } };
    let tier = -1;
    for (const p of Opponents.PERSONAS) {
      // 15.0 F: the whole ladder is six rows by strength, a label at the head of each
      const k = tierOf(p);
      if (k !== tier) {
        tier = k;
        const lab = doc.createElement("span");
        lab.className = "op-tier"; lab.dataset.tier = String(k); lab.hidden = true;
        grid.appendChild(lab);
      }
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "op-card";
      b.dataset.op = p.id;
      b.setAttribute("aria-pressed", "false");
      const av = doc.createElement("span");
      av.className = "op-av";
      av.setAttribute("aria-hidden", "true");
      // v11-0-plan V1: a face, not an icon
      if (d.portrait) d.portrait(av, p.id); else av.appendChild(d.icon(p.icon));
      const txt = doc.createElement("span");
      txt.className = "op-txt";
      const name = doc.createElement("span");
      name.className = "op-name";
      const meta = doc.createElement("span");
      meta.className = "op-meta";
      const rating = doc.createElement("span");
      rating.className = "op-rating num";
      const style = doc.createElement("span");
      style.className = "op-style";
      meta.append(rating, style);
      txt.append(name, meta);
      b.append(av, txt);
      grid.appendChild(b);
    }
    grid.onclick = (ev) => {
      const b = ev.target.closest("button[data-op]");
      const p = b && Opponents.personaById(b.dataset.op);
      if (p) choose(p);
    };
  }

  /** A card pressed: in the dialog it is the draft; elsewhere, the setting. */
  function choose(p) {
    const ng = store.ui.newGame;
    if (ng) {
      ng.difficulty = p.level;
      ng.personaId = p.style;
      ng.auto = false; // 27.0: a persona picked is a persona kept
      repaint();
      return;
    }
    store.session.difficulty = p.level;
    store.session.personaId = p.style;
    store.session.oppAuto = false;
    saveSettings();
    store.commit("session", "sync");
  }

  function styleName(style) { return t("persona." + (style || "off")); }
  /** 新手 · 入门 · 进阶 · 中级 · 高级 · 最强, by the rung's measured rating */
  const TIERS = [700, 1000, 1300, 1700, 2100];
  function tierOf(p) { const r = Opponents.ratingOf(p.level) || 0; const k = TIERS.findIndex((x) => r < x); return k < 0 ? TIERS.length : k; }

  // --- 27.0 (review-26.0 §5.4): 跟着我的水平 -----------------------------------

  /** On unless the player picked a persona (`oppAuto` false); a save from before 27.0 has none: on. */
  const autoOn = () => store.session.oppAuto !== false;
  /**
   * The rung your level is matched to (opponents.js autoLevel): your game
   * rating; before a first game, where that rating will start (level.js).
   */
  const autoPick = () => Opponents.autoLevel((d.rating() || d.seed()).r);
  /** The draft follows your level: on, at the matched rung's persona. */
  function autoInto(ng) {
    ng.auto = true;
    const lv = autoPick();
    const p = lv && Opponents.PERSONAS.find((x) => x.level === lv);
    if (p) { ng.difficulty = p.level; ng.personaId = p.style; }
  }
  /**
   * A rated game was filed: in 跟着我的水平, one rung up or down by
   * recommendation()'s thresholds (opponents.js autoStep), saved now, and
   * the card says so (`next`, adviceLine) in place of the 5-game advice.
   * A game against another rung than the setting's (a replayed record) moves nothing.
   */
  function filed(f, stats, rec) {
    if (!f || !autoOn()) return f;
    f.advice = null;
    // 32.0: followed from here on — the next dialog keeps the opponent the
    // card just named, instead of matching a fresh save's level all over again
    store.session.oppAuto = true;
    if (rec.diff !== store.session.difficulty) return f;
    const games = (stats.games || []).includes(rec) ? stats.games : (stats.games || []).concat([rec]);
    let step = Opponents.autoStep(games, rec.diff);
    // 28.0 M0: while provisional, a large mismatch (2+ rungs away from the
    // matched rating) steps one rung at once instead of waiting three games —
    // 32.0: and downwards all the way, a beginner has no use for the rungs between
    let want = null;
    if (!step && f.after && ChessRating.isProvisional(f.after)) {
      want = Opponents.autoLevel(f.after.r);
      const cur = Opponents.LEVELS.indexOf(rec.diff), idx = want ? Opponents.LEVELS.indexOf(want) : -1;
      if (cur >= 0 && idx >= 0 && Math.abs(idx - cur) >= 2) step = idx > cur ? "up" : "down";
    }
    const p = step === "down" && want ? Opponents.PERSONAS.find((x) => x.level === want) : step && Opponents.neighbour(rec.diff, step);
    if (p) {
      store.session.difficulty = p.level;
      store.session.personaId = p.style;
      saveSettings();
      f.next = p.id;
    }
    return f;
  }

  function paint() {
    const grid = el("op-grid");
    if (!grid) return;
    // the personas are an engine game's; 双人 in the dialog hides them
    const ai = (store.ui.newGame ? store.ui.newGame.mode : store.session.mode) === "ai";
    const row = el("row-opponent");
    if (row && row.hidden === ai) row.hidden = !ai;
    const ng = store.ui.newGame;
    if (!ng) return;
    const pick = pickNow();
    const on = Opponents.personaFor(pick.difficulty, pick.personaId);
    // 9.0 S2: eight cards — the ladder around the pick, so the one chosen
    // and its neighbours either way are what is on screen. 10.0 M0: 更多选项
    // open shows all twenty-one — it held the same ladder a second time, as
    // two rows of rung names (陪练档 / 棋力档), a second way to choose.
    const all = Opponents.PERSONAS;
    const full = !!(el("ng-custom") && el("ng-custom").open);
    // 19.0 S5: five, centred on the rung nearest your rating (on the pick
    // until there is a rating) — and the pick kept on screen if it is further
    const picked = Math.max(0, on ? all.indexOf(on) : all.findIndex((p) => p.level === pick.difficulty));
    const me = d.rating();
    const at = me && Number.isFinite(me.r) ? nearestTo(all, me.r) : picked;
    // 24.0 (review-23.0 W7): the five are chosen once per opening of the
    // dialog — a click picks a card, it does not re-centre the row under the
    // pointer (the picked card jumped from the left end to the middle)
    // It moves only when it has to: the full ladder folded away after a pick
    // there, or a pick that is off the five (the pick centres it then).
    const around = (i) => Math.max(0, Math.min(all.length - SHOWN, i - 2));
    if (ng.from == null) ng.from = around(at);
    else if (!full && (ng.wasFull || picked < ng.from || picked >= ng.from + SHOWN)) ng.from = around(picked);
    ng.wasFull = full;
    const from = full ? 0 : ng.from;
    const shown = full ? all.length : SHOWN;
    // 15.0 F: open, the ladder is faces in six rows; the one picked is named under it
    if (grid.classList.contains("full") !== full) grid.classList.toggle("full", full);
    for (const b of grid.children) {
      if (b.dataset.tier) { b.hidden = !full; setText(b, t("ng.tier." + b.dataset.tier)); continue; }
      const p = Opponents.personaById(b.dataset.op);
      if (!p) continue;
      const k = all.indexOf(p);
      const out = (k < from || k >= from + shown) && k !== picked;
      if (b.hidden !== out) b.hidden = out;
      const active = !!on && on.id === p.id;
      if (b.classList.contains("active") !== active) b.classList.toggle("active", active);
      if (b.getAttribute("aria-pressed") !== String(active)) b.setAttribute("aria-pressed", String(active));
      setText(b.querySelector(".op-name"), nameOf(p));
      setText(b.querySelector(".op-rating"), String(Opponents.ratingOf(p.level)));
      setText(b.querySelector(".op-style"), p.style === "off" ? diffName(p.level) : styleName(p.style));
      const tip = L()[p.id].hello;
      if (b.title !== tip) b.title = tip;
      const said = tdot(nameOf(p), String(Opponents.ratingOf(p.level)), p.style === "off" ? diffName(p.level) : styleName(p.style));
      if (b.getAttribute("aria-label") !== said) b.setAttribute("aria-label", said);
    }
    const allEl = el("op-all");
    if (allEl) { allEl.hidden = full; setText(allEl, tf("ng.allOps", [all.length])); }
    const autoEl = el("op-auto");
    if (autoEl) {
      const want = String(!!ng.auto);
      if (autoEl.getAttribute("aria-pressed") !== want) autoEl.setAttribute("aria-pressed", want);
      if (autoEl.classList.contains("active") !== !!ng.auto) autoEl.classList.toggle("active", !!ng.auto);
    }
    const pickEl = el("op-pick");
    if (pickEl) { pickEl.hidden = !full || !on; if (full && on) setText(pickEl, on ? grid.querySelector('[data-op="' + on.id + '"]').getAttribute("aria-label") : ""); }
    const r = d.rating();
    // 25.0 (review-24.0 N6): before the first game the placement is the level Today already shows
    // 25.4: a 会走子 start (`soft`) is a guess, not a placement — nothing to quote
    const pl = !r && d.placed && d.placed();
    const placed = pl && !pl.soft && Number.isFinite(pl.r);
    setText(el("op-you"), r ? tf("ng.yourRating", [fmtRating(r)]) : placed ? tf("ng.placedRating", [fmtRating(d.seed())]) : t("ng.noRating"));
  }

  /** the persona whose rung's rating is nearest `r` */
  function nearestTo(all, r) {
    let best = 0, gap = Infinity;
    all.forEach((p, i) => { const x = Math.abs((Opponents.ratingOf(p.level) || 0) - r); if (x < gap) { gap = x; best = i; } });
    return best;
  }

  /**
   * The dialog is opening: the custom fold is open exactly when the pick is
   * a combination no persona is. Set once per opening, not on every paint,
   * so a fold the player opened stays open while they choose.
   * @returns {HTMLElement|null} the card to focus for 换个对手
   */
  function onOpen() {
    // 27.0: the draft follows your level unless you picked someone; a save
    // from before 27.0 (no `oppAuto`) is matched to its rating once, here
    const ng = store.ui.newGame;
    // (the dialog painted the draft before this: once more, with its mode)
    if (ng) { if (store.session.oppAuto == null) autoInto(ng); else ng.auto = autoOn(); paint(); }
    const pick = pickNow();
    const on = Opponents.personaFor(pick.difficulty, pick.personaId);
    const fold = el("ng-custom");
    if (fold) fold.open = !on;
    const grid = el("op-grid");
    return grid && on ? grid.querySelector('[data-op="' + on.id + '"]') : null;
  }

  /** 「1402」, or 「900–1200」 while provisional (32.0, level.js) */
  const fmtRating = (r) => levelText(r, tf);

  // --- the strip and the two lines -----------------------------------------

  /**
   * The engine's strip: the persona's avatar and name, and the rung with its
   * rating (and the style, when it has one). A combination of one's own is
   * Stockfish with the rung and style, as through 7.9.
   */
  function strip(level, style) {
    const p = Opponents.personaFor(level, style);
    const r = Opponents.ratingOf(level);
    const bits = [r ? tf("ui.pair", [diffName(level), r]) : diffName(level)];
    if (style && style !== "off") bits.push(styleName(style));
    return {
      icon: p ? p.icon : "bot",
      portrait: p ? p.id : "fish",
      name: p ? nameOf(p) : "Stockfish",
      level: tdot(...bits),
    };
  }

  /** The persona's opening line, or null for a combination of one's own. */
  function hello(level, style) {
    const p = Opponents.personaFor(level, style);
    return p ? fill(L().say, [nameOf(p), L()[p.id].hello]) : null;
  }

  /**
   * The persona's end-of-game line, from facts only (7.8): the opening, the
   * moves, and what the engine side did — captures, checks.
   */
  function bye(level, style, facts) {
    const p = Opponents.personaFor(level, style);
    if (!p) return null;
    // a persona with nothing of its own to count says the shared line
    const line = fill(L()[p.id].bye || L().bye, [facts.opening || L().noOpening, facts.moves, facts.captures, facts.checks]);
    return fill(L().say, [nameOf(p), line]);
  }

  // --- the result card's rating line ---------------------------------------

  /** "等级分 1402（+17）· 最近 10 盘表现分 1420", and the advice if any. */
  function ratingLine(filed) {
    if (!filed || !filed.after) return "";
    const now = Math.round(filed.after.r);
    // a first game moves the newcomer's 1500 (rating.js), and says by how much
    const delta = now - Math.round(filed.before ? filed.before.r : ChessRating.DEFAULT.r);
    // 10.0 M0: while it is provisional a game moves it by hundreds (+305
    // for a first win), which on the result bar read as a broken number —
    // the rating alone, marked 暂定, until it settles
    const parts = [ChessRating.isProvisional(filed.after) ? tf("go.ratingProv", [fmtRating(filed.after)])
      : tf("go.rating", [fmtRating(filed.after), delta > 0 ? "+" + delta : delta < 0 ? "−" + -delta : "±0"])];
    return tdot(...parts);
  }
  function adviceLine(filed, level) {
    // 27.0: 跟着我的水平 has already moved: 「接下来换成 本（1264）」
    const nx = filed && filed.next && Opponents.personaById(filed.next);
    if (nx) return tf("go.next", [nameOf(nx), Opponents.ratingOf(nx.level)]);
    if (!filed || !filed.advice) return "";
    const p = Opponents.neighbour(level, filed.advice);
    if (!p) return "";
    return tf(filed.advice === "up" ? "go.up" : "go.down",
      [nameOf(p), Opponents.ratingOf(p.level)]);
  }

  // --- the engine's draw offer ---------------------------------------------

  /**
   * Show or hide the offer. Static markup, relabelled in place: the bar sits
   * in the panel, never over the board, and the game goes on under it — a
   * move on the board is a decline.
   */
  function showOffer(name) {
    const bar = el("draw-offer");
    if (!bar) return;
    if (name) setText(el("draw-offer-text"), tf("offer.draw", [name]));
    const want = !name;
    if (bar.hidden !== want) bar.hidden = want;
  }

  // --- the engine's side of a game ------------------------------------------

  /**
   * The engine's own evaluations after each of its moves in this game, by
   * ply, and the ply of its last draw offer. Session state: a restart starts
   * the count again, which only means three more moves before a resignation.
   * Entries past the current ply are ignored (a take-back undoes them), and
   * a different game on the board forgets them all (reset, from forgetEnding).
   */
  // in the store's session slice, like every other piece of state (it is
  // never persisted): {evals: [{ply, score}], offer: {ply}|null, lastOfferPly}
  const opp = () => store.session.opp || (store.session.opp = { evals: [], offer: null, lastOfferPly: null });
  function reset() { store.session.opp = null; showOffer(null); }
  function ownScores() {
    const n = d.plies();
    const o = opp();
    o.evals = o.evals.filter((e) => e.ply <= n);
    return o.evals.map((e) => e.score);
  }

  /** Search time and pace for the engine's move, on a clock; null without one. */
  function plan(side) {
    const tc = d.parseTc(store.game.timeControl);
    if (!tc || !store.game.clock) return null;
    return Opponents.thinkPlan(d.tiers[store.session.difficulty] || {}, store.game.clock[side], tc.inc * 1000);
  }

  /**
   * The engine has chosen `mv`: note what it thinks of the position, and if
   * it has thought the game lost long enough (opponents.js shouldResign),
   * resign instead of playing it. @returns {boolean} true when it resigned
   */
  function resigns(mv) {
    if (!mv || !Number.isFinite(mv.score)) return false;
    const scores = ownScores().concat([mv.score]);
    opp().evals.push({ ply: d.plies() + 1, score: mv.score });
    if (!Opponents.shouldResign(scores)) return false;
    // the engine's side resigns: terminal, like the player's own resignation
    d.invalidateEngine();
    store.game.resigned = store.session.humanColor === "w" ? "b" : "w";
    d.forgetFileResult();
    d.playEnding(store.session.humanColor);
    d.recordOutcome("win", "resigned");
    d.saveGame();
    store.commit("game", "action");
    return true;
  }

  /** After the engine's move: offer a draw if the position is dead level. */
  function maybeOffer() {
    const scores = ownScores();
    // the game's own ply, from the FEN: a game set up from a position at
    // move 50 is an ending, however few moves were played here
    const f = d.fen().split(" ");
    const n = (Number(f[5]) - 1) * 2 + (f[1] === "b" ? 1 : 0);
    const half = Number(f[4]) || 0;
    const o = opp();
    if (!Opponents.shouldOfferDraw(scores, n, half, o.lastOfferPly)) return;
    o.lastOfferPly = n;
    o.offer = { ply: d.plies() };
    const p = Opponents.personaFor(store.session.difficulty, store.session.personaId);
    showOffer(p ? nameOf(p) : "Stockfish");
    d.announce(tf("offer.draw", [p ? nameOf(p) : "Stockfish"]));
  }

  /** The offer lapses once the game moves on (a move is a decline) or ends. */
  function syncOffer(over) {
    const o = store.session.opp;
    if (o && o.offer && (over || d.plies() !== o.offer.ply || store.session.mode !== "ai")) {
      o.offer = null;
      d.afterPress(() => { if (!(store.session.opp && store.session.opp.offer)) showOffer(null); });
    }
  }

  function wireOffer() {
    const answer = (yes) => {
      const o = store.session.opp;
      if (!o || !o.offer) return;
      o.offer = null;
      showOffer(null);
      if (yes) d.acceptDraw();
    };
    const yes = el("draw-accept"), no = el("draw-decline");
    if (yes) yes.onclick = () => answer(true);
    if (no) no.onclick = () => answer(false);
  }

  // --- the two lines, on screen ---------------------------------------------

  /** The persona's opening line, on the empty-board card. */
  function paintHello() {
    const node = el("op-hello");
    if (!node) return;
    // v11-0-plan P: the card shows the name beside the face, so the line is
    // only what they say
    const p = store.session.mode === "ai" ? Opponents.personaFor(store.session.difficulty, store.session.personaId) : null;
    const line = p ? L()[p.id].hello : null;
    if (line) setText(node, line);
    if (node.hidden !== !line) node.hidden = !line;
  }

  /**
   * The result card's persona line and rating line, for an engine game that
   * was filed this session (store.session.filed is the filing of the game on
   * the board — fileRating's result, tagged with the record's id).
   */
  function paintCard(end) {
    const say = el("go-say"), rate = el("go-rating");
    const ai = !!end && store.session.mode === "ai";
    const f = store.session.filed;
    const mine = ai && f && f.id && f.id === store.game.recordedId ? f : null;
    let line = "";
    if (ai) {
      const hist = d.verboseHistory();
      const engine = store.session.humanColor === "w" ? "b" : "w";
      const theirs = hist.filter((m) => m.color === engine);
      const op = d.openingName();
      // the game's own opponent (opponents-lazy.js opponent), not whatever
      // the settings say by the ending (#89 review)
      const who = store.game.opp || { diff: store.session.difficulty, style: store.session.personaId };
      line = bye(who.diff, who.style, {
        opening: op, moves: Math.ceil(hist.length / 2),
        captures: theirs.filter((m) => m.captured).length,
        checks: theirs.filter((m) => /[+#]/.test(m.san)).length,
      }) || "";
    }
    // 24.0 (review-23.0 W3, owner 2026-11-18): a resignation is scored as a loss, and the card says so —
    // 25.0 (review-24.0 P1): yours; when the engine resigns the game is your win
    const rl = mine ? tdot(ratingLine(mine), store.game.resigned === store.session.humanColor && t("go.resignLoss"), adviceLine(mine, mine.level))
      : ai && store.game.recordedId && (store.game.opp || {}).unrated === "helped" ? t("go.helped") : "";
    for (const [node, text] of [[say, line], [rate, rl]]) {
      if (!node) continue;
      if (text) setText(node, text);
      if (node.hidden !== !text) node.hidden = !text;
    }
  }

  /**
   * 换个对手 after an advice: the dialog opens on the persona one rung up
   * (or down), so the suggestion is one Enter away.
   */
  function applyAdvice() {
    const f = store.session.filed;
    const ng = store.ui.newGame;
    if (!ng || !f || !f.advice || f.id !== store.game.recordedId) return;
    const p = Opponents.neighbour(f.level, f.advice);
    if (p) { ng.difficulty = p.level; ng.personaId = p.style; }
  }

  return {
    mount, paint, onOpen, strip, hello, bye, ratingLine, adviceLine, showOffer, fmtRating,
    reset, plan, resigns, maybeOffer, syncOffer, wireOffer, paintHello, paintCard, applyAdvice, filed,
  };
}
