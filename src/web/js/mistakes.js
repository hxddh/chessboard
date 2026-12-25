/**
 * 错题自炼 — your own blunders, turned into drills.
 *
 * Every version through 2.6 handed the player a better *canned* book: more
 * lessons, more puzzles, more lines, a smarter reading order. The one content
 * source no canned book can have is the games this player actually lost, and
 * the review pass already computes everything a drill needs — the position
 * (FEN), what was played, what the engine would have played, and how much the
 * difference cost. Until now that judgement was displayed once and thrown
 * away: "move 23 ?? lost 4.1" scrolled past, and the same mistake was free to
 * happen again next game. This module closes the loop: a `??` by the player
 * becomes a puzzle in their own book, riding the same rails (solved/missed,
 * SRS review, 为你出一题) as every canned puzzle.
 *
 * Pure on purpose: analysis arrays in, drill objects out. No engine call —
 * the analysis pass already paid for the search — no DOM, no store, no i18n.
 * The caller owns persistence and timestamps.
 * @module mistakes
 */
import { phaseLetter, phaseOf } from "./game-misses.js";

/**
 * The personal book is a working set, not an archive.
 *
 * Fifty was roughly a month of daily play at a handful of blunders a game.
 * 7.0's library changed where the drills come from — a single import is
 * months of play at once — so 7.1 re-estimated it (v7-1-plan §1.2).
 *
 * The ceiling is not storage, it is the review queue: `REVIEW_CAP` serves 20
 * a day and pushes the rest to tomorrow, so a full backlog of 50 takes two
 * and a half days to clear and one of 90 takes four and a half. Four and a
 * half days is still a week's work, which is why 90 and not 300. This is an
 * argument from the queue's own rate, not a measurement — said plainly
 * because the difference matters.
 *
 * Size was never the real §6.3 problem, though. `KEEP_PER_MOTIF` is: a bulk
 * import arrives as one batch with one timestamp, and a purely
 * recency-ordered cap lets that batch evict every motif the player had been
 * working on. Each motif keeps its newest few whatever else arrives.
 */
const MAX_MINES = 90;

/**
 * Drills per motif that a new batch may not evict.
 *
 * Six is two sittings of three at the same pattern — enough that "you keep
 * getting forked" is still answerable after an import that knows nothing
 * about it. Drills whose motif could not be named share one bucket: they are
 * not a pattern, so they get one pattern's worth of protection between them.
 */
const KEEP_PER_MOTIF = 6;

/**
 * The judgements that become drills: `??` and (v10-0-plan T2)
 * `?` too. A `?` costs 100–300 centipawns or 10–20 points of winning chance
 * (review.js MISTAKE) — a real mistake, the kind Lichess's "learn from your
 * mistakes" also asks about. `?!` stays out: half a pawn is most human moves.
 */
const MINED = new Set(["?", "??"]);

/**
 * A stable id from the position and the move that was wrong in it.
 *
 * Not from the game or the ply: analysing the same game twice must produce
 * the same ids (so re-analysis deduplicates instead of duplicating), and the
 * same blunder reached through a different move order is the same lesson —
 * one drill, not two.
 */
function mineId(fen, played) {
  const s = fen + "|" + played;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return "mine:" + h.toString(36);
}

/**
 * The drills one analysed game yields for one side.
 *
 * Only `?` and `??` plies (MINED) — a `?!` is a worse-than-best move, which
 * most human moves are; drilling those would flood the set with noise and
 * bury the real lessons. Each candidate must have a stored best move that is legal in the
 * position and different from what was played: an analysis row without a
 * best move (aborted probe, terminal position) has a judgement but no answer,
 * and a drill without an answer is not a drill.
 *
 * @param {object} a { fens, sans, tags, bests, losses } — analyzeGame's own
 *        arrays: fens[i] is the position ply i was played from, sans[i] the
 *        move, tags[i] its judgement, bests[i] the engine's UCI choice there,
 *        losses[i] its centipawn cost already clamped to the eval window
 * @param {"w"|"b"} side whose mistakes to mine
 * @param {Function} Chess for UCI → SAN in the candidate's position
 * @param {object} [rev] the revision this analysis is — see drillFrom
 * @returns {object[]} drill objects, without timestamps (the caller stamps)
 */
