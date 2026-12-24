/**
 * 30.0: the live coach's own bookkeeping (game-controller.js), with no engine.
 *
 * Run: node scripts/test-coach-live.mjs
 */
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";
import { compileModuleSync } from "./bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(compileModuleSync(path.join(root, "src/web/js/game-controller.js")), ctx, { filename: "game-controller.js" });
vm.runInContext(compileModuleSync(path.join(root, "src/web/js/play-coach.js")), ctx, { filename: "play-coach.js" });
for (const f of ["chess.js", "motif.js"]) vm.runInContext(compileModuleSync(path.join(root, "src/web/js", f)), ctx, { filename: f });
const { makeCoachCache } = ctx;
const hintReason = (...a) => ctx.hintReason({ Chess: ctx.Chess, lineMotif: ctx.lineMotif, mateMotif: ctx.mateMotif }, ...a);

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}

// through 29.0 the 201st entry cleared all 200: the position just judged went too
{
  const c = makeCoachCache(3);
  c.set("a", 1); c.set("b", 2); c.set("c", 3);
  c.get("a");              // a is fresh again
  c.set("d", 4);           // b, the least recently used, goes
  assert(c.size === 3, "30.0 coach cache: full is full, never emptied (" + c.size + ")");
  assert(c.get("b") === undefined, "…the least recently used entry is the one evicted");
  assert(c.get("a") === 1 && c.get("c") === 3 && c.get("d") === 4, "…and the rest, the one just read included, stay");
  c.set("c", 30);
  assert(c.get("c") === 30 && c.size === 3, "…a set on a held key replaces it in place");
}

// the hint's 「躲开」 reason: the new square is safe when the piece is not lost there
{
  const t = (k) => k, tf = (k, a) => k + ":" + a.join();
  const guarded = hintReason("2q1k3/8/3p4/4N3/8/1P6/8/4K3 w - - 0 1", "e5c4", [], t, tf);
  assert(guarded.first === "hint.save",
    "30.0 hint: a knight escaping to a square the queen hits but a pawn guards is 「躲开」 (" + guarded.first + ")");
  const loose = hintReason("2q1k3/8/3p4/4N3/8/8/8/4K3 w - - 0 1", "e5c4", [], t, tf);
  assert(loose.first !== "hint.save", "…and an unguarded one the queen takes is not (" + loose.first + ")");
  const under = hintReason("8/1P6/8/8/8/8/k7/4K3 w - - 0 1", "b7b8n", ["b7b8n"], t, tf);
  assert(typeof under.first === "string", "…an underpromotion's UCI is read whole (b7b8n), no throw");
}

if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("coach-live: all passed");
