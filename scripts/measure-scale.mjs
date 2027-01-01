/**
 * 38.0: where the rungs stand on the scale people know — Lichess's.
 *
 * test-ladder.mjs says how far apart the rungs are from each other; nothing
 * said how a number on that ladder compares with a person's rating. This
 * measures it move by move: in positions from rated Lichess games between two
 * players of about the same rating, how much winning chance the person's move
 * gave away, and how much each rung — its own rule, engine.js's row through
 * human/pick.js — gives away in the same positions. A rung stands where the
 * people who give away as much stand.
 *
 *   node scripts/measure-scale.mjs --sample=2026-10 --per=2000 --out=fit.json   (minutes; network)
 *   node scripts/measure-scale.mjs --in=fit.json --shard=1/4 --out=fit.1.jsonl  (each resumes where it stopped)
 *   node scripts/measure-scale.mjs "--batches=a.1.jsonl,…;b.1.jsonl,…" [--record]
 *
 * Every batch is checked against the scale made from the others. The
 * positions are the Lichess open database's (CC0): rated, at least three
 * minutes a side, both players within 50 points of the band, one position a
 * game from plies 10–59. They are not kept in the repository; the months are
 * written down, and the sampling is seeded by them. Not part of CI.
 *
 * What it does not say: these are moves out of the middle of games, not
 * games between a person and a rung; and nobody under 600 is in them.
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { spawn } from "child_process";
import { createRequire } from "module";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";
import { netFiles } from "./lib/human-net.mjs";
import { read, record } from "./measurements.mjs";

const arg = (name, dflt) => {
  const a = process.argv.find((x) => x.startsWith("--" + name + "="));
  return a ? a.slice(name.length + 3) : dflt;
};
const BANDS = [700, 900, 1100, 1300, 1500, 1700, 1900, 2100, 2300];
/** Where the fitted line ends (scale.js's last knot). */
const TOP = 2100;
/** What judges a move, and the depth a rung's own look has (engine.js: 8, or `look`). */
const JUDGE = 10, JUDGE_NODES = 1000000, LOOK = 8;

const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/engine.js", "src/web/js/opponents.js", "src/web/js/human/maia-net.js", "src/web/js/human/pick.js"]);
const { Chess, ChessEngine, Opponents, openNet, movePolicy, freeTakes, guardMoves, guardPolicy, slipMoves, slipPolicy } = ctx;
const RUNGS = Opponents.LEVELS.filter((id) => ChessEngine.TIERS[id].maia);
const wp = (cp) => 100 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp))));

// --- the positions -----------------------------------------------------------

