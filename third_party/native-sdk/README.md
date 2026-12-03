# Native SDK 0.11.1 (vendored)

The native shell's framework: the part of the Native SDK
(<https://github.com/vercel-labs/native>) this app compiles, unchanged, from
the npm package `@native-sdk/cli` **0.11.1** (published 2026-11-09, the last
release of the WebView line; the `next` line, 0.20, has no WebView and runs
no WebAssembly — `docs/review-25.4-and-v26-plan.md` §3.1). Apache-2.0, the
package's `LICENSE`, copied here.

| | |
|---|---|
| tarball | `https://registry.npmjs.org/@native-sdk/cli/-/cli-0.11.1.tgz` |
| integrity | `sha512-p13FlpfexAU0VIXuEtfTs9rg0PHDSNU/0+NCrjs26+V+QOAcHL99EM5nb1zi/ccNN6FxaARcpY1UlROVwhoZmg==` |
| shasum (sha1) | `42b065a4e15f97dac0a4033eeabb5d1468b1b8cd` |
| vendored | 2026-12-03 (26.0 B), 534 files, 23,552,744 bytes (+ this README and `SHA256SUMS`) |

Since 26.0 the builds compile this copy (`build.zig`'s
`default_native_sdk_path`; `-Dnative-sdk-path` still points a build at another
checkout) and no workflow downloads the SDK from npm to build it.

## What is here, and what is not

`scripts/vendor-native-sdk.mjs` chose the files, by rule, from the unpacked
package:

- every Zig module root `build.zig` names and every platform source it
  compiles (`src/platform/{macos,windows,linux}/…`), with everything they reach
  by `@import` / `@embedFile` / `#include "…"` — test files included, since Zig
  resolves a module's imports whether or not the code that names them runs;
- the upstream files our forks are diffed against (`docs/sdk-fork.json`) and
  those `scripts/manifest-check.mjs --sdk` reads: `src/app_runner/root.zig`,
  `src/app_runner/window_placement.zig`, `src/platform/windows/webview2_host.cpp`,
  `build/app.zig`, `schemas/app.schema.json`;
- `assets/native-sdk.manifest` (embedded in the Windows exe, B09) and
  `third_party/webview2/` — the WebView2 SDK 1.0.2903.40 header and
  `WebView2Loader.dll` for x64 / arm64, under their own BSD-style
  `LICENSE.txt` (its README says where they came from). The header has
  `ICoreWebView2Settings9` (`IsNonClientRegionSupportEnabled`, 26.0 C);
- `LICENSE` and `package.json` (the version `scripts/sdk-diff.mjs` reads).

Not here: the `native` CLI's prebuilt binary (it ships in the per-platform
packages `@native-sdk/cli-<os>-<arch>`, not in this one — the build workflows
fetch the one they need, pinned by its integrity, for `native package`
only), its TypeScript tooling (`packages/`, `tools/`), SQLite, the iOS and
Android hosts, the docs and the skills. The CEF host sources are here because
`build.zig` names them; CEF itself is not (`-Dweb-engine=chromium` is not
used).

## Never edit these files

They are the upstream. Every change the app makes to the shell lives in a
fork outside this directory — `src/runner.zig`, `build.zig`,
`src/window_placement.zig`, `src/native/webview2_host.cpp` — registered in
`docs/sdk-fork.json`, explained in `docs/sdk-fork-notes.md`, and diffed
against this copy by `node scripts/sdk-diff.mjs` (no arguments needed).
`scripts/test-sdk-diff.mjs` (`test:static`) checks every file here against
`SHA256SUMS` and that nothing unlisted was added.

## Updating

1. In an empty scratch directory: `npm pack @native-sdk/cli@<version>`, then
   `tar -xzf native-sdk-cli-<version>.tgz`. Nothing in it is run.
2. `node scripts/vendor-native-sdk.mjs <scratch>/package` — replaces this
   directory (keeping this README) and writes `SHA256SUMS`.
3. Update the table above (version, integrity and shasum from
   `npm view @native-sdk/cli@<version> dist`, the counts the script printed).
4. `node scripts/sdk-diff.mjs` and follow `docs/sdk-fork-notes.md` 「升 SDK 的做法」
   until it is silent; `docs/sdk-fork.json`'s `sdk` becomes the new version.
5. The pinned CLI binary in the workflows (`NATIVE_CLI_*`) moves with it.
