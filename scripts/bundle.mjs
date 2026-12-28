/**
 * Bundle the ES modules under src/web/js into one classic script.
 *
 * Why a build step exists at all. zero:// cannot load a worker, cannot fetch,
 * and cannot load an ES module — but it loads a classic script fine. Until
 * 1.25 that constraint was satisfied by *not having modules*: 28 files, 28
 * `<script>` tags, everything on `window`, and the load order in index.html
 * doubling as the dependency graph. That contract was implicit and unchecked,
 * which is how 1.12 shipped two releases in a row where the board went blank
 * on check — one free variable (`CHECK`) read before the file that set it.
 * `scripts/scope-check.mjs` was written to catch exactly that, and it is
 * retired by this change: an unresolved import is now a build error, and the
 * bundler topologically sorts the graph instead of a human maintaining it.
 *
 * So: modules for the source, one classic script for the product. The output
 * (`src/web/js/bundle.js`) is generated and gitignored, exactly like
 * `engine-src.js`.
 *
 * Everything that loads the app runs this first — index.html references only
 * the bundle, and the E2E servers, package.sh and test-chess.mjs all build
 * before they read.
 *
 *   node scripts/bundle.mjs            build
 *   node scripts/bundle.mjs --check    build, then fail if it is not idempotent
 *
 * @module bundle
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import vm from "vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = path.join(root, "src/web/js/app.js");
export const OUT = path.join(root, "src/web/js/bundle.js");

/**
 * 6.1 — content the first paint does not use, built as its own classic script
 * and injected on demand by src/web/js/chunk.js.
 *
 * `bundle.js` was 1.68 MB because everything app.js imports statically lands
 * in it, and about a megabyte of that is data: the ECO table for a label that
 * appears next to a game, the mined puzzles for a tab most sessions never
 * open, and the two interface languages the reader is not reading in. Each
 * entry below is bundled alone, exports onto the window, and is *not* reached
 * from app.js's import graph — that last part is what keeps it out of the
 * main bundle, and test-chess.mjs asserts it stays that way.
 */
//
// v8-0-plan F5 finished what 6.1 planned: the languages, the mined puzzles
// and the second piece set are chunks too (src/web/js/lazy-content.js says
// who needs which, and when), and `boot` is the one chunk index.html itself
// loads — ahead of bundle.js, to put the saved language's chunk on the page
// before the first frame. `min` is sync-dist.mjs's "was it really built"
// floor, per chunk now that they are not all the ECO table's size.
/**
 * v8-0-plan B1: the imported Lichess puzzles, one chunk per 200-point band.
 * scripts/import-puzzles.mjs writes lichess/band-NNNN.js and an index that
 * names the same bands; the list is read from the directory so an import
 * needs no edit here. puzzle-db.js bandChunk() derives the same file and
 * global names. No bands on disk (the database not imported yet), no chunks.
 * @param {string} dir
 */
export function lichessChunks(dir) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^band-\d{4}\.js$/.test(f)).sort(); } catch { files = []; }
  return files.map((f) => {
    const n = f.slice(-7, -3);
    return { entry: path.relative(root, path.join(dir, f)).split(path.sep).join("/"), out: "src/web/js/chunk-lc-" + n + ".js", global: "LC_BAND_" + n, min: 1000 };
  });
}

/**
 * v8-0-plan C3: the master move tree, one chunk per ply bucket.
 * scripts/build-explorer.mjs writes explorer/masters-NN.js and an index
 * naming the buckets; explorer/ui.js masterChunk() derives the same file and
 * global names. Read from the directory, as the puzzle bands are.
 * @param {string} dir
 */
export function explorerChunks(dir) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^masters-\d\d\.js$/.test(f)).sort(); } catch { files = []; }
  return files.map((f) => {
    const n = f.slice(8, 10);
    return { entry: path.relative(root, path.join(dir, f)).split(path.sep).join("/"), out: "src/web/js/chunk-xm-" + n + ".js", global: "EXPLORER_MB_" + n, min: 1000 };
  });
}

