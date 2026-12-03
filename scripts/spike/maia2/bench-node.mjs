/**
 * Maia-2 spike: per-move latency in Node, one thread — onnxruntime-node
 * (native) and onnxruntime-web (the wasm, in V8) — on the 200-position set
 * at Elo 1100 / 1500 / 1900, after 10 warm-up calls. The time is the
 * session.run alone; encode.mjs's encoding is timed separately.
 * Maia-1 (the app's maia-net.js, 1500 net) on the same positions for scale.
 *
 *   MAIA2_DIR=… node scripts/spike/maia2/bench-node.mjs [fp32,fp16w,int8fp16] [per-band=40]
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { ROOT } from "../../lib/app-module.mjs";
import { encode } from "./encode.mjs";
import { ctx, loadPositions } from "./positions.mjs";
import { openSession, pct } from "./runtime.mjs";

const [variantsArg = "fp32,fp16w,int8fp16", perArg = "40"] = process.argv.slice(2);
const positions = loadPositions(Number(perArg));
const ELOS = [1100, 1500, 1900];
const stats = (ms) => ({ calls: ms.length, p50: +pct(ms, 0.5).toFixed(1), p95: +pct(ms, 0.95).toFixed(1), max: +Math.max(...ms).toFixed(1) });

{
  const t = [];
  for (let r = 0; r < 5; r++) for (const p of positions) { const t0 = performance.now(); encode(p.fen, p.legal); t.push(performance.now() - t0); }
  console.log(JSON.stringify({ what: "encode.mjs", ...stats(t) }));
}
{
  const net = ctx.parseNet(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-1500.pb.gz"))));
  for (let k = 0; k < 10; k++) ctx.movePolicy(net, positions[k].fens.slice(-8), positions[k].legal);
  const t = [];
  for (const p of positions) { const t0 = performance.now(); ctx.movePolicy(net, p.fens.slice(-8), p.legal); t.push(performance.now() - t0); }
  console.log(JSON.stringify({ what: "maia1-1500 (maia-net.js, JS)", ...stats(t) }));
}
for (const kind of ["node", "web"]) {
  for (const variant of variantsArg.split(",")) {
    const s = await openSession(kind, variant);
    for (let k = 0; k < 10; k++) await s.policy(positions[k].fen, positions[k].legal, 1500);
    const t = [];
    for (const elo of ELOS) for (const p of positions) t.push((await s.policy(p.fen, p.legal, elo)).ms);
    console.log(JSON.stringify({ what: "maia2 " + kind, variant, loadMs: Math.round(s.loadMs), ...stats(t) }));
  }
}
