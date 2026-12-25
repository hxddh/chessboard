/**
 * src/human-net/net.c → src/human-net/net.wasm (37.0).
 *
 *   node scripts/build-human-net.mjs [path/to/zig]
 *
 * Run by hand when net.c changes; the .wasm is committed, as Stockfish's is,
 * so a checkout needs no C compiler. net.json beside it says which source
 * the .wasm came from, and test-human.mjs fails when they part.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "human-net");
const zig = process.argv[2] || "zig";
const at = (f) => path.join(dir, f);
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(at(f))).digest("hex");
const flags = ["-target", "wasm32-freestanding", "-O3", "-ffast-math", "-msimd128", "-nostdlib", "-Wl,--no-entry", "-Wl,--strip-all"];
execFileSync(zig, ["cc", ...flags, "net.c", "-o", "net.wasm"], { cwd: dir, stdio: "inherit" });
const version = execFileSync(zig, ["version"]).toString().trim();
fs.writeFileSync(at("net.json"), JSON.stringify({ source: sha("net.c"), wasm: sha("net.wasm"), zig: version, flags: flags.join(" ") }, null, 2) + "\n");
console.log("net.wasm", fs.statSync(at("net.wasm")).size, "bytes, zig", version);