function candidatesFrom(a, side, Chess, rev) {
  const out = [];
  if (!a || !a.fens || !a.sans || !a.tags || !a.bests) return out;
  for (let i = 0; i < a.sans.length; i++) {
    if (!MINED.has(a.tags[i])) continue;
    const fen = a.fens[i];
    if (!fen || fen.split(" ")[1] !== side) continue;
    // Centipawn cost of the played move, as the caller measured it.
    //
    // Subtracting `a.scalars` here is what this used to do, and it was the
    // third copy of the bug 6.1 fixed on the eval curve: the raw difference
    // between "mate" and "a large plus" is ~9000, so a drill minted on a
    // thrown-away mate said 「亏了 99.5」. The judgement itself was never
    // wrong — `??` comes from the win-percentage track, which saturates near
    // a mate score — only this number was. The clamp lives in review.js and
    // this module imports nothing by design, so the caller hands the losses
    // in; an `a` without them yields drills with no cost figure, which the
    // UI has always had to handle anyway (a terminal ply has no loss).
    const raw = a.losses ? a.losses[i] : null;
    const loss = Number.isFinite(raw) ? Math.round(raw) : null;
    const d = drillFrom(fen, a.sans[i], a.bests[i], loss, i, Chess, rev);
    if (d) {
      // the engine's continuation after the answer, for the explanation
      if (a.pvs && typeof a.pvs[i] === "string") d.pv = a.pvs[i];
      // 28.0 M0: transient opponent refutation line for unified motif classification (stripped by withMotifs)
      if (a.pvs && typeof a.pvs[i + 1] === "string") d.ref = a.pvs[i + 1];
      out.push(d);
    }
  }
  return out;
}

/**
 * One drill from one judged ply — the single rule both mining paths share.
 *
 * The automatic pass (candidatesFrom) and the review page's hand-bank button
 * must mint identical drills for identical mistakes, ids included: two rules
 * would eventually let a hand-banked drill duplicate an auto-mined one under
 * a different id, and the whole dedup story rests on the id being a function
 * of (position, played move) alone.
 *
 * Returns null when there is nothing to teach: no stored best, an illegal
 * best (stale analysis on a different game), or best === played.
 *
 * `rev` — since 5.1 — records which analysis said so: `{ budget, src }`,
 * budget being the per-move search time in ms and src "auto" or "hand". A
 * drill's identity is (position, sin); its ANSWER is a judgement made at a
 * search budget, and a deeper pass may change it or withdraw the ?? entirely.
 * Until 5.1 addMines skipped every known id, so the quick pass's answer was
 * the answer for ever and a later 精析 could not correct it (audit F2).
 *
 * `rev.from` — since 7.2 — is where the blunder happened: `{ kind, id }`,
 * kind being "lib" (a game in the library) or "game" (a recorded game of
 * your own). It is stored on the drill as `from`, NOT inside `rev`, because
 * `reviseMines` replaces `rev` wholesale and the source game is not a
 * property of the judgement.
 *
 * Why it exists: 7.1 made the library the main supplier of drills, and a
 * drill arrived with no way back to the game it came from. `mistakes.js`
 * opens by arguing that the one content source no canned book can have is
 * the games this player really lost — and then handed over a position with
 * the game stripped off, which is most of what made it theirs.
 *
 * The same blunder in two games keeps the FIRST game it was mined from:
 * a drill's identity is (position, played), so the second sighting dedups
 * against the first and never reaches `drillFrom` at all.
 */
function drillFrom(fen, played, bestUci, loss, ply, Chess, rev) {
  if (!fen || typeof bestUci !== "string" || bestUci.length < 4) return null;
  const g = new Chess(fen);
  const best = g.move({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), promotion: bestUci[4] || "q" });
  if (!best || best.san === played) return null;
  return {
    id: mineId(fen, played),
    cat: "mine",
    fen,
    solution: [best.san],
    played,
    loss: Number.isFinite(loss) ? Math.round(loss) : null,
    ply,
    rev: rev ? { budget: Number(rev.budget) || 0, src: rev.src || "auto" } : undefined,
    from: rev && rev.from && rev.from.id
      ? { kind: rev.from.kind === "lib" ? "lib" : "game", id: String(rev.from.id) }
      : undefined,
    // black-to-move drills flip the board and gate input exactly like the
    // black opening drills — the rails read `side`, nothing else needed
    side: fen.split(" ")[1] === "b" ? "b" : undefined,
  };
}

