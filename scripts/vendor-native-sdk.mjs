#!/usr/bin/env node
/**
 * vendor-native-sdk.mjs — copy the Native SDK files this app builds from out
 * of an unpacked @native-sdk/cli package into third_party/native-sdk, and
 * write their SHA256SUMS (26.0 B, review-25.4-and-v26-plan §3.1).
 *
 *   npm pack @native-sdk/cli@<version>      # in an empty scratch directory
 *   tar -xzf native-sdk-cli-<version>.tgz   # → package/
 *   node scripts/vendor-native-sdk.mjs <scratch>/package
 *
 * Nothing in the package is run: files are read and copied. What is copied:
 *
 *   - every Zig module root build.zig names (externalModule / nativeSdkPath
 *     "….zig") and every platform source it compiles (nativeSdkPath
 *     "src/platform/…"), with everything they reach by @import / @embedFile
 *     and #include / #import "…" — the whole closure, test files included:
 *     Zig resolves a module's imports whether or not the code is reached;
 *   - the files our forks are diffed against (docs/sdk-fork.json `files`)
 *     and the ones manifest-check.mjs --sdk reads (build/app.zig,
 *     schemas/app.schema.json) — as they are: they are read, not built, so
 *     what they import is not followed;
 *   - the Windows application manifest build.zig embeds and the WebView2
 *     SDK under third_party/webview2 (headers, loaders, licence);
 *   - LICENSE and package.json (the version sdk-diff reads).
 *
 * third_party/native-sdk is replaced whole, except its README.md, which says
 * the version and the package's integrity and is updated by hand.
 * scripts/test-sdk-diff.mjs holds the copy to SHA256SUMS.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEST = path.join(ROOT, "third_party", "native-sdk");

const pkg = process.argv[2];
if (!pkg || !fs.existsSync(path.join(pkg, "package.json"))) {
  console.error("usage: node scripts/vendor-native-sdk.mjs <unpacked @native-sdk/cli package dir>");
  process.exit(2);
}

const build = fs.readFileSync(path.join(ROOT, "build.zig"), "utf8");
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "sdk-fork.json"), "utf8"));
const roots = new Set([
  ...[...build.matchAll(/externalModule\([^)]*"([^"]+\.zig)"\)/g)].map((m) => m[1]),
  ...[...build.matchAll(/nativeSdkPath\(b, native_sdk_path, "([^"]+)"\)/g)].map((m) => m[1]).filter((p) => /^src\/.*\.(zig|c|m|mm|cpp|h)$/.test(p)),
]);
// read, not built: copied as they are, what they import is not followed
const fixed = [
  "LICENSE", "package.json", "build/app.zig", "schemas/app.schema.json", "assets/native-sdk.manifest",
  ...registry.files.map((f) => f.upstream),
];
const webview2 = [];
(function walk(rel) {
  for (const e of fs.readdirSync(path.join(pkg, rel), { withFileTypes: true })) {
    const r = rel + "/" + e.name;
    if (e.isDirectory()) walk(r); else webview2.push(r);
  }
})("third_party/webview2");

/** The closure of `entries` under `pkg`: files reached by import, embed or quoted include. */
function closure(entries) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    const abs = path.join(pkg, rel);
    // a quoted include of a header that lives elsewhere (CEF's): not ours to copy
    if (!fs.existsSync(abs)) continue;
    seen.add(rel);
    const ext = path.extname(rel);
    const dir = path.posix.dirname(rel);
    if (ext === ".zig" || ext === ".zon") {
      const text = fs.readFileSync(abs, "utf8");
      for (const m of text.matchAll(/@(import|embedFile)\(\s*"([^"]+)"\s*\)/g)) {
        // a named module (std, geometry, …) is not a path
        if (m[1] === "import" && !/\.(zig|zon)$/.test(m[2])) continue;
        queue.push(path.posix.normalize(path.posix.join(dir, m[2])));
      }
      // a computed embed — @embedFile("icons/" ++ name ++ ".svg") — names a
      // directory, not a file: take all of it (26.0: the canvas icons were
      // missed by the literal-only match and the Zig build could not find them)
      for (const m of text.matchAll(/@embedFile\(\s*"([^"\\]*\/)"\s*\+\+/g)) {
        const sub = path.posix.normalize(path.posix.join(dir, m[1]));
        const absDir = path.join(pkg, sub);
        if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) continue;
        for (const f of fs.readdirSync(absDir)) if (fs.statSync(path.join(absDir, f)).isFile()) queue.push(path.posix.join(sub, f));
      }
    } else if ([".c", ".m", ".mm", ".cpp", ".h", ".hpp"].includes(ext)) {
      const text = fs.readFileSync(abs, "utf8");
      for (const m of text.matchAll(/#\s*(?:include|import)\s+"([^"]+)"/g)) queue.push(path.posix.normalize(path.posix.join(dir, m[1])));
    }
  }
  return seen;
}

const files = [...new Set([...closure(roots), ...fixed, ...webview2])].sort();
for (const f of files) if (!fs.existsSync(path.join(pkg, f))) { console.error("missing in the package: " + f); process.exit(1); }

const readme = fs.existsSync(path.join(DEST, "README.md")) ? fs.readFileSync(path.join(DEST, "README.md")) : null;
fs.rmSync(DEST, { recursive: true, force: true });
let bytes = 0;
const sums = [];
for (const f of files) {
  const data = fs.readFileSync(path.join(pkg, f));
  fs.mkdirSync(path.dirname(path.join(DEST, f)), { recursive: true });
  fs.writeFileSync(path.join(DEST, f), data);
  bytes += data.length;
  sums.push(crypto.createHash("sha256").update(data).digest("hex") + "  " + f);
}
fs.writeFileSync(path.join(DEST, "SHA256SUMS"), sums.join("\n") + "\n");
if (readme) fs.writeFileSync(path.join(DEST, "README.md"), readme);
const version = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version;
console.log(`third_party/native-sdk: @native-sdk/cli ${version}, ${files.length} files, ${bytes} bytes` + (readme ? "" : " — write its README.md"));