function sample(month, per, out) {
  const whole = process.argv.includes("--whole"); // whole games, for measure-lesson.mjs
  const got = Object.fromEntries(BANDS.map((b) => [b, []]));
  // --bands=700:3000,2300:1000 — how many of each instead of --per; a band left out is not sampled (people of 700 are rare)
  const caps = Object.fromEntries(arg("bands", "").split(",").filter(Boolean).map((x) => x.split(":").map(Number)));
  const cap = (b) => (arg("bands", "") ? caps[b] || 0 : per);
  let seed = Number(month.replace("-", ""));
  const rng = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const secs = arg("secs", "420");
  const curl = spawn("curl", ["-s", "--max-time", secs, "https://database.lichess.org/standard/lichess_db_standard_rated_" + month + ".pgn.zst"]);
  let buf = "", head = {}, games = 0, over = false;
  const done = () => {
    if (over) return;
    over = true;
    fs.writeFileSync(out, JSON.stringify({ month, bands: got }));
    console.log(month, games, "games read,", BANDS.map((b) => b + ":" + got[b].length).join(" "));
    curl.kill();
    process.exit();
  };
  const game = (h, line) => {
    const w = Number(h.WhiteElo), b = Number(h.BlackElo);
    if (!(parseInt((h.TimeControl || "").split("+")[0], 10) >= 180) || /BOT/.test((h.WhiteTitle || "") + (h.BlackTitle || ""))) return;
    const band = BANDS.find((x) => Math.abs(w - x) <= 50 && Math.abs(b - x) <= 50);
    if (!band || got[band].length >= cap(band)) return;
    const sans = line.replace(/\{[^}]*\}/g, "").replace(/\$\d+/g, "").split(/\s+/)
      .map((x) => x.replace(/^\d+\.+/, "").replace(/[?!]+$/, "")).filter((x) => x && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x));
    const at = 10 + Math.floor(rng() * 50);
    if (sans.length <= at) return;
    if (whole) { if (sans.length >= 30) got[band].push({ sans: sans.join(" "), side: rng() < 0.5 ? "w" : "b" }); return; }
    const c = new Chess(), ucis = [];
    for (let i = 0; i < at; i++) {
      const m = c.move(sans[i]);
      if (!m) return;
      ucis.push(m.from + m.to + (m.promotion || ""));
    }
    if (c.moves().length < 3) return;
    const m = c.move(sans[at]);
    if (m) got[band].push({ moves: ucis.join(" "), human: m.from + m.to + (m.promotion || "") });
  };
  // the dump is a row of frames, each after a skippable one that says its size
  let q = Buffer.alloc(0);
  curl.stdout.on("data", (d) => {
    q = Buffer.concat([q, d]);
    let p = 0;
    while (p + 12 < q.length) {
      if (((q.readUInt32LE(p) & 0xfffffff0) >>> 0) !== 0x184d2a50) throw new Error("not a pzstd frame at " + p);
      const h = 8 + q.readUInt32LE(p + 4), n = q.readUInt32LE(p + 8);
      if (p + h + n > q.length) break;
      buf += zlib.zstdDecompressSync(q.subarray(p + h, p + h + n)).toString("latin1");
      p += h + n;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const l of lines) {
        const t = /^\[(\w+) "([^"]*)"/.exec(l);
        if (t) head[t[1]] = t[2];
        else if (l.trim()) { games++; game(head, l); head = {}; }
      }
      if (BANDS.every((b) => got[b].length >= cap(b))) return done();
    }
    q = q.subarray(p);
  });
  curl.on("close", done);
}

// --- what a move gives away ---------------------------------------------------

async function engine() {
  const require = createRequire(import.meta.url), dir = path.join(ROOT, "third_party/stockfish/stockfish-19-lite-single");
  const hear = [];
  const en = { wasmBinary: new Uint8Array(fs.readFileSync(dir + ".wasm")), listener: (l) => { for (const h of hear.slice()) h(l); } };
  const make = require(dir + ".js");
  await (make.length >= 1 ? make(en) : make()(en));
  await new Promise((r) => { const t = () => (en._isReady && !en._isReady() ? setTimeout(t, 10) : r()); t(); });
  const send = (c) => en.ccall("command", null, ["string"], [c], { async: /^go\b/.test(c) });
  const until = (p) => new Promise((r) => { const h = (l) => { if (p(l)) { hear.splice(hear.indexOf(h), 1); r(); } }; hear.push(h); });
  const w = until((l) => l === "uciok");
  send("uci");
  await w;
  /** Every legal move's score, at LOOK and at JUDGE. */
  const score = async (fen, n) => {
    const look = new Map(), judge = new Map();
    const h = (l) => {
      const a = /depth (\d+) .*multipv \d+ score (cp|mate) (-?\d+) (?!lower|upper).* pv (\S+)/.exec(l);
      if (!a) return;
      const s = a[2] === "cp" ? Number(a[3]) : Number(a[3]) > 0 ? 100000 - Number(a[3]) : -100000 - Number(a[3]);
      if (Number(a[1]) <= LOOK) look.set(a[4], s);
      judge.set(a[4], s);
    };
    hear.push(h);
    send("setoption name MultiPV value " + n);
    send("position fen " + fen);
    const end = until((l) => /^bestmove/.test(l));
    send("go depth " + JUDGE + " nodes " + JUDGE_NODES);
    await end;
    hear.splice(hear.indexOf(h), 1);
    return { look, judge };
  };
  /** One position's score for the side to move, and its line (measure-lesson.mjs). */
  const line = async (fen, nodes) => {
    let score = 0, pv = [];
    const h = (l) => {
      const a = /score (cp|mate) (-?\d+) (?!lower|upper).* pv (.+)/.exec(l);
      if (a) { score = a[1] === "cp" ? Number(a[2]) : Number(a[2]) > 0 ? 100000 - Number(a[2]) : -100000 - Number(a[2]); pv = a[3].trim().split(" "); }
    };
    hear.push(h);
    send("setoption name MultiPV value 1");
    send("position fen " + fen);
    const end = until((l) => /^bestmove/.test(l));
    send("go nodes " + nodes);
    await end;
    hear.splice(hear.indexOf(h), 1);
    return { score, pv };
  };
  return { score, line };
}