/**
 * Merge freshly mined drills into the personal book.
 *
 * Dedup by id (re-analysing a game must be a no-op), stamp arrivals, then
 * enforce the cap: solved drills leave first (oldest first), then unsolved
 * oldest. Returns the new list plus what was added and dropped — the caller
 * cleans dropped ids out of solved/missed so no orphan queue entries linger.
 *
 * @param {object[]} list the current personal book
 * @param {object[]} cands candidatesFrom() output
 * @param {number} now timestamp for the new arrivals
 * @param {Set<string>} solvedIds ids already learned (learnedIds), for retirement order
 * @returns {{list: object[], added: number, ids: string[], dropped: string[]}}
 *          `ids` are the new arrivals that survived the cap
 */
function addMines(list, cands, now, solvedIds) {
  const have = new Set(list.map((m) => m.id));
  const fresh = [];
  for (const c of cands) {
    if (have.has(c.id)) continue;
    have.add(c.id);
    fresh.push(Object.assign({}, c, { t: now }));
  }
  let next = list.concat(fresh);
  const dropped = [];
  if (next.length > MAX_MINES) {
    // The newest KEEP_PER_MOTIF of every motif are spared before anything is
    // retired. Without this a 200-game import — one batch, one timestamp —
    // walks the oldest-first rule straight through every motif the player had
    // been working on, and the book comes out of it knowing only the import.
    const spared = new Set();
    const byMotif = new Map();
    for (const m of next) {
      const k = m.motif || "";
      if (!byMotif.has(k)) byMotif.set(k, []);
      byMotif.get(k).push(m);
    }
    for (const group of byMotif.values()) {
      group.sort((x, y) => (y.t || 0) - (x.t || 0));
      for (const m of group.slice(0, KEEP_PER_MOTIF)) spared.add(m.id);
    }
    const retire = (pred) => {
      for (const m of next.slice().sort((x, y) => (x.t || 0) - (y.t || 0))) {
        if (next.length <= MAX_MINES) break;
        if (!pred(m)) continue;
        next = next.filter((x) => x.id !== m.id);
        dropped.push(m.id);
      }
    };
    const solved = (m) => !!(solvedIds && solvedIds.has(m.id));
    // a drill you already fixed taught what it had to, so it still leaves
    // first — but only after the ones no motif is relying on
    retire((m) => solved(m) && !spared.has(m.id));
    retire((m) => !spared.has(m.id));
    // the quota is a preference, not a guarantee: when every survivor is
    // spared, the cap still wins, in the order it always used
    retire(solved);
    retire(() => true);
  }
  const gone = new Set(dropped);
  return { list: next, added: fresh.length, ids: fresh.map((m) => m.id).filter((id) => !gone.has(id)), dropped };
}

/**
 * Let a fresh analysis revise the drills it already covers.
 *
 * Two things a deeper pass can say about a position that is already in the
 * book: "the best move is different (or costs a different amount)", and "this
 * was never a serious mistake". Both are only believed from a pass at least
 * as deep as the one that minted the drill — a quick pass never overrules a
 * deep one. Progress on a revised drill is kept: the position and the sin are
 * the same lesson, only the answer sheet changed. A withdrawn drill is
 * returned in `retired` so the caller can clear its queue entries.
 *
 * Measured in 5.2 (scripts/test-mines.mjs → docs/measured.json
 * mineRevision): of the ?? the 120ms pass minted on the fixture games, the
 * 400ms pass withdrew 40% and changed the best move on a third of the rest.
 * A book that could not be revised would be wrong about most of its entries.
 *
 * @param {object[]} list the personal book
 * @param {object[]} cands candidatesFrom() of the new pass — the ?? plies
 * @param {object} a the pass's arrays {fens, sans, tags, scalars}, for the
 *        plies it judged NOT to be ??. `scalars` is what tells a clean move
 *        apart from an unmeasured one — without it only an explicit ?/?! can
 *        withdraw a drill.
 * @param {"w"|"b"} side the side the pass mined
 * @param {object} rev {budget, src, from} of the new pass
 * @returns {{list: object[], updated: string[], retired: string[], filled: string[]}}
 *          `filled` are drills that only learnt their source game here: worth
 *          saving for, not worth telling the player about.
 */
