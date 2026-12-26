/**
 * The Maia worker, from the page's side (13.0 H; one net since 37.0).
 *
 * Its source is `workerMain`'s text called with `maiaCore`'s (the function
 * refers to nothing outside itself) — text, not eval: the page's CSP has no
 * 'unsafe-eval', and a blob worker inherits it. (It does have
 * 'wasm-unsafe-eval', for Stockfish, which is what lets the net's
 * WebAssembly compile in here.) The weights and the wasm arrive as base64
 * that the worker decodes — the page only hands strings over. 12.0's R6
 * found what decoding 9.7 MB on the page's thread does to a frame.
 *
 * They are a classic script, js/maia-3.js, made by scripts/gen-maia-src.mjs
 * (zero:// cannot fetch a packaged file, but it can load a script):
 * window.CHESS_MAIA_3, read once, handed over, dropped.
 * @module human/worker
 */
import { maiaCore, ELO_MIN, ELO_MAX } from "./maia-net.js";
import { reachOf } from "./reach.js";
import { pickHuman, freeTakes, guardMoves, guardPolicy, slipMoves, slipPolicy } from "./pick.js";

/** The worker's whole program — its text is the worker's source, called with maiaCore. */
function workerMain(makeCore) {
  const core = makeCore();
  const bytes = (b64) => {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  let net = null;
  self.onmessage = (ev) => {
    const m = ev.data || {};
    const reply = (o) => self.postMessage(Object.assign({ id: m.id }, o));
    try {
      if (m.type === "init") {
        reply({ ok: true });
      } else if (m.type === "net") {
        net = core.openNet({ wasm: bytes(m.wasm), weights: bytes(m.weights) });
        reply({ ok: true });
      } else if (m.type === "policy") {
        if (!net) throw new Error("maia is not loaded");
        const t0 = performance.now();
        const pol = core.movePolicy(net, m.fens, m.legal, m.elo);
        reply({ ok: true, pol, ms: Math.round(performance.now() - t0) });
      } else reply({ ok: false, err: "unknown message " + m.type });
    } catch (e) {
      reply({ ok: false, err: String((e && e.message) || e) });
    }
  };
}

/**
 * @param {object} d
 * @param {(file: string, global: string) => Promise<any>} d.loadChunk chunk.js loadChunk
 * @param {object} [d.global] where the weight scripts leave their text (window)
 */
export function createHuman(d) {
  const G = d.global || globalThis;
  let worker = null, workerUrl = null, seq = 0, booting = null;
  const pending = new Map();
  let loaded = null; // Promise<void>

  function ask(msg, ms) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("maia: no answer to " + msg.type + " in " + ms + " ms")); }, ms);
      pending.set(id, { resolve, reject, timer });
      if (!worker) { clearTimeout(timer); pending.delete(id); reject(new Error("maia: no worker")); return; }
      worker.postMessage(Object.assign({ id }, msg));
    });
  }

  /**
   * 19.1 F2: throw the worker away — on a worker error, or an init that never
   * answered. Before 19.1 a dead worker stayed `worker`, every later policy()
   * was posted to it and waited out its full timeout, for the rest of the
   * session; and an init that timed out left the old worker running beside
   * the next one. Now everything is dropped, so the next request boots afresh
   * (the net goes with the worker, so `loaded` is forgotten too).
   */
  function reset(err) {
    const w = worker, url = workerUrl;
    worker = null; workerUrl = null; booting = null;
    loaded = null;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
    if (w) { try { w.terminate(); } catch (_) { /* already gone */ } }
    if (url) { try { URL.revokeObjectURL(url); } catch (_) { /* nothing to free */ } }
  }

  function boot() {
    if (booting) return booting;
    const run = (async () => {
      const src = "(" + workerMain.toString() + ")(" + maiaCore.toString() + ")";
      workerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const w = new Worker(workerUrl);
      worker = w;
      w.onmessage = (ev) => {
        const r = ev.data || {};
        const p = pending.get(r.id);
        if (!p) return;
        pending.delete(r.id);
        clearTimeout(p.timer);
        if (r.ok) p.resolve(r); else p.reject(new Error(r.err || "maia: failed"));
      };
      w.onerror = (ev) => { if (worker === w) reset(new Error("maia worker: " + ((ev && ev.message) || "error"))); };
      await ask({ type: "init" }, 10000);
    })();
    booting = run;
    run.catch((err) => { if (booting === run) reset(err); });
    return run;
  }

  /** The net, in the worker (once). */
  function load() {
    if (loaded) return loaded;
    const p = (async () => {
      await boot();
      const name = "CHESS_MAIA_3";
      // the chunk loader remembers what the script carried, so a worker booted
      // again after reset() gets the same text without a second script load
      const files = (await d.loadChunk("maia-3.js", name)) || G[name];
      if (!files || !files.weights || !files.wasm) throw new Error("maia-3.js carried no weights");
      // the global was only the script's way to hand the text over
      try { delete G[name]; } catch (_) { G[name] = undefined; }
      await ask({ type: "net", wasm: files.wasm, weights: files.weights }, 30000);
    })();
    loaded = p;
    p.catch(() => { if (loaded === p) loaded = null; });
    return p;
  }

  /**
   * The legal moves of the last position in `fens`, with the probability a
   * player rated `elo` plays each against someone like themself, most
   * likely first. The net reads the last eight positions.
   * @returns {Promise<{pol: Array<{uci: string, p: number}>, ms: number}>}
   */
  // 30.0: single flight — the same question asked again while it is being
  // answered (the hint, the live line and the opponent all asking about the
  // position on the board) shares the one forward pass rather than queueing
  // a second identical one behind it in the worker
  const flying = new Map();
  function policy(rating, game, legal, ms = 4000) {
    const elo = Math.max(ELO_MIN, Math.min(ELO_MAX, rating)), fens = game.slice(-8);
    const key = elo + "|" + fens.join("/") + "|" + legal.join(",");
    if (flying.has(key)) return flying.get(key);
    const p = (async () => {
      await load();
      const r = await ask({ type: "policy", elo, fens, legal }, ms);
      return { pol: r.pol, ms: r.ms };
    })();
    flying.set(key, p);
    const done = () => { if (flying.get(key) === p) flying.delete(key); };
    p.then(done, done);
    return p;
  }

  // the draw rides along: engine.js reaches it here, outside the first paint
  return { load, policy, reach: (...a) => reachOf(policy, ...a), pick: pickHuman, freeTakes, guardMoves, guardPolicy, slipMoves, slipPolicy };
}