/** A rung's chances of each move, past the opening: human/pick.js pickHuman's draw, written as shares. */
function shares(pol, tier, look, fen) {
  const near = (xs) => new Map(xs.map((u) => [u, look.has(u) ? look.get(u) : null]));
  let rows = tier.guard ? guardPolicy(pol, near(guardMoves(pol)), tier.guard) : tier.slip ? slipPolicy(pol, near(slipMoves(pol)), tier.slip, fen) : pol;
  rows = rows.filter((r) => r.p >= (tier.floor || 0.01));
  if (!rows.length) rows = pol.slice(0, 1);
  const w = rows.map((r) => Math.pow(r.p, 1 / (tier.temp || 1))), sum = w.reduce((a, b) => a + b, 0);
  const out = rows.map((r, i) => ({ uci: r.uci, p: w[i] / sum }));
  const free = tier.slip ? freeTakes(fen, Chess, tier.freeMinor).filter((u) => pol.some((r) => r.uci === u)) : [];
  if (!free.length) return out;
  const kept = out.filter((r) => free.includes(r.uci)), rest = 1 - kept.reduce((a, r) => a + r.p, 0);
  return kept.concat([{ uci: free[0], p: rest }]);
}

async function run(file, out) {
  const [i, n] = arg("shard", "1/1").split("/").map(Number);
  const net = openNet(netFiles()), { score } = await engine();
  const had = fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const seen = new Set(had.map((r) => r.b + "|" + r.k));
  const { bands } = JSON.parse(fs.readFileSync(file, "utf8"));
  const todo = [];
  // every band moves on together, so a run stopped early is short in all of them alike
  for (let k = 0; BANDS.some((b) => k < (bands[b] || []).length); k++) for (const b of BANDS) if (bands[b][k] && k % n === i - 1 && !seen.has(b + "|" + k)) todo.push([b, k]);
  for (const [b, k] of todo) {
    const p = bands[b][k], c = new Chess(), fens = [c.fen()];
    for (const u of p.moves.split(" ")) { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); fens.push(c.fen()); }
    const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
    const { look, judge } = await score(c.fen(), legal.length);
    if (judge.size < legal.length || !judge.has(p.human)) continue;
    const best = Math.max(...judge.values()), loss = (u) => wp(best) - wp(judge.get(u));
    const l = {};
    for (const id of RUNGS) {
      const tier = ChessEngine.TIERS[id];
      l[id] = Math.round(shares(movePolicy(net, fens.slice(-8), legal, tier.maia), tier, look, c.fen()).reduce((a, r) => a + r.p * loss(r.uci), 0) * 1000) / 1000;
    }
    fs.appendFileSync(out, JSON.stringify({ b, k, h: Math.round(loss(p.human) * 1000) / 1000, l }) + "\n");
  }
  console.log("done", todo.length);
  process.exit();
}

// --- the curve -----------------------------------------------------------------

const rowsOf = (files) => files.split(",").flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Least squares: the coefficients of the columns of X. */
function solve(X, y) {
  const n = X[0].length, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  X.forEach((x, i) => { for (let a = 0; a < n; a++) { for (let b = 0; b < n; b++) A[a][b] += x[a] * x[b]; A[a][n] += x[a] * y[i]; } });
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

/**
 * Where on the ladder each band's people stand: the rating at which a rung
 * gives away as much as they do. Person and rung are compared in the same
 * position, and the bands are then put in positions of the same difficulty —
 * two rungs' losses there are the measure of it — or a band that happens to
 * meet sharper positions would read as weaker people.
 */
function standing(rows) {
  const bands = BANDS.filter((b) => rows.some((r) => r.b === b));
  const ctl = (r) => [r.l.normal, r.l.beginner, Math.log1p(r.l.normal), Math.log1p(r.l.beginner)];
  const mid = ctl(rows[0]).map((_, j) => mean(rows.map((r) => ctl(r)[j])));
  const X = rows.map((r) => bands.map((b) => (r.b === b ? 1 : 0)).concat(ctl(r).map((x, j) => x - mid[j])));
  const D = RUNGS.map((id) => solve(X, rows.map((r) => r.h - r.l[id])).slice(0, bands.length));
  return bands.map((b, j) => {
    const d = D.map((x) => x[j]);
    for (let i = 1; i < d.length; i++) d[i] = Math.max(d[i], d[i - 1]); // a stronger rung does not give away more
    const i = d.findIndex((x) => x >= 0), r = RUNGS.map((id) => Opponents.RATING[id]);
    if (i < 0) return r[r.length - 1];
    if (i === 0) return r[0];
    return r[i - 1] + (r[i] - r[i - 1]) * (0 - d[i - 1]) / (d[i] - d[i - 1] || 1);
  });
}

/** …and the error of each, from drawing the rows again. */
function errors(rows, n) {
  const by = BANDS.map((b) => rows.filter((r) => r.b === b)).filter((x) => x.length);
  let s = 38;
  const rng = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x80000000; };
  const runs = Array.from({ length: n }, () => standing(by.flatMap((x) => x.map(() => x[Math.floor(rng() * x.length)]))));
  return by.map((_, j) => { const v = runs.map((r) => r[j]), m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))); });
}