function reviseMines(list, cands, a, side, rev) {
  const budget = rev ? Number(rev.budget) || 0 : 0;
  const deepEnough = (m) => !m.rev || budget >= (Number(m.rev.budget) || 0);
  const byId = new Map(list.map((m) => [m.id, m]));
  const updated = [], retired = [], filled = [];
  for (const c of cands) {
    const m = byId.get(c.id);
    if (!m || !deepEnough(m)) continue;
    // 7.2: a drill banked before there was a `from` learns its source from
    // the first later pass that meets it again. Only ever filled in, never
    // overwritten — the first game to mine a position stays its answer, the
    // same rule dedup already enforces for new drills.
    if (!m.from && c.from) { m.from = c.from; filled.push(m.id); }
    const changed = m.solution[0] !== c.solution[0] || m.loss !== c.loss;
    if (!changed) continue;
    m.solution = [c.solution[0]];
    m.loss = c.loss;
    m.pv = c.pv;
    m.alts = [];  // an alternative accepted against the old answer is re-judged
    m.rev = { budget, src: m.rev ? m.rev.src : "auto" };
    updated.push(m.id);
  }
  if (a && a.fens && a.sans && a.tags) {
    // Did this pass actually have an opinion about ply i? A null tag means
    // one of two opposite things: "a clean move" or "never measured" — and
    // until 7.2 both were read as the second, so the commonest verdict a
    // deeper pass reaches, *this was fine*, withdrew nothing. The two are
    // told apart by the evaluations the tag was derived from: a ply with a
    // score on both sides of it was judged, whatever the judgement was.
    const judged = (i) => a.tags[i] != null ||
      (Array.isArray(a.scalars) && a.scalars[i] != null && a.scalars[i + 1] != null);
    for (let i = 0; i < a.sans.length; i++) {
      if (!a.fens[i] || a.fens[i].split(" ")[1] !== side) continue;
      if (MINED.has(a.tags[i]) || !judged(i)) continue;
      const m = byId.get(mineId(a.fens[i], a.sans[i]));
      if (m && deepEnough(m)) retired.push(m.id);
    }
  }
  const gone = new Set(retired);
  return { list: gone.size ? list.filter((m) => !gone.has(m.id)) : list, updated, retired, filled };
}

/**
 * 21.0 T5: how many drills one game may add to the book. The 20.0 walk-through
 * found a beginner's game filing 18 — the next morning's review was 19
 * puzzles from one bad game, homework enough to stop coming back.
 *
 * 35.0: one, the move the review was about. Three a game is a book nobody can
 * keep up with (srs.js, Three right answers): a drill was pushed out before it
 * was learned. The others are one press away on their own card (review/retry.js bank).
 */
const PER_GAME = 1;

/**
 * 21.0 T5: the few of one game's candidates worth a new drill — the costliest
 * first (a `??` costs more than a `?`; an unmeasured cost ranks last) —
 * handed back in the order they were played. Only what is *added* is capped:
 * reviseMines() still sees every candidate, so a deeper pass corrects drills
 * the cap left in.
 *
 * The cap is per game, not per pass (Codex on #133): a deeper pass can rank a
 * different three first, and capping each pass alone let a game that was
 * analysed twice keep four or more. The drills the book already holds from
 * this game (`from`) use up the room first.
 * @param {object[]} cands candidatesFrom() of one game
 * @param {number} [max]
 * @param {object[]} [book] the personal book as it stands (after reviseMines)
 * @param {number|null} [first] the ply the review is about: it goes before a costlier one
 */
function capPerGame(cands, max = PER_GAME, book, first) {
  if (!Array.isArray(cands) || !cands.length) return [];
  const src = (m) => (m && m.from ? m.from.kind + ":" + m.from.id : null);
  const key = src(cands.find((c) => c.from));
  // 22.0 F2: "this game's drills" are also the ones on this game's own
  // positions (a drill's id is its position and move). Going by `from` alone
  // leaked three ways: a game not yet filed has no `from`, so every pass
  // started from an empty count; the same game met as game:<id> and lib:<id>
  // counted as two; and a candidate already in the book from elsewhere took
  // one of the three places and was then dropped by addMines().
  const ids = new Set(cands.map((c) => c.id));
  const mine = Array.isArray(book) ? book.filter((m) => ids.has(m.id) || (key && src(m) === key)) : [];
  const have = new Set(mine.map((m) => m.id));
  const room = Math.max(0, max - mine.length);
  const rank = (c) => (first != null && c.ply === first ? Infinity : Number.isFinite(c.loss) ? c.loss : -1);
  return cands.filter((c) => !have.has(c.id)).sort((x, y) => rank(y) - rank(x)).slice(0, room).sort((x, y) => x.ply - y.ply);
}