export const CHUNKS = [
  { entry: "src/web/js/eco.js", out: "src/web/js/chunk-eco.js", global: "ECO_BY_KEY", min: 400000 },
  // 31.0 §5.3: the personas' openings (persona-book.js loads it)
  { entry: "src/web/js/persona-book-chunk.js", out: "src/web/js/chunk-persona-book.js", global: "CHESS_PERSONA_BOOK", min: 1500 },
  { entry: "src/web/js/lang-en.js", out: "src/web/js/chunk-lang-en.js", global: "CHESS_I18N_EN", min: 150000 },
  { entry: "src/web/js/lang-ja.js", out: "src/web/js/chunk-lang-ja.js", global: "CHESS_I18N_JA", min: 200000 },
  // the mined puzzles, and the Lichess index with them (mined-chunk.js); 26.0 E: and the opening book (openings.js)
  { entry: "src/web/js/mined-chunk.js", out: "src/web/js/chunk-mined.js", global: "MINED_PUZZLES", min: 150000 },
  { entry: "src/web/js/pieces-merida.js", out: "src/web/js/chunk-merida.js", global: "MERIDA_PIECE_SVGS", min: 30000 },
  // v8-0-plan A3: the further piece sets, one chunk each (lazy-content.js PIECE_CHUNKS)
  // 16.0 V: cburnett left the bundle when Merida became the default
  { entry: "src/web/js/pieces-cburnett.js", out: "src/web/js/chunk-pieces-cburnett.js", global: "CBURNETT_PIECE_SVGS", min: 7000 },
  { entry: "src/web/js/pieces.js", out: "src/web/js/chunk-pieces-classic.js", global: "CHESS_PIECE_SVGS", min: 10000 },
  // 19.0 S8: chessnut, fantasy, celtic and spatial left with their sets
  { entry: "src/web/js/boot.js", out: "src/web/js/chunk-boot.js", global: null, boot: true, min: 500 },
  // v8-0-plan A4 + F5: the review's picture and its key-moments card (lazy-content.js REVIEW_CHUNKS)
  { entry: "src/web/js/report.js", out: "src/web/js/chunk-report.js", global: "ChessReport", min: 3000 },
  { entry: "src/web/js/review/moments.js", out: "src/web/js/chunk-moments.js", global: "createMoments", min: 3000 },
  // 34.0: the report card — accuracies, marks, the export — once a game has an analysis (review/panel.js)
  { entry: "src/web/js/review/report-card.js", out: "src/web/js/chunk-reportcard.js", global: "createReportCard", min: 5000 },
  // 30.0: 为什么错 / 再试一次 — once a game has an analysis (review/retry-lazy.js)
  { entry: "src/web/js/review/retry.js", out: "src/web/js/chunk-retry.js", global: "createRetry", min: 5000 },
  // 34.0: the page a finished review ends on — asked for once a review answer is counted (trainer/puzzles.js End)
  { entry: "src/web/js/trainer/review-end.js", out: "src/web/js/chunk-reviewend.js", global: "createReviewEnd", min: 1500 },
  // 34.0: the coach beside a game, and 提示's reasons (play-hint.js)
  { entry: "src/web/js/play-coach.js", out: "src/web/js/chunk-playcoach.js", global: "CHESS_PLAY_COACH", min: 5000 },
  // 32.0: 朗读 — the system's voice for the coach's sentence, off unless turned on (app.js said)
  { entry: "src/web/js/speak.js", out: "src/web/js/chunk-speak.js", global: "createSpeak", min: 500 },
  // 31.0 §2.1: the review's eval curve, its axis, tip and pointer — the first time one is drawn (review/eval-graph.js)
  { entry: "src/web/js/review/eval-curve.js", out: "src/web/js/chunk-curve.js", global: "createEvalCurve", min: 3000 },
  // 27.0 §5.3 / §5.6: 本周重点 and the learner model on 今天 (trainer/today.js asks after the first frame)
  { entry: "src/web/js/trainer/coach.js", out: "src/web/js/chunk-coach.js", global: "createCoach", min: 3000 },
  // v10-0-plan T1: the first-run question and its placement — a fresh install only
  { entry: "src/web/js/onboarding.js", out: "src/web/js/chunk-onboarding.js", global: "createOnboarding", min: 500 },
  // 19.0 S3: 我的 is never the first page — its renderers come when it opens (app.js)
  { entry: "src/web/js/me-page.js", out: "src/web/js/chunk-me.js", global: "createMePage", min: 5000 },
  // 21.0 E: the 18.0 save slots' one-time move into the library, for a profile that still has them (app.js)
  { entry: "src/web/js/save-slots.js", out: "src/web/js/chunk-slots.js", global: "migrateSlots", min: 500 },
  // 21.0 E: 关于, on its button's first click (about-lazy.js)
  { entry: "src/web/js/about-ui.js", out: "src/web/js/chunk-about.js", global: "wireAbout", min: 1000 },
  // 31.0 §6.1: profile/player-summary.json's builder, when a write is due (summary-writer.js)
  { entry: "src/web/js/player-summary.js", out: "src/web/js/chunk-player.js", global: "playerSummary", min: 1000 },
  // 28.0: PGN / learning / profile I/O, on first import/export/copy/drop (io-lazy.js)
  { entry: "src/web/js/io.js", out: "src/web/js/chunk-io.js", global: "createIO", min: 5000 },
  // 25.4: 编辑局面 and 载入 FEN, on either door's first press (editor-ui.js)
  { entry: "src/web/js/editor-ui.js", out: "src/web/js/chunk-editor.js", global: "createEditorUI", min: 2000 },
  // 22.0 C1: the sounds' code — asked for once the page is up (audio-lazy.js)
  { entry: "src/web/js/audio.js", out: "src/web/js/chunk-audio.js", global: "ChessAudio", min: 8000 },
  // 34.0: 设置's look pickers, once the page is up (prefs-ui.js)
  { entry: "src/web/js/appearance-ui.js", out: "src/web/js/chunk-look.js", global: "ChessAppearanceUI", min: 2000 },
  // v10-0-plan A3: the ⌘K panel, on the key's first press (palette-lazy.js)
  { entry: "src/web/js/palette.js", out: "src/web/js/chunk-palette.js", global: "createPalette", min: 2000 },
  // v8-0-plan B4: the ladder, personas, rating and styles (opponents-lazy.js)
  { entry: "src/web/js/opponents-chunk.js", out: "src/web/js/chunk-opponents.js", global: "CHESS_OPPONENTS", min: 15000 },
  // v8-0-plan C1: the library as a database — IndexedDB, search, 本机 games (library-ui.js)
  { entry: "src/web/js/library-page.js", out: "src/web/js/chunk-libdb.js", global: "CHESS_LIBDB", min: 15000 },
  // 12.0 A: recorded takes, when sounds/ has any (scripts/sound-kit.mjs; audio.js asks only then)
  { entry: "src/web/js/sound-kit.js", out: "src/web/js/chunk-sounds.js", global: "SOUND_KIT", min: 0 },
  // 13.0 H: Maia — what puts a position into the net and reads the moves out, and the worker built from it (human-lazy.js)
  { entry: "src/web/js/human/chunk.js", out: "src/web/js/chunk-human.js", global: "CHESS_HUMAN", min: 9000 },
  // v8-0-plan C2: the sync dialog, on its button's first click (prefs-ui.js)
  { entry: "src/web/js/sync-ui.js", out: "src/web/js/chunk-sync.js", global: "createSyncUI", min: 2000 },
  // v8-1-plan T3: the repertoire by position — records, cards, cross-check (repertoire-ui.js)
  { entry: "src/web/js/rep-page.js", out: "src/web/js/chunk-rep.js", global: "CHESS_REP", min: 3000 },
  ...lichessChunks(path.join(root, "src/web/js/lichess")),
  // v8-0-plan C3: the opening explorer's panel (explorer/lazy.js), then the master tree's buckets
  { entry: "src/web/js/explorer/ui.js", out: "src/web/js/chunk-explorer.js", global: "createExplorerUI", min: 5000 },
  // 15.0 P: the Chinese opening family / variation names, fetched with chunk-eco.js (eco-lookup.js)
  { entry: "src/web/js/opnames-zh-chunk.js", out: "src/web/js/chunk-opnames-zh.js", global: "OPENING_VARIATIONS_ZH", min: 8000 },
  // 15.0 P: the Chinese opening ideas, shown only under an opening drill (trainer/content.js)
  { entry: "src/web/js/openings-ideas-zh.js", out: "src/web/js/chunk-ideas-zh.js", global: "CHESS_OPENING_IDEAS_ZH_CN", min: 10000 },
  // v8-1-plan T2: the endgame camp's ninety positions and their words (trainer/endgames.js)
  { entry: "src/web/js/endgames.js", out: "src/web/js/chunk-endgames.js", global: "CHESS_ENDGAMES", min: 20000 },
  // 31.0 §2.1: the lesson runner — 学习's task loop, demos, drills and panel (trainer/lessons-lazy.js)
  { entry: "src/web/js/trainer/lessons.js", out: "src/web/js/chunk-lessons.js", global: "createLessonsRunner", min: 20000 },
  // v8-2-plan T3: 名局猜着's runner — judging the guesses, its board and card (trainer/lessons.js)
  { entry: "src/web/js/trainer/guess.js", out: "src/web/js/chunk-guess.js", global: "createGuess", min: 3000 },
  // v8-4-plan T2: the thirty further classics, three languages, for 读棋 and 名局猜着 (trainer/classics-more.js)
  { entry: "src/web/js/classics-more-chunk.js", out: "src/web/js/chunk-classics-more.js", global: "CHESS_CLASSICS_MORE", min: 40000 },
  // v8-2-plan T2: 看 N 步后 / 盲走收官, their questions and their words (trainer/visual.js)
  { entry: "src/web/js/trainer/visual-modes.js", out: "src/web/js/chunk-visual.js", global: "CHESS_VISUAL", min: 5000 },
  // v8-2-plan T1: the advanced course part 3 — 24 lessons, three languages (trainer/lessons-adv.js)
  // 14.0 E: the paragraphs and tasks of the course's parts 1–2 (trainer/lessons-body.js)
  { entry: "src/web/js/lessons-body-chunk.js", out: "src/web/js/chunk-lessons-body.js", global: "CHESS_LESSONS_BODY", min: 60000 },
  { entry: "src/web/js/lessons-adv-chunk.js", out: "src/web/js/chunk-lessons-adv.js", global: "CHESS_LESSONS_ADV", min: 20000 },
  // v8-2-plan V1: the packaged self-test's checks and the automation build's scenarios (app.js, CHESS_SELFTEST=1 only)
  { entry: "src/web/js/selftest-run.js", out: "src/web/js/chunk-selftest.js", global: "CHESS_SELFTEST_RUN", min: 5000 },
  ...explorerChunks(path.join(root, "src/web/js/explorer")),
];

