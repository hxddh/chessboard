/**
 * Maia-2 spike: per-move latency of ORT-web (wasm, SIMD, one thread) in a
 * headless browser page with no cross-origin isolation — harness.html,
 * served from a throwaway http server. Also checks that, given
 * env.wasm.wasmBinary, ORT fetches nothing itself (only the harness's own
 * fetches show up) and that the browser's top moves equal Node's.
 *
 *   MAIA2_DIR=… node scripts/spike/maia2/bench-browser.mjs [chromium|webkit] [fp32,int8conv] [per-band=40]
 */
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { encode } from "./encode.mjs";
import { loadPositions } from "./positions.mjs";
import { DIR, modelPath, openSession, pct } from "./runtime.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [engine = "chromium", variantsArg = "fp32,int8conv", perArg = "40"] = process.argv.slice(2);
const ORT = path.join(DIR, "npm/node_modules/onnxruntime-web/dist");
const files = {
  "/": path.join(HERE, "harness.html"),
  "/ort.wasm.bundle.min.mjs": path.join(ORT, "ort.wasm.bundle.min.mjs"),
  "/ort-wasm-simd-threaded.wasm": path.join(ORT, "ort-wasm-simd-threaded.wasm"),
};
for (const v of ["fp32", "fp16", "int8", "int8conv", "int8fp16", "fp16w"]) files["/model-" + v + ".onnx"] = modelPath(v);
const seen = [];
const server = http.createServer((req, res) => {
  const f = files[req.url.split("?")[0]];
  seen.push(req.url);
  if (!f) { res.writeHead(404); res.end(); return; }
  const type = f.endsWith(".html") ? "text/html" : f.endsWith(".mjs") ? "text/javascript" : f.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  res.writeHead(200, { "content-type": type });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = "http://127.0.0.1:" + server.address().port + "/";

let pw;
for (const m of ["playwright", "/opt/node-tools/node_modules/playwright/index.mjs"]) { try { pw = await import(m); break; } catch {} }
const browser = await pw[engine].launch();
const page = await browser.newPage();
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.error("[page] " + m.text()); });
await page.goto(url);
await page.waitForFunction(() => window.ready === true);

const positions = loadPositions(Number(perArg));
const enc = positions.map((p) => { const e = encode(p.fen, p.legal); return { board: Array.from(e.board), idx: e.idx, ucis: e.ucis }; });
const ELOS = [1100, 1500, 1900];
for (const variant of variantsArg.split(",")) {
  seen.length = 0;
  const r = await page.evaluate((a) => window.bench(a), { variant, positions: enc.map(({ board, idx }) => ({ board, idx })), elos: ELOS, warm: 10 });
  // the same calls in Node, ORT-node, for a top-move cross-check
  const s = await openSession("node", variant);
  let same = 0;
  let k = 0;
  for (const elo of ELOS) for (const p of positions) {
    const { pol } = await s.policy(p.fen, p.legal, elo);
    const e = enc[k % enc.length];
    if (e.ucis[e.idx.indexOf(r.best[k])] === pol[0].uci) same++;
    k++;
  }
  console.log(JSON.stringify({
    engine, version: browser.version(), variant, crossOriginIsolated: r.crossOriginIsolated, sharedArrayBuffer: r.sab, numThreads: r.numThreads,
    loadMs: Math.round(r.loadMs), calls: r.ms.length,
    p50: +pct(r.ms, 0.5).toFixed(1), p95: +pct(r.ms, 0.95).toFixed(1), max: +Math.max(...r.ms).toFixed(1),
    sameTopAsNode: +(same / r.ms.length).toFixed(4),
    requests: seen.filter((u) => u !== "/"),
  }));
}
await browser.close();
server.close();
