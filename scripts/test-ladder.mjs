/**
 * The ladder, measured (v8-0-plan B4): every rung plays every other rung, and
 * the results are fitted into one rating per rung.
 *
 * Why a round-robin and not ACPL or a novice bot: test-strength measures how
 * accurate each rung's moves are and test-novice how often a stand-in for a
 * raw beginner beats the bottom two, but neither says what the plan's
 * acceptance asks — whether each rung is a *step* above the one below (the
 * stronger scoring 60–75% against it) and where the rungs sit on a scale a
 * player can read. Only games between the rungs answer that.
 *
 * The games are the app's games: each move goes through engine.js's own tier
 * rows and its own pickCandidate, resignation and draw offers follow
 * opponents.js (the rules the app applies to the engine), a rung that offers
 * a draw gets it when the other side's own eval says it is not ahead — the
 * rule the engine applies to a player's offer. Openings rotate through a
 * fixed book of 16 short lines, each played with both colours, and the
 * sampling runs off a seeded generator, so a pairing's games are repeatable
 * (the Elo rungs' own UCI_LimitStrength randomness is inside Stockfish and
 * is not).
 *
 * The fit is Bradley–Terry by maximum likelihood — what BayesElo computes,
 * without its draw model — with two virtual draws between neighbours as the
 * prior, so a 10–0 pairing gives a finite gap. It is then put on the app's
 * scale by the two numbers the app shipped with: 初级 (UCI_Elo 1320) and
 * 中级 (UCI_Elo 1700) — or, since 13.0 made those two Maia rungs, with
 * --anchors=kept: by a least-squares line through every rung that plays as
 * it did when the ladder was last recorded, at its rating on record.
 *
 * Heavy: the Elo rungs think 0.5–1.2 s a move. Run in shards, one at a time,
 * in the background; every game is appended to the shard's file as it ends,
 * so a stopped run resumes where it stopped.
 *
 *   node scripts/test-ladder.mjs play --shard=1/4 --out=DIR [--adjacent=40] [--near=16] [--far=6]
 *   node scripts/test-ladder.mjs fit --in=DIR[,DIR2] [--anchors=kept] [--record]
 *   node scripts/test-ladder.mjs play --only=casual,learner --adjacent=40 --out=DIR   (tuning)
 *   node scripts/test-ladder.mjs play --pairs=strongplus:extreme:300,master:masterplus:200 --shard=1/64 --out=DIR
 *   … play … --dry-run   prints the schedule (every pairing, this shard's share) and plays nothing
 *   --override='{"learner":{"winT":10}}' plays a rung with changed settings (tuning only; the
 *   settings are written with each game, and `fit` refuses games whose settings are not engine.js's)
 *   fit --in=DIR,DIR --anchors=kept --old=FILE --fresh   (37.0) the scale from the games
 *   played against the ladder before: FILE is the docs/measured.json that records it
 */
import fs from "fs";
import path from "path";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";
import { startPlayer } from "./lib/ladder-player.mjs";
import { record, read, RECORDING } from "./measurements.mjs";

const arg = (name, dflt) => {
  const hit = process.argv.find((a) => a.startsWith("--" + name + "="));
  return hit ? hit.slice(name.length + 3) : dflt;
};
const MODE = process.argv[2];
const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/engine.js", "src/web/js/persona.js", "src/web/js/opponents.js", "src/web/js/human/maia-net.js", "src/web/js/human/pick.js"]);
const { Chess, ChessEngine, ChessPersona, Opponents, openNet, movePolicy } = ctx;
const Pick = { pickHuman: ctx.pickHuman, freeTakes: ctx.freeTakes, guardMoves: ctx.guardMoves, guardPolicy: ctx.guardPolicy, slipMoves: ctx.slipMoves, slipPolicy: ctx.slipPolicy };
/**
 * v8-1-plan T1: --rungs=FILE plays a ladder of candidate rungs instead of the
 * shipped one — {id: settings}, weakest first (the settings are engine.js
 * TIERS rows plus a style). It is how the re-stepped ladder was searched for:
 * candidates measured against each other before any of them was shipped.
 */
