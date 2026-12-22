/**
 * Stockfish engine manager: builds a Blob worker from the embedded loader
 * (engine-src.js globals), feeds it the wasm via postMessage, and exposes a
 * promise-based move API with Elo-limited difficulty tiers.
 *
 * Worker construction notes (hard-won under zero:// in the goban project):
 *  - workers cannot be loaded from packaged URLs → Blob source only
 *  - the loader's own worker auto-mode resolves the wasm by URL (broken in a
 *    Blob) → fake window/document so it exports the bare factory instead,
 *    then inject wasmBinary directly — zero URL resolution anywhere.
 * @module engine
 */
// `global` here means the real global object, and exactly two names on it:
// CHESS_SF_LOADER and CHESS_SF_WASM_B64, written by the separate classic
// script scripts/gen-engine-src.mjs generates. Everything else this module
// needs is imported.
import { PRIO, createScheduler } from "./engine-sched.js";
import { createBgLane } from "./engine-bg.js";
import { humanEngine } from "./human-lazy.js";
const global = typeof window !== "undefined" ? window : globalThis;
  /**
   * difficulty id → search settings; elo:null = full strength.
   *
   * `beginner` is handicapped in this module rather than by UCI alone:
   * UCI_Elo bottoms out at 1320 and even Skill Level 1 only reaches ~27 ACPL
   * (measured — see scripts/test-strength.mjs), i.e. still a solid club player.
   * A real beginner opponent needs to hang material sometimes, so the tier
   * runs a shallow MultiPV search and samples among the candidates, often
   * deliberately taking the worst one. Measured: 135 ACPL, a serious (≥300cp)
   * mistake in 14% of moves, median loss 46 — so half its moves stay sensible.
   *
   * Figures from docs/measured.json (scripts/test-strength.mjs --record);
   * test-chess.mjs fails if this comment stops agreeing with the file.
   *
   * v8-0-plan B4 — the ladder, twelve rungs, each a step (60–75%) above the
   * last in games between them (docs/measured.json `ladder`, the ratings):
   *
   * - `beginner` worstBias 0.2 → 0.15 and `casual` 6 → 8 candidates, worstBias
   *   0.15 → 0.12. Played against each other the 1.19 `casual` scored 91%
   *   against `beginner` — three rungs above it, not one.
   * - `learner` … `solid` fill the cliff between 休闲 and 初级 (the careful
   *   novice bot scored 29% on one side of it and next to nothing on the
   *   other; UCI_Elo stops at 1320, so UCI cannot fill it). They are
   *   handicapped here, but not by playing the worst candidate on purpose:
   *   each samples its MultiPV list weighted by the win chance a candidate
   *   gives away (`winT`, in win-percentage points: a move that costs `winT`
   *   is e^-1 as likely as the best one), a little deeper per rung. A small
   *   slip is common and a dropped piece rare, which is how a player at that
   *   level loses. The list's length moves the strength as much as the
   *   temperature (12 candidates at winT 60 played level with `casual`; 8
   *   scored 82% against it).
   * - `easyplus` / `normalminus`: 1700 scored 94% against 1320, three rungs
   *   apart, not one.
   *
   * v8-1-plan T1 — the upper half re-stepped by what the games measured, not
   * by the UCI_Elo numbers (docs/measured.json `ladder`; §9 M3 has the runs):
   *
   * - UCI_Elo is Stockfish's Skill Level (a cubic in the Elo, 0–19), and
   *   Stockfish picks its move once, at depth 1 + ⌊level⌋, from its top
   *   MultiPV lines (at least 4) with noise; searching on refines only the
   *   score it reports. So strength moves in whole depths: 1450 and 1575
   *   were a depth apart, 1575 and 1700 the same depth — 8.0's 78% and 55%.
   *   Each Elo rung now searches exactly to its pick depth (the same move
   *   distribution as a movetime search, in milliseconds, and the same on
   *   every machine) and holds its reply for `minMs`. Where one depth is too
   *   big a step, a longer MultiPV list is the finer knob (`easyplus`).
   * - Past depth 10 the handicap stops paying: 10,000 nodes of full-strength
   *   search won all 23 games against depth 10's pick, and depth 12 is
   *   slower without closing the gap. The top rungs are full strength by
   *   node count (`nodes`, drawn ±15% a move — searchCmd), each about four
   *   times the last. Four times 2,500 is where it stops: 10,000 and 40,000
   *   nodes drew 56 games of 56 with each other, and 不限档 scored 52%
   *   against 40,000 — at the top, more search buys draws, not wins.
   * - 扎实 → 初级 was 88% in 8.0 and needs no rung between now: 初级 at its
   *   pick depth plays on where the movetime search's deep eval resigned, and
   *   the step measured ~58% (a win-chance rung between them measured
   *   55% / 52% and was taken out again).
   *
   * 13.0 H — 扎实 … 高级− (`solid` … `hardminus`) are people now: Maia
   * (human/, docs/v13-0-plan.md §1), the net of the band nearest the rung,
   * its move drawn at temperature `temp` (human/pick.js). How strong a net
   * plays on its own was measured against rungs of known rating first, ten
   * games a pairing: 1100 at temp 1.5 / 1 ≈ 1130 / 1260, 1500 at 1 / 0.6 ≈
   * 1425 / 1615, 1900 at 1 / 0.6 / 0.35 ≈ 1535 / 1670 / 1685 — a net tops
   * out near 1700 however cold it is drawn. The two strongest rungs add
   * `guard`: the depth-8 look the rung makes anyway scores the moves the net
   * could play, and those more than `guard` centipawns below the best are
   * not drawn (1700 at 0.6, guard 300 ≈ 1805; 1900 at 0.6, guard 200 ≈
   * 2070). Each rung keeps its Stockfish row, which plays if Maia cannot.
   *
   * 19.0 T5 — 新手 … 稳健 (`beginner` … `steady`) are Maia 1100 too: the
   * Stockfish rungs below 1100 blundered like a dice roll (a knight sent out
   * and back, a free bishop left), not like a person. Hotter draws and a
   * lower `floor` (moves under it are never played; 1% elsewhere) make the
   * rungs weaker; candidates were played against the old rungs first, then
   * the ladder fitted again (20/20 steps at 60–75%). Each matches the 1100
   * band's moves more often than the Stockfish rung it replaced: 10.0 /
   * 13.5 / 14.8 / 17.5 / 18.8% → 15.0 / 15.8 / 26.0 / 31.3 / 28.5%
   * (docs/v19-0-plan.md §10).
   *
   * These notes sit here and not beside the rows: a comment inside the
   * literal ships in the bundle (esbuild keeps it), and F5's budget is bytes.
   */
  const TIERS = {
    // 1.19 re-calibration. `worstBias` was 0.6 — six moves in ten were the
    // WORST of ten candidates — and the tier was not weak so much as
    // self-destructive: a bot playing random legal moves that merely avoided
    // dropping a piece to an immediate recapture scored 81% against it over 24
    // games. Meanwhile the next rung up was Elo 1320, so a learner who beat
    // this one had nowhere to go. The same bot now scores 58% here and 40% on
    // `casual` over 100 games (59% and 29% until v8-0-plan B4 retuned
    // both), and less on each of the four rungs B4 put above it, down
    // to near nothing at 1320 — a ladder with rungs instead of a cliff.
    // (Those were 56% and 27% until 7.1.1: they were
    // measured under Stockfish 18, 7.0 swapped in SF19 lite-single, and
    // nobody re-ran the match. Re-measured at 5×20 games per tier, the
    // figures moved up ~3 points — a weaker engine makes a weaker tier.)
    //
    // Those two numbers are docs/measured.json's, not this comment's: run
    // `node scripts/test-novice.mjs --record` to change them, and
    // test-chess.mjs fails if this comment and README stop agreeing with the
    // file. Until 1.25 this comment said 66% / 25% with no game count while
    // README said 56% / 27% over 32, and there was no way to tell which run
    // either came from — the script printed to a terminal and forgot. The 24
    // games named above are the *previous* calibration's, and are staying: a
    // before number is what makes an after number mean something.
    // 2.0 measured and left alone. 缺陷 32 said the tier's strength is a
    // function of the MultiPV candidate count, which moves with the phase.
    // Measured over 391 positions (docs/measured.json `multipvPhase`): the
    // count barely moves — 9.9 / 8.2 / 8.8 candidates across opening /
    // middlegame / endgame — because there are almost always more than ten
    // legal moves even when there are only eighteen. What does move, by four
    // times, is how far apart the candidates are: 115 / 235 / 479cp between
    // the best and the worst. So a uniform pick gives away four times as much
    // per move in an endgame.
    //
    // Weighting the pick by that gap was then tried and measured, twice, and
    // is NOT shipped: at spreadK 250 the novice's score rate fell 56% → 33%
    // and 27% → 6%, and at 700 — soft enough to touch only the catastrophic
    // tail — still 38% and 8%. That tail is load-bearing. Buying phase
    // uniformity means raising `worstBias` back toward the 0.6 that the 1.19
    // calibration above deliberately walked away from as self-destructive,
    // which is a worse tier bought with a worse mechanism. The plan's own
    // condition for making the change ("若相关性强" — if the candidate count
    // really tracks the phase) is not met, so it is not made.
    // 32.0 (review-32.0 §5): these four are weak by `slip` (human/pick.js slipPolicy) — the
    // mistakes people make, more often — not by a temperature of 4.3–6.3; the notes on
    // those temperatures below are how the steps were found before
    // 27.0 (review-26.0 §5.4): `freeMinor` — the lowest two take a knight or bishop hung for nothing too (human/pick.js freeTakes)
    // …which lifted casual most (local 120 games: 52% under learner): casual cools 4.4 → 5.0, beginner 5.5 → 6.3 with worstBias 0.15 → 0.2 to keep its step under casual (re-measured on CI)
    beginner: { maia: 1100, slip: 0.125, floor: 0.002, skill: 0, depth: 2, multipv: 10, worstBias: 0.2, minMs: 350, freeMinor: true },
    // 26.0 M0: 25.4's free-take guard (human/pick.js freeTakes) lifted the hottest rungs
    // unevenly — the ladder on 25.4.0 put learner 77% over casual and improver 58% over
    // learner; casual steps up, learner steps down, improver steps up (its winT 24 → 20
    // alone barely moved it; the Maia temperature does)
    casual: { maia: 1100, slip: 0.09, floor: 0.002, skill: 0, depth: 2, multipv: 8, worstBias: 0.1, minMs: 350, freeMinor: true },
    learner: { maia: 1100, slip: 0.058, floor: 0.002, skill: 1, depth: 2, multipv: 10, winT: 37, minMs: 350 },
    improver: { maia: 1100, slip: 0.046, floor: 0.002, skill: 2, depth: 2, multipv: 10, winT: 20, minMs: 350 },
    steady: { maia: 1100, temp: 2.35, skill: 3, depth: 3, multipv: 8, winT: 19, minMs: 350 },
    solid: { maia: 1100, temp: 1.7, skill: 4, depth: 4, multipv: 8, winT: 14, minMs: 350 },
    easy: { maia: 1300, temp: 1.35, elo: 1320, depth: 1, minMs: 500 },
    easyplus: { maia: 1500, temp: 1.15, elo: 1500, depth: 2, multipv: 6, minMs: 550 },
    normalminus: { maia: 1500, temp: 0.7, elo: 1500, depth: 2, minMs: 600 },
    normal: { maia: 1700, temp: 0.55, elo: 1700, depth: 3, minMs: 700 },
    normalplus: { maia: 1700, temp: 0.6, guard: 450, elo: 1840, depth: 4, minMs: 750 },
    hardminus: { maia: 1900, temp: 0.6, guard: 315, elo: 2080, depth: 5, minMs: 800 },
    hard: { maia: 1900, temp: 0.58, guard: 200, elo: 2290, depth: 6, minMs: 800 },
    hardplus: { maia: 1900, temp: 0.5, guard: 140, elo: 2450, depth: 7, minMs: 850 },
    expert: { elo: 2570, depth: 8, minMs: 900 },
    expertplus: { elo: 2670, depth: 9, minMs: 950 },
    master: { elo: 2750, depth: 10, minMs: 1000 },
    masterplus: { nodes: 150, minMs: 1000 },
    strong: { nodes: 600, minMs: 1000 },
    strongplus: { nodes: 2500, minMs: 1000 },
    extreme: { elo: null, movetime: 1200 },
  };

  let worker = null;
  // 12.0 R: the engine as base64, kept for every worker this session builds,
  // each of which decodes it itself. Decoded here, 9.7 MB of text through
  // atob and a 7 M-step loop held the page's main thread — 804 ms in one
  // macOS run, at the start of a sync (R6:frames, automation-scenarios.mjs).
  let wasmB64 = null;
  let readyPromise = null;
  let lineHandlers = [];
  let gen = 0;

  /**
   * Serialize searches on the single worker (game moves vs analysis).
   *
   * v8-1-plan F4: by priority now (engine-sched.js). PLAY is what 8.0's
   * one-chain `exclusive()` was for every caller, so a caller that names no
   * level is still served in arrival order behind the others that named none.
   * A lower level that is running when a higher one arrives is stopped and
   * run again later, its cut result thrown away.
   */
  const sched = createScheduler({
    // only this job's own search: while it is still draining there is none
    // on the worker, and a `stop` then would land in whatever came next
    preempt(job) { if (job.searching && worker) send("stop"); },
    // test seam, like persist's __persistProbe: how long each search queued
    started(job) {
      const pr = global.__engineProbe;
      if (typeof pr !== "function") return;
      try { pr({ kind: job.kind, prio: job.prio, wait: Date.now() - job.asked, runs: job.runs }); } catch (_) { /* a probe must not break the engine */ }
    },
  });
  function exclusive(fn, prio, kind) {
    return sched.submit(prio == null ? PRIO.PLAY : prio, fn, kind);
  }
  /** a background search is running on the shared worker */
  const batchRunning = () => { const r = sched.running(); return !!r && r.prio === PRIO.BATCH; };

  // 19.1 F3: one blob URL per loader text, shared by the main worker and every
  // background lane. The source never changes, and before 19.1 each spawn made
  // a fresh URL that nothing revoked: a lane closes after 30 s idle, so every
  // review after a pause leaked another copy of the worker source.
  let blobUrl = null, blobText = null;
  function workerUrl(loaderText) {
    if (blobUrl && blobText === loaderText) return blobUrl;
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (_) { /* nothing to free */ } }
    blobText = loaderText;
    blobUrl = URL.createObjectURL(new Blob([workerSource(loaderText)], { type: "text/javascript" }));
    return blobUrl;
  }

  function workerSource(loaderText) {
    return [
      "var module = { exports: {} };",
      "var exports = module.exports;",
      "// fake web page: keeps the loader off its URL-based worker auto-mode",
      "var window = self;",
      "var document = {};",
      loaderText,
      "var __F = module.exports;",
      "var __engine = null;",
      "// 12.0 R: the engine arrives as base64 and is decoded here, off the page's thread",
      "function __bytes(b64) {",
      "  var bin = atob(b64), u = new Uint8Array(bin.length);",
      "  for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);",
      "  return u;",
      "}",
      "onmessage = function (ev) {",
      "  var msg = ev.data;",
      "  if (msg && msg.type === 'init') {",
      "    var eng = {",
      "      wasmBinary: msg.wasm ? new Uint8Array(msg.wasm) : __bytes(msg.b64),",
      "      listener: function (line) { postMessage(line); },",
      "    };",
      "    // 7.4: a wasm that will not compile rejects this promise, and",
      "    // nothing used to listen: the page waited out its 30 s boot timeout",
      "    // with nothing to say. The reason is now sent back as a line.",
      "    var fail = function (e) { postMessage('__sf_fail__ ' + String(e && (e.message || e))); };",
      "    var p;",
      "    try { p = __F.length >= 1 ? __F(eng) : __F()(eng); } catch (e) { fail(e); return; }",
      "    p.then(function ready() {",
      "      if (eng._isReady && !eng._isReady()) { return setTimeout(ready, 10); }",
      "      __engine = eng;",
      "      postMessage('__sf_ready__');",
      "    }, fail);",
      "    return;",
      "  }",
      "  if (typeof msg === 'string' && __engine) {",
      "    __engine.ccall('command', null, ['string'], [msg], { async: /^go\\b/.test(msg) });",
      "  }",
      "};",
    ].join("\n");
  }

  function onLine(line) {
    for (const h of lineHandlers.slice()) h(line);
  }

  function send(cmd) {
    if (worker) worker.postMessage(cmd);
  }

  /**
   * 6.0: a timeout is a symptom, not a verdict. Before 6.0 waitFor() only
   * rejected, and the worker it left behind kept whatever search had hung —
   * the next `isready` then queued behind it, timed out too, and the engine
   * was dead for the rest of the session with isReady() still saying true.
   * Now the first timeout tells the search to stop; a second timeout in a row
   * is taken as a wedged worker, which is terminated so the next init()
   * builds a fresh one.
   */
  let strikes = 0;
  let strikeKind = null; // what kind of wait the current run of strikes is about
  let booted = false; // uciok seen on the current worker
  const pending = new Set(); // every live waitFor: {timer, reject}
  /**
   * 6.1: the two strikes have to be about the same thing.
   *
   * Every search drains with an `isready` first, so a worker that answers
   * `isready` but never finishes a search used to alternate strike / reset
   * forever — the 6.0 rebuild above never fired, which is precisely the
   * pre-6.0 failure it was written to end. Only progress of the kind the
   * run of strikes began with clears them (or a finished search, which
   * proves everything): a readyok is no evidence that searching works.
   *
   * 25.4: and a timeout of another kind is a second strike, not a fresh
   * start. A wedged worker misses its search's bestmove and then the next
   * move's `isready` too — that change of kind used to reset the count, so
   * the worker took three or more timeouts to be rebuilt, if ever.
   */
  function onTimeout(kind) {
    if (!strikes) strikeKind = kind;
    if (++strikes >= 2) { teardown(); return; }
    send("stop");
  }
  function onProgress(kind) {
    if (kind === strikeKind || kind === "search") { strikes = 0; strikeKind = null; }
  }
  function teardown(reason) {
    booted = false;
    if (worker) { try { worker.terminate(); } catch (_) { /* already gone */ } }
    worker = null;
    readyPromise = null;
    lineHandlers = [];
    strikes = 0;
    strikeKind = null;
    gen++;
    // 6.1: whoever was waiting on this worker is waiting on nothing now. Left
    // pending, a search's 24-hour wait held the exclusive() chain forever and
    // every later search queued behind a worker that no longer existed.
    const orphans = [...pending];
    pending.clear();
    for (const w of orphans) {
      clearTimeout(w.timer);
      w.reject(new Error(reason || "engine torn down"));
    }
  }

  function waitFor(pred, timeoutMs, kind) {
    return new Promise((resolve, reject) => {
      // 6.1: which worker this wait belongs to. A timer left over from a torn
      // down (or cancelled) search used to strike whatever worker was running
      // when it finally fired.
      const myGen = gen;
      const entry = { timer: 0, reject };
      const timer = setTimeout(() => {
        pending.delete(entry);
        lineHandlers = lineHandlers.filter((h) => h !== handler);
        if (myGen === gen) onTimeout(kind);
        reject(new Error("engine timeout"));
      }, timeoutMs || 20000);
      entry.timer = timer;
      pending.add(entry);
      function handler(line) {
        if (pred(line)) {
          clearTimeout(timer);
          pending.delete(entry);
          if (myGen === gen) onProgress(kind);
          lineHandlers = lineHandlers.filter((h) => h !== handler);
          resolve(line);
        }
      }
      lineHandlers.push(handler);
    });
  }

  /**
   * 6.0: the engine sources arrive when the engine is first wanted.
   *
   * index.html used to load engine-src.js — 9.7 MB of base64 in a string
   * literal — with a blocking <script> before the app itself, so the first
   * paint waited on parsing a payload the first paint does not use. The tag is
   * now injected here, on demand. zero:// cannot fetch() a packaged file but
   * it can load a classic script, which is the same road index.html takes.
   * The window's global is dropped once read: this module keeps the one copy
   * the workers are built from, and each worker decodes it (12.0 R).
   */
  let sourcesPromise = null;
  let loaderSrc = null; // kept for the same reason as wasmB64: rebuilds
  function haveSources() {
    return !!(loaderSrc || global.CHESS_SF_LOADER) && !!(wasmB64 || global.CHESS_SF_WASM_B64);
  }
  function loadSources() {
    if (haveSources()) return Promise.resolve();
    // 6.1: only a *pending* injection is shared. A settled one used to be
    // returned forever, so an init() that found the globals gone — which is
    // exactly what a rebuild after teardown finds, since the base64 is
    // blanked below — got a resolved promise and no script.
    if (sourcesPromise) return sourcesPromise;
    sourcesPromise = new Promise((resolve, reject) => {
      const doc = global.document;
      if (!doc || !doc.head) { reject(new Error("engine sources missing")); return; }
      const el = doc.createElement("script");
      el.src = "js/engine-src.js";
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error("engine sources failed to load"));
      doc.head.appendChild(el);
    });
    const mine = sourcesPromise;
    const forget = () => { if (sourcesPromise === mine) sourcesPromise = null; };
    mine.then(forget, forget);
    return mine;
  }

  // 7.4: a boot that failed stays failed until retry(). Every consumer —
  // bestMove, analyze, the live line — boots lazily through init(), and
  // before this each of them built a fresh worker on every call after a
  // failure, while only the callers that went through app.js's bootEngine()
  // ever told the user. Now the failure is sticky here, and it is reported
  // once through onBootFail() whichever caller hit it first.
  let bootError = null;
  const bootFailListeners = [];
  function onBootFail(fn) { bootFailListeners.push(fn); }
  /** Clear a failed boot so the next init() really tries again. */
  function retry() { bootError = null; }

  /** Boot the engine (idempotent). Resolves when UCI handshake completes. */
  function init() {
    if (bootError) return Promise.reject(bootError);
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      await loadSources();
      const loaderText = global.CHESS_SF_LOADER || loaderSrc;
      if (!loaderText) throw new Error("engine sources missing");
      loaderSrc = loaderText;
      // the global is read once; after that this module's copy is the source
      // of truth, and a rebuilt worker is built from it alone.
      if (!wasmB64) {
        wasmB64 = global.CHESS_SF_WASM_B64;
        if (!wasmB64) throw new Error("engine sources missing");
        global.CHESS_SF_WASM_B64 = "";
      }
      worker = new Worker(workerUrl(loaderText));
      worker.onmessage = (ev) => onLine(ev.data);
      // a worker that throws inside the wasm never sends __sf_ready__; without
      // this the init promise waited out its 30 s and the worker lingered
      // 7.4: …and the rejection carries what the worker said, because the
      // page shows it as the diagnostic text of the "engine did not start"
      // notice
      worker.onerror = (ev) => teardown("engine worker error: " + ((ev && ev.message) || "unknown"));
      const readyWait = waitFor((l) => l === "__sf_ready__" ||
        (typeof l === "string" && l.startsWith("__sf_fail__")), 30000, "boot");
      // the worker decodes it (12.0 R); a rebuilt worker gets the same text
      worker.postMessage({ type: "init", b64: wasmB64 });
      const said = await readyWait;
      if (said !== "__sf_ready__") throw new Error("engine boot failed: " + said.slice(12).trim());
      const uciWait = waitFor((l) => l === "uciok", 10000, "boot");
      send("uci");
      await uciWait;
      // 25.4: the player's Hash from the first search on — the game search
      // sets none of its own, so it used to play at Stockfish's default 16 MB
      send("setoption name Hash value " + options.hash);
      booted = true;
      return true;
    })();
    // a failed boot leaves no worker behind: isReady() used to keep answering
    // true after init() rejected, because only the promise was cleared
    const mine = readyPromise;
    mine.catch((err) => {
      teardown();
      // a teardown for a hang clears readyPromise without failing it; only
      // a boot that itself rejected is sticky
      bootError = err instanceof Error ? err : new Error(String(err));
      for (const fn of bootFailListeners) { try { fn(bootError); } catch (_) { /* a listener must not break the engine */ } }
    });
    return mine;
  }

  function isReady() {
    return !!worker && booted;
  }

  /**
   * Abandon any in-flight search results (game changed under it).
   *
   * v8-1-plan F4: except a background pass's. It is not about the game that
   * changed, and a `stop` would cut its fixed-node search short — a result
   * the pass would then file as if it were whole (it is only ever discarded
   * when the scheduler itself stopped it). The pass sees the change, if it
   * cares, through its own halt check after this search.
   *
   * 25.4: `pass` true is the review's Stop — then the background searches
   * are cut too — a review pass's (`wide`), not a library run's — on the
   * shared worker and on the lanes (engine-bg.js), and answer null: their pass ends at once instead of after its next ~1 s
   * search. A cut search is never cached (rememberEval drops a null).
   */
  function cancel(pass) {
    gen++;
    const r = sched.running();
    if (pass) {
      for (const s of lanes) if (s.lane) s.lane.stop();
      if (r && r.wide) r.cut = true;
    }
    if (worker && (!batchRunning() || pass && r.wide && r.searching)) send("stop");
  }

  // v8-1-plan F4: a `ucinewgame` in the middle of a background search clears
  // its hash under it; the next game search sends it instead
  let freshGame = false;
  // v8-3-plan M2 评审: an analysis at its own Hash (看N步's fixed 32 MB) leaves
  // that Hash on the worker; the game search sets no Hash of its own, so it
  // puts the player's back once, before its next search. 25.4: so does a
  // Hash the player changed (setOptions) — not sent there, because a
  // `setoption Hash` waits for the search on the worker to finish, and a
  // `go infinite` never does
  let foreignHash = false;
  function newGame() {
    gen++;
    if (!worker) return;
    if (batchRunning()) freshGame = true;
    else send("ucinewgame");
  }

  /**
   * Best move for `fen` at difficulty tier `diff`.
   * @param maxMs optional think-time cap (clocked games) — never below 120ms.
   * @returns {Promise<{from,to,promotion|null}|null>} null when stale/failed.
   */
  /**
   * @param {string} fen position to move from
   * @param {string} diff difficulty tier id
   * @param {number} [maxMs] clock pressure: shorten the search to fit
   * @param {{id: string, Chess: Function}} [persona] sparring personality —
   *   see persona.js. Supplying one forces a MultiPV search even on tiers
   *   that would otherwise take the single best move, because a personality
   *   has nothing to choose between without candidates.
   */
  function bestMove(fen, diff, maxMs, persona) {
    return exclusive(() => bestMoveInner(fen, diff, maxMs, persona), PRIO.PLAY, "move");
  }

  function parseUci(uci) {
    if (!uci || uci === "(none)") return null;
    return {
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : null,
    };
  }

  /** score of an `info` line in centipawns from the side to move */
  function infoScore(line) {
    const m = line.match(/\bscore (cp|mate) (-?\d+)\b/);
    if (!m) return null;
    const v = Number(m[2]);
    return m[1] === "mate" ? (v > 0 ? 100000 - v : -100000 - v) : v;
  }

  async function bestMoveInner(fen, diff, maxMs, persona) {
    await init();
    // persona.js arrives with the opponents chunk (opponents-lazy.js), as `style`
    const P = persona && persona.style;
    const styled = persona && persona.id && persona.id !== "off" && P;
    let base = TIERS[diff] || TIERS.normal;
    // (a win-chance rung keeps its own list: its size is part of its strength)
    if (styled && !base.winT) base = Object.assign({}, base, { multipv: Math.max(base.multipv || 0, 14) });
    // Clock pressure only shortens time-based tiers; depth-based ones are
    // already near-instant and have nothing to trim.
    // v8-0-plan B4: `maxMs` may be a plan {search, pace} from opponents.js —
    // search time capped at the rung's calibrated movetime, pace the wall
    // time the reply takes. A bare number is the old cap.
    const plan = maxMs && typeof maxMs === "object" ? maxMs : null;
    const cap = plan ? plan.search : maxMs;
    const pace = plan && Number.isFinite(plan.pace) ? plan.pace : null;
    const ceil = plan && Number.isFinite(plan.ceil) && plan.ceil > 0 ? plan.ceil : 0;
    let tier = cap && base.movetime && !base.depth
      ? Object.assign({}, base, { movetime: Math.max(120, Math.min(base.movetime, Math.floor(cap))) })
      // v8-1-plan T1: a node rung short of time searches what the time buys
      : cap && base.nodes ? Object.assign({}, base, { nodes: Math.min(base.nodes, nodesFor(cap)) })
      // M3 评审: a depth rung stops at its depth or at the clock's ceiling, whichever is first
      : ceil && base.depth ? Object.assign({}, base, { movetime: Math.max(20, Math.floor(ceil)) })
      : base;
    const startedAt = Date.now();
    const myGen = ++gen;
    if (freshGame) { freshGame = false; send("ucinewgame"); }
    // drain any stray bestmove from a cancelled search: the engine processes
    // commands in order, so its readyok arrives after that bestmove.
    const drain = waitFor((l) => l === "readyok", 5000, "ready");
    send("isready");
    await drain;
    if (myGen !== gen) return null;
    // 13.0 H: a Maia rung plays the move its net draws; Stockfish then only
    // reads the position (a shallow full-strength look, for the resign and
    // draw rules), and the rung's own Stockfish row plays if Maia cannot
    // — or, on a guarded rung (human/pick.js guardPolicy), scores the moves
    // the net could play, so the draw can leave out the ones that blunder
    // 25.1 (review-25.1 §3): within the clock's ceiling as well — a net move
    // is ~60 ms (docs/measured.json human), but a first load, or a worker
    // that stopped answering, waited out H.policy's 2 s however little was
    // left. Past half the ceiling the rung's Stockfish row plays instead.
    // 25.4: under 4.8 s of a game without increment the ceiling is below
    // 120 ms, and the net's 100 ms plus the fallback's 20 ms floor ran past
    // it: the net gets what leaves the fallback its 20 ms, never more
    // 31.0 (P3): and none at all when that leaves it no time — at ceil ≤ 20 ms
    // (the last ticks of a bullet game) the net was asked for 1 ms, timed out
    // every time, and the Stockfish row played after the wait anyway
    const netMs = netBudget(ceil);
    const human = base.maia && persona && persona.Chess && persona.fens && netMs >= 0
      ? await humanMove(fen, base, persona, styled ? P : null, netMs) : null;
    if (myGen !== gen) return null;
    const only = !human ? null : base.guard ? human.H.guardMoves(human.pol) : base.slip ? human.H.slipMoves(human.pol) : null;
    // 25.1 (review-25.0 §4): within the clock's ceiling too, less what the
    // net already took — a guarded rung scores every move the net could play
    // to depth 8, and at ten seconds left that ran past what the clock allots
    const left = ceil ? Math.max(20, Math.floor(ceil - (Date.now() - startedAt))) : 0;
    // 27.0 (review-26.0 §5.4): unguarded, the net's draw needs nothing from
    // Stockfish, so it is drawn first; a quick reply (an only move, a check
    // answered, a recapture: think-time.js quickMs) cuts Stockfish's read to
    // its hold — the read took ~0.5 s and swallowed the quick holds
    const ply = persona && Array.isArray(persona.fens) ? persona.fens.length - 1 : null;
    const net = (pol) => human.H.pick(pol, base, Math.random, human.styleOf, human.H.freeTakes && human.H.freeTakes(fen, persona.Chess, base.freeMinor), ply);
    const got = human && !only && net(human.pol);
    const mean = pace != null ? pace : base.minMs;
    const q = P && P.quick ? P.quick(mean, fen, got, persona) : 0;
    if (human) tier = { depth: base.slip ? 6 : 8, minMs: base.minMs, multipv: only ? only.length : 0, movetime: q ? Math.max(20, Math.min(left || 1e9, q - Date.now() + startedAt)) : left };
    // review-25.2 §2: and the rung's own row, when the net gave up —
    // it kept the ceiling worked out before the net ran, so a net that used
    // half of it left the fallback a whole one more
    else if (base.maia && ceil && tier.movetime) tier = Object.assign({}, tier, { movetime: Math.min(tier.movetime, left) });
    // UCI options are sticky on the worker — always set every knob a tier
    // could have touched so no search inherits another tier's handicap.
    send("setoption name MultiPV value " + (tier.multipv || 1));
    if (foreignHash) { send("setoption name Hash value " + options.hash); foreignHash = false; }
    if (tier.skill != null) {
      send("setoption name UCI_LimitStrength value false");
      send("setoption name Skill Level value " + tier.skill);
    } else if (tier.elo != null) {
      send("setoption name Skill Level value 20");
      send("setoption name UCI_LimitStrength value true");
      send("setoption name UCI_Elo value " + tier.elo);
    } else {
      send("setoption name Skill Level value 20");
      send("setoption name UCI_LimitStrength value false");
    }
    send("position fen " + fen);
    // MultiPV tiers need every candidate line, not just the final bestmove
    const cands = new Map(); // multipv index → {uci, score}
    // v8-0-plan B4: what the engine thinks of its own position, for the
    // resign and draw-offer rules (opponents.js): the first line's score, on
    // every tier — a MultiPV tier's best candidate is its first line.
    let ownScore = null;
    const collect = (line) => {
      if (typeof line !== "string" || !/^info\b/.test(line)) return;
      const mv = line.match(/\bmultipv (\d+)\b/);
      const sc = infoScore(line);
      if (sc != null && (!mv || mv[1] === "1") && !/\b(lower|upper)bound\b/.test(line)) ownScore = sc;
      if (!tier.multipv) return;
      const pv = line.match(/\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/);
      if (!mv || !pv) return;
      // 25.1: readInfo's rule — a bound or a line without a score does not
      // replace a line that had one (a movetime cut can stop mid-re-search)
      if ((sc == null || /\b(lower|upper)bound\b/.test(line)) && cands.has(Number(mv[1]))) return;
      cands.set(Number(mv[1]), { uci: pv[1], score: sc });
    };
    lineHandlers.push(collect);
    const budget = (tier.movetime || 2000) + 15000;
    const wait = waitFor((l) => typeof l === "string" && l.startsWith("bestmove"), budget, "search");
    send(searchCmd(tier, Math.random) + (only ? " searchmoves " + only.join(" ") : ""));
    let line;
    try { line = await wait; }
    finally { lineHandlers = lineHandlers.filter((h) => h !== collect); }
    if (myGen !== gen) return null; // game moved on (undo/new/import)
    let picked = parseUci(line.split(/\s+/)[1]);
    if (human) {
      const seen = only && new Map([...cands.values()].map((c) => [c.uci, c.score]));
      const pol = !only ? human.pol : base.guard ? human.H.guardPolicy(human.pol, seen, base.guard) : human.H.slipPolicy(human.pol, seen, base.slip);
      // 25.4: and a queen or rook hung for nothing is taken on the low rungs (human/pick.js freeTakes; 27.0: a minor on `freeMinor` ones)
      picked = parseUci(got || net(pol)) || picked;
    } else if (tier.multipv && cands.size > 1 && tier.winT) {
      // the win-chance rungs weigh a style into the same draw instead of
      // letting it overrule the draw: the strength stays the rung's
      const list = [...cands.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      const lean = styled ? P.lean(fen, list, persona.id, persona.Chess) : null;
      picked = parseUci(pickCandidate(list, tier, Math.random, lean)) || picked;
    } else if (tier.multipv && cands.size > 1) {
      const list = [...cands.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      // strength first, then style: the tier decides how good the move is
      // allowed to be, the personality decides which of the moves that good
      // it actually likes
      if (tier.worstBias) picked = pickHandicapped(cands, tier) || picked;
      if (styled) {
        // v8-0-plan B4: no better than the rung's own choice (persona.js)
        const own = picked && list.find((c) => c.uci === picked.from + picked.to + (picked.promotion || ""));
        const styledUci = own ? P.pick(fen, list, persona.id, persona.Chess, own.score) : null;
        if (styledUci) picked = parseUci(styledUci);
      } else if (!tier.worstBias && tier.elo == null) {
        // (v8-1-plan T1: a UCI_Elo rung's list is Stockfish's to pick from)
        picked = pickHandicapped(cands, tier) || picked;
      }
    }
    // depth-limited searches return almost instantly — hold the move briefly so
    // the opponent still reads as "thinking" instead of snapping back.
    // v8-0-plan B4: a clocked game paces the reply to the clock instead
    // (opponents.js thinkPlan) — longer in a long game, never past the cap.
    // 25.0 N13: unclocked, the rung's minimum is a mean (think-time.js)
    // 25.4: and so is a clock's pace — an only move or a recapture comes
    // quicker, a busy position takes longer — never past what the clock
    // allows (thinkPlan's `most`) nor the ceiling of a depth rung
    let hold = P && P.thinkMs && picked ? P.thinkMs(mean, fen, picked.to, persona.Chess, persona.fens) : mean;
    if (plan) hold = Math.min(hold, plan.most >= 0 ? plan.most : mean, ceil || 1e9);
    if (picked && hold) {
      const left = hold - (Date.now() - startedAt);
      if (left > 0) await new Promise((r) => setTimeout(r, left));
      if (myGen !== gen) return null;
    }
    if (picked) picked.score = ownScore;
    return picked;
  }

  /**
   * 13.0 H: a Maia rung's distribution over the legal moves (human/worker.js),
   * with the draw (human/pick.js) and the style's taste beside it. Null, and
   * the rung's Stockfish row plays, when the net cannot answer: not loaded, a
   * worker error, or over 2 s for one move (a band's first load has its own time).
   */
  // what the last Maia move cost in the worker, and how many fell back (e2e)
  let humanFailures = 0, humanMs = 0;
  /** @param {number} within ms the net may take, 0 for no bound (an untimed game waits for a first load) */
  async function humanMove(fen, tier, persona, P, within) {
    let timer = null;
    const late = within > 0 ? new Promise((_, no) => { timer = setTimeout(() => no(new Error("maia: past the clock")), within); }) : null;
    const bounded = (p) => (late ? Promise.race([p, late]) : p);
    try {
      const H = await bounded(humanEngine());
      // past the bound the load goes on in the background; a later move finds it done
      await bounded(H.load(tier.maia));
      const g = new persona.Chess(fen);
      const legal = g.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
      const fens = persona.fens[persona.fens.length - 1] === fen ? persona.fens : persona.fens.concat([fen]);
      const { pol, ms } = await bounded(H.policy(tier.maia, fens.slice(-100), legal, 2000));
      humanMs = ms;
      const before = new persona.Chess(fen);
      const styleOf = P ? (uci) => {
        const a = new persona.Chess(fen);
        const mv = a.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
        return mv ? P.score(persona.id, mv, a, before) : null;
      } : null;
      return { pol, styleOf, H };
    } catch (_) {
      humanFailures++;
      return null;
    } finally { clearTimeout(timer); }
  }

  /**
   * Weakened move choice for handicap tiers: sample among the MultiPV
   * candidates instead of always taking the best one. `worstBias` is the
   * chance of deliberately playing the worst candidate found — that is what
   * makes a beginner opponent actually lose material rather than merely
   * play second-best moves.
   */
  function pickHandicapped(cands, tier) {
    const list = [...cands.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    const uci = pickCandidate(list, tier, Math.random);
    return uci ? parseUci(uci) : null;
  }

  /**
   * v8-1-plan T1: the `go` a rung searches with — depth, node count or
   * movetime. A node rung's count is drawn ±15% per move: a fixed count is
   * a fixed game (the same reply to the same moves, every time), and a
   * player who found one win against it could replay it. Shared with the
   * calibration scripts, like pickCandidate, so they measure this and not
   * a copy of it.
   */
  function searchCmd(tier, rng) {
    if (tier.depth) return "go depth " + tier.depth + (tier.movetime ? " movetime " + tier.movetime : "");
    if (tier.nodes) return "go nodes " + Math.max(1, Math.round(tier.nodes * (0.85 + 0.3 * rng())));
    return "go movetime " + tier.movetime;
  }

  /**
   * Which candidate a handicap tier plays — the whole rule, in one place.
   *
   * This existed three times: here, in scripts/test-strength.mjs and in
   * scripts/test-novice.mjs, which is to say the two scripts that *measure*
   * the tier each carried their own copy of the thing being measured. Now they
   * call this, and `rng` is a parameter because the scripts need a seeded
   * generator (a measurement has to be a fact about the code, not about the
   * day) while the app wants Math.random.
   *
   * **Uniform on purpose, now that it has been measured.** The eight-in-ten
   * case picks uniformly among the candidates, so how much it costs depends on
   * how far apart they are — 115cp between best and worst in the opening, 479
   * in the endgame (docs/measured.json `multipvPhase`). Weighting the pick by
   * that gap is the obvious repair and it was tried: see the note above the
   * `beginner` row for the two runs that say it takes the tier from a 56%
   * opponent to a 33% one. The spread is what makes this tier weak, not an
   * accident in how it is weak.
   *
   * @param {Array<{uci:string, score:number|null}>} list candidates, best first
   * @param {object} tier   the tier row (worstBias)
   * @param {Function} rng  () => [0,1)
   * @returns {string|null} the chosen UCI move
   */
  function pickCandidate(list, tier, rng, lean) {
    if (!list || !list.length) return null;
    const scored = list.filter((c) => c.score != null);
    // never throw away a forced mate the tier already found — losing on
    // purpose from a winning position reads as a broken engine, not a weak one
    if (scored.length && scored[0].score >= 100000 - 50) return list[0].uci;
    if (tier.winT && scored.length) return pickByWinLoss(list, tier.winT, rng, lean);
    if (tier.worstBias && rng() < tier.worstBias && scored.length) {
      const worst = scored.reduce((a, b) => (b.score < a.score ? b : a));
      return worst.uci;
    }
    return list[Math.floor(rng() * list.length)].uci;
  }

  /**
   * Lichess's win chance for a centipawn score, 0–100 (the curve the
   * review's accuracy uses too). Mate scores sit at the two ends.
   */
  function winPct(cp) {
    const c = Math.max(-10000, Math.min(10000, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  }

  /**
   * v8-0-plan B4: the win-chance rungs' draw. Each candidate weighs
   * e^(−loss / winT), the loss being the win percentage it gives away against
   * the best line. Win percentage and not centipawns because a pawn matters
   * far more at 0.0 than at +6: the same 100cp slip is a real mistake in a
   * level game and noise in a won one, so a sampler in centipawns throws its
   * won games away and plays its level ones like a club player.
   *
   * `lean` (persona.js) is a style, and it chooses only *among moves as good
   * as the one drawn*: the draw fixes how much win chance this move gives
   * away, and the style then takes, of the candidates within a fifth of
   * `winT` of that loss, the one it likes best. Weighting the draw by the
   * style instead was tried and measured: at these depths the capture a
   * greedy style reaches for is usually the good move, and the round-robin
   * put the greedy rung 260–750 Elo above its own plain self.
   */
  function pickByWinLoss(list, winT, rng, lean) {
    const top = winPct(Math.max(...list.filter((c) => c.score != null).map((c) => c.score)));
    const loss = list.map((c) => (c.score == null ? null : top - winPct(c.score)));
    const w = loss.map((l) => (l == null ? 0 : Math.exp(-l / winT)));
    const sum = w.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) return list[0].uci;
    let x = rng() * sum;
    let k = list.length - 1;
    for (let i = 0; i < list.length; i++) { x -= w[i]; if (x < 0) { k = i; break; } }
    const drawn = k;
    if (lean && lean[drawn] != null) {
      const band = Math.max(1, winT / 5);
      for (let i = 0; i < list.length; i++) {
        if (lean[i] != null && loss[i] != null && Math.abs(loss[i] - loss[drawn]) <= band && lean[i] > lean[k]) k = i;
      }
    }
    return list[k].uci;
  }

  /**
   * 6.0: the knobs a player may turn. Hash is the one that matters on a
   * single-threaded lite build; Threads stays at 1 because this wasm has no
   * SharedArrayBuffer to run more on. Applied before every full-strength
   * search, like every other sticky option.
   */
  const options = { hash: 32, bgWorker: false };
  function setOptions(o) {
    // v8-1-plan F4: the second worker (engine-bg.js), off unless asked for
    if (o && typeof o.bgWorker === "boolean" && o.bgWorker !== options.bgWorker) {
      options.bgWorker = o.bgWorker;
      laneDown = false;
      if (!o.bgWorker) closeLane(0);
    }
    if (o && Number.isFinite(o.hash)) {
      const hash = Math.max(1, Math.min(512, Math.round(o.hash)));
      // 6.1: Hash changes what the search finds, so everything already in the
      // eval cache was computed by a different engine. Served on, it would
      // hide the very change the player just asked for.
      if (hash !== options.hash) { options.hash = hash; evalCache.clear(); cacheEpoch++; foreignHash = true; }
    }
    return { ...options };
  }
  function getOptions() { return { ...options }; }

  /**
   * v8-0-plan B2: an analysis search is a fixed number of nodes, not a fixed
   * time. `go movetime` stops wherever the clock runs out, and where that is
   * depends on the machine, the page's other work, the GC — the same game
   * analysed twice told two stories (docs/measured.json `winPctNoise`, 7.9 at
   * 200 ms: `??` agreed 82%, `?` 64%, `?!` 45%). Stockfish is single-threaded
   * here, so a node-limited search from a clean state is a pure function of
   * the position and the options.
   *
   * "Clean state" is the other half: `ucinewgame` before every analysis
   * search clears the history tables as well as the hash. Without it a search
   * depends on whatever was searched before it — the coach, a hint, the
   * previous ply — and two passes over one game walk the engine through
   * different states (scripts/test-mined.mjs learned this first).
   *
   * Callers still speak in ms-equivalent budgets (120 / 200 / 400): stored
   * analyses, drills and the library compare budgets to decide which pass was
   * deeper, and that ordering keeps its meaning. A budget is converted here,
   * at the rate this build searches: in node over 110 corpus positions,
   * `go movetime 200` reached a median 96k nodes (depth 15), and 90k nodes
   * from a cleared state took a median 185 ms plus ~15 ms for the clear — so
   * 分析 costs what it did (docs/measured.json `reviewPass` has the wall time
   * of the whole pipeline).
   */
  const NODES_PER_MS = 450;
  /** The node count one analysis `budget` (ms-equivalent) searches. */
  function nodesFor(budget) {
    return Math.max(1000, Math.round((budget || 120) * NODES_PER_MS));
  }

  /**
   * 6.0: evaluations already paid for.
   *
   * The coach, the hint and the review each searched the same position again
   * from nothing (v6-plan §1.2). A result is keyed by the position — FEN
   * without the fullmove number, which does not change what the engine sees
   * (the halfmove clock stays: it feeds the fifty-move rule, so the same
   * board at clock 0 and at clock 99 are different positions). Bounded and
   * LRU: a long session must not keep every position it ever looked at.
   *
   * v8-0-plan B2: served only to a request for exactly the budget that
   * produced it. Through 7.9 a deeper result also answered a shallower
   * request — harmless for a hint, fatal for reproducibility: a position the
   * review had deepened came back from the cache on the next pass as its
   * quick scan, so the second pass started from different numbers.
   */
  const EVAL_CACHE_MAX = 512;
  const evalCache = new Map();
  /** 25.1 (review-25.0 §4): bumped with every clear — a search that began
      before it is the old engine's answer, and is not written back after it */
  let cacheEpoch = 0;
  function cacheKey(fen, budget, multipv, hash) {
    const f = fen.split(" ");
    return f.slice(0, 5).join(" ") + "|" + (multipv || 1) + "|" + nodesFor(budget) + (hash ? "|h" + hash : "");
  }
  function cachedEval(fen, budget, multipv, hash) {
    const k = cacheKey(fen, budget, multipv, hash);
    const hit = evalCache.get(k);
    if (!hit) return null;
    evalCache.delete(k); evalCache.set(k, hit); // refresh recency
    return hit;
  }
  function rememberEval(fen, budget, multipv, result, hash) {
    if (!result) return;
    const k = cacheKey(fen, budget, multipv, hash);
    evalCache.delete(k);
    evalCache.set(k, result);
    while (evalCache.size > EVAL_CACHE_MAX) evalCache.delete(evalCache.keys().next().value);
  }

  /**
   * Full-strength eval of `fen` for review analysis.
   * @param {number} budget ms-equivalent, searched as nodesFor(budget) nodes
   * @param {object} [opts] `{multipv}` asks for that many lines (1–5); the
   *   result then also carries `lines: [{pv, cp, mate}]`, best first;
   *   `{hash}` searches at that Hash (MB) instead of the player's — a result
   *   that must not change with the setting (v8-3-plan T2, 看 N 步's plies)
   * @returns {Promise<{cp,mate,turn,best,pv,lines,nodes}|null>} score in
   *   side-to-move terms (`turn` = that side); null when stale/failed.
   */
  function analyze(fen, budget, opts) {
    const multipv = opts && opts.multipv ? Math.max(1, Math.min(5, opts.multipv | 0)) : 1;
    const hash = opts && opts.hash > 0 ? opts.hash : 0;
    const hit = cachedEval(fen, budget, multipv, hash);
    if (hit) return Promise.resolve(hit);
    const epoch = cacheEpoch;
    // v8-1-plan F4: `{bg: true}` is a pass over many positions — the lowest
    // level, preempted by anything else, and on the second worker when that
    // is turned on
    const run = opts && opts.bg ? analyzeBatch(fen, budget, multipv, !!opts.wide)
      : exclusive((job) => analyzeInner(fen, budget, multipv, job, hash), PRIO.PLAY, "eval");
    return run.then((r) => {
      if (epoch === cacheEpoch) rememberEval(fen, budget, multipv, r, hash);
      return r;
    });
  }

  /**
   * v8-1-plan F4 part 3: the second worker, when the `bgWorker` option is on.
   * A lane that failed once (did not boot, a search did not come back) is not
   * tried again until the option is set again; its searches go back to the
   * shared worker, so a pass never stops over it.
   */
  let laneDown = false;
  /**
   * 14.0 B: a review pass runs up to three searches at a time — on the
   * shared worker and on one or two lanes beside it (review-pass.js `width`).
   * Every analysis search is a fixed node count from `ucinewgame`, so which
   * engine answers changes no number (docs/measured.json
   * engineScheduler.secondWorker: 124 plies, 0 differ). With the `bgWorker`
   * setting off the lanes are only borrowed: closed once no pass has used
   * them for LANE_IDLE_MS, so their ~60 MB each are held for a review, not
   * for the session. lanes[0] is also the setting's lane.
   */
  const LANE_IDLE_MS = 30000, MAX_LANES = 2;
  const lanes = [];
  let laneIdle = null;
  /** Searches a pass may keep in flight: one per core but one for the page, three at most, while the lanes work. */
  function passWidth() {
    const cores = (globalThis.navigator && globalThis.navigator.hardwareConcurrency) || 1;
    return laneDown || cores < 2 ? 1 : Math.min(1 + MAX_LANES, Math.max(2, cores - 1));
  }
  function closeLane(k) {
    const s = lanes[k];
    if (s && s.lane) { s.lane.close(); s.lane = null; }
  }
  async function analyzeBatch(fen, budget, multipv, wide) {
    // a wide pass takes a free lane, else the shared worker; the setting's
    // own passes (a library run) queue on lanes[0]
    let k = null;
    if (!laneDown && wide) { for (let i = 0; i < passWidth() - 1; i++) if (!lanes[i] || !lanes[i].busy) { k = i; break; } }
    else if (!laneDown && options.bgWorker) k = 0;
    if (k != null) {
      const s = lanes[k] || (lanes[k] = { lane: null, busy: 0 });
      s.busy++;
      if (laneIdle) { clearTimeout(laneIdle); laneIdle = null; }
      try {
        await init(); // the sources the lane is built from, and the worker it falls back on
        if (!s.lane) {
          s.lane = createBgLane({
            spawn: () => new Worker(workerUrl(loaderSrc)),
            b64: () => wasmB64,
            optionCmds: fullStrengthCmds,
            readInfo,
          });
        }
        const mine = s.lane;
        const nodes = nodesFor(budget);
        try {
          const r = await mine.analyze(fen, nodes, multipv, wide);
          return resultOf(fen, r.uci, r.slots, nodes);
        } catch (e) {
          // 25.4: the review's Stop cut it (cancel(true)): nothing to redo
          if (e && e.cut) return null;
          // it failed: no lane for the rest of the session, the shared worker
          // takes the search — but not when the setting closed it under it
          if (s.lane === mine) { laneDown = true; for (let i = 0; i < lanes.length; i++) closeLane(i); }
        }
      } finally {
        s.busy--;
        if (!lanes.some((x) => x.busy)) {
          laneIdle = setTimeout(() => {
            laneIdle = null;
            if (lanes.some((x) => x.busy)) return;
            for (let i = 0; i < lanes.length; i++) if (i > 0 || !options.bgWorker) closeLane(i);
          }, LANE_IDLE_MS);
        }
      }
    }
    return exclusive((job) => { job.wide = wide; return analyzeInner(fen, budget, multipv, job); }, PRIO.BATCH, "batch");
  }

  /**
   * Parse one `info` line into what the review keeps of it.
   *
   * 25.1 (review-25.0 §4): a `lowerbound` / `upperbound` line is a fail-high
   * or fail-low the search is about to re-search — its score is a bound,
   * not a value, and bestMoveInner has never read one. Here it overwrote the
   * last exact line, and a search stopped by its node count mid-re-search
   * handed that bound to the review as the position's score. Kept only
   * where a line has nothing yet.
   */
  function readInfo(line, into) {
    const mv = line.match(/\bmultipv (\d+)\b/);
    const idx = mv ? Number(mv[1]) : 1;
    const m = line.match(/\bscore (cp|mate) (-?\d+)\b/);
    const pm = line.match(/\bpv\s+(.+)$/);
    const dm = line.match(/\bdepth (\d+)\b/);
    if (!m && !pm) return;
    if (/\b(lower|upper)bound\b/.test(line) && into.has(idx)) return;
    const slot = into.get(idx) || { cp: null, mate: null, pv: null, depth: 0 };
    if (m) { slot.cp = m[1] === "cp" ? Number(m[2]) : null; slot.mate = m[1] === "mate" ? Number(m[2]) : null; }
    if (pm) slot.pv = pm[1].trim().split(/\s+/);
    if (dm) slot.depth = Number(dm[1]);
    into.set(idx, slot);
  }

  function fullStrengthCmds(multipv, hash) {
    // all sticky from a handicap game — analysis is always full strength
    return ["setoption name MultiPV value " + (multipv || 1), "setoption name Skill Level value 20",
      "setoption name UCI_LimitStrength value false", "setoption name Hash value " + (hash || options.hash)];
  }
  function fullStrengthOptions(multipv, hash) {
    for (const c of fullStrengthCmds(multipv, hash)) send(c);
  }

  function linesOf(slots) {
    return [...slots.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  }

  async function analyzeInner(fen, budget, multipv, job, hash) {
    await init();
    const myGen = ++gen;
    // v8-1-plan F4: a background search does not answer to cancel(); only
    // the scheduler stops it, and then its result is not delivered at all
    const batch = job.prio === PRIO.BATCH;
    const stale = () => job.preempted || job.cut || (!batch && myGen !== gen);
    // a clean engine for every analysis search — see NODES_PER_MS. It is
    // also what makes a preempted search's rerun the same search.
    send("ucinewgame");
    freshGame = false;
    const drain = waitFor((l) => l === "readyok", 5000, "ready");
    send("isready");
    await drain;
    if (stale()) return null;
    const nodes = nodesFor(budget);
    fullStrengthOptions(multipv, hash);
    foreignHash = !!hash && hash !== options.hash;
    send("position fen " + fen);
    const slots = new Map();
    const collect = (line) => { if (typeof line === "string") readInfo(line, slots); };
    lineHandlers.push(collect);
    // the timeout still reads as time: a slow machine needs longer per node,
    // and a search is "hung" only well past what any machine would need
    const wait = waitFor((l) => typeof l === "string" && l.startsWith("bestmove"), nodes / 50 + 15000, "search");
    job.searching = true;
    send("go nodes " + nodes);
    let line;
    try { line = await wait; }
    finally { job.searching = false; lineHandlers = lineHandlers.filter((h) => h !== collect); }
    if (stale()) return null;
    return resultOf(fen, line.split(/\s+/)[1], slots, nodes);
  }

  /** What analyze() answers, from a finished search's bestmove and lines. */
  function resultOf(fen, uci, slots, nodes) {
    const lines = linesOf(slots);
    const top = lines[0] || { cp: null, mate: null, pv: null };
    return {
      cp: top.cp,
      mate: top.mate,
      turn: fen.split(" ")[1] === "b" ? "b" : "w",
      best: uci && uci !== "(none)" ? uci : null,
      pv: top.pv || null,
      lines,
      nodes,
    };
  }

  /**
   * 6.0: continuous analysis — `go infinite` on one position, reporting every
   * improvement until told to stop.
   *
   * Holds the engine for as long as it runs, so a background pass queued
   * behind it waits; the caller is expected to stop it before the game
   * resumes (v8-1-plan F4: a game move or a hint that comes first anyway
   * preempts it, and it resumes after). Returns the stop function; `onUpdate` receives
   * `{depth, lines: [{pv, cp, mate, depth}], turn}` on each new info line.
   */
  function analyzeInfinite(fen, opts, onUpdate) {
    const multipv = opts && opts.multipv ? Math.max(1, Math.min(5, opts.multipv | 0)) : 1;
    let stopped = false;
    let started = false; // our own `go infinite` is on the worker
    let release = null;
    const done = new Promise((r) => { release = r; });
    exclusive(async (job) => {
      if (stopped) return;
      await init();
      const myGen = ++gen;
      if (freshGame) { freshGame = false; send("ucinewgame"); }
      const drain = waitFor((l) => l === "readyok", 5000, "ready");
      send("isready");
      await drain;
      if (myGen !== gen || stopped || job.preempted) return;
      fullStrengthOptions(multipv);
      foreignHash = false; // 30.0: the worker is at the player's Hash again
      send("position fen " + fen);
      const slots = new Map();
      const turn = fen.split(" ")[1] === "b" ? "b" : "w";
      const collect = (line) => {
        if (typeof line !== "string" || !/^info\b/.test(line)) return;
        readInfo(line, slots);
        const lines = linesOf(slots);
        if (lines.length && onUpdate) onUpdate({ depth: lines[0].depth, lines, turn });
      };
      lineHandlers.push(collect);
      const wait = waitFor((l) => typeof l === "string" && l.startsWith("bestmove"), 24 * 3600 * 1000, "search");
      started = true;
      job.searching = true;
      send("go infinite");
      try { await wait; } catch (_) { /* stopped or torn down */ }
      finally { started = false; job.searching = false; lineHandlers = lineHandlers.filter((h) => h !== collect); }
      // v8-1-plan F4: a game move or a hint preempted it — the scheduler runs
      // this body again afterwards, on the same position
    }, PRIO.LIVE, "live").then(release, release);
    return function stop() {
      if (stopped) return done;
      stopped = true;
      // 6.1: only if this call's own search is the one running. While the body
      // is still queued behind another search, a `stop` here reached Stockfish
      // in the middle of *that* search — which then returned a truncated
      // result that analyze() cached as a full-budget one.
      if (started && worker) send("stop");
      return done;
    };
  }

  /**
   * 31.0: the net's share of a move's time ceiling (ms): 0 = no ceiling (the
   * net's own default), -1 = no time for it — the rung's Stockfish row plays
   * without waiting for a request that cannot come back in time.
   * @param {number} ceil the clock's ceiling for this move, 0 when none
   */
  export function netBudget(ceil) {
    if (!ceil) return 0;
    if (ceil <= NET_MIN_CEIL) return -1;
    return Math.max(1, Math.min(ceil - 20, Math.max(100, ceil / 2)) | 0);
  }
  /** at or under this ceiling (ms) the net is not asked: the fallback's 20 ms floor is all there is */
  export const NET_MIN_CEIL = 20;
  export const ChessEngine = { netBudget, init, retry, onBootFail, isReady, bestMove, analyze, analyzeInfinite, passWidth, newGame, cancel, setOptions, getOptions, TIERS, pickCandidate, human: () => ({ fails: humanFailures, ms: humanMs }), searchCmd, winPct, nodesFor, NODES_PER_MS };
