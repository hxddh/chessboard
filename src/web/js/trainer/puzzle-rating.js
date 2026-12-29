/**
 * 做题评级：玩家与每道题的 Glicko-2 评级，以及一次作答记进哪里（复习队列、累计、本周）。
 *
 * trainer/puzzles.js's ratings and the two calls every answer ends in —
 * markMissed on a miss or a look at the answer, clearMissed on a clean solve
 * — carved out in v8-2-plan F1 without a change in behaviour. A new way to
 * train that wants its own rating keeps it beside this one, the way each
 * theme does (puzzle-modes.js rateThemes), rather than moving this one.
 * @module trainer/puzzle-rating
 */
import { Chess } from "../chess.js";
import { ChessPicker as Picker } from "../picker.js";
import { ChessProgress as Progress } from "../progress.js";
import { ChessRating } from "../rating.js";
import { ChessSrs as Srs } from "../srs.js";
import { loadChunk } from "../chunk.js";

/**
 * 40.0: the difficulty of a hand-made puzzle, which has no rating of its own.
 * It was one of 1200 / 1500 / 1800 by tier, so the diagrams of the first
 * lessons stood at 1500 exactly and were the nearest puzzle a 1500 player had.
 * Now it is read off the shape of the puzzle, with the weights a least-squares
 * fit to the ratings of 6,000 Lichess puzzles gives (docs/v40-0-plan.md §7).
 * The first answer to it takes over, as before.
 */
