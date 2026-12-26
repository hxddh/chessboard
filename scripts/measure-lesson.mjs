/**
 * 38.0: is the one move a review is about a move its player could have found?
 *
 * Reviews whole rated Lichess games the way the app does — every position, its
 * tags, its candidates — and writes down, for each `?` and `??` of one player,
 * what the choice needs: what it cost, whether explain.js has a reason, how
 * many people 400 points above would play the best move, and how many at the
 * player's own level play the best one and the one that was played (Maia-3).
 * scripts/test-lesson-choice.mjs holds the rule (review-grade.js oneThing) to
 * the rows, without an engine.
 *
 *   node scripts/measure-scale.mjs --sample=2026-09 --per=60 --whole --out=games.json
 *   node scripts/measure-lesson.mjs --in=games.json --shard=1/2 --out=rows.1.jsonl
 *   node scripts/measure-lesson.mjs --rows=rows.1.jsonl,rows.2.jsonl --record=2026-09
 */
import fs from "fs";
import path from "path";
import { loadAppModules, ROOT } from "./lib/app-module.mjs";
import { netFiles } from "./lib/human-net.mjs";
import { engine } from "./measure-scale.mjs";

const arg = (name, dflt) => { const a = process.argv.find((x) => x.startsWith("--" + name + "=")); return a ? a.slice(name.length + 3) : dflt; };
const FIXTURE = path.join(ROOT, "scripts/fixtures/lesson-choice.json");
const NODES = 150000;

const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/review.js", "src/web/js/explain.js", "src/web/js/human/maia-net.js"]);
const { Chess, ChessReview, ChessExplain, openNet, movePolicy } = ctx;

async function run(file, out) {
  const [i, n] = arg("shard", "1/1").split("/").map(Number);
  const net = openNet(netFiles()), { line } = await engine();
  const had = new Set(fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
  const { bands } = JSON.parse(fs.readFileSync(file, "utf8"));
  const ids = Object.keys(bands).filter((b) => b >= 700 && b <= 1900);
  const todo = [];
  for (let k = 0; ids.some((b) => k < bands[b].length); k++) for (const b of ids) if (bands[b][k] && k % n === i - 1 && !had.has(b + "|" + k)) todo.push([Number(b), k]);
  for (const [b, k] of todo) {
    const g = bands[b][k], c = new Chess(), fens = [c.fen()], sans = [], ucis = [];
    for (const s of g.sans.split(" ")) { const m = c.move(s); if (!m) break; sans.push(m.san); ucis.push(m.from + m.to + (m.promotion || "")); fens.push(c.fen()); }
    const scalars = [], bests = [], pvs = [];
    for (const fen of fens) {
      const at = new Chess(fen), white = at.turn() === "w";
      if (!at.moves().length) { scalars.push(at.in_checkmate() ? (white ? -100000 : 100000) : 0); bests.push(null); pvs.push(""); continue; }
      const r = await line(fen, NODES), pv = [];
      for (const u of r.pv) { const m = at.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; pv.push(m.san); }
      scalars.push(white ? r.score : -r.score); bests.push(pv[0] || null); pvs.push(pv.join(" "));
    }
    const pass = { fens, sans, bests, scalars, pvs }, rows = [];
    sans.forEach((san, p) => {
      const side = fens[p].split(" ")[1];
      if (side !== g.side || san === bests[p] || !bests[p]) return;
      const swing = ChessReview.winPctDrop(scalars[p], scalars[p + 1], side), tag = ChessReview.classifyByWinPct(swing);
      if (tag !== "?" && tag !== "??") return;
      const at = new Chess(fens[p]), legal = at.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
      const m = at.move(bests[p]), best = m.from + m.to + (m.promotion || ""), h = fens.slice(Math.max(0, p - 7), p + 1);
      const at_ = (elo) => { const pol = movePolicy(net, h, legal, elo); return (u) => Math.round(1000 * ((pol.find((r) => r.uci === u) || {}).p || 0)) / 1000; };
      const own = at_(b), up = at_(b + 400);
      rows.push([p, tag, Math.round(swing * 10) / 10, ChessExplain.hasReason(pass, p, Chess) ? 1 : 0, up(best), own(best), own(ucis[p])]);
    });
    fs.appendFileSync(out, JSON.stringify({ id: b + "|" + k, rows }) + "\n");
  }
  console.log("done", todo.length);
  process.exit();
}

if (arg("in", "")) await run(arg("in", ""), arg("out", ""));
else if (arg("rows", "") && arg("record", "")) {
  const games = arg("rows", "").split(",").flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))).filter((g) => g.rows.length);
  const was = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, "utf8")).sets : {};
  was[arg("record", "")] = games.map((g) => [Number(g.id.split("|")[0]), g.rows]);
  fs.writeFileSync(FIXTURE, JSON.stringify({ _: "38.0: the ? and ?? of one player in rated Lichess games (CC0), by scripts/measure-lesson.mjs: [band, [[ply, tag, win % lost, has a reason, best at band + 400, best at the band, played at the band]]], the shares from Maia-3.", sets: was }) + "\n");
  console.log(games.length, "games recorded");
}