const RUNGS = arg("rungs", "") ? JSON.parse(fs.readFileSync(arg("rungs", ""), "utf8")) : null;
const LEVELS = RUNGS ? Object.keys(RUNGS) : Opponents.LEVELS;
const override = JSON.parse(arg("override", "{}"));
/**
 * A rung as it is played: its engine.js row and its persona's style — the
 * ratings the dialog shows are the personas', so the personas are what play.
 */
const shipped = (id) => {
  if (RUNGS) return Object.assign({}, RUNGS[id], { style: RUNGS[id].style || "off" });
  const p = Opponents.PERSONAS.find((x) => x.level === id);
  return Object.assign({}, ChessEngine.TIERS[id], { style: p ? p.style : "off" });
};
const tierOf = (id) => Object.assign(shipped(id), override[id] || {});

/** 16 short, level book lines — the games start here, both colours each. */
const OPENINGS = [
  "e4 e5 Nf3 Nc6", "d4 d5 c4 e6", "e4 c5 Nf3 d6", "d4 Nf6 c4 g6",
  "e4 e6 d4 d5", "e4 c6 d4 d5", "c4 e5 Nc3 Nf6", "Nf3 d5 g3 Nf6",
  "e4 e5 Nf3 Nf6", "d4 Nf6 c4 e6", "e4 c5 Nc3 Nc6", "d4 d5 Nf3 Nf6",
  "e4 d6 d4 Nf6", "d4 Nf6 Nf3 d5", "c4 c5 Nc3 Nc6", "e4 e5 Bc4 Nf6",
];

// --- play ------------------------------------------------------------------

/** every pairing and how many games it gets: neighbours most, far pairs few */
function schedule() {
  const only = arg("only", "");
  const ids = only ? only.split(",") : LEVELS;
  const nAdj = Number(arg("adjacent", 40)), nNear = Number(arg("near", 16)), nFar = Number(arg("far", 6));
  const out = [];
  // --pairs=a:b[:n],c:d plays just those pairings (tuning; v8-2-plan F5:
  // ladder.yml's `pairs`, to top up the steps the fit is least sure of
  // without replaying the round-robin). n is the pairing's whole count: fit
  // replaces a pairing's totals on record with the games played for it.
  const pairs = arg("pairs", "");
  if (pairs) {
    const had = new Set();
    for (const p of pairs.split(",")) {
      // a:b[:games]; a pairing named twice is played once — in either order
      // (M1 评审: fit counts a–b and b–a as one pairing, so b:a was a second
      // batch of the same games), weaker rung first as the round-robin has it,
      // and the larger count wins
      const [x, y, n, extra] = p.split(":");
      const [a, b] = LEVELS.indexOf(x) > LEVELS.indexOf(y) ? [y, x] : [x, y];
      // a misspelt rung would otherwise be played as a rung with no settings, in every shard
      if (!LEVELS.includes(a) || !LEVELS.includes(b) || a === b || extra !== undefined || (n !== undefined && !/^[1-9]\d*$/.test(n))) {
        console.error("--pairs: " + p + " —— 应为 档位:档位[:盘数]，档位是 " + LEVELS.join(" "));
        process.exit(2);
      }
      for (let k = 0; k < (n ? Number(n) : nAdj); k++) if (!had.has(a + ":" + b + ":" + k)) { had.add(a + ":" + b + ":" + k); out.push({ a, b, k }); }
    }
    return out;
  }
  // --slow-only: just the pairings with an Elo rung in them. The rungs
  // handicapped here play a game in a fraction of a second, so their
  // pairings among themselves are run apart (--only=…) with many more games,
  // into the same directory
  const slowOnly = process.argv.includes("--slow-only");
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (slowOnly && !tierOf(ids[i]).movetime && !tierOf(ids[j]).movetime) continue;
      const gap = Math.abs(LEVELS.indexOf(ids[j]) - LEVELS.indexOf(ids[i]));
      const n = only ? nAdj : gap === 1 ? nAdj : gap === 2 ? nNear : nFar;
      for (let k = 0; k < n; k++) out.push({ a: ids[i], b: ids[j], k });
    }
  }
  return out;
}