const EST = new Map();
/** How many moves there are to choose from, and whether it is check; the usual number for a position that will not load. */
function openTo(fen) {
  try { const g = new Chess(fen); return [g.moves().length, g.in_check()]; } catch (_) { return [30, false]; }
}
export function estimateRating(p) {
  if (EST.has(p.id)) return EST.get(p.id);
  const sol = p.line || p.solution || [], key = sol[0] || "", mate = /^m[123]$/.test(p.cat), loud = /[x+#]/.test(key);
  const [moves, check] = openTo(p.fen);
  const men = String(p.fen || "").split(" ")[0].replace(/[^a-zA-Z]/g, "").length;
  const r = 461 + (mate ? { m1: -31, m2: 183, m3: 245 }[p.cat] : 238 * Math.min(5, Math.ceil(sol.length / 2)) + (loud ? 0 : 159)) +
    (/x/.test(key) ? (mate ? -26 : 5) : 0) + (/[+#]/.test(key) ? 78 : 0) + 12.3 * men + (key[0] === "Q" ? 52 : 0) + 13 * moves +
    (check ? 25 : 0) - 10.8 * Math.min(9, p.gain || 0);
  const out = Math.round(Math.max(600, Math.min(2200, r)));
  EST.set(p.id, out);
  return out;
}

/**
 * @param {object} d app.js's bag, the book (puzzle-book.js) and the trainer's `Modes` forwarder
 */
export function createPuzzleRating(d) {
  const START_RD = 250; // (surer than nothing at all, 350; not as sure as a placement)
  const {
    store, tf, motifKeyOf, Modes, saveProgress, bookNow, isRatedCat,
    savePuzzleState, Bank,
  } = d;

  // --- 6.0: ratings (v6-plan Q3.1) -------------------------------------------
  // One Glicko-2 rating for the player, one per puzzle, both moved by the FIRST
  // answer to a puzzle only — a solve after a miss has already been counted as
  // the miss. Hand-written puzzles start from their derived tier, so the first
  // few answers already say something; the lichess import carries its own.
  /**
   * 41.0: where a puzzle rating starts when nobody said — from the games, if
   * there are any (level.js puzzleOf), else from the middle. Until the first
   * rated answer it follows them; a placement or a level picked at the door is
   * the player's own word and stays. A player of 700 was handed 1500's puzzles.
   * @returns {object|null} null once the rating is its own
   */
  function startOf(st) {
    // (no rating at all — an old file with a history and none — is nobody's yet)
    const own = st.rating && (st.ratedAt || st.placed || (st.rhist || []).length || (!st.rating.seed && !(st.rating.r === ChessRating.DEFAULT.r && st.rating.rd >= ChessRating.DEFAULT.rd)));
    if (own) return null;
    const g = d.level ? d.level() : NaN;
    if (!Number.isFinite(g)) return st.rating ? null : ChessRating.newRating();
    return { r: Math.round(Math.max(600, Math.min(2000, g))), rd: START_RD, vol: ChessRating.DEFAULT.vol, seed: 1 };
  }
  function playerRating() {
    const st = store.session.puzzleState;
    const from = startOf(st);
    if (from) st.rating = from;
    settleIdleRating(st);
    return st.rating;
  }

  /**
   * Charge the days since the rating last moved to its deviation.
   *
   * 6.1 review: rating.js documents `rd` as the thing that lets a returning
   * player's rating move again, and nothing in the app ever grew it back —
   * the only path that does was never called from anywhere.
   *
   * Settling also resets the idle clock, which is what makes this safe to call
   * from `playerRating()` on every access: a second call the same second sees
   * no whole day and does nothing. It also makes the charge exact across
   * sessions without a session flag (a flag on `st` would be persisted and
   * then never decay again): `rd²` is additive in days, so thirty daily opens
   * and one thirty-day absence land on the same deviation.
   *
   * `ratedAt` is written by ratePuzzleOnce. An archive from before 7.0 has
   * none, so the last rating-history stamp stands in. Neither present means
   * this rating has never moved — decaying from the epoch would hand every
   * such player a fresh 350 on first launch.
   */
  function settleIdleRating(st) {
    const last = Number(st.ratedAt) ||
      (Array.isArray(st.rhist) && st.rhist.length ? Number(st.rhist[st.rhist.length - 1].t) : 0);
    if (!last) return;
    const days = (Date.now() - last) / 86400000;
    if (!(days >= 1)) return;
    const next = ChessRating.decayIdle(st.rating, days);
    st.ratedAt = Date.now();
    if (next !== st.rating) st.rating = next;
    savePuzzleState();
  }
  /** For showing, and not filed: a view must not write a rating nobody has earned (7.3 B1). */
  const seenRating = () => (store.session.puzzleState.rating ? playerRating() : startOf(store.session.puzzleState) || ChessRating.newRating());
  function puzzleRating(p) {
    const st = store.session.puzzleState;
    if (!st.pr) st.pr = {};
    if (st.pr[p.id]) return st.pr[p.id];
    if (Number.isFinite(p.rating)) return { r: p.rating, rd: 150, vol: 0.06 };
    return { r: p.cat === "mine" ? 1500 : estimateRating(p), rd: 200, vol: 0.06 };
  }
  /** @returns {number|null} null for the categories that are not on the scale */
  function puzzleRatingOf(p) { return isRatedCat(p.cat) ? Math.round(puzzleRating(p).r) : null; }
  /** `half`: a solve with the piece shown (14.0 A2) — rated as solved, half the gain kept */
  function ratePuzzleOnce(id, score, half) {
    const pz = store.session.puzzle;
    if (!pz || pz.p.id !== id || pz.rated || pz.run) return; // a run is not rated (trainer/runs.js)
    if (!isRatedCat(pz.p.cat)) return; // 背谱不是战术水平（7.3 B1）
    if (store.session.puzzleState.solved[id]) return; // not a first attempt
    // …nor is a restart of a missed one (R / 再试一次 builds a new puzzle object,
    // so pz.rated alone forgot it): st.pr[id] is written by the first answer
    // and is what persists it (Codex on #88)
    const pr = store.session.puzzleState.pr;
    if (pr && pr[id]) { pz.rated = true; return; }
    pz.rated = true;
    const st = store.session.puzzleState;
    const before = Math.round(playerRating().r);
    const r = ChessRating.rate1v1(playerRating(), puzzleRating(pz.p), score);
    if (half) r.player = Object.assign({}, r.player, { r: playerRating().r + (r.player.r - playerRating().r) / 2 });
    // v8-0-plan B1: each theme the puzzle belongs to has its own rating
    Modes.rateThemes(pz.p, score, puzzleRating(pz.p));
    // what the answer did to the rating, for the feedback card (7.7 §4)
    pz.rating = { now: Math.round(r.player.r), delta: Math.round(r.player.r) - before,
      provisional: ChessRating.isProvisional(r.player) };
    st.rating = r.player;
    if (!st.pr) st.pr = {};
    st.pr[id] = r.puzzle;
    st.ratedAt = Date.now();
    if (!Array.isArray(st.rhist)) st.rhist = [];
    st.rhist.push({ t: st.ratedAt, r: Math.round(r.player.r) });
    while (st.rhist.length > 60) st.rhist.shift();
  }
  /**
   * "1523", or 「1104（暂定）」 while the rating is provisional (v8-0-plan
   * §5; v9-0-plan S6 put it in words — 「1104?」 read as a typo, and the
   * 「±180」 before that as a measurement with an error bar). The deviation
   * itself is never shown; the tooltip says what provisional means.
   */
  function ratingLabel() {
    const r = playerRating();
    return ChessRating.isProvisional(r) ? tf("rating.prov", [Math.round(r.r)]) : String(Math.round(r.r));
  }
  function ratingTip() {
    return ChessRating.isProvisional(playerRating()) ? tf("tip.ratingProv", []) : "";
  }
  /** 34.0: an answer to a puzzle that was in the queue, once per serving — what today's 复习 step counts (planner.js). */
  function countReview(ok) {
    const pz = store.session.puzzle, st = store.session.puzzleState;
    if (!pz || pz.reviewed) return;
    pz.reviewed = true;
    st.rv = (Number(st.rv) || 0) + 1;
    const id = pz.p.id, log = store.session.rvLog || (store.session.rvLog = {});
    if (log[id]) log[id].again = ok; else log[id] = { ok, motif: motifKeyOf(pz.p) || null };
    // …and what 今天 counts (tally.js today) beside the rated first answers —
    // one this answer is about to rate is in `rhist` already
    if (!isRatedCat(pz.p.cat) || st.solved[id] || (st.pr && st.pr[id])) {
      const day = new Date().setHours(0, 0, 0, 0);
      st.rvd = { t: day, n: (st.rvd && st.rvd.t === day ? Number(st.rvd.n) || 0 : 0) + 1 };
    }
    loadChunk("chunk-reviewend.js", "createReviewEnd").catch(() => {}); // the sitting's last page, by the time it is due
  }
  function markMissed(id) {
    // Only a puzzle the book can still serve (7.4 D5). The one on screen can
    // outlive its book: replacing or clearing the repertoire (or a mined
    // drill retiring) forgets the ids, but the board keeps the drill — and a
    // wrong move on it then wrote the id straight back into the queue, a
    // review `owedNow()` counts for ever and nothing can hand out.
    // A Lichess puzzle is not in the book: v8-0-plan B1 left it out of the
    // queue for that reason. v8-1-plan T6 queues its id and notes its band,
    // and the review waits for the band when it is due (bank-review.js).
    const pz = store.session.puzzle;
    const lc = pz && pz.p.id === id && pz.p.src === "lichess" ? pz.p : null;
    const p = lc || bookNow().find((x) => x.id === id);
    if (!p) return;
    // 25.0 (review-24.0 N7): a puzzle already owed is not a new first answer —
    // a miss, then its retry with the answer shown, was 「错 2」 for one puzzle
    const was = store.session.puzzleState.missed[id], again = !!was && was.q !== 1;
    if (was) countReview(false);
    store.session.puzzleState.missed[id] = Srs.onMiss(store.session.puzzleState.missed[id], Date.now());
    if (lc) Bank.note(store.session.puzzleState, lc);
    // 6.0 (v6-plan Q3.1): the first answer to a puzzle moves both ratings
    ratePuzzleOnce(id, 0);
    // …and into the lifetime tally, which unlike the queue survives
    // graduation — it is the memory 为你出一题 reads (see picker.js)
    if (!again) Picker.recordAnswer(store.session.puzzleState, p.cat, true, motifKeyOf(p));
    // …and into this week's bucket — the tally is the total, this is the change
    Progress.recordAnswer(store.session.progress, p.cat, true, Date.now());
    saveProgress();
    savePuzzleState();
  }
  /**
   * A clean solve advances the puzzle towards leaving the review queue — it no
   * longer graduates on the first correct answer, which was usually given
   * moments after reading the solution.
   */
  function clearMissed(id) {
    // owed by count, or served by date from the retention ladder — either way
    // a clean solve advances it; a retention entry solved early (from its own
    // category, before its date) is left where it is
    const cur = store.session.puzzleState.missed[id];
    if (!Srs.isDue(cur) && !Srs.dueBy(cur, Date.now())) return;
    countReview(true);
    const next = Srs.onSolve(store.session.puzzleState.missed[id], Date.now());
    if (next) store.session.puzzleState.missed[id] = next;
    else { delete store.session.puzzleState.missed[id]; Bank.forget(store.session.puzzleState, id); }
    savePuzzleState();
  }

  /**
   * 30.0: a puzzle missed after being learnt three times (srs.js stubborn) —
   * the queue alone is not fixing it — points at the course lesson whose
   * practice is its motif. `btn` hidden otherwise.
   */
  function paintLessonDoor(btn, p) {
    if (!btn) return;
    const L = d.LESSONS, ok = p && p.motif && L && d.openLesson && Srs.stubborn(store.session.puzzleState.missed[p.id]);
    const li = ok ? L.findIndex((x) => x.practice === p.motif) : -1;
    btn.hidden = li < 0;
    if (li < 0) return;
    btn.textContent = d.tf("pz.fb.lesson", [d.lessonText(L[li]).title]);
    btn.title = d.t("tip.pz.fb.lesson");
    btn.onclick = () => d.openLesson(li);
  }

  return {
    playerRating, seenRating, puzzleRating, puzzleRatingOf, ratePuzzleOnce, ratingLabel, ratingTip,
    markMissed, clearMissed, paintLessonDoor,
  };
}