/**
 * v10-0-plan T2: a new drill joins the review queue at once — the game was
 * the miss, so it is owed like any puzzle missed on the board, and the ladder
 * (srs.js) takes it from its first clean solve. `onMiss` is
 * srs.js's, handed in to keep this module free of imports.
 * @returns {number} how many entries were queued
 */
function queueFresh(missed, ids, now, onMiss) {
  let n = 0;
  for (const id of ids || []) {
    if (missed[id]) continue;
    // 34.0: `q` — the game queued it, nobody has answered it yet: the first
    // answer given is a first answer, and counts (puzzle-rating.js markMissed)
    missed[id] = Object.assign(onMiss(undefined, now), { q: 1 });
    n++;
  }
  return n;
}

/** One game under both its names: a game played here is `game:<id>` on the board and `lib:loc:<id>` in the library. */
const gameKey = (from) => (from && from.id ? (from.kind === "lib" && !String(from.id).startsWith("loc:") ? "lib:" + from.id : "game:" + String(from.id).replace(/^loc:/, "")) : null);
/** How many later games a drill remembers it came up in. */
const MAX_SEEN = 12;
const DAY = 86400000;

/**
 * 37.0: the same mistake in another game. A drill's identity is its position
 * and move, so through 36.0 the second game to make it met `addMines`'
 * dedup and nothing happened: a mistake learned, and then made again at the
 * board, stayed learned until its date on the ladder came round.
 *
 * Now the game is the miss it is: the drill comes back today (`onMiss`), and
 * is new again for the book's cap. Each game counts once (`seen`), so
 * re-analysing one is a no-op. A game played before the drill was last
 * answered — an old import — is remembered and changes nothing: it says
 * nothing about what was learned since.
 * @param {object[]} list the personal book (its drills are marked in place)
 * @param {object[]} cands candidatesFrom() of one game
 * @param {object} ps the puzzle state ({missed, solved}), changed in place
 * @param {{now: number, playedAt?: number, onMiss: Function}} o srs.js's onMiss
 * @returns {{ids: string[], marked: boolean}} `ids` back in the queue today; `marked`: the book changed
 */
function relapse(list, cands, ps, o) {
  const byId = new Map(list.map((m) => [m.id, m])), out = { ids: [], marked: false };
  const at = Number.isFinite(o.playedAt) ? o.playedAt : o.now;
  for (const c of cands) {
    const m = byId.get(c.id), key = gameKey(c.from);
    if (!m || !key || !m.from || gameKey(m.from) === key) continue;
    const seen = Array.isArray(m.seen) ? m.seen : [];
    if (seen.includes(key)) continue;
    m.seen = seen.concat([key]).slice(-MAX_SEEN);
    out.marked = true;
    const e = ps.missed[m.id];
    // owed already, and not answered since: it is in today's queue as it is
    if (e && !(e.s > 0)) continue;
    const since = e ? (Number(e.due) || 0) - (Number(e.ivl) || 0) * DAY : Number(m.t) || 0;
    if (at <= since) continue;
    ps.missed[m.id] = Object.assign(o.onMiss(e, o.now), { q: 1 });
    m.t = o.now;
    out.ids.push(m.id);
  }
  return out;
}

/** Is `san` an answer this drill accepts — the stored best, or an alternative
    the engine has since confirmed costs nothing serious? */
function isAccepted(m, san) {
  return !!m && (m.solution.includes(san) || (Array.isArray(m.alts) && m.alts.includes(san)));
}

