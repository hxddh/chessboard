/** Maia-3's two files as the app ships them, for the scripts that run it in node. */
import fs from "fs";
import path from "path";
import { ROOT } from "./app-module.mjs";

export const WEIGHTS = path.join(ROOT, "third_party/maia3/maia3-5m.q8.bin");
export const WASM = path.join(ROOT, "src/human-net/net.wasm");
export const netFiles = () => ({ wasm: new Uint8Array(fs.readFileSync(WASM)), weights: new Uint8Array(fs.readFileSync(WEIGHTS)) });