/**
 * The first-paint budget, in minified bytes: test-chess.mjs fails the build
 * past this line. What it exists to catch — a chunk's payload inlined again
 * by a stray static import — is caught per chunk by the probe checks beside
 * it in test-chess.mjs; this line is the backstop for a whole language's
 * content coming back (~200 KB each).
 */
// 12.0: the same line as the per-release rule in test-chess.mjs (10.1.0's
// 942,990 bytes + 20 KB) — it sat 2 KB over 11.0, so the first lines of 12.0
// crossed it while the release's own budget had room. 14.0 E took the
// course's bodies out (chunk-lessons-body.js, −83 KB) and the line back down
// 20 KB (docs/v14-0-plan.md §3)
export const BUNDLE_BUDGET = 942990;

/**
 * v8-1-plan F2 (option a): whitespace and syntax, never identifiers. A stack
 * trace from a player's machine still names app.js's functions, the tests
 * that find a binding by name in the output (test-learning.mjs's LC_INDEX)
 * still find it. `legalComments: "inline"` is unchanged and so is what it
 * keeps: esbuild drops ordinary block comments with or without minify (the
 * readable bundle carried no licence header either — chess.js's is a plain
 * `/*` comment; the licences live in the vendored sources and README's 许可),
 * and a `/*!` or @license comment would still be kept. So what goes is not
 * the comments (esbuild never emitted the source's comments) but layout:
 * 174 KB of indentation alone at v8.0.0, the line breaks, esbuild's
 * `// src/…` file markers, and what minifySyntax folds (`var a, b` merged,
 * `void 0`, shorter conditionals).
 */