function seedOf(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rngFrom(seed) {
  let x = seed || 1;
  return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
}

async function play() {
  if (process.argv.includes("--dry-run")) {
    const [si, sn] = arg("shard", "1/1").split("/").map(Number);
    const all = schedule();
    const per = {};
    for (const job of all) per[job.a + "–" + job.b] = (per[job.a + "–" + job.b] || 0) + 1;
    for (const [p, n] of Object.entries(per)) console.log("  " + p + "  " + n + " 盘");
    console.log(`${Object.keys(per).length} 对，共 ${all.length} 盘；分片 ${si}/${sn} 分到 ${all.filter((_, i) => i % sn === si - 1).length} 盘`);
    return;
  }
  const outDir = arg("out", null);
  if (!outDir) { console.error("--out=DIR"); process.exit(2); }
  fs.mkdirSync(outDir, { recursive: true });
  const [si, sn] = arg("shard", "1/1").split("/").map(Number);
  const file = path.join(outDir, "shard-" + si + "-of-" + sn + ".jsonl");
  // a game already in ANY file of the directory is not played again: a run
  // stopped part-way resumes with other counts or another sharding and the
  // games it has are kept, once each (fit() drops duplicates too)
  const done = new Set();
  for (const f of fs.readdirSync(outDir).filter((x) => x.endsWith(".jsonl"))) {
    for (const line of fs.readFileSync(path.join(outDir, f), "utf8").split("\n").filter(Boolean)) {
      done.add(JSON.parse(line).key);
    }
  }
  const keyOf = (job) => job.a + ":" + JSON.stringify(tierOf(job.a)) + "|" + job.b + ":" + JSON.stringify(tierOf(job.b)) + "|" + job.k;
  const todo = schedule().filter((_, i) => i % sn === si - 1).filter((job) => !done.has(keyOf(job)));
  const player = await startPlayer({ Chess, ChessEngine, ChessPersona, openNet, movePolicy, Pick });
  const started = Date.now();
  let n = 0;
  for (const job of todo) {
    const ta = tierOf(job.a), tb = tierOf(job.b);
    const key = keyOf(job);
    const aWhite = job.k % 2 === 0;
    const opening = OPENINGS[Math.floor(job.k / 2) % OPENINGS.length];
    const t0 = Date.now();
    const res = await playGame(player, aWhite ? [job.a, ta] : [job.b, tb], aWhite ? [job.b, tb] : [job.a, ta], opening,
      rngFrom(seedOf(key)));
    const scoreA = res.result === "1/2" ? 0.5 : (res.result === "1-0") === aWhite ? 1 : 0;
    const rec = { key, a: job.a, b: job.b, k: job.k, ta, tb, aWhite, opening, result: res.result, scoreA,
      how: res.how, plies: res.plies, ms: Date.now() - t0,
      nodesA: res.nodes ? res.nodes[aWhite ? "w" : "b"] : null, nodesB: res.nodes ? res.nodes[aWhite ? "b" : "w"] : null };
    fs.appendFileSync(file, JSON.stringify(rec) + "\n");
    n++;
    process.stdout.write(`\r  ${n}/${todo.length}  ${job.a}–${job.b} #${job.k}: ${res.result} (${res.how}, ${res.plies} 半着)          `);
  }
  console.log(`\n分片 ${si}/${sn}：${n} 盘，墙钟 ${((Date.now() - started) / 60000).toFixed(1)} 分钟 → ${file}`);
}

/**
 * One game. `white`/`black` are [id, tier row]. Ends by the rules, by a
 * resignation or an accepted draw offer (opponents.js), or at 300 plies as a
 * draw.
 */
async function playGame(player, white, black, opening, rng) {
  const g = new Chess();
  const fens = [g.fen()]; // 13.0 H: a Maia rung's input is the game so far
  for (const san of opening.split(" ")) { g.move(san); fens.push(g.fen()); }
  await player.newGame();
  const own = { w: [], b: [] };
  const lastOffer = { w: null, b: null };
  let plies = g.history().length;
  // v8-1-plan T1: nodes per move, per side — a movetime rung's strength is
  // the machine's speed (and on a shared machine, its load); the record says
  const searched = { w: [0, 0], b: [0, 0] };
  const nps = () => ({ w: searched.w[1] ? Math.round(searched.w[0] / searched.w[1]) : 0, b: searched.b[1] ? Math.round(searched.b[0] / searched.b[1]) : 0 });
  while (!g.game_over() && plies < 300) {
    const side = g.turn();
    const [, tier] = side === "w" ? white : black;
    const mv = await player.move(g.fen(), tier, rng, tier.style, fens);
    if (!mv) break;
    if (!g.move({ from: mv.uci.slice(0, 2), to: mv.uci.slice(2, 4), promotion: mv.uci[4] || "q" })) break;
    fens.push(g.fen());
    plies++;
    searched[side][0] += mv.nodes || 0; searched[side][1]++;
    if (mv.score != null) own[side].push(mv.score);
    if (Opponents.shouldResign(own[side])) return { result: side === "w" ? "0-1" : "1-0", how: "resign", plies, nodes: nps() };
    const half = Number(g.fen().split(" ")[4]) || 0;
    if (Opponents.shouldOfferDraw(own[side], plies, half, lastOffer[side])) {
      lastOffer[side] = plies;
      const other = side === "w" ? "b" : "w";
      const theirs = own[other].length ? own[other][own[other].length - 1] : null;
      if (Opponents.acceptsDraw(theirs)) return { result: "1/2", how: "agreed", plies, nodes: nps() };
    }
  }
  if (g.in_checkmate()) return { result: g.turn() === "w" ? "0-1" : "1-0", how: "mate", plies, nodes: nps() };
  return { result: "1/2", how: g.game_over() ? "rules" : "cap", plies, nodes: nps() };
}

// --- fit -------------------------------------------------------------------

/**
 * Bradley–Terry MLE (Elo units), with `prior` virtual draws between
 * neighbours. `pairs` are {a, b, games, scoreA}: the likelihood is linear in
 * each game's score, so a pairing's total is all the fit needs of it — which
 * is also what lets a run carry games it did not play (fit, below).
 * @returns {{R: number[], se: number[], cov: number[][]}} cov with the first rung pinned
 */
function fitBT(ids, pairs, prior, chained = ids.length) {
  const idx = Object.fromEntries(ids.map((id, i) => [id, i]));
  const obs = pairs.map((g) => ({ i: idx[g.a], j: idx[g.b], s: g.scoreA / g.games, w: g.games }));
  for (let i = 0; i + 1 < chained; i++) obs.push({ i, j: i + 1, s: 0.5, w: prior });
  const K = Math.log(10) / 400;
  const R = ids.map(() => 0);
  for (let it = 0; it < 500; it++) {
    // Newton on all but the first rating (pinned at 0)
    const n = ids.length;
    const grad = new Array(n).fill(0);
    const H = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const o of obs) {
      const p = 1 / (1 + Math.exp(-K * (R[o.i] - R[o.j])));
      const d = o.w * K * (o.s - p);
      grad[o.i] += d; grad[o.j] -= d;
      const h = o.w * K * K * p * (1 - p);
      H[o.i][o.i] += h; H[o.j][o.j] += h; H[o.i][o.j] -= h; H[o.j][o.i] -= h;
    }
    const m = n - 1;
    const A = Array.from({ length: m }, (_, r) => H[r + 1].slice(1).concat([grad[r + 1]]));
    const step = solve(A);
    let moved = 0;
    // (a step at most 200 at a time: a 24–0 pairing far from the start overshoots)
    const cut = Math.min(1, 200 / Math.max(...step.map(Math.abs), 1e-9));
    for (let r = 0; r < m; r++) { R[r + 1] += cut * step[r]; moved = Math.max(moved, Math.abs(cut * step[r])); }
    if (moved < 1e-6) {
      const inv = invert(H.slice(1).map((row) => row.slice(1)));
      const se = [0].concat(inv.map((row, r) => Math.sqrt(Math.max(0, row[r]))));
      const cov = ids.map((_, a) => ids.map((__, b) => (a && b ? inv[a - 1][b - 1] : 0)));
      return { R, se, cov };
    }
  }
  throw new Error("fit did not converge");
}
function solve(A) {
  const m = A.length;
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, r) => row[m] / row[r]);
}
function invert(M) {
  const m = M.length;
  const A = M.map((row, r) => row.concat(Array.from({ length: m }, (_, k) => (k === r ? 1 : 0))));
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    for (let k = 0; k < 2 * m; k++) A[c][k] /= d;
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r][c];
      for (let k = 0; k < 2 * m; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row) => row.slice(m));
}

