/**
 * Maia-2 spike: does Maia-2's move quality fall as the Elo condition falls?
 * For each Elo 600…2600 (step 100, the ladder's span; mover and opponent
 * both at that Elo) the top move, the top-3 moves weighed by their
 * (renormalised) odds, and every move of ≥ 1% weighed the same way (what
 * pick.js's temperature-1 draw would play) are scored by the vendored Stockfish
 * (scripts/lib/sf-node.mjs, fresh hash per search, `searchmoves`); the loss
 * is best − move in centipawns from the mover's side, capped at 1000.
 * Maia-1's five nets are scored the same way, for scale.
 *
 *   MAIA2_DIR=… node scripts/spike/maia2/mono.mjs [per-band=40] [depth=12] [fp32|int8conv]
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { ROOT } from "../../lib/app-module.mjs";
import { startEngine } from "../../lib/sf-node.mjs";
import { eloBucket } from "./encode.mjs";
import { ctx, loadPositions } from "./positions.mjs";
import { openSession } from "./runtime.mjs";

const [perArg = "40", depthArg = "12", variant = "fp32"] = process.argv.slice(2);
const { Chess } = ctx;
const positions = loadPositions(Number(perArg));
const m2 = await openSession("node", variant);
const sf = await startEngine(Chess, Number(depthArg));
const BANDS = [1100, 1300, 1500, 1700, 1900];
const nets = Object.fromEntries(BANDS.map((b) => [b, ctx.parseNet(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "third_party/maia/maia-" + b + ".pb.gz"))))]));
const ELOS = [];
for (let e = 600; e <= 2600; e += 100) ELOS.push(e);
const CAP = 1000;
const san = (fen, u) => new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san;

const acc = {};
const per = {};
const add = (key, top1, exp3, draw) => {
  const a = (acc[key] ||= { n: 0, top1: 0, exp3: 0, draw: 0, blunder: 0 });
  a.n++; a.top1 += top1; a.exp3 += exp3; a.draw += draw; if (top1 >= 200) a.blunder++;
  (per[key] ||= []).push(draw);
};
const t0 = Date.now();
for (const [k, p] of positions.entries()) {
  const best = (await sf.topLines(p.fen, 1))[0].score;
  const cache = new Map();
  const loss = async (u) => {
    if (!cache.has(u)) { const s = await sf.scoreOfMove(p.fen, san(p.fen, u)); cache.set(u, Math.max(0, Math.min(CAP, best - (s ?? best)))); }
    return cache.get(u);
  };
  const expLoss = async (list) => {
    const z = list.reduce((s, r) => s + r.p, 0);
    let e = 0;
    for (const r of list) e += (r.p / z) * (await loss(r.uci));
    return e;
  };
  const score = async (pol) => [await loss(pol[0].uci), await expLoss(pol.slice(0, 3)), await expLoss(pol.filter((r, i) => i === 0 || r.p >= 0.01))];
  const byBucket = new Map();
  for (const elo of ELOS) {
    const b = eloBucket(elo);
    if (!byBucket.has(b)) byBucket.set(b, await score((await m2.policy(p.fen, p.legal, elo)).pol));
    add("maia2@" + elo, ...byBucket.get(b));
  }
  for (const b of BANDS) add("maia1-" + b, ...(await score(ctx.movePolicy(nets[b], p.fens.slice(-8), p.legal))));
  const h = await loss(p.human);
  add("human", h, h, h);
  if ((k + 1) % 20 === 0) console.error(k + 1 + "/" + positions.length + " " + Math.round((Date.now() - t0) / 1000) + "s");
}
const rows = Object.entries(acc).map(([key, a]) => ({ key, n: a.n, top1Loss: +(a.top1 / a.n).toFixed(1), top3ExpLoss: +(a.exp3 / a.n).toFixed(1), drawExpLoss: +(a.draw / a.n).toFixed(1), top1Blunder200: +(a.blunder / a.n).toFixed(3) }));
/** paired difference of the draw's expected loss, a − b, with its standard error */
const paired = (a, b) => {
  const d = per[a].map((x, i) => x - per[b][i]);
  const m = d.reduce((s, x) => s + x, 0) / d.length;
  const sd = Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1));
  return { a, b, diff: +m.toFixed(1), se: +(sd / Math.sqrt(d.length)).toFixed(1) };
};
const BUCKET_ELOS = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000];
const adjacent = BUCKET_ELOS.slice(1).map((e, i) => paired("maia2@" + BUCKET_ELOS[i], "maia2@" + e));
const ends = [paired("maia2@1000", "maia2@2000"), paired("maia2@1100", "maia2@1900"), paired("maia1-1100", "maia1-1900")];
const m2rows = rows.filter((r) => r.key.startsWith("maia2@"));
const steps = m2rows.slice(1).map((r, i) => +(m2rows[i].top1Loss - r.top1Loss).toFixed(1));
const distinct = m2rows.filter((r, i) => i === 0 || eloBucket(ELOS[i]) !== eloBucket(ELOS[i - 1]));
const inversions = (f) => distinct.slice(1).filter((r, i) => r[f] > distinct[i][f]).map((r) => r.key);
console.log(JSON.stringify({ positions: positions.length, depth: Number(depthArg), variant, rows, top1LossStepDown: steps,
  inversions: { top1Loss: inversions("top1Loss"), top3ExpLoss: inversions("top3ExpLoss"), drawExpLoss: inversions("drawExpLoss") }, adjacent, ends }, null, 1));