export const MINIFY = { minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false };
/**
 * 40.0: bundle.js alone is also shipped with short local names (−140 KB; the
 * chunks keep theirs). What the names were for is kept another way:
 *   - a stack trace from a player's machine is read with the map of the tag it
 *     came from — `node scripts/bundle.mjs --map=out.map`, same bytes, same map;
 *   - the checks that look for a declaration by name read the named form of
 *     the same graph, `build({ names: true })`, which is never written out.
 */
export const SHIP = { ...MINIFY, minifyIdentifiers: true };

/**
 * Load esbuild, or explain how to get it.
 *
 * It is a devDependency rather than a vendored copy because it is a build
 * tool, not a shipped one: nothing in the .app or the .exe comes from it
 * except the text it emits.
 */
async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    console.error(
      "找不到 esbuild。先装依赖:\n" +
      "  npm install\n" +
      "(它只是构建工具,产物里不含它的任何代码)");
    process.exit(1);
  }
}

/**
 * Build the bundle and return its text.
 *
 * `format: "iife"` is the whole point — the modules keep their own scope and
 * the page gets one classic script. `target` is the two engines the app ships
 * on: WebView2 (Chromium) on Windows, WKWebView on macOS. Naming a floor
 * keeps a future syntax feature from silently becoming a runtime error on
 * the older of the two.
 *
 * Why the WebKit floor is safari16.4 (26.0; review-25.4-and-v26-plan.md
 * §3.6, owner's 已定 1). WKWebView is the system's WebKit, so the floor is
 * the WebKit the oldest supported macOS is guaranteed to carry — an update
 * it was merely offered does not count (v8-1-plan §5 held 19.0's safari15
 * to that rule, and 11.0's Big Sur shipped Safari 14). 26.0 declares macOS
 * 13: build.zig links for 13.0 (Zig 0.16's own std floor) and the packaged
 * Info.plist says LSMinimumSystemVersion 13.3 (scripts/add-pgn-doctype.sh),
 * the Ventura point release that ships Safari 16.4 — 13.0 shipped 16.1 and
 * 13.1 16.2, so 13.3 is what makes the target a guarantee rather than a hope.
 * 16.4 is also the line for wasm SIMD and, below it, color-mix() (16.2) and
 * :has() (15.4), which styles.css now uses without @supports guards.
 * The Chromium side is WebView2's Evergreen runtime, which updates itself on
 * Windows 10/11; chrome111 is the Chromium of the same ES level as Safari
 * 16.4 (class static blocks, ES2022), so neither engine is the one that
 * lowers the other's syntax. scripts/test/real-gate.mjs (G5) keeps the three
 * targets here, build.zig's minimum and the plist's line in step.
 */
