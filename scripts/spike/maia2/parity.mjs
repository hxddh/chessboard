/**
 * Maia-2 spike: is the JS encoder + ONNX the same model as Maia-2's own
 * Python? Top move per Elo bucket against ref_torch.py's answers, for each
 * exported variant (fp32 must be ~100%; fp16 / int8 show what quantising costs).
 *
 *   MAIA2_DIR=… node scripts/spike/maia2/parity.mjs <ref.json> [n] [node|web]
 */
import fs from "fs";
import { loadPositions } from "./positions.mjs";
import { openSession } from "./runtime.mjs";

const [refPath, nArg, kind = "node"] = process.argv.slice(2);
const ref = JSON.parse(fs.readFileSync(refPath, "utf8"));
const all = loadPositions(ref.length / 5);
const n = Math.min(Number(nArg || all.length), all.length);
const ELOS = [1000, 1150, 1250, 1350, 1450, 1550, 1650, 1750, 1850, 1950, 2100];
const stride = all.length / n;
for (const v of (process.env.VARIANTS || "fp32,fp16,int8,int8conv,int8fp16,fp16w").split(",")) {
  const s = await openSession(kind, v);
  let same = 0, total = 0, dp = 0;
  for (let k = 0; k < n; k++) {
    const i = Math.floor(k * stride);
    const p = all[i];
    for (let b = 0; b < ELOS.length; b++) {
      const { pol } = await s.policy(p.fen, p.legal, ELOS[b]);
      total++;
      if (pol[0].uci === ref[i][b].top) same++;
      dp = Math.max(dp, Math.abs(pol.find((r) => r.uci === ref[i][b].top).p - ref[i][b].p));
    }
  }
  console.log(JSON.stringify({ kind, variant: v, positions: n, calls: total, topSame: +(same / total).toFixed(4), maxAbsDeltaP: +dp.toFixed(4) }));
}
