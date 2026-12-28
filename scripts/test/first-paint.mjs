/**
 * The on-demand chunks stay out of the first-paint bundle, and its budget.
 *
 * Part of scripts/test-chess.mjs, which runs every module here in order.
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { compileModuleSync, CHUNKS, build, bundleMap, BUNDLE_BUDGET } from "../bundle.mjs";
import { assert, root, loadModule } from "./harness.mjs";

export async function run() {
  // --- 6.1: the on-demand chunks stay out of the first-paint bundle ----------
  //
  // The whole point of CHUNKS is that index.html does not parse them before the
  // board appears. One stray `import "./eco.js"` anywhere in app.js's graph and
  // esbuild pulls the whole table back in, the bundle silently grows by a third
  // and nothing else notices. And a chunk that is built but not packaged is an
  // app whose opening names never appear, so the dist list is checked too.
  {
    // Build first: bundle.js and the chunks are generated and gitignored, so a
    // fresh checkout (CI) has neither, and this block reads both. compileModuleSync
    // elsewhere in this file compiles single modules, which does not produce them.
    const shipped = await build({ write: true });
    // 40.0: what ships has short local names; what is in it is asked of the same graph with its names kept
    const bundleSrc = await build({ write: false, names: true });
    const syncSrc = fs.readFileSync(path.join(root, "scripts/sync-dist.mjs"), "utf8");
    for (const c of CHUNKS) {
      const out = path.join(root, c.out);
      assert(fs.existsSync(out), c.out + " is built alongside the bundle");
      const chunkSrc = fs.readFileSync(out, "utf8");
      assert(new RegExp("window\\[k\\]").test(chunkSrc) || chunkSrc.includes(c.global),
        c.out + " puts " + c.global + " on the window");
      // the table's own bulk must not be in the bundle: compare a distinctive
      // slice of the chunk against the bundle rather than trusting a name.
      // (Not for the boot chunk: it is the plan lazy-content.js also gives the
      // bundle, and it is a few hundred bytes of code rather than a payload.)
      if (c.boot) continue;
      // 30.0: three slices (¼, ½, ¾), and the chunk is inside the bundle only
      // if all three are. One slice at ½ landed on chunk-io.js's list of
      // borrowed names — the same list the bundle passes in at the call site —
      // and read a shared signature as a copied payload. A chunk that really
      // is bundled again carries every one of its slices.
      const probes = [0.25, 0.5, 0.75].map((f) => chunkSrc.slice(Math.floor(chunkSrc.length * f), Math.floor(chunkSrc.length * f) + 120));
      assert(!probes.every((pr) => bundleSrc.includes(pr)), c.out + "'s payload is not also inside bundle.js");
      // …and by symbol (v8-1-plan F2): the chunk's global is never declared or
      // assigned in the bundle. Identifiers survive the minifier, so this holds
      // where a slice of code does not — chunk-report.js and chunk-sync.js
      // pulled back in by a static import were caught by this line only: their
      // middle 120 bytes do not reappear verbatim once bundled with the rest.
      if (c.global) {
        const decl = new RegExp("\\b(?:function|class)\\s+" + c.global + "\\d*\\b|(?<![.\\w$])" + c.global + "\\d*\\s*=(?!=)");
        assert(!decl.test(bundleSrc), c.out + ": bundle.js does not declare " + c.global);
      }
    }

    // The first-paint budget (bundle.mjs BUNDLE_BUDGET), and it is a line, not
    // a one-time measurement: one static import of a chunk's module and
    // esbuild inlines it again without a word. Minified bytes (v8-1-plan F2).
    const bundleBytes = Buffer.byteLength(shipped, "utf8");
    console.log("  bundle.js " + bundleBytes + " bytes minified (budget " + BUNDLE_BUDGET + ")");
    assert(bundleBytes <= BUNDLE_BUDGET,
      "bundle.js stays within the first-paint budget (" + bundleBytes + (bundleBytes <= BUNDLE_BUDGET ? " ≤ " : " > ") + BUNDLE_BUDGET + " bytes)");
    // …and the release's own, tighter line: new pages go in chunks, the bundle
    // carries their doors. v9-0-plan §8 第 4 条 set it at 8.4.0 + 20 KB; 10.0
    // and 11.0 moved it one release on each time (9.0.0 923,333 bytes, 10.1.0
    // 942,990 bytes, + 20 KB). 14.0 E turns it round: the course's paragraphs
    // and tasks went to chunk-lessons-body.js, and the release stays at least
    // 20 KB under 13.0.0 (962,723 bytes, 4e83c16) — room 14.0's pages spend
    // 15.0 P: v15-0-plan §3's line, 860,000 bytes (14.0.0 shipped 888,759):
    // the classic set's figurines rounded, the Chinese opening ideas and the
    // family / variation names in chunks of their own
    const BUNDLE_BYTES_150 = 860000;
    assert(bundleBytes <= BUNDLE_BYTES_150,
      "15.0: bundle.js stays within v15-0-plan's 860,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_150 ? " ≤ " : " > ") + BUNDLE_BYTES_150 + " bytes)");
    // 17.0 E: v17-0-plan §4 — the textures' code and the classic set went
    // (842,636 bytes measured); the line is that and 2,364 bytes of room
    const BUNDLE_BYTES_170 = 845000;
    assert(bundleBytes <= BUNDLE_BYTES_170,
      "17.0: bundle.js stays within v17-0-plan's 845,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_170 ? " ≤ " : " > ") + BUNDLE_BYTES_170 + " bytes)");
    // 19.0 E: v19-0-plan §3 — S1–S8 took the 棋谱 page, the diagnosis dialog,
    // four of 我的's blocks, the save slots and four piece sets out
    // (824,253 bytes measured); the line is that and 2,747 bytes of room
    const BUNDLE_BYTES_190 = 827000;
    assert(bundleBytes <= BUNDLE_BYTES_190,
      "19.0: bundle.js stays within v19-0-plan's 827,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_190 ? " ≤ " : " > ") + BUNDLE_BYTES_190 + " bytes)");
    // 22.0 C1: v22-0-plan §4 — the sounds' code went to chunk-audio.js
    // (812,591 bytes measured with 22.0's own additions in); the line is that
    // and 2,409 bytes of room
    // 24.0: v24-0-plan §3 — the fixes that answer the 23.0 review (a .pgn the
    // OS opened, the confirm queue, the puzzle and rating wording, the review's
    // counts) are first-paint code and moved nothing out: 815,218 bytes
    // measured part-way, the line is 818,000. The next version pays it back.
    // 25.0: v25-0-plan §2 — it was not paid back. The review's own fixes,
    // the Windows single-instance pickup and the blunder warning at the
    // board's foot (toast-place.js) are first-paint code again: 819,171
    // measured, the line is 820,000. What would pay it back (the retry panel
    // or the eval graph as a chunk) touches every board frame; it is 25.x work.
    const BUNDLE_BYTES_250 = 820000;
    assert(bundleBytes <= BUNDLE_BYTES_250,
      "25.0: bundle.js stays within v25-0-plan's 820,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_250 ? " ≤ " : " > ") + BUNDLE_BYTES_250 + " bytes)");
    // 25.2: paid back — the classics went to their chunk (below): 805,919
    // measured, the line is 808,000. 25.0 had said 815,000.
    const BUNDLE_BYTES_252 = 808000;
    assert(bundleBytes <= BUNDLE_BYTES_252,
      "25.2: bundle.js stays within 808,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_252 ? " ≤ " : " > ") + BUNDLE_BYTES_252 + " bytes)");
    // 26.0 E (review-25.4-and-v26-plan.md §2.1, 4.2 E): the debt paid in
    // full, not borrowed back next version. openings.js (27 KB: the curated
    // book's 195 lines and their Chinese names) rides chunk-mined.js with
    // the mined set it always arrived beside (mined-chunk.js), after the
    // three prerequisites v25-2-plan wrote down: forgetRetired()/owedNow()
    // treat an `op-` id like an `mn-` one until that chunk joins, the game's
    // opening name is empty until the book is here (eco-lookup.js), and the
    // Chinese names went with the book. 785,263 bytes measured; the line is
    // 788,000 — 20,000 under 25.2's 808,000, i.e. the 20 KB of headroom the
    // plan asks for is what is left to the *old* line, and the new one is
    // the measurement and 2,737 bytes of room.
    const BUNDLE_BYTES_260 = 788000;
    assert(bundleBytes <= BUNDLE_BYTES_260,
      "26.0: bundle.js stays within 788,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_260 ? " ≤ " : " > ") + BUNDLE_BYTES_260 + " bytes)");
    // 29.0: hand-authored puzzles.js (25 KB) joined chunk-mined.js alongside
    // the mined set and opening book, paying back M1–M3 and lowering the line.
    const BUNDLE_BYTES_290 = 776000;
    assert(bundleBytes <= BUNDLE_BYTES_290,
      "29.0: bundle.js stays within 776,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_290 ? " ≤ " : " > ") + BUNDLE_BYTES_290 + " bytes)");
    // 30.0: the line holds. The phase work added positional.js (the coach's
    // positional facts), the deep-link and export wiring and the move menu's
    // three items; it paid for them in the same version — the retry panel
    // (review/retry.js, 13 KB) became chunk-retry.js, and the review's
    // export gathers its facts in chunk-report.js — 775,664 bytes measured.
    const BUNDLE_BYTES_300 = 776000;
    assert(bundleBytes <= BUNDLE_BYTES_300,
      "30.0: bundle.js stays within 776,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_300 ? " ≤ " : " > ") + BUNDLE_BYTES_300 + " bytes)");
    // 31.0 §2.1: the line comes down. The lesson runner (trainer/lessons.js,
    // 36 KB) is chunk-lessons.js behind trainer/lessons-lazy.js, and the
    // review's eval curve (review/eval-curve.js) is chunk-curve.js behind
    // review/eval-graph.js — what every page reads (the course index, the
    // learning state, the endgame camp, the classics' catalog, the gauge)
    // stays in the first paint. Then profile/player-summary.json's builder
    // (chunk-player.js) behind its writer. 775,664 → 747,812 bytes measured;
    // the plan's ~720 KB would take the settings page, the repertoire page or
    // the puzzle modes, each wired synchronously into the new-game dialog or
    // 谜题's first frame — a first click waiting on a fetch, which 31.0 does
    // not trade for the bytes (docs/review-31.0.md §2)
    const BUNDLE_BYTES_310 = 750000;
    assert(bundleBytes <= BUNDLE_BYTES_310,
      "31.0: bundle.js stays within 750,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_310 ? " ≤ " : " > ") + BUNDLE_BYTES_310 + " bytes)");
    // 40.0: short local names in bundle.js (bundle.mjs SHIP) — 749,612 → 609,600
    // bytes with the same code. The new line leaves that release room to be
    // written in and still takes 100 KB off the old one.
    const BUNDLE_BYTES_400 = 650000;
    assert(bundleBytes <= BUNDLE_BYTES_400,
      "40.0: bundle.js stays within 650,000 bytes (" + bundleBytes + (bundleBytes <= BUNDLE_BYTES_400 ? " ≤ " : " > ") + BUNDLE_BYTES_400 + " bytes)");
    {
      const read = (f) => fs.readFileSync(path.join(root, "src/web/js", f), "utf8");
      assert(!/function learnMove\(/.test(bundleSrc) && !/function drawMoveAxis\(/.test(bundleSrc) && !/function playerSummary\(/.test(bundleSrc),
        "31.0: the lesson runner, the eval curve and the player summary's builder are not in bundle.js");
      for (const f of ["chunk-lessons.js", "chunk-curve.js", "chunk-player.js", "chunk-persona-book.js"]) {
        const src = read(f);
        // (the bundle's own spellings, minified: proven present in bundle.js below)
        assert(!/\bChess=function\(fen\)/.test(src) && !/\bChessEngine=\{/.test(src) && !/\bCHUNK_MS=/.test(src),
          "31.0: " + f + " carries no second chess.js, engine.js or chunk loader (they come in its bag)");
      }
      assert(/\bChess=function\(fen\)/.test(bundleSrc) && /\bChessEngine=\{/.test(bundleSrc) && /\bCHUNK_MS=/.test(bundleSrc),
        "31.0: …the markers those checks look for are the bundle's own");
      assert(/function learnMove\(/.test(read("chunk-lessons.js")) && /function drawMoveAxis\(/.test(read("chunk-curve.js")) && /function playerSummary\(/.test(read("chunk-player.js")),
        "31.0: …they are in their chunks");
    }
    // …and the line is a ratchet (26.0, plan §5 M2): each release's line is at
    // or under the one before it, and the newest is at least 20 KB under
    // 25.2's. A version that needs room pays it back in the same version —
    // it moves something out — rather than raising the line (24.0 and 25.0
    // both borrowed and the next one had to repay). Append, never edit: the
    // history is what the rule is checked against.
    {
      const LINES = [["15.0", BUNDLE_BYTES_150], ["17.0", BUNDLE_BYTES_170], ["19.0", BUNDLE_BYTES_190],
        ["25.0", BUNDLE_BYTES_250], ["25.2", BUNDLE_BYTES_252], ["26.0", BUNDLE_BYTES_260], ["29.0", BUNDLE_BYTES_290], ["30.0", BUNDLE_BYTES_300], ["31.0", BUNDLE_BYTES_310], ["40.0", BUNDLE_BYTES_400]];
      const up = LINES.filter((l, i) => i > 0 && l[1] > LINES[i - 1][1]).map((l) => l[0]);
      assert(up.length === 0, "26.0: the first-paint line only comes down, release by release (" + LINES.map((l) => l[0] + " " + l[1]).join(" → ") + ")" + (up.length ? " — raised in " + up.join(", ") : ""));
      assert(BUNDLE_BYTES_252 - BUNDLE_BYTES_310 >= 20000 && BUNDLE_BUDGET >= BUNDLE_BYTES_150,
        "26.0: the newest line is at least 20 KB under 25.2's (" + (BUNDLE_BYTES_252 - BUNDLE_BYTES_310) + " bytes), and the backstop budget is above them all");
    }
    // …and the opening book and hand-authored puzzles are not in bundle.js:
    // both ride chunk-mined.js (mined-chunk.js)
    {
      const minedSrc = fs.readFileSync(path.join(root, "src/web/js/chunk-mined.js"), "utf8");
      const decl = /(?<![.\w$])CHESS_OPENING(?:S|_NAMES)\d*\s*=(?!=)/;
      assert(!decl.test(bundleSrc) && !bundleSrc.includes("polish-sokolsky-opening") && !bundleSrc.includes("格林菲尔德防御"),
        "26.0 E: openings.js is not in bundle.js — no CHESS_OPENINGS / CHESS_OPENING_NAMES, no book row, no Chinese name");
      assert(decl.test(minedSrc) && minedSrc.includes("polish-sokolsky-opening") && minedSrc.includes("格林菲尔德防御"),
        "26.0 E: …it rides chunk-mined.js, rows and Chinese names (mined-chunk.js)");
      assert(!bundleSrc.includes("m1-epaulette") && minedSrc.includes("m1-epaulette"),
        "29.0: puzzles.js rides chunk-mined.js, not bundle.js");
      const importers = [];
      const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (/\.js$/.test(e.name) && !/^(bundle|chunk-.*)\.js$/.test(e.name) && /from "\.{1,2}\/(?:\.\.\/)?openings\.js"/.test(fs.readFileSync(f, "utf8"))) importers.push(path.relative(root, f).split(path.sep).join("/")); } };
      walk(path.join(root, "src/web/js"));
      assert(importers.join() === "src/web/js/mined-chunk.js",
        "26.0 E: only mined-chunk.js imports openings.js — the six first-paint readers read the book through lazy-content.js (" + importers.join(", ") + ")");
    }
    // 25.2 (v25-1-plan §5 第 1 条): the ten classics ride chunk-classics-more.js
    // now; their games and Chinese notes were 22 KB of first-paint code
    assert(!bundleSrc.includes("anderssen-dufresne-1852") && !/from "\.\.\/classics\.js"/.test(fs.readFileSync(path.join(root, "src/web/js/trainer/lessons.js"), "utf8")),
      "25.2: the classics are not in bundle.js — trainer/lessons.js fills its catalog from the chunk");
    // …minified, and a player's stack trace is still readable: the tag's own map names the code
    {
      const map = JSON.parse(await bundleMap());
      assert(!/\n\s{2,}\S/.test(shipped.slice(0, 20000)) && fs.readFileSync(path.join(root, "src/web/js/bundle.js"), "utf8") === shipped,
        "F2: bundle.js is minified (no indented lines), and what is on disk is the shipped form");
      assert(map.names.includes("createSettingsUI") && map.sources.some((f) => /settings-ui\.js$/.test(f)) && /\bfunction createSettingsUI\(/.test(bundleSrc),
        "40.0: its map (bundle.mjs --map) names the code — createSettingsUI, settings-ui.js");
    }

    // The boot chunk is the one index.html loads, and it loads before the
    // bundle — that order is the whole reason the first frame is in the right
    // language. Every other chunk is on demand and must not be named there.
    {
      const html = fs.readFileSync(path.join(root, "src/web/index.html"), "utf8");
      const boots = CHUNKS.filter((c) => c.boot);
      assert(boots.length === 1, "exactly one chunk is the boot chunk");
      const bootAt = html.indexOf('<script src="js/' + path.basename(boots[0].out) + '"></script>');
      const bundleAt = html.indexOf('<script src="js/bundle.js"></script>');
      assert(bootAt > 0 && bundleAt > bootAt, "index.html runs " + path.basename(boots[0].out) + " before bundle.js");
      const named = CHUNKS.filter((c) => !c.boot && html.includes(path.basename(c.out)));
      assert(named.length === 0, "index.html names no on-demand chunk (" + named.map((c) => c.out).join(", ") + ")");
    }

    // …and what it loads: lazy-content.js bootPlan, from the settings as stored
    {
      const lctx = { console };
      lctx.globalThis = lctx;
      lctx.window = lctx;
      vm.createContext(lctx);
      loadModule(lctx, "src/web/js/lazy-content.js");
      const plan = (settings, nav) => lctx.bootPlan(settings == null ? null : JSON.stringify(settings), nav).join(" ");
      const cases = [
        [{ langId: "zh-CN", mode: "ai" }, null, "chunk-merida.js"],
        [{ langId: "en" }, null, "chunk-lang-en.js chunk-merida.js"],
        // Japanese reads English as its bridge, so it takes both, English first
        [{ langId: "ja" }, null, "chunk-lang-en.js chunk-lang-ja.js chunk-merida.js"],
        // settings without a language are the Chinese default, whatever the OS says
        [{ mode: "ai" }, { languages: ["en-US"] }, "chunk-merida.js"],
        // no settings at all is a first run: the system locale decides
        [null, { languages: ["ja-JP", "en"] }, "chunk-lang-en.js chunk-lang-ja.js chunk-merida.js"],
        [null, { languages: ["zh-TW"] }, "chunk-merida.js"],
        [{ langId: "en", mode: "puzzle", pieceSet: "merida" }, null, "chunk-lang-en.js chunk-mined.js chunk-merida.js"],
        // 31.0 §2.1: a relaunch into 学习 has its lesson runner before the bundle — no wait, no race
        [{ mode: "learn" }, null, "chunk-lessons.js chunk-merida.js"],
        [{ langId: "ja", mode: "learn" }, null, "chunk-lang-en.js chunk-lang-ja.js chunk-lessons.js chunk-merida.js"],
        // v8-0-plan A3: every set outside the bundle is fetched ahead of the
        // bundle for the player who chose it; the one inside it needs nothing.
        // 16.0 V: and the default, Merida, for everyone else — a 15.x save's
        // unpicked cburnett included (look.js readLook)
        // 19.0 S8: a set 18.0 offered and this version does not is Merida
        [{ pieceSet: "fantasy" }, null, "chunk-merida.js"],
        [{ pieceSet: "chessnut", pieceSetPicked: true }, null, "chunk-merida.js"],
        [{ pieceSet: "cburnett" }, null, "chunk-merida.js"],
        [{ pieceSet: "cburnett", pieceSetPicked: true }, null, "chunk-pieces-cburnett.js"],
        [{ pieceSet: "classic" }, null, "chunk-pieces-classic.js"], // 17.0 F: out of the bundle too
        [{ pieceSet: "toString" }, null, "chunk-merida.js"],
        [{ langId: "xx" }, null, "chunk-merida.js"],
      ];
      for (const [settings, nav, want] of cases) {
        const got = plan(settings, nav);
        assert(got === want, "bootPlan(" + JSON.stringify(settings) + ", " + JSON.stringify(nav) + ") = [" + got + "], want [" + want + "]");
      }
      assert(lctx.bootPlan("{not json", null).join(" ") === lctx.bootPlan(null, null).join(" "),
        "unreadable settings are treated as none");
      // every chunk the plan or the app can ask for is one the bundler builds,
      // under the global it promises
      const asked = [...Object.values(lctx.LANG_CHUNKS).flat(), lctx.MINED_CHUNK, lctx.LESSONS_CHUNK, ...Object.values(lctx.PIECE_CHUNKS), ...Object.values(lctx.REVIEW_CHUNKS || {})];
      assert(lctx.PIECE_CHUNKS.merida === lctx.MERIDA_CHUNK, "Merida is one of the piece chunks, under its M1 file name");
      // v8-0-plan A3: every set offered is licence-cleared where it lives and
      // where the user reads it. The module header names the author, the
      // source it was taken from and the licence relied on; the About panel
      // (all three languages) and README's 许可 section name it too. Only
      // GPL-compatible licences: GPL, Apache 2.0, MIT, CC BY(-SA) 4.0.
      {
        const lookSrc = fs.readFileSync(path.join(root, "src/web/js/look.js"), "utf8");
        const ids = JSON.parse(/PIECE_SET_IDS = (\[[^\]]*\])/.exec(lookSrc)[1]);
        const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
        const credits = ["i18n.js", "i18n-en.js", "i18n-ja.js"].map((f) =>
          /"about\.creditsText": "([^"]*)"/.exec(fs.readFileSync(path.join(root, "src/web/js", f), "utf8"))[1]);
        const LICENCE = /\b(GPLv[23]\+?|GPL|Apache (License )?2\.0|MIT|CC BY(-SA)? 4\.0)\b/;
        const AUTHOR = { cburnett: "Burnett", classic: "Cburnett", merida: "Armando Hernandez Marroquin" };
        // 19.0 S8: three sets — Merida (the default), cburnett and classic
        assert(ids.join() === "merida,cburnett,classic", "19.0 S8: three sets, the default first (" + ids.join(", ") + ")");
        // …and the four that went are gone from the source, the chunk list and the About panel
        for (const gone of ["chessnut", "fantasy", "celtic", "spatial"]) {
          assert(!fs.existsSync(path.join(root, "src/web/js/pieces-" + gone + ".js")) && !lctx.PIECE_CHUNKS[gone]
            && !CHUNKS.some((c) => c.entry.includes("pieces-" + gone)),
            "19.0 S8: piece set " + gone + " has no module, no chunk and no loader entry");
        }
        assert(credits.every((c) => !/Chessnut|Fantasy|Maurizio Monge|Alexis Luengas/.test(c)),
          "19.0 S8: the About panel no longer credits the removed sets");
        for (const id of ids) {
          const file = id === "classic" ? "pieces.js" : "pieces-" + id + ".js";
          const src = fs.existsSync(path.join(root, "src/web/js", file)) ? fs.readFileSync(path.join(root, "src/web/js", file), "utf8") : "";
          const head = (/^\/\*\*([\s\S]*?)\*\//.exec(src) || ["", ""])[1];
          assert(!!src && LICENCE.test(head) && head.includes(AUTHOR[id]),
            "piece set " + id + ": " + file + " names its author and a GPL-compatible licence in its header");
          assert(readme.includes(file), "README 许可 names " + file);
          const name = id === "classic" ? null : AUTHOR[id];
          if (name) assert(credits.every((c) => c.includes(name)), "the About panel credits " + name + " in all three languages");
          // in the bundle, or a chunk that is built
          const inBundle = false; // 16.0 V: cburnett left the bundle; 17.0 F: classic too
          assert(inBundle || (lctx.PIECE_CHUNKS[id] && CHUNKS.some((c) => c.entry === "src/web/js/" + file && path.basename(c.out) === lctx.PIECE_CHUNKS[id].file)),
            "piece set " + id + " is " + (inBundle ? "in the bundle" : "its own chunk, built from " + file));
        }
      }
      for (const a of asked) {
        assert(CHUNKS.some((c) => path.basename(c.out) === a.file && c.global === a.global),
          a.file + " (" + a.global + ") is in CHUNKS, so it is built and packaged");
      }
      loadModule(lctx, "src/web/js/persist.js");
      assert(lctx.SETTINGS_KEY === lctx.KEYS.settings, "the boot chunk reads the key persist.js writes the settings under");
    }

    // i18n.js with only the Chinese dictionary on board — the state of the
    // page between a language switch and its chunk arriving
    {
      const ictx = { console, Intl };
      ictx.globalThis = ictx;
      ictx.window = ictx;
      vm.createContext(ictx);
      const run = (f) => vm.runInContext(compileModuleSync(path.join(root, "src/web/js", f)), ictx, { filename: f });
      run("i18n.js");
      const I = ictx.ChessI18n;
      assert(Object.keys(I.DICT).join(",") === "zh-CN", "the bundle's i18n.js carries the Chinese dictionary only");
      assert(I.available().map((l) => l.id).join(",") === "zh-CN,en,ja",
        "…yet the picker still lists all three languages");
      // a saved choice read before its chunk must survive, or the next
      // saveSettings() would write it away
      assert(I.setLang("en") === "en" && !I.hasLang("en"), "setLang keeps a known language whose dictionary is not here yet");
      assert(I.t("app.title") === I.DICT["zh-CN"]["app.title"], "…and t() falls back to the Chinese meanwhile");
      assert(I.setLang("xx") === "zh-CN", "an unknown language is still the fallback");
      run("lang-en.js");
      I.setLang("en");
      assert(I.hasLang("en") && I.t("app.title") !== I.DICT["zh-CN"]["app.title"], "the English chunk, once here, is read without reloading i18n.js");
      run("lang-ja.js");
      for (const l of I.available()) {
        assert(I.hasLang(l.id) && I.DICT[l.id]["lang.name"] === l.name,
          "lang-ids.js names " + l.id + " as its dictionary does (" + l.name + ")");
      }
    }
    assert(/CHUNKS\.map/.test(syncSrc), "sync-dist.mjs takes the chunk list from the bundler, not a second copy");
    assert(fs.readFileSync(path.join(root, ".gitignore"), "utf8").includes("chunk-*.js"),
      "the generated chunks are gitignored like the bundle");

    // Every path that produces frontend/dist calls that one script. This is the
    // check that was missing: sync-dist.mjs learned about CHUNKS, and the three
    // shell copies that predate it (package.sh and the two build workflows) kept
    // naming bundle.js and engine-src.js by hand, so the packaged app would have
    // shipped without chunk-eco.js and lost every opening name. A guard on the
    // one script is not a guard on the product while three other copies exist.
    for (const rel of ["scripts/package.sh", ".github/workflows/build-macos.yml", ".github/workflows/build-windows.yml"]) {
      // named `wf` rather than the obvious short name: the register at the end
      // of this file counts a few variable names as app.js source-text
      // assertions, and a workflow file is not app.js.
      const wf = fs.readFileSync(path.join(root, rel), "utf8");
      assert(/node scripts\/sync-dist\.mjs/.test(wf), rel + " builds frontend/dist with sync-dist.mjs");
      const copies = wf.split("\n").filter((l) => !l.trim().startsWith("#") && /\bcp\b.*\b(bundle|engine-src)\.js/.test(l));
      assert(copies.length === 0, rel + " does not hand-copy the dist file list (found: " + copies.join(" | ") + ")");
    }
  }
}