/** The app's version, from package.json — the About panel reads it (6.0). */
function versionDefine() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    return { __CHESS_VERSION__: JSON.stringify(String(pkg.version || "")) };
  } catch (_) { return { __CHESS_VERSION__: JSON.stringify("") }; }
}

/**
 * 14.0 E: the first paint's lessons.js is an index of it (trainer/lessons-body.js
 * lessonIndex) — the paragraphs and tasks are chunk-lessons-body.js. Only
 * trainer/lessons-lazy.js's import is swapped (31.0: the runner's door); the chunk's own import reads the
 * real file, and so do the tests (compileModuleSync builds without this).
 */
function lessonsIndexPlugin() {
  const lessons = path.join(root, "src/web/js/lessons.js");
  return {
    name: "lessons-index",
    setup(b) {
      b.onResolve({ filter: /\/lessons\.js$/ }, (a) => {
        if (path.resolve(a.resolveDir, a.path) !== lessons || !a.importer.endsWith(path.join("trainer", "lessons-lazy.js"))) return null;
        return { path: lessons, namespace: "lessons-index" };
      });
      b.onLoad({ filter: /.*/, namespace: "lessons-index" }, () => {
        const ctx = vm.createContext({});
        vm.runInContext(compileModuleSync(lessons), ctx);
        vm.runInContext(compileModuleSync(path.join(root, "src/web/js/trainer/lessons-body.js")), ctx);
        const { CHESS_LESSONS, lessonIndex } = ctx;
        return { contents: "export const CHESS_LESSONS = " + JSON.stringify(lessonIndex(CHESS_LESSONS)) + ";", loader: "js", watchFiles: [lessons] };
      });
    },
  };
}

