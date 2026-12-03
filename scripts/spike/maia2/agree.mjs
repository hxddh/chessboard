/**
 * Maia-2 spike: on the repo's labelled positions,
 *   1. how often Maia-2 at a band's Elo picks the same top move as our
 *      Maia-1 net for that band (and the whole 5×5 matrix);
 *   2. how often each picks the move the person actually played (move
 *      matching, as scripts/measure-human.mjs measures Maia-1).
 * Maia-1 runs through the app's own src/web/js/human/maia-net.js; Maia-2
 * through encode.mjs + ORT (node by default — parity.mjs shows web = node).
 *
 *   MAIA2_DIR=… node scripts/spike/maia2/agree.mjs [per-band=400] [fp32|int8conv] [node|web]
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { ROOT } from "../../lib/app-module.mjs";
import { ctx, loadPositions } from "./positions.mjs";
import { openSession } from "./runtime.mjs";

const [perArg = "400", variant = "fp32", kind = "node"] = process.argv.slice(2);
const BANDS = [1100, 1300, 1500, 1700, 1900];
const nets = Object.fromEntries(BANDS.map((b) => [b, ctx.parseNet(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-" + b + ".pb.gz"))))]));
const positions = loadPositions(Number(perArg));
const m2 = await openSession(kind, variant);

const m1Top = {}, m2Top = {};
for (const b of BANDS) { m1Top[b] = []; m2Top[b] = []; }
for (const p of positions) {
  for (const b of BANDS) {
    m1Top[b].push(ctx.movePolicy(nets[b], p.fens.slice(-8), p.legal)[0].uci);
    // the band's centre: 1100 → 1150 (bucket 1100–1199), where the fixture's players were
    m2Top[b].push((await m2.policy(p.fen, p.legal, b + 50)).pol[0].uci);
  }
}

const rate = (xs) => +(xs.filter(Boolean).length / xs.length).toFixed(4);
const matrix = {};
for (const a of BANDS) {
  matrix["maia2@" + a] = {};
  for (const b of BANDS) matrix["maia2@" + a]["maia1-" + b] = rate(positions.map((_, i) => m2Top[a][i] === m1Top[b][i]));
}
const m1m1 = {};
for (const a of BANDS) { m1m1["maia1-" + a] = {}; for (const b of BANDS) m1m1["maia1-" + a]["maia1-" + b] = rate(positions.map((_, i) => m1Top[a][i] === m1Top[b][i])); }
const human = {};
for (const b of BANDS) {
  const ix = positions.map((p, i) => (p.band === b ? i : -1)).filter((i) => i >= 0);
  human[b] = {
    n: ix.length,
    maia1: rate(ix.map((i) => m1Top[b][i] === positions[i].human)),
    maia2: rate(ix.map((i) => m2Top[b][i] === positions[i].human)),
    maia2_vs_maia1_same_band: rate(ix.map((i) => m2Top[b][i] === m1Top[b][i])),
  };
}
const diag = BANDS.map((b) => ({ band: b, agree: matrix["maia2@" + b]["maia1-" + b] }));
console.log(JSON.stringify({ positions: positions.length, variant, kind, diagonal: diag, human, matrix, maia1_vs_maia1: m1m1 }, null, 1));
