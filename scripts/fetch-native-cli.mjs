#!/usr/bin/env node
/**
 * fetch-native-cli.mjs — the one thing the build workflows still take from
 * npm (26.0 B): the prebuilt `native` binary that `native package` is.
 *
 * The SDK the app compiles is vendored (third_party/native-sdk), and that is
 * all `zig build` needs. Packaging — the .app's Info.plist, icons, document
 * types and ad-hoc signature, the Windows folder with WebView2Loader.dll — is
 * the CLI's, and its binary ships only in the per-platform packages
 * @native-sdk/cli-<os>-<arch> (one file each, ~3.5 MB). Until 25.4 every
 * build ran `npm install -g @native-sdk/cli`: the 41 MB package, its
 * dependencies and its install script, 3–4 minutes on Windows, resolved
 * through a dist-tag-shaped input. Now one tarball is fetched from the
 * registry by exact URL, checked against the integrity pinned below, and the
 * binary taken out of it — no npm, no install script, nothing else run.
 * `native package` is pointed at the vendored SDK (NATIVE_SDK_PATH) for the
 * files it copies.
 *
 *   node scripts/fetch-native-cli.mjs [--dest dir] [--tarball file] [--platform darwin-arm64]
 *
 *   --dest      where bin/native(.exe) goes (default .native-cli)
 *   --tarball   a tarball already on disk instead of the registry's (it is
 *               checked against the same integrity)
 *   --platform  one of the keys below (default: this machine's)
 *
 * Prints the bin directory; on GitHub Actions also appends it to
 * $GITHUB_PATH and sets NATIVE_SDK_PATH in $GITHUB_ENV.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The version the vendored SDK is (third_party/native-sdk/package.json; scripts/test-deps.mjs holds them equal). */
export const NATIVE_CLI_VERSION = "0.11.1";
/** npm's `dist.integrity` of each @native-sdk/cli-<key>@NATIVE_CLI_VERSION tarball (npm view …). */
export const NATIVE_CLI_INTEGRITY = {
  "darwin-arm64": "sha512-GLAxoYUzAkmUSMheg+NFiMz9ZBk3PUXtiLELAjvAQOnPusBy6kOJ/mxDgmHxw5sUPeeF5R08X85E9XRIgW+m+Q==",
  "darwin-x64": "sha512-yrBo25QVSnwS3wdr/x1qbH8OKABsBfAIX8GBkv33YJEv+evXmnEwS5kzsgf3KnTNfCQ3H9qVcjOdNkRbcVAHVA==",
  "win32-x64": "sha512-GXHL2VNlLlIujntcFdQui89O3uCXPDpDEGu+HhbaXciyAkb/CXff/BYI6tx/nvoEVQxvzhZSiXjdpZSQu3AnZA==",
  "linux-x64-gnu": "sha512-UdDquM/B28JNUgcbH4AuiyRker82IdSdTRuDGHfAklrop/pDqCG2VexQOskg44Fkw8uS1qr5jCUsM3vTEps8rg==",
};

export function platformKey(platform = process.platform, arch = process.arch) {
  const a = arch === "arm64" ? "arm64" : arch === "x64" ? "x64" : arch;
  return platform === "linux" ? "linux-" + a + "-gnu" : platform + "-" + a;
}

export function tarballUrl(key) {
  return "https://registry.npmjs.org/@native-sdk/cli-" + key + "/-/cli-" + key + "-" + NATIVE_CLI_VERSION + ".tgz";
}

/** npm's "sha512-<base64>" of `bytes`. */
export function integrityOf(bytes) {
  return "sha512-" + crypto.createHash("sha512").update(bytes).digest("base64");
}

/** One file out of a gzipped tar, by its path in the archive; null when it is not there. */
export function fileFromTgz(tgz, want) {
  const tar = zlib.gunzipSync(tgz);
  for (let at = 0; at + 512 <= tar.length;) {
    const head = tar.subarray(at, at + 512);
    if (head.every((b) => b === 0)) break;
    const str = (from, len) => head.subarray(from, from + len).toString("utf8").replace(/\0.*$/s, "");
    const prefix = str(345, 155);
    const name = (prefix ? prefix + "/" : "") + str(0, 100);
    const size = parseInt(str(124, 12).trim() || "0", 8);
    const type = String.fromCharCode(head[156] || 48);
    const body = at + 512;
    if ((type === "0" || type === "\0") && name === want) return tar.subarray(body, body + size);
    at = body + Math.ceil(size / 512) * 512;
  }
  return null;
}

async function main(argv) {
  const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const key = opt("--platform") || platformKey();
  const want = NATIVE_CLI_INTEGRITY[key];
  if (!want) throw new Error("no pinned native CLI for " + key + " (" + Object.keys(NATIVE_CLI_INTEGRITY).join(", ") + ")");
  let tgz;
  if (opt("--tarball")) tgz = fs.readFileSync(opt("--tarball"));
  else {
    const res = await fetch(tarballUrl(key));
    if (!res.ok) throw new Error(tarballUrl(key) + ": HTTP " + res.status);
    tgz = Buffer.from(await res.arrayBuffer());
  }
  const got = integrityOf(tgz);
  if (got !== want) throw new Error("@native-sdk/cli-" + key + "@" + NATIVE_CLI_VERSION + ": integrity " + got + ", pinned " + want);
  const exe = key.startsWith("win32") ? "native.exe" : "native";
  const bin = fileFromTgz(tgz, "package/bin/" + exe);
  if (!bin || !bin.length) throw new Error("no package/bin/" + exe + " in the tarball");
  const dir = path.resolve(opt("--dest") || path.join(ROOT, ".native-cli"), "bin");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, exe), bin, { mode: 0o755 });
  console.log(dir);
  if (process.env.GITHUB_PATH) fs.appendFileSync(process.env.GITHUB_PATH, dir + "\n");
  if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, "NATIVE_SDK_PATH=" + path.join(ROOT, "third_party", "native-sdk") + "\n");
  console.error("@native-sdk/cli-" + key + "@" + NATIVE_CLI_VERSION + " (" + want.slice(0, 19) + "…): " + bin.length + " bytes → " + path.join(dir, exe));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error("FAIL: " + e.message); process.exit(1); });
}