/** The first paint's options: `names` keeps every identifier, `map` adds the source map. */
function bundleOptions(shape, map) {
  return {
    entryPoints: [ENTRY],
    bundle: true,
    plugins: [lessonsIndexPlugin()],
    format: "iife",
    define: versionDefine(),
    target: ["chrome111", "safari16.4"],
    charset: "utf8",
    legalComments: "inline",
    ...shape,
    ...(map ? { sourcemap: "external", outfile: OUT } : {}),
    write: false,
    logLevel: "silent",
  };
}
/** The source map of the shipped bundle.js, for reading a stack trace (40.0). */
export async function bundleMap() {
  const r = await (await loadEsbuild()).build(bundleOptions(SHIP, true));
  return r.outputFiles.find((f) => f.path.endsWith(".map")).text;
}

export async function build({ write = true, minify = true, names = false } = {}) {
  const esbuild = await loadEsbuild();
  // Until 8.0 this was `minify: false`: a desktop app loading from disk, and
  // a stack trace that points at real source. SHIP keeps the second by its map
  // (--map) and drops what the first never needed. `minify: false` is
  // still here for scripts/measure-boot.mjs's before/after (v8-1-plan F2).
  const min = minify ? MINIFY : {};
  const r = await esbuild.build(bundleOptions(minify ? (names ? MINIFY : SHIP) : {}));
  const text = r.outputFiles[0].text;
  if (names) return text; // for reading, never for shipping
  if (write) fs.writeFileSync(OUT, text);
  for (const c of CHUNKS) {
    const cr = await esbuild.build({
      entryPoints: [path.join(root, c.entry)],
      bundle: true,
      format: "iife",
      globalName: "__chunk",
      define: versionDefine(),
      target: ["chrome111", "safari16.4"],
      charset: "utf8",
      legalComments: "inline",
      ...min,
      write: false,
      logLevel: "silent",
    });
    // esbuild leaves the namespace in `__chunk`; the page wants the names
    // themselves, the same shape compileModuleSync uses for the tests.
    const body = cr.outputFiles[0].text +
      "\n;for (var k in __chunk) if (Object.prototype.hasOwnProperty.call(__chunk, k)) window[k] = __chunk[k];\n";
    if (write) fs.writeFileSync(path.join(root, c.out), body);
  }
  // 10.0 M0: a chunk no longer built (9.0 dropped chunk-lc-old-*) is removed,
  // not left beside the live ones — chunk-*.js is build output (.gitignore)
  if (write) {
    const live = new Set(CHUNKS.map((c) => path.basename(c.out)));
    const dir = path.join(root, "src/web/js");
    for (const f of fs.readdirSync(dir)) if (/^chunk-.+\.js$/.test(f) && !live.has(f)) fs.rmSync(path.join(dir, f));
  }
  return text;
}

