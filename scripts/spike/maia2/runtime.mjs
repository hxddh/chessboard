/**
 * Maia-2 spike: the ONNX session behind the adapter, in Node — either
 * onnxruntime-node (native, for comparison) or onnxruntime-web (the wasm the
 * app would carry, run by Node's V8). Everything heavy lives outside the
 * repo, in MAIA2_DIR (docs/spike-maia2.md §1 has the layout):
 *
 *   $MAIA2_DIR/npm/node_modules/{onnxruntime-web,onnxruntime-node}
 *   $MAIA2_DIR/onnx/maia2-rapid-{fp32,fp16,int8,int8conv,int8fp16,fp16w}.onnx
 */
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { encode, eloBucket, readPolicy } from "./encode.mjs";

export const DIR = process.env.MAIA2_DIR || "";
if (!DIR) throw new Error("set MAIA2_DIR (see docs/spike-maia2.md)");
export const modelPath = (v) => path.join(DIR, "onnx", "maia2-rapid-" + v + ".onnx");

/** @param kind "node" | "web" */
export async function openSession(kind, variant = "fp32") {
  let ort;
  if (kind === "node") {
    ort = await import(pathToFileURL(path.join(DIR, "npm/node_modules/onnxruntime-node/dist/index.js")).href);
    ort = ort.default || ort;
  } else {
    ort = await import(pathToFileURL(path.join(DIR, "npm/node_modules/onnxruntime-web/dist/ort.wasm.min.mjs")).href);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;
    ort.env.wasm.wasmBinary = fs.readFileSync(path.join(DIR, "npm/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm"));
    ort.env.wasm.wasmPaths = pathToFileURL(path.join(DIR, "npm/node_modules/onnxruntime-web/dist/")).href;
  }
  const opts = kind === "node" ? { intraOpNumThreads: 1, interOpNumThreads: 1, executionProviders: ["cpu"] } : { executionProviders: ["wasm"] };
  const t0 = performance.now();
  const session = await ort.InferenceSession.create(kind === "node" ? modelPath(variant) : new Uint8Array(fs.readFileSync(modelPath(variant))), opts);
  const loadMs = performance.now() - t0;

  /** the Maia-1-shaped call: one position, one Elo pair → [{uci, p}] (+ value, ms) */
  async function policy(fen, legal, eloSelf, eloOppo = eloSelf) {
    const enc = encode(fen, legal);
    const t = performance.now();
    const feeds = {
      board: new ort.Tensor("float32", enc.board, [1, 18, 8, 8]),
      elo_self: new ort.Tensor("int64", BigInt64Array.from([BigInt(eloBucket(eloSelf))]), [1]),
      elo_oppo: new ort.Tensor("int64", BigInt64Array.from([BigInt(eloBucket(eloOppo))]), [1]),
    };
    const r = await session.run(feeds);
    const ms = performance.now() - t;
    return { pol: readPolicy(r.policy.data, enc), value: r.value.data[0], ms };
  }
  return { policy, loadMs, session };
}

export const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