/**
 * Judge a move the player offered instead of the stored answer, from the two
 * evaluations (white's view, centipawns) after the stored best and after the
 * offered move, at the same budget. Accepted when it costs less than a
 * mistake against the best: the drill asks for a move that does not lose the
 * position, not for the engine's exact preference (audit F3).
 *
 * 25.1 (review-25.0 §5): "a mistake" on the review's own scale — the
 * win-percentage points it gives away (`R` is review.js: winPctDrop,
 * WIN_MISTAKE), as the ?/?? that minted the drill were marked. 25.0 moved
 * 复盘重试 onto it and left the drills on Review.MISTAKE centipawns, so the
 * same move in the same position was 「对」 in the review and 「不够好」 in
 * the book: +5.9 against +7.2 in a won game. `loss` stays in centipawns,
 * for the words. The measurement below was made in centipawns; at an equal
 * position 100cp is about 18 points, so the rule is no stricter there.
 *
 * Measured in 5.2 (scripts/test-mines.mjs → docs/measured.json
 * mineAlternatives): at the fixture games' ?? positions the second-best move
 * sits a median 116cp behind the best, and 40% of positions have at least
 * one move within 100cp. So the rule fires on a real minority of drills and
 * never opens the floodgates — the threshold stays at Review.MISTAKE.
 *
 * 27.0 (review-26.0 W1, §5.5): `loss` is clamped to the eval window
 * (Review.lossOf) — the raw difference against a mate score printed
 * 「比最佳着亏 116.4 分」 — and the words have their own fields, costOf's.
 * @returns {{ok: boolean, loss: number, from: number, to: number, mate: boolean}}
 */
function judgeAlt(cpAfterBest, cpAfterAlt, side, R) {
  const drop = R.winPctDrop(cpAfterBest, cpAfterAlt, side);
  return Object.assign({ ok: drop != null && drop < R.WIN_MISTAKE, loss: Math.round(R.lossOf(cpAfterBest, cpAfterAlt, side)) },
    costOf(cpAfterBest, cpAfterAlt, side, R));
}

/**
 * 27.0 (§5.5): what a move cost, in the one language the player is told it
 * in — the mover's win chance before and after, rounded — and whether it let
 * a forced mate go (the best line mates, this one does not: then there is no
 * number to say, only that).
 * @param {number} before evaluation with the better move (cp, White's view; mates ±9500…)
 * @param {number} after evaluation after the move played
 * @returns {{from: number, to: number, mate: boolean}}
 */
function costOf(before, after, side, R) {
  const s = side === "w" ? 1 : -1, wp = (x) => Math.round(s > 0 ? R.winPct(x) : 100 - R.winPct(x));
  return { from: wp(before), to: wp(after), mate: s * before >= 9000 && s * after < 9000 };
}

/**
 * 31.0 §3.4: the drills of one slice the diagnosis on 我的 names — the
 * phase a position stands in (game-misses.js: the end by material, the
 * opening by move number), or the opening (ECO) of the library game it was
 * mined from. Unsolved first, in the book's order; what 练这一段 /
 * 练这个开局 serves, and the count it says. A slice with none is not
 * offered: a training door that opens on nothing is a statistic again.
 * @param {object[]} list the personal book
 * @param {{phase?: string, eco?: string}} sel
 * @param {(id: string) => string} ecoOf a library game's ECO by id ("" if none)
 * @param {object} solved id → solved
 * @returns {object[]}
 */
function slice(list, sel, ecoOf, solved) {
  const done = solved || {};
  const inIt = (m) => {
    if (!m || !m.fen) return false;
    if (sel.phase) return phaseOf(Number(m.fen.split(" ")[5]) || 1, phaseLetter(m.fen)) === sel.phase;
    if (sel.eco) return !!(m.from && m.from.kind === "lib" && ecoOf && String(ecoOf(m.from.id) || "") === sel.eco);
    return false;
  };
  return (list || []).filter((m) => inIt(m) && !done[m.id]);
}

/**
 * 35.0: the drills that may leave a full book first — learned: solved, and up
 * the ladder (srs.js GRADUATE) or off it. A drill solved once counted until
 * then, so what went first was what the player was in the middle of learning.
 */
function learnedIds(ps, graduate) {
  return new Set(Object.keys(ps.solved).filter((k) => k.startsWith("mine:") && ps.solved[k] && (!ps.missed[k] || (ps.missed[k].s || 0) >= graduate)));
}

export const ChessMistakes = { slice, MAX_MINES, KEEP_PER_MOTIF, PER_GAME, MINED, capPerGame, mineId, candidatesFrom, drillFrom, addMines, reviseMines, queueFresh, relapse, learnedIds, isAccepted, judgeAlt, costOf };