/**
 * v8-1-plan T1: a game belongs to the rungs whose settings it was played
 * with, whatever they were called then — the candidates searched for with
 * --rungs had other names than the rungs that shipped. `minMs` is left out
 * of the comparison: the harness never holds a reply (ladder-player.mjs), so
 * it cannot change a game.
 */
const playKey = (row) => {
  const o = Object.assign({}, row);
  delete o.minMs;
  return JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
};

function fit() {
  const dirs = arg("in", "").split(",").filter(Boolean);
  if (!dirs.length) { console.error("--in=DIR[,DIR…]"); process.exit(2); }
  const byPlay = new Map(LEVELS.map((id) => [playKey(shipped(id)), id]));
  const loose = process.argv.includes("--loose");
  // 37.0: --old=FILE, a docs/measured.json of the ladder before — nearly every
  // rung changed at once, so nothing was left to hold the scale. The rungs of
  // the old ladder the new ones were tried against hold it instead: their
  // games join the fit (as `was:<id>`), and the scale is the least-squares
  // line through them at the ratings they had on record.
  const old = arg("old", "") ? JSON.parse(fs.readFileSync(arg("old", ""), "utf8")).ladder : null;
  const WAS = "was:";
  if (old) for (const id of LEVELS) { const k = playKey(old.settings[id]); if (!byPlay.has(k)) byPlay.set(k, WAS + id); }
  const known = (id) => LEVELS.includes(id) || (!!old && !!id && id.startsWith(WAS));
  const games = [];
  let stale = 0;
  const seen = new Set();
  for (const dir of dirs) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean)) {
      const g = JSON.parse(line);
      if (seen.has(g.key)) continue;
      seen.add(g.key);
      // a game played with settings no rung ships describes some other rung
      // (--loose: fit whatever was played, by name — tuning runs with --override)
      const a = loose ? g.a : byPlay.get(playKey(g.ta)), b = loose ? g.b : byPlay.get(playKey(g.tb));
      if (!a || !b || a === b || !known(a) || !known(b)) { stale++; continue; }
      games.push(Object.assign({}, g, { a, b }));
    }
  }
  const pairs = {};
  const pairOf = (a, b) => pairs[a + "|" + b] || pairs[b + "|" + a] || (pairs[a + "|" + b] = { a, b, games: 0, scoreA: 0, draws: 0, carried: 0 });
  const add = (p, a, games, scoreA, draws) => {
    p.games += games; p.scoreA += p.a === a ? scoreA : games - scoreA; p.draws += draws;
  };
  for (const g of games) add(pairOf(g.a, g.b), g.a, 1, g.scoreA, g.scoreA === 0.5 ? 1 : 0);
  // v8-1-plan T1: games already on record count again when both of their
  // rungs still play exactly the settings they were played with — 8.0's
  // round-robin has 2,000 games among 新手 … 扎实, which the re-stepping left
  // alone. Only their totals were recorded, and totals are all a
  // Bradley–Terry fit uses (fitBT). --fresh leaves them out.
  const prev = read().ladder;
  let carried = 0;
  if (!RUNGS && prev && prev.pairs && prev.settings && !process.argv.includes("--fresh")) {
    const same = (id) => LEVELS.includes(id) && prev.settings[id] && JSON.stringify(prev.settings[id]) === JSON.stringify(shipped(id));
    for (const q of prev.pairs) {
      if (!same(q.a) || !same(q.b)) continue;
      // a pairing played in this directory replaces its totals on record
      // rather than adding to them: fitting the same directory twice must
      // not count its games twice
      const p = pairOf(q.a, q.b);
      if (p.games) continue;
      add(p, q.a, q.games, q.scoreA, q.draws);
      p.carried += q.games;
      carried += q.games;
    }
  }
  const all = Object.values(pairs).filter((p) => p.games);
  const ids = LEVELS.filter((id) => all.some((g) => g.a === id || g.b === id));
  const were = old ? LEVELS.map((id) => WAS + id).filter((id) => all.some((g) => g.a === id || g.b === id)) : [];
  const { R, se, cov } = fitBT(ids.concat(were), all, 2, ids.length);
  // the two anchors: 初级 and 中级 on the shipped ladder; --anchors=a,b names
  // the candidates that play UCI_Elo 1320 and 1700 in a --rungs run
  // the candidates that play UCI_Elo 1320 and 1700 in a --rungs run.
  // --anchorAt=x,y gives the two anchors' ratings instead (13.0 H: 初级 and
  // 中级 play Maia now, so the scale is held by two rungs left as they were,
  // at the ratings they hold on record — --anchors=steady,hard --anchorAt=1059,1982)
  const [anA, anB] = arg("anchors", "easy,normal").split(",");
  const [atA, atB] = arg("anchorAt", "1320,1700").split(",").map(Number);
  const ai = ids.indexOf(anA), bi = ids.indexOf(anB);
  let scale = ai >= 0 && bi >= 0 ? (atB - atA) / (R[bi] - R[ai]) : 1;
  let base = ai >= 0 ? atA - scale * R[ai] : 1500;
  // 13.0 H: --anchors=kept — the scale held by every rung that plays as it
  // did when the ladder was last recorded, at the ratings on record: a
  // least-squares line through them, so re-stepping some rungs does not
  // move the rest (two fixed anchors would carry the whole ladder with
  // whatever changed between them)
  let keptIds = [];
  if (anA === "kept" && prev && prev.rating && prev.settings) {
    const from = old || prev, unwas = (id) => id.replace(WAS, "");
    const nodes = ids.filter((id) => from.rating[id] != null && from.settings[id] && playKey(from.settings[id]) === playKey(shipped(id))).concat(were);
    keptIds = nodes.map(unwas);
    if (keptIds.length >= 2) {
      const at = ids.concat(were), xs = nodes.map((id) => R[at.indexOf(id)]), ys = nodes.map((id) => from.rating[unwas(id)]);
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      scale = xs.reduce((a, x, k) => a + (x - mx) * (ys[k] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
      base = my - scale * mx;
    }
  }
  const rating = Object.fromEntries(ids.map((id, i) => [id, Math.round(base + scale * R[i])]));
  const ratingSe = Object.fromEntries(ids.map((id, i) => [id, Math.round(scale * se[i])]));
  const pct = (d) => 100 / (1 + Math.pow(10, -d / 400));
  const r1 = (x) => Math.round(x * 10) / 10;
  const adjacent = [];
  let bad = 0;
  console.log("\n档位          原始 Elo   标定分  ±   对下一档：直接对局（95% 区间）/ 拟合（95% 区间）");
  for (let i = 0; i < ids.length; i++) {
    let line = "  " + ids[i].padEnd(11) + String(Math.round(R[i])).padStart(8) + String(rating[ids[i]]).padStart(9) +
      String(ratingSe[ids[i]]).padStart(5);
    if (i > 0) {
      const lo = ids[i - 1], hi = ids[i];
      const p = pairs[lo + "|" + hi] || pairs[hi + "|" + lo];
      // the upper rung's head-to-head score and its spread: each game scores
      // 1, ½ or 0, so the standard error is the sample's over √n
      let h2h = null, h2hCi = null;
      if (p && p.games) {
        const up = p.a === hi ? p.scoreA : p.games - p.scoreA;
        const wins = up - p.draws / 2, m = up / p.games;
        const v = (wins * (1 - m) ** 2 + p.draws * (0.5 - m) ** 2 + (p.games - wins - p.draws) * m * m) / p.games;
        const h = 1.96 * Math.sqrt(v / p.games);
        h2h = m * 100; h2hCi = [r1(Math.max(0, m - h) * 100), r1(Math.min(1, m + h) * 100)];
      }
      // the fitted step and its spread: a difference of two ratings, with
      // their covariance — every game on the ladder informs it, not only these two's
      const d = R[i] - R[i - 1];
      const sd = Math.sqrt(Math.max(0, cov[i][i] + cov[i - 1][i - 1] - 2 * cov[i][i - 1]));
      const fitPct = pct(d);
      const fitCi = [r1(pct(d - 1.96 * sd)), r1(pct(d + 1.96 * sd))];
      adjacent.push({ lower: lo, upper: hi, games: p ? p.games : 0, h2hPct: h2h == null ? null : r1(h2h), h2hCi,
        fitPct: r1(fitPct), fitCi });
      line += `   ${hi} 对 ${lo}: ${h2h == null ? "—" : h2h.toFixed(1) + "%（" + h2hCi.join("–") + "）"} / ${fitPct.toFixed(1)}%（${fitCi.join("–")}），${p ? p.games : 0} 盘`;
      if (!(fitPct >= 60 && (hi === "extreme" || fitPct <= 75))) bad++; // (37.0: 全力 is not a person's rung: only above the last)
    }
    console.log(line);
  }
  const monotone = ids.every((id, i) => i === 0 || R[i] > R[i - 1]);
  const hours = games.reduce((a, g) => a + g.ms, 0) / 3600000;
  console.log(`\n${games.length} 盘新对局（引擎 ${hours.toFixed(2)} 小时）+ ${carried} 盘沿用；${stale} 盘的设置已不是 engine.js 的，未计入；${keptIds.length ? "定标 " + keptIds.length + " 个没变的档（最小二乘）" : "两锚 " + anA + " " + atA + " / " + anB + " " + atB}，原始尺度 ×${scale.toFixed(3)}`);
  // a movetime rung is as strong as the machine is fast: what it searched here
  const npm = {};
  for (const id of ids.filter((x) => shipped(x).movetime)) {
    const per = games.flatMap((g) => (g.a === id && g.nodesA ? [g.nodesA] : g.b === id && g.nodesB ? [g.nodesB] : [])).sort((a, b) => a - b);
    if (per.length) npm[id] = per[Math.floor(per.length / 2)];
  }
  if (Object.keys(npm).length) console.log("按时间搜索的档每步节点数（中位）：" + JSON.stringify(npm));
  console.log((monotone ? "ok" : "FAIL") + ": 阶梯单调");
  console.log((bad ? "FAIL" : "ok") + `: 相邻两档强者的拟合得分都在 60–75%，到「全力」的一级只要求 ≥ 60%（${adjacent.length - bad}/${adjacent.length}）`);
  if (RECORDING) {
    record("ladder", {
      what: "所有档位循环对下（node 里的 Stockfish 19 lite，engine.js 的档位设置与取子规则，opponents.js 的认输与提和），" +
        "Bradley–Terry 极大似然拟合（相邻两档各加 2 盘虚拟和棋作先验）；" + (keptIds.length ? "13.0 起以设置没变的各档（anchor.kept）在上次记录里的分数做最小二乘定标，" : "以初级 = 1320、中级 = 1700 两点定标；") +
        "设置没变的档位之间，上一次记录的对局照算（carried）。区间是 95%：直接对局按每盘得分的样本方差，拟合按两档等级分之差的协方差",
      script: "scripts/test-ladder.mjs play --shard=i/n … ; scripts/test-ladder.mjs fit --record",
      games: games.length + carried,
      played: games.length,
      carried,
      engineHours: Math.round(hours * 100) / 100,
      nodesPerMove: npm,
      scale: Math.round(scale * 1000) / 1000,
      anchor: keptIds.length ? Object.assign({ kept: keptIds }, old ? { ladderBefore: true } : null) : { [anA]: atA, [anB]: atB },
      rating, ratingSe,
      raw: Object.fromEntries(ids.map((id, i) => [id, Math.round(R[i])])),
      adjacent,
      monotone,
      pairs: all.map((p) => ({ a: p.a, b: p.b, games: p.games, scoreA: p.scoreA, draws: p.draws, carried: p.carried })),
      settings: Object.fromEntries(ids.map((id) => [id, shipped(id)])),
    });
  }
  process.exit(monotone && !bad ? 0 : 1);
}

if (MODE === "play") await play().then(() => process.exit(0));
else if (MODE === "fit") fit();
else { console.error("用法: test-ladder.mjs play|fit …"); process.exit(2); }
