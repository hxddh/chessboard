/**
 * Review scheduling for the puzzle queue.
 *
 * Until 1.7 the queue was a set: miss a puzzle and it went in, solve it once
 * and it came straight back out. One correct answer right after seeing the
 * solution proves very little, so puzzles graduated the moment they were least
 * likely to have stuck.
 *
 * The replacement is deliberately the smallest thing that fixes that: a puzzle
 * needs `GRADUATE` clean solves in a row to leave, a miss resets the streak,
 * and the queue is ordered so a puzzle just answered goes to the back rather
 * than being asked again immediately.
 *
 * ## Two axes (6.0)
 *
 * Graduation stays **count-based** (design-constraints §6): this is a local,
 * offline app people open irregularly, and a schedule that graduated by the
 * calendar would either dump everything at once after a fortnight away or
 * hide the queue entirely during a long session.
 *
 * What the calendar *adds* is the second axis, kept separate so the first
 * keeps its meaning: every entry now carries `due` (ms epoch) and `ivl`
 * (days). A miss is due at once. A clean solve pushes the next ask out along
 * a fixed ladder — 1 → 4 → 14 days (35.0; 1 → 3 → 7 → 21 before), SM-2 with the ease factor removed,
 * because with one puzzle per idea there is nothing for an ease factor to
 * learn from. So the streak still says whether the puzzle *owes* the queue
 * (`isDue`), and the date says whether today is the day to ask
 * (`dueQueue`). A puzzle that has graduated by count but still has rungs on
 * the ladder is no longer owed — the picker's rung 1 leaves it alone — yet
 * it comes back for one more check, fourteen days on; a miss there puts it
 * back in the queue with the streak reset, and a clean solve retires it.
 *
 * The daily cap is the other thing a time axis makes possible: fourteen days
 * away leave fourteen days of dues, and `dueQueue` serves at most `cap`
 * today and spreads the rest forward a day per batch, so the load on the
 * first day back is bounded rather than the whole backlog at once.
 *
 * Callers that do not pass `now` get the count axis only, `null` on
 * graduation.
 *
 * ## Overdue order and lapses (30.0)
 *
 * The spread above used to *overwrite* `due`: a card three weeks overdue,
 * pushed to tomorrow, then tied with — or lost to — one that only came due
 * tomorrow, so a long absence scrambled exactly the order it was meant to
 * keep. A deferred entry now remembers its first date in `od`; `due` still
 * says *whether* it is served today, `rank` (the earlier of the two) says in
 * what order. Answering it, either way, drops `od`.
 *
 * `l` counts lapses — misses after a clean solve. It is the
 * difficulty half of a stability/difficulty model with the stability half
 * kept as the ladder: from the second lapse a clean solve climbs at half the
 * interval (the card has shown it does not hold for a week), and from the
 * third it is `stubborn` — a blind spot the queue alone is not fixing, which
 * the trainer answers with the lesson on its theme. Both fields are written
 * only when non-zero, so an entry that never lapsed or waited is stored as
 * before, and an older build that reads a newer one simply ignores them.
 *
 * ## Three right answers (35.0)
 *
 * The ladder was 1 → 3 → 7 → 21 and a game put three drills on it. Played out
 * day by day (one game and five reviews a day, four answers in five right),
 * nothing was ever learned: 450 of half a year's 540 drills were pushed out
 * of the book half-way up. A puzzle is learned now at its third clean solve
 * in a row — the first, one a day later, one four days after that — and is
 * asked once more, a fortnight on, before it leaves. With one drill a game
 * (mistakes.js PER_GAME) the same player learns most of them
 * (scripts/test-review-load.mjs). An entry further up the old ladder leaves at its next
 * clean solve; the repertoire keeps the old steps (rep-book.js).
 * @module srs
 */
  /** consecutive clean solves needed before a puzzle leaves the review queue */
  const GRADUATE = 3;
  /** next-ask interval in days after the s-th consecutive clean solve */
  const LADDER = [1, 4, 14];
  const DAY = 86400000;
  /**
   * `days` after `now`, from that day's local midnight. 34.0: it was the same
   * minute — practised at 20:05, nothing was due the next day until 20:05, and
   * the ladder slid later each time. A DST night moves it an hour, never a day.
   */
  function daysOn(now, days) {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
  }

  /**
   * Normalise a stored entry. A field that is missing or not a number reads
   * as 0 — for `due`, "overdue since forever", the honest reading of a debt
   * with no date.
   */
  function entry(v) {
    if (!v || typeof v !== "object") return null;
    const s = Number(v.s);
    const seen = Number(v.n);
    const due = Number(v.due);
    const ivl = Number(v.ivl);
    const out = {
      s: Number.isFinite(s) && s > 0 ? Math.floor(s) : 0,
      n: Number.isFinite(seen) && seen > 0 ? Math.floor(seen) : 0,
      due: Number.isFinite(due) && due > 0 ? due : 0,
      ivl: Number.isFinite(ivl) && ivl > 0 ? ivl : 0,
    };
    const l = Number(v.l), od = Number(v.od);
    if (Number.isFinite(l) && l > 0) out.l = Math.floor(l);
    if (Number.isFinite(od) && od > 0) out.od = od;
    if (v.q === 1) out.q = 1; // mistakes.js queueFresh: queued by a game, not yet answered
    return out;
  }

  /** lapses: 0 for an entry that never lapsed */
  const lapses = (e) => (e && e.l) || 0;

  /** the date an entry has been owed since — `od` when it was deferred (30.0) */
  function rank(v) {
    const e = entry(v);
    if (!e) return Infinity;
    return e.od ? Math.min(e.od, e.due) : e.due;
  }

  /**
   * The entry moved to `due`, keeping the date it was first owed (`od`), so
   * order survives the move. An undated entry ("overdue since forever")
   * remembers 1 — still before any real date.
   */
  function defer(v, due) {
    const e = entry(v) || { s: 0, n: 0, due: 0, ivl: 0 };
    const out = { s: e.s, n: e.n, ivl: e.ivl, due, od: e.od || e.due || 1 };
    if (e.l) out.l = e.l;
    if (e.q) out.q = 1;
    return out;
  }

  /** three lapses: a blind spot the queue alone is not fixing (30.0) */
  function stubborn(v) {
    return lapses(entry(v)) >= 3;
  }

  /**
   * A miss puts the puzzle in the queue, resets any progress towards leaving
   * and makes it due at once.
   * @param {*} v stored entry
   * @param {number} [now] ms epoch; omitted = due immediately (0)
   */
  function onMiss(v, now) {
    const e = entry(v);
    const out = { s: 0, n: (e ? e.n : 0) + 1, due: Number.isFinite(now) ? now : 0, ivl: 0 };
    // a lapse is forgetting: a miss after a clean solve. The first miss only
    // enters the queue, and a retry missed again before any solve (the answer
    // was just shown) is the same lapse, not another — but the count is kept.
    if (e && (e.s > 0 || e.l)) out.l = lapses(e) + (e.s > 0 ? 1 : 0);
    return out;
  }

  /**
   * A clean solve advances the streak.
   *
   * Without `now`: the count axis alone, `null` once the streak reaches
   * GRADUATE. With `now`: the same streak, plus the next date on the ladder;
   * `null` only after a clean solve on the ladder's last rung.
   * @returns {object|null} the new entry, or null once it has graduated
   */
  function onSolve(v, now) {
    const e = entry(v);
    if (!e) return null; // not in the queue at all
    const s = e.s + 1;
    const keep = (o) => (e.l ? Object.assign(o, { l: e.l }) : o);
    if (!Number.isFinite(now)) return s >= GRADUATE ? null : keep({ s, n: e.n + 1, due: e.due, ivl: e.ivl });
    if (s > LADDER.length) return null; // walked the whole ladder: retired
    // difficulty: from the second lapse, half the rung (never under a day)
    const ivl = e.l >= 2 ? Math.max(1, Math.ceil(LADDER[s - 1] / 2)) : LADDER[s - 1];
    return keep({ s, n: e.n + 1, due: daysOn(now, ivl), ivl });
  }

  /**
   * True when this puzzle still owes the queue some correct answers — the
   * count axis. An entry past GRADUATE is on the retention ladder, not owed.
   */
  function isDue(v, now) {
    const e = entry(v);
    if (!e || e.s >= GRADUATE) return false;
    // with a clock: a puzzle scheduled for tomorrow is not served today, even
    // though it still owes a solve (6.0 review: the smart pick read only the
    // count axis and re-served a once-solved puzzle at once)
    return !(Number.isFinite(now) && e.due > now);
  }

  /** True when the entry exists and its date has come — either axis. */
  function dueBy(v, now) {
    const e = entry(v);
    return !!e && e.due <= now;
  }

  /**
   * Queue order: least-learned first, so the puzzle just answered correctly
   * drops behind the ones still at streak 0.
   * @param {string[]} ids
   * @param {object} state map of id → stored entry
   */
  function order(ids, state) {
    return ids.slice().sort((a, b) => {
      const ea = entry(state[a]) || { s: 0, n: 0 };
      const eb = entry(state[b]) || { s: 0, n: 0 };
      return ea.s - eb.s || eb.n - ea.n;
    });
  }

  /** how far a puzzle is towards graduating, for display */
  function progress(v) {
    const e = entry(v);
    return e ? [Math.min(e.s, GRADUATE), GRADUATE] : [GRADUATE, GRADUATE];
  }

  /**
   * ids whose date has come, longest owed first (`rank`: a deferred entry
   * keeps its place); ties: least-learned, then most lapses, then most seen
   */
  function dueIds(state, now) {
    const ids = Object.keys(state || {}).filter((id) => {
      const e = entry(state[id]);
      return e && e.due <= now;
    });
    return ids.sort((a, b) => {
      const ea = entry(state[a]), eb = entry(state[b]);
      return rank(ea) - rank(eb) || ea.s - eb.s || lapses(eb) - lapses(ea) || eb.n - ea.n;
    });
  }

  /** how many puzzles are due today — what 今天的训练 should read, not the queue length */
  function dueCount(state, now) {
    return dueIds(state, now).length;
  }

  /**
   * Today's review batch: at most `cap` ids, most overdue first.
   *
   * When more than `cap` are due, the rest are **rescheduled in place** —
   * the (cap+1)-th to 2cap-th to tomorrow, the next cap to the day after,
   * and so on — so a backlog drains at `cap` a day instead of all at once.
   * Mutates `state` (the stored map), matching how the rest of puzzleState
   * is updated; the caller persists it as usual.
   *
   * @param {object} state map of id → stored entry
   * @param {number} now ms epoch
   * @param {number} cap daily maximum (≥ 1)
   * @returns {string[]} ids to ask today
   */
  function dueQueue(state, now, cap) {
    const n = Math.max(1, Math.floor(cap) || 1);
    const ids = dueIds(state, now);
    const today = ids.slice(0, n);
    for (let i = n; i < ids.length; i++) {
      const days = Math.floor((i - n) / n) + 1;
      state[ids[i]] = defer(state[ids[i]], daysOn(now, days));
    }
    return today;
  }

  export const ChessSrs = { GRADUATE, LADDER, DAY, daysOn, entry, onMiss, onSolve, isDue, dueBy, order, progress, dueCount, dueQueue, rank, defer, stubborn };
