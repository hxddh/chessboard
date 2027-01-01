/**
 * `npm run test:static`, in parallel (18.0 E).
 *
 * Through 17.0 the script was 24 files chained with `&&`: 227 s on a
 * four-core machine, one test at a time, while README said 秒级. Each file
 * is its own process with its own temp dirs, so they run side by side —
 * with one exception: test-chess builds the bundle and writes it
 * (test/first-paint.mjs), so it runs first and alone, and nothing reads a
 * bundle half written. Each file's output is printed whole, in the order
 * of the list, once it is done; the run fails if any file fails.
 *
 * 42.1: each file writes to a file, and this ends by running out, not by
 * process.exit: a pipe is written in the background on macOS, and a red run
 * there ended in the middle of the first file's lines, before the name of the
 * one that failed.
 *
 *   node scripts/run-static.mjs            (JOBS=n to set the width)
 */
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let LOGS = ""; // where each file's output goes while it runs (main)
const FIRST = "test-chess.mjs";
const REST = ["test-pgn.mjs", "test-learning.mjs", "test-review-load.mjs", "test-coach-human.mjs", "test-library.mjs", "test-library-db.mjs", "test-library-local.mjs",
  "test-explorer.mjs", "test-sync.mjs", "test-brand.mjs", "test-progress-metrics.mjs", "test-persist.mjs",
  "test-repertoire.mjs", "test-rep-book.mjs", "test-eco.mjs", "test-review-winpct.mjs", "test-explain.mjs",
  "test-classics.mjs", "test-endgames.mjs", "test-lessons-adv.mjs", "test-engine.mjs", "test-human.mjs",
  "test-deps.mjs", "test-sdk-diff.mjs", "manifest-check.mjs", "test-coach-live.mjs", "test-copy-menu.mjs", "test-positional.mjs", "test-review-export.mjs", "test-deeplink.mjs", "test-loops.mjs", "test-lesson-choice.mjs", "test-longrun.mjs"];
export const STATIC_FILES = [FIRST, ...REST];

function run(file) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const log = path.join(LOGS, file + ".log"), fd = fs.openSync(log, "w");
    const p = spawn(process.execPath, [path.join(HERE, file)], { stdio: ["ignore", fd, fd] });
    p.on("close", (code, signal) => { fs.closeSync(fd); resolve({ file, code: signal || code, out: fs.readFileSync(log, "utf8"), s: (Date.now() - t0) / 1000 }); });
  });
}

async function main() {
  const t0 = Date.now();
  LOGS = fs.mkdtempSync(path.join(os.tmpdir(), "chess-static-"));
  const results = [await run(FIRST)];
  const width = Math.max(1, Number(process.env.JOBS) || os.availableParallelism?.() || os.cpus().length);
  const queue = REST.slice(), done = new Map();
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
    while (queue.length) { const f = queue.shift(); done.set(f, await run(f)); }
  }));
  for (const f of REST) results.push(done.get(f));
  for (const r of results) {
    process.stdout.write("\n== " + r.file + " (" + r.s.toFixed(1) + " s, exit " + r.code + ")\n" + r.out);
  }
  const bad = results.filter((r) => r.code !== 0);
  console.log("\n" + results.length + " files, " + ((Date.now() - t0) / 1000).toFixed(0) + " s" +
    (bad.length ? " — failed: " + bad.map((r) => r.file).join(", ") : " — all passed"));
  for (const r of bad) console.log("  " + r.file + " (exit " + r.code + "):\n" + (r.out.split("\n").filter((l) => /^\s*(FAIL|not ok|✗)/.test(l)).slice(0, 20).join("\n") || r.out.slice(-2000)));
  fs.rmSync(LOGS, { recursive: true, force: true });
  process.exitCode = bad.length ? 1 : 0;
}

if (import.meta.url === "file://" + process.argv[1] || process.argv[1] && process.argv[1].endsWith("run-static.mjs")) main();
