/**
 * On-demand classic scripts (6.1).
 *
 * index.html loads one bundle, and everything app.js imports statically ends
 * up inside it — 1.68 MB parsed before the first paint, of which roughly a
 * megabyte is content the first paint does not use: the full ECO table, the
 * mined puzzle set, and the two interface languages the reader is not reading
 * in (docs/v6-plan.md §8.3).
 *
 * engine.js already had the answer for its own 9.7 MB: leave the payload out
 * of the bundle, and inject it as a classic script the first time something
 * actually wants it. zero:// cannot fetch() a packaged file but it can load a
 * script, which is the same road index.html takes. This is that trick, made
 * reusable, so each chunk has one loader rather than four copies of one.
 *
 * A chunk is an ordinary module built into its own IIFE by scripts/bundle.mjs
 * and assigns its exports to the window; `loadChunk` resolves once the global
 * it promises is there.
 *
 * @module chunk
 */
  const global = typeof window !== "undefined" ? window : globalThis;
  /** in-flight loads, so two callers share one script tag */
  const inflight = new Map();
  /**
   * 25.4: how long a load may take before it is given up (ms). A packaged
   * file arrives within a frame or two or not at all; a script that neither
   * loads nor errors used to leave its promise — and every later caller of
   * that chunk — waiting for good.
   */
  export const CHUNK_MS = 30000;
  /** 39.0: how long after a failed load it is tried again (ms) */
  const AGAIN = [300, 1200], FAILED = " failed to load";

  /**
   * @param {string} file  file name under js/, e.g. "chunk-eco.js"
   * @param {string} globalName  the global the chunk defines
   * @param {number} [ms]  give up after this long (CHUNK_MS)
   * @returns {Promise<any>} the global's value
   */
  export function loadChunk(file, globalName, ms) {
    if (global[globalName] != null) return Promise.resolve(global[globalName]);
    const already = inflight.get(file);
    // 27.0: one file can carry several globals (chunk-mined.js: MINED_PUZZLES
    // and CHESS_OPENINGS) — a second caller shares the load, but is answered
    // with the global it asked for, not the first caller's
    if (already) return already.then(() => (global[globalName] != null ? global[globalName]
      : Promise.reject(new Error(file + " loaded without " + globalName))));
    const once = () => new Promise((resolve, reject) => {
      const doc = global.document;
      if (!doc || !doc.head) { reject(new Error("no document for " + file)); return; }
      const el = doc.createElement("script");
      // a promise settles once, so a script that turns up after the
      // time-out is harmless (all it can do is put its global on the window,
      // where the next call finds it); a failed load's dead tag goes, so
      // retries do not stack <script>s for one file
      const end = (err) => {
        clearTimeout(timer);
        if (err) { el.remove(); reject(Object.assign(new Error(file + err), { again: err === FAILED })); } else resolve(global[globalName]);
      };
      const timer = setTimeout(() => end(" timed out"), ms || CHUNK_MS);
      el.src = "js/" + file;
      el.async = true;
      el.onload = () => end(global[globalName] != null ? "" : " loaded without " + globalName);
      el.onerror = () => end(FAILED);
      doc.head.appendChild(el);
    });
    // 39.0: a script that errors is asked for again, twice, before anyone is told
    // it failed — most callers ask once a visit and go without after that. Not
    // one that timed out (its caller has waited long enough), nor one that ran
    // and left nothing behind (it would again)
    const p = AGAIN.reduce((a, ms) => a.catch((err) => (!err.again ? Promise.reject(err)
      : new Promise((r) => { setTimeout(r, ms); }).then(once))), once());
    // a failed load must not be remembered as the answer: the next caller
    // gets a fresh attempt (a packaged file can be missing on one launch and
    // present on the next, after an update)
    p.catch(() => inflight.delete(file));
    inflight.set(file, p);
    return p;
  }

  /** Has this chunk already arrived? Callers render without it until it has. */
  export function chunkReady(globalName) { return global[globalName] != null; }