/** Build only when the sources are newer than the bundle. */
export async function buildIfStale() {
  const dir = path.dirname(ENTRY);
  // recursive: v8-0-plan F4 puts app.js's regions in folders (review/, trainer/)
  const srcs = fs.readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".js") && f !== "bundle.js")
    .map((f) => fs.statSync(path.join(dir, f)).mtimeMs)
    // and this file: a change to how the bundle is built (v8-1-plan F2's
    // MINIFY) is as much a reason to rebuild as a change to what goes in
    .concat(fs.statSync(fileURLToPath(import.meta.url)).mtimeMs);
  let out = 0;
  try { out = fs.statSync(OUT).mtimeMs; } catch { /* not built yet */ }
  if (out > Math.max(...srcs)) return false;
  await build();
  return true;
}

/**
 * One module compiled to a classic script that publishes its exports as
 * globals — what `vm.runInContext` in test-chess.mjs wants.
 *
 * Before this change those tests read each file and ran it directly, which
 * worked only because every file was an IIFE writing to `global`. The exports
 * are now real ES exports, so the same effect needs a real compile. It stays
 * synchronous (`buildSync`) so the ~26 load sites in the suite remain plain
 * statements rather than each growing an `await`.
 *
 * Imports are followed, so loading board.js still brings pieces.js with it —
 * the load order the test used to have to know is now the bundler's problem.
 *
 * @param {string} abs absolute path to a module under src/web/js
 * @returns {string} classic-script text
 */
export function compileModuleSync(abs) {
  const esbuild = requireEsbuildSync();
  const r = esbuild.buildSync({
    entryPoints: [abs],
    bundle: true,
    format: "iife",
    globalName: "__mod",
    define: versionDefine(),
    target: ["chrome111", "safari16.4"],
    charset: "utf8",
    write: false,
    logLevel: "silent",
  });
  // esbuild leaves the namespace in `__mod`; the tests expect the names
  // themselves, exactly as the old `global.X = …` put them there.
  return r.outputFiles[0].text +
    "\n;for (const k of Object.keys(__mod)) globalThis[k] = __mod[k];\n";
}

let _esbuild = null;
function requireEsbuildSync() {
  if (_esbuild) return _esbuild;
  const require = createRequire(import.meta.url);
  try { _esbuild = require("esbuild"); } catch {
    console.error("找不到 esbuild。先 npm install");
    process.exit(1);
  }
  return _esbuild;
}

// Run directly, or imported? `file://` + argv[1] answers that on posix and
// silently answers "imported" on Windows, where argv[1] is `D:\\a\\…\\bundle.mjs`
// and import.meta.url is `file:///D:/a/…/bundle.mjs`. The block below then
// never runs: no bundle written, nothing printed, exit 0. That is exactly how
// the 2.0.0 release failed — the Windows build's next line was
// `cp src/web/js/bundle.js`, and the only symptom was "No such file or
// directory" three commands later. Compare real paths instead.
const runDirectly = !!process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly) {
  const text = await build();
  // bytes, not UTF-16 code units: the sources carry Chinese, and length/1024
  // under-reported the file on disk by about 15% (6.1)
  const kb = (t) => (Buffer.byteLength(t, "utf8") / 1024).toFixed(1);
  console.log(`bundle.js: ${kb(text)} KB` +
    CHUNKS.map((c) => `, ${path.basename(c.out)}: ${kb(fs.readFileSync(path.join(root, c.out), "utf8"))} KB`).join(""));
  const map = process.argv.find((x) => x.startsWith("--map="));
  if (map) fs.writeFileSync(path.resolve(map.slice(6)), await bundleMap());
  if (process.argv.includes("--check")) {
    const again = await build({ write: false });
    if (again !== text) { console.error("构建不是幂等的"); process.exit(1); }
    console.log("ok: 两次构建逐字节相同");
  }
}
