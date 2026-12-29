/**
 * Finished board analyses, kept across a reload (v7-6-plan §1c).
 *
 * Through 7.5 `store.session.analysis` lived in the session and nowhere else:
 * a 分析 is ~13 s of engine time on a 60-ply game and a 精析 ~34 s, and a
 * reload — or loading the same game back from 对局历史 — threw all of it away
 * and lit the 分析 button again. This is the list those results are filed in,
 * keyed by the game they measured, so a load can put them back without a
 * single search.
 *
 * Keyed by what the analysis actually depends on: the start position and the
 * moves of the line that was analysed. Not the PGN text — its tag pairs
 * (Result, Date, the names) change without changing one evaluation, and a game
 * loaded back from history carries different ones than the board did.
 *
 * Pure: the caller owns storage. Bounded both by count and by serialized
 * size, oldest out first, because this sits in localStorage beside the save
 * and the library, and a quota failure there latches the whole profile's
 * "not saved" warning (persist.js).
 * @module analysis-store
 */

/** How many analysed games are remembered. */
export const MAX_ANALYSES = 24;
/** Serialized-size ceiling for the whole list, in characters (~2 bytes each). */
export const MAX_CHARS = 600000;

/**
 * FNV-1a, 32 bits, base 36 — the same short stable digest drills.js uses.
 * Only an index: `find` compares the full move text before trusting a hit.
 */
function hash36(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/**
 * @param {string} fen the position the line starts from
 * @param {string[]} sans the line, in SAN
 */
export function keyOf(fen, sans) {
  return hash36(String(fen || "") + "|" + (sans || []).join(" "));
}

/** The shape `load` accepts; anything else is dropped rather than trusted. */
function valid(e) {
  return !!e && typeof e.k === "string" && typeof e.fen === "string" && typeof e.sans === "string" &&
    e.an && Array.isArray(e.an.scalars) && Array.isArray(e.an.tags);
}

/** Entries from a stored value; tolerant of null and of foreign shapes. */
export function load(v) {
  return v && v.v === 1 && Array.isArray(v.list) ? v.list.filter(valid) : [];
}

/** The value to store for `list`. */
export function dump(list) {
  return { v: 1, list };
}

/**
 * The analysis on file for this line, or null.
 * @returns {object|null} the stored `an` (no `sig` — the caller sets it)
 */
export function find(list, fen, sans) {
  const k = keyOf(fen, sans);
  const text = (sans || []).join(" ");
  const e = (list || []).find((x) => x.k === k && x.fen === fen && x.sans === text);
  return e ? e.an : null;
}

/**
 * Which way of analysing produced `an`: 1 for every record through 7.9
 * (`go movetime`, three marks), 2 for v8-0-plan B2's (a node count from a
 * cleared engine, the ?! moves searched again deeper, every move graded —
 * app.js analyzeGame writes `v: 2`). The key and the shape did not change,
 * so a v1 record still loads and still shows what it measured; the version
 * is what stops it being read as a v2 one: the review shows grades and v2's
 * accuracy only for `v: 2`.
 */
export function methodOf(an) {
  return an && an.v === 2 ? 2 : 1;
}

/**
 * File `an` for this line, replacing an earlier one for the same line, and
 * evict the oldest until both caps hold. A shallower result never replaces
 * a deeper one: a 分析 run after a 精析 of the same game would otherwise
 * quietly downgrade what a reload shows. Across methods the newer one wins
 * whatever its budget — a 7.9 精析 at 400 ms is not deeper than a B2 分析 in
 * any sense that matters, and keeping it would keep a game ungraded — and an
 * older method never replaces a newer one.
 * @returns {object[]} the new list (the input is not changed)
 */
export function put(list, fen, sans, an, now) {
  const k = keyOf(fen, sans);
  const text = (sans || []).join(" ");
  const old = (list || []).find((x) => x.k === k && x.fen === fen && x.sans === text);
  if (old && methodOf(old.an) > methodOf(an)) return list;
  if (old && methodOf(old.an) === methodOf(an) && (old.an.budget || 0) > (an.budget || 0)) return list;
  const rec = Object.assign({}, an);
  delete rec.sig;
  const out = (list || []).filter((x) => x !== old);
  out.push({ k, fen, sans: text, t: now || Date.now(), an: rec });
  out.sort((a, b) => (a.t || 0) - (b.t || 0));
  while (out.length > MAX_ANALYSES) out.shift();
  while (out.length > 1 && JSON.stringify(dump(out)).length > MAX_CHARS) out.shift();
  return out;
}

/** Is `an` worth keeping over `old`, for the same line? put()'s rule. */
export function better(old, an) {
  if (!old) return true;
  return methodOf(an) !== methodOf(old) ? methodOf(an) > methodOf(old) : (an.budget || 0) >= (old.budget || 0);
}

/**
 * 41.0: what stays of a review for good, with the game (library-page.js: the
 * entry's `rev`). Everything the review page shows, but the engine's lines
 * only where a move was marked: whole, a review is 10–20 KB, and the newest
 * MAX_ANALYSES are still whole here; this is ~3 KB, for every game there is.
 */
export function slim(an) {
  const out = {}, tags = an.tags || [];
  for (const k of ["scalars", "tags", "bests", "seconds", "grades", "acc", "budget", "v", "ph", "one", "far", "same", "deep"]) if (an[k] !== undefined) out[k] = an[k];
  if (Array.isArray(an.pvs)) {
    const at = (i) => tags[i] || i === an.one;
    out.pvs = an.pvs.map((x, i) => (typeof x === "string" && (at(i) || (i && at(i - 1))) ? x.split(" ").slice(0, 10).join(" ") : null));
  }
  return out;
}

export const ChessAnalysisStore = { better, slim, MAX_ANALYSES, MAX_CHARS, keyOf, load, dump, find, put, methodOf };