/**
 * The scale from where the bands stand: 700 where it stands itself, a line
 * from 900 to TOP, the surer bands counting more. One line from 700 said 150
 * too little of the people of 700 in four batches taken together.
 */
function scaleOf(rows, n) {
  const at = standing(rows), se = errors(rows, n), bands = BANDS.filter((b) => rows.some((r) => r.b === b));
  const on = bands.map((b, i) => (b >= 900 && b <= TOP ? 1 / se[i] : 0));
  const [k0, k1] = solve(bands.map((b, i) => [on[i], b * on[i]]), at.map((r, i) => r * on[i]));
  return { at, se, bands, k0, k1, low: at[0] };
}
/** A place on the ladder, in Lichess's numbers. */
function saidBy({ k0, k1, low }, r) {
  const a = k0 + k1 * 900, z = k0 + k1 * TOP;
  if (r < a) return 700 + (r - low) * 200 / (a - low);
  return r <= z ? (r - k0) / k1 : TOP + r - z; // past the line the ladder's own distances go on (scale.js)
}

/** --batches=a.1,a.2;b.1,b.2;… — the scale from all of them; and, each left out in turn, what the others' says of it. */
function curve(batches) {
  const sets = batches.split(";").map(rowsOf), all = sets.flat(), m = scaleOf(all, 100);
  console.log("fitted on", all.length, "positions: 700 stands at", m.low.toFixed(0) + ", and from 900 ladder =", m.k0.toFixed(0), "+", m.k1.toFixed(3), "x Lichess");
  m.bands.forEach((b, i) => console.log("  " + b, "stand at", m.at[i].toFixed(0), "±" + m.se[i].toFixed(0), "-> says", saidBy(m, m.at[i]).toFixed(0)));
  const off = sets.map((one, i) => { const by = scaleOf(sets.flatMap((s, j) => (j === i ? [] : s)), 40); return standing(one).map((r, k) => Math.round(saidBy(by, r) - m.bands[k])); });
  const held = Object.fromEntries(m.bands.map((b, k) => [b, off.map((o) => o[k])]));
  for (const b of m.bands) console.log("  left out,", b, "is said", held[b].map((x) => (x > 0 ? "+" : "") + x).join(" "), "off; on average", Math.round(mean(held[b])));
  return { positions: all.length, standing: Object.fromEntries(m.bands.map((b, i) => [b, [Math.round(m.at[i]), Math.round(m.se[i])]])), k0: Math.round(m.k0), k1: Math.round(m.k1 * 1000) / 1000, held };
}

const main = path.resolve(process.argv[1] || "") === path.join(ROOT, "scripts/measure-scale.mjs");
if (!main) { /* imported by measure-lesson.mjs */ } else if (arg("sample", "")) sample(arg("sample", ""), Number(arg("per", "2000")), arg("out", ""));
else if (arg("in", "")) await run(arg("in", ""), arg("out", ""));
else if (arg("batches", "")) {
  const got = curve(arg("batches", ""));
  if (process.argv.includes("--record")) record("scale", { what: "where people of each Lichess blitz-to-classical rating stand on the ladder; and, each batch left out in turn, how far off the scale made from the others is", script: "scripts/measure-scale.mjs --batches --record", months: arg("months", ""), ...got });
}
export { engine, rowsOf, mean, BANDS, RUNGS, read, record };
