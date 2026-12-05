/**
 * The position-keyed ECO table and its lookup (v6-plan Q2.7).
 *
 * Three claims that a prefix book cannot make: a transposition classifies
 * the same as the main move order, a game started from a `[FEN]` classifies
 * at all, and every line of the curated book is found in the full table.
 *
 * The last one is not quite true, and the test says so precisely: the book
 * and lichess file some deep lines under neighbouring codes (the book's
 * "Ruy Lopez, Closed Main Line" is C88 in the book, C92 by the 17th ply in
 * lichess). Those are registered below, by book line, and the register may
 * only shrink — an entry that stops mismatching must be deleted, a new
 * mismatch fails. Same rule as the other registers in scripts/test-chess.mjs.
 *
 * Run: node scripts/test-eco.mjs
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
// 6.1: eco.js is a chunk now — at runtime the page injects it as its own
// script and eco-lookup.js reads the global it defines. Loading it into this
// context first is the same arrangement, and without it every lookup here
// answers null, which is exactly what a missing chunk looks like.
for (const m of ["chess.js", "eco.js", "eco-lookup.js", "game-tree.js", "openings.js", "openings-en.js", "openings-ja.js", "openings-family-zh.js", "openings-family-ja.js",
  "openings-variation-zh.js", "openings-variation-ja.js", "classics.js", "classics-more.js", "lessons.js", "puzzles.js", "puzzles-mined.js"]) {
  vm.runInContext(compileModuleSync(path.join(root, "src/web/js", m)), ctx, { filename: m });
}
const { Chess, ChessEco, ChessTree, CHESS_OPENINGS, CHESS_OPENING_NAMES, CHESS_OPENINGS_JA, OPENING_FAMILIES_ZH, OPENING_FAMILIES_JA } = ctx;

let failed = 0;
function assert(cond, msg) {
  if (cond) console.log("ok   " + msg);
  else { failed++; console.error("FAIL " + msg); }
}

/**
 * Book lines whose deepest table position lichess files under another code.
 * `book id` → lichess code at the deepest hit. Shrink-only.
 */
const TOLERATED = {
  "A01 nimzo-larsen-main": "A13",
  "A13 reti-opening-main-line": "A14",
  "A58 benko-gambit-accepted": "A59",
  "A70 modern-benoni-main-line": "A76",
  "A95 dutch-defence-stonewall": "A90",
  "B02 alekhines-defence-four-pawns-attack": "B03",
  "B07 pirc-defense": "B00",
  "B23 closed-sicilian-main": "B25",
  "B34 sicilian-defense-accelerated-dragon": "B32",
  "B47 sicilian-taimanov": "B49",
  "B51 sicilian-rossolimo": "B31",
  "B84 sicilian-scheveningen": "B83",
  "C00 french-defence-kings-indian-attack": "A08",
  "C44 scotch-gambit": "C54",
  "C50 italian-game-giuoco-pianissimo": "C54",
  "C58 two-knights-defence": "C59",
  "C88 ruy-lopez-closed-main-line": "C92",
  "D00 london-jobava": "D01",
  "D10 slav-defence-exchange": "D14",
  "D45 semi-slav-anti-meran": "D46",
  "D87 grunfeld-exchange-classical": "D86",
  "E00 indian-defense": "A50",
  "E06 catalan-opening-closed": "E05",
  "E53 nimzo-indian-rubinstein": "E58",
  "E60 kings-indian-fianchetto": "E69",
  "E81 kings-indian-defence-samisch": "E87",
};

// --- the table itself ---------------------------------------------------
assert(ChessEco.size >= 3000, "the table has at least 3000 positions (" + ChessEco.size + ")");

// --- transposition ------------------------------------------------------
{
  const a = ChessEco.openingForGame("e4 e5 Nf3 Nc6 Bc4".split(" "));
  const b = ChessEco.openingForGame("e4 e5 Bc4 Nc6 Nf3".split(" "));
  assert(a && a.eco === "C50" && a.name === "Italian Game", "1.e4 e5 2.Nf3 Nc6 3.Bc4 is C50 Italian Game");
  assert(b && b.eco === "C50" && b.name === "Italian Game" && b.ply === 5,
    "…and so is the transposition 1.e4 e5 2.Bc4 Nc6 3.Nf3, at the same depth");
  // a chess.js instance classifies the same as its SAN list, and is left intact
  const g = new Chess();
  for (const san of ["e4", "e5", "Bc4", "Nc6", "Nf3"]) g.move(san);
  const c = ChessEco.openingForGame(g);
  assert(c && c.eco === "C50" && g.history().length === 5 && g.fen().startsWith("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b"),
    "a chess.js instance classifies the same and keeps its history");
  assert(ChessEco.lookupPosition(g) && ChessEco.lookupPosition(g).eco === "C50", "lookupPosition() sees the same position");
}

// --- FEN start ----------------------------------------------------------
{
  // the Najdorf position handed over as a FEN, no moves at all
  const fen = "rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6";
  const h = ChessEco.openingForGame([], fen);
  assert(h && h.eco === "B90" && h.ply === 0, "a FEN-start game classifies from its start position (" + (h && h.eco + " " + h.name) + ")");
  // …and keeps refining as moves are played from it
  const h2 = ChessEco.openingForGame(["Be3", "e5"], fen);
  assert(h2 && h2.eco === "B90" && h2.ply >= 1 && /English Attack/.test(h2.name),
    "…and follows moves played from the FEN (" + (h2 && h2.name) + ")");
  const g = new Chess(fen);
  g.move("Be3");
  assert(ChessEco.openingForGame(g) && ChessEco.openingForGame(g).eco === "B90", "a chess.js instance loaded from a FEN classifies too");
  assert(ChessEco.openingForGame(["a3", "a6", "Ra2"]) === null || ChessEco.openingForGame(["a3", "a6", "Ra2"]).ply < 3,
    "a position outside the table falls back to the deepest one inside it");
}

// --- v8-0-plan F2: the tree answers without replaying ---------------------
// openingAt reads the deepest hit each node keeps; it must say exactly what
// openingForGame says replaying the same moves — every book line at every
// ply, on a variation, and from a FEN start.
{
  const same = (a, b) => (a === null && b === null) || (!!a && !!b && a.eco === b.eco && a.name === b.name && a.ply === b.ply);
  const tree = ChessTree.createTree();
  let bad = 0, probes = 0;
  for (const [, , moves] of CHESS_OPENINGS) {
    const sans = moves.split(" ");
    let id = 0;
    for (let k = 0; k < sans.length; k++) {
      id = ChessTree.addMove(tree, id, sans[k]).id;
      probes++;
      if (!same(ChessEco.openingAt(tree, id), ChessEco.openingForGame(sans.slice(0, k + 1)))) bad++;
    }
  }
  assert(bad === 0, "openingAt agrees with openingForGame on every ply of every book line, all in one tree (" + probes + " probes, " + bad + " differ)");
  const fen = "rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6";
  const ft = ChessTree.createTree(fen);
  const be3 = ChessTree.addMove(ft, 0, "Be3");
  const e5 = ChessTree.addMove(ft, be3.id, "e5");
  assert(same(ChessEco.openingAt(ft, 0), ChessEco.openingForGame([], fen)) &&
    same(ChessEco.openingAt(ft, e5.id), ChessEco.openingForGame(["Be3", "e5"], fen)), "…and from a FEN start");
  // a transposition reached on a variation names the same opening
  const tt = ChessTree.createTree();
  let a = 0;
  for (const san of "e4 e5 Nf3 Nc6 Bc4".split(" ")) a = ChessTree.addMove(tt, a, san).id;
  let b = ChessTree.mainline(tt)[1].id;
  for (const san of "Bc4 Nc6 Nf3".split(" ")) b = ChessTree.addMove(tt, b, san).id;
  const ha = ChessEco.openingAt(tt, a), hb = ChessEco.openingAt(tt, b);
  assert(ha && hb && ha.eco === hb.eco && ha.name === hb.name, "…and a transposition on a variation classifies like the mainline (" + (hb && hb.name) + ")");
}

// --- the curated book, line by line ------------------------------------
{
  const mismatched = new Set();
  let recognised = 0;
  for (const [eco, id, moves] of CHESS_OPENINGS) {
    const hit = ChessEco.openingForGame(moves.split(" "));
    if (!hit) { failed++; console.error("FAIL " + eco + " " + id + " is not in the table at any ply"); continue; }
    recognised++;
    if (hit.eco === eco) continue;
    const k = eco + " " + id;
    mismatched.add(k);
    if (TOLERATED[k] !== hit.eco) { failed++; console.error("FAIL " + k + " → " + hit.eco + " " + hit.name + " (not tolerated)"); }
  }
  assert(recognised === CHESS_OPENINGS.length, "every book line reaches a table position (" + recognised + "/" + CHESS_OPENINGS.length + ")");
  const agree = CHESS_OPENINGS.length - mismatched.size;
  assert(agree >= CHESS_OPENINGS.length - Object.keys(TOLERATED).length,
    "the book's ECO code agrees with lichess on " + agree + "/" + CHESS_OPENINGS.length + " lines; " + mismatched.size + " tolerated");
  const stale = Object.keys(TOLERATED).filter((k) => !mismatched.has(k));
  assert(stale.length === 0, "the tolerated register only shrinks (" + (stale.length ? "delete: " + stale.join(", ") : "all still mismatch") + ")");
}

// --- names --------------------------------------------------------------
{
  const it = { eco: "C50", name: "Italian Game" };
  assert(ChessEco.localName(it, "en") === "Italian Game", "English shows the lichess name");
  assert(ChessEco.localName(it, "zh-CN") === CHESS_OPENING_NAMES["italian-game"], "Chinese shows the book's name for a joined entry (" + ChessEco.localName(it, "zh-CN") + ")");
  assert(ChessEco.localName(it, "ja") === CHESS_OPENINGS_JA["italian-game"], "Japanese too (" + ChessEco.localName(it, "ja") + ")");
  const far = { eco: "A00", name: "Formation: Hippopotamus Attack" };
  assert(ChessEco.localName(far, "en") === far.name, "English is unchanged for an entry the book does not have");
  assert(ChessEco.localName({ eco: "Z99", name: "Nonexistent Family: Something" }, "zh-CN") === "Nonexistent Family: Something",
    "a family with no translation falls back to the English name");
}

// --- 7.5 §3: families ------------------------------------------------------
//
// The book translates ~195 lines; the other 3600-odd table entries show their
// family (the text before the first colon) in the reader's language and keep
// the variation in English. Every family in the table must be in both
// dictionaries — a lichess table update that brings a new family fails here.
{
  const families = new Map();
  for (const [, name] of Object.values(ctx.ECO_BY_KEY)) {
    const f = name.split(":")[0];
    families.set(f, (families.get(f) || 0) + 1);
  }
  for (const [lang, tbl] of [["zh-CN", OPENING_FAMILIES_ZH], ["ja", OPENING_FAMILIES_JA]]) {
    const missing = [...families.keys()].filter((f) => !tbl[f]);
    assert(missing.length === 0, "every one of the " + families.size + " families in eco.js has a " + lang + " name" +
      (missing.length ? " — missing: " + missing.join(" | ") : ""));
    const orphan = Object.keys(tbl).filter((f) => !families.has(f));
    assert(orphan.length === 0, "…and the " + lang + " dictionary has no family the table lacks" +
      (orphan.length ? " — orphans: " + orphan.join(" | ") : ""));
    const ascii = Object.entries(tbl).filter(([, v]) => /[:,;()]/.test(v));
    assert(ascii.length === 0, "…and no " + lang + " family name carries ASCII punctuation" +
      (ascii.length ? " — " + ascii.map(([k]) => k).join(" | ") : ""));
  }

  // a non-book line: the family translated, the variation left in English
  const bowdler = ChessEco.openingForGame("e4 c5 Bc4".split(" "));
  assert(bowdler && bowdler.eco === "B20" && bowdler.name === "Sicilian Defense: Bowdler Attack",
    "1.e4 c5 2.Bc4 is B20 Sicilian Defense: Bowdler Attack (" + (bowdler && bowdler.name) + ")");
  assert(!ChessEco.BOOK_ID_BY_ENTRY["B20|Sicilian Defense: Bowdler Attack"], "…which the book does not translate");
  assert(ChessEco.localName(bowdler, "zh-CN") === OPENING_FAMILIES_ZH["Sicilian Defense"],
    "22.0 B5: Chinese shows the family, and stops where its names stop — no English after it (" + ChessEco.localName(bowdler, "zh-CN") + ")");
  assert(ChessEco.localName(bowdler, "ja") === OPENING_FAMILIES_JA["Sicilian Defense"],
    "Japanese too (" + ChessEco.localName(bowdler, "ja") + ")");
  assert(ChessEco.localName(bowdler, "en") === "Sicilian Defense: Bowdler Attack", "English is unchanged");
  // 7.5's own example, 「意大利开局：Giuoco Piano, Greco's Attack」, is shown by
  // the app's data, so 7.9 (v7-9-plan §5) translated both of its segments
  const greco = { eco: "C54", name: "Italian Game: Giuoco Piano, Greco's Attack" };
  assert(ChessEco.localName(greco, "zh-CN") === "意大利开局：朱奥科·皮亚诺，格列柯攻击",
    "7.5's example now reads 意大利开局：朱奥科·皮亚诺，格列柯攻击 (" + ChessEco.localName(greco, "zh-CN") + ")");
  const far = { eco: "A00", name: "Formation: Hippopotamus Attack" };
  assert(ChessEco.localName(far, "zh-CN") === OPENING_FAMILIES_ZH.Formation,
    "22.0 B5: an A00 oddity is its family alone (" + ChessEco.localName(far, "zh-CN") + ")");
  // a name with no colon is all family
  const kg = { eco: "Z99", name: "King's Gambit" };
  assert(ChessEco.localName(kg, "zh-CN") === OPENING_FAMILIES_ZH["King's Gambit"], "a name with no colon is translated whole");
}

// --- every variation name the app shows (7.8 §6, 7.9 §5) -------------------
// 7.5 translated the families and left every variation in English, so the
// Chinese screen read 「意大利开局：Two Knights Defense, Fried Liver Attack」.
// Which variations to translate is measured here, not listed by taste: every
// name this app itself puts on screen from its own data — each ply of the 195
// book lines, the first 30 plies of the ten classics, every lesson and puzzle
// position — is looked up, and the names the book does not translate whole are
// cut into their comma-separated segments. 7.8 required the 60 most frequent
// of those segments; 7.9 (v7-9-plan §5) requires every one of them (137
// segments, 387 times shown). A segment with no established Chinese/Japanese
// name is NOT forced: it goes in NO_ESTABLISHED_NAME and stays English,
// visibly, in this file — and, as of 7.9, so does the rest of every variation it
// appears in, so a name is never half Chinese, half English.
{
  const { OPENING_VARIATIONS_ZH, OPENING_VARIATIONS_JA, CHESS_CLASSICS, CHESS_LESSONS, CHESS_PUZZLES, MINED_PUZZLES } = ctx;
  // Obscure eponyms that Chinese chess writing has no settled rendering for;
  // a made-up transliteration would read as a name nobody uses.
  const NO_ESTABLISHED_NAME = new Set([
    "Agincourt Defense", "Polerio Defense", "Neo-Catalan", "Neo-Catalan Declined",
    "Bastrikov Variation", "Mieses-Kotrč Variation", "Pierce Defense", "Nyezhmetdinov-Rossolimo Attack",
    // 7.9
    "Czerniak Defense", "Haxo Gambit", "Suhle Defense", "Rio Gambit Accepted", "l'Hermet Variation",
    "Stoltz Variation", "Bryan Countergambit", "Dufresne Defense",
    // 8.4 (v8-4-plan T2): from the thirty further classics
    "Primitive Pillsbury Variation", "Krause Variation", "Opocensky Variation", "Saduleto Variation",
  ]);
  // Move notation is not English: 「伦敦体系，e6 型」 names a move, as the family
  // table's 「伦敦体系（Be2 型）」 does. It is taken out before looking for Latin.
  const noSan = (s) => s.replace(/(^|[^A-Za-z0-9])[KQRBN]?[a-h][1-8](?![A-Za-z0-9])/g, "$1");
  const seen = new Map();   // "eco|name" → times shown
  const show = (hit) => { if (hit) seen.set(hit.eco + "|" + hit.name, (seen.get(hit.eco + "|" + hit.name) || 0) + 1); };
  const walkLine = (sans) => {
    const names = new Set();
    for (let i = 1; i <= sans.length; i++) {
      const h = ChessEco.openingForGame(sans.slice(0, i));
      if (h && !names.has(h.name)) { names.add(h.name); show(h); }
    }
  };
  for (const [, , moves] of CHESS_OPENINGS) walkLine(moves.split(" "));
  for (const c of [...CHESS_CLASSICS, ...ctx.CHESS_CLASSICS_MORE_ZH.games]) { // v8-4-plan T2: the thirty are read in 读棋 too
    const g = new Chess();
    g.load_pgn(c.pgn, { sloppy: true });
    walkLine(g.history().slice(0, 30));
  }
  const walkFens = (o) => {
    if (!o || typeof o !== "object") return;
    if (typeof o.fen === "string") { try { show(ChessEco.lookupPosition(new Chess(o.fen))); } catch (_) { /* not a position */ } }
    for (const v of Object.values(o)) walkFens(v);
  };
  walkFens(CHESS_LESSONS);
  for (const p of [...CHESS_PUZZLES, ...MINED_PUZZLES]) { try { show(ChessEco.lookupPosition(new Chess(p.fen))); } catch (_) { /* skip */ } }
  // what 7.5 would show: the family translated, the book's own names whole
  const family75 = (key) => !ChessEco.BOOK_ID_BY_ENTRY[key];
  const reach = new Map();
  for (const [, name] of Object.values(ctx.ECO_BY_KEY)) {
    const i = name.indexOf(":");
    if (i >= 0) for (const s of name.slice(i + 1).split(",")) reach.set(s.trim(), (reach.get(s.trim()) || 0) + 1);
  }
  const freq = new Map();
  for (const [k, n] of seen) {
    if (!family75(k)) continue;
    const name = k.slice(k.indexOf("|") + 1);
    const i = name.indexOf(":");
    if (i < 0) continue;
    for (const s of name.slice(i + 1).split(",")) freq.set(s.trim(), (freq.get(s.trim()) || 0) + n);
  }
  const all = [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a) || reach.get(b) - reach.get(a) || (a < b ? -1 : 1));
  const shownTimes = all.reduce((n, s) => n + freq.get(s), 0);
  assert(all.length >= 137, "the app's own data shows at least 137 distinct variation segments (" + all.length + ", shown " + shownTimes + " times)");
  for (const [lang, tbl] of [["zh-CN", OPENING_VARIATIONS_ZH], ["ja", OPENING_VARIATIONS_JA]]) {
    const missing = all.filter((s) => !tbl[s] && !NO_ESTABLISHED_NAME.has(s));
    const covered = all.filter((s) => tbl[s]);
    assert(missing.length === 0, "every variation segment the app shows has a " + lang + " name, or is registered as having none (" +
      covered.length + "/" + all.length + " segments, " + covered.reduce((n, s) => n + freq.get(s), 0) + "/" + shownTimes + " times)" +
      (missing.length ? " — missing: " + missing.join(" | ") : ""));
    const forced = [...NO_ESTABLISHED_NAME].filter((s) => tbl[s] || !freq.has(s));
    assert(forced.length === 0, "…and the no-established-name register is exactly that: untranslated, and shown by the app" +
      (forced.length ? " — " + forced.join(" | ") : ""));
    const latin = Object.entries(tbl).filter(([, v]) => /[A-Za-z,;:()]/.test(noSan(v)));
    assert(latin.length === 0, "…no " + lang + " variation name carries Latin letters (move notation aside) or ASCII punctuation" +
      (latin.length ? " — " + latin.map(([k]) => k).join(" | ") : ""));
    // 7.9 §5: a name is Chinese (Japanese) after its colon, or English — never
    // 「意大利开局：古典变例，Center Attack」. Checked on every name the app's data
    // shows that the book does not translate whole.
    const half = [];
    let whole = 0, english = 0;
    for (const k of seen.keys()) {
      const [eco, name] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
      const i = name.indexOf(":");
      if (i < 0 || !family75(k)) continue;
      const shown = ChessEco.localName({ eco, name }, lang);
      const variation = shown.slice(shown.indexOf("：") + 1);
      if (variation === name.slice(i + 1).trim()) english++;
      else if (!/[A-Za-z]/.test(noSan(variation))) whole++;
      else half.push(name + " → " + shown);
    }
    assert(half.length === 0, "…and every " + lang + " name the app shows reads its variation wholly translated (" + whole +
      ") or wholly English (" + english + "), never half and half" + (half.length ? " — " + half.slice(0, 5).join(" | ") : ""));
  }
  const fried = { eco: "C57", name: "Italian Game: Two Knights Defense, Fried Liver Attack" };
  assert(ChessEco.localName(fried, "zh-CN") === "意大利开局：双马防御，炸肝攻击",
    "the plan's example reads 意大利开局：双马防御，炸肝攻击 (" + ChessEco.localName(fried, "zh-CN") + ")");
  assert(ChessEco.localName(fried, "ja") === OPENING_FAMILIES_JA["Italian Game"] + "：ツー・ナイツ・ディフェンス、フライド・リバー・アタック",
    "…and in Japanese (" + ChessEco.localName(fried, "ja") + ")");
  const center = { eco: "C54", name: "Italian Game: Classical Variation, Center Attack" };
  assert(ChessEco.localName(center, "zh-CN") === "意大利开局：古典变例，中心攻击",
    "7.9's example reads 意大利开局：古典变例，中心攻击 (" + ChessEco.localName(center, "zh-CN") + ")");
  // 22.0 B5: a segment outside the table ends the name at the one before it
  const mixed = { eco: "C55", name: "Italian Game: Two Knights Defense, Perreux Variation" };
  assert(ChessEco.localName(mixed, "zh-CN") === "意大利开局：双马防御",
    "a segment outside the table ends the name before it: 意大利开局：双马防御, never 双马防御，Perreux Variation (" + ChessEco.localName(mixed, "zh-CN") + ")");
  const polerio = { eco: "C58", name: "Italian Game: Two Knights Defense, Polerio Defense" };
  assert(ChessEco.localName(polerio, "ja") === OPENING_FAMILIES_JA["Italian Game"] + "：ツー・ナイツ・ディフェンス",
    "…and so in Japanese (" + ChessEco.localName(polerio, "ja") + ")");
  assert(ChessEco.localName(fried, "en") === fried.name, "English is unchanged");
  console.log("  segments: " + all.map((s) => s + "=" + (OPENING_VARIATIONS_ZH[s] || "—")).join(", "));
}
{

  // a family the book also names must be spelt the same way here, so one
  // opening never appears under two names: for every book line whose table
  // entry is a bare family name, the dictionary agrees with the book
  // (a trailing parenthetical is the book's gloss — 西班牙开局（鲁伊·洛佩斯）—
  // and the book's Japanese "X：アクセプテッド" is written "X・アクセプテッド"
  // here, since a family is followed by its own "：variation").
  //
  // 7.5 registered 11 exceptions here — five openings the book itself spelt
  // two ways (卡罗-卡恩 / 卡罗-康, 王翼印度 / 国王印度, 四马开局 / 四马防御,
  // 彼得罗夫防御 / 俄罗斯防御, 后兵开局 / 后兵对局) and a few lines named
  // after something broader than lichess files them under. 7.6 renamed the
  // book instead, so the register is empty and must stay so: one opening,
  // one name.
  const FAMILY_TOLERATED = {};
  assert(Object.keys(FAMILY_TOLERATED).length === 0, "the family register is empty");
  const twoWays = Object.entries(CHESS_OPENING_NAMES)
    .filter(([, v]) => /卡罗-康|国王印度|四马防御|俄罗斯防御|后兵对局|王兵对局/.test(v)).map(([k]) => k);
  const twoWaysJa = Object.entries(CHESS_OPENINGS_JA)
    .filter(([, v]) => /ロシアン|カロ・カン[：防]|キングズ・インディアン：|ポーン・オープニング|フォー・ナイツ・[デス]/.test(v)).map(([k]) => k);
  assert(twoWays.length === 0 && twoWaysJa.length === 0,
    "the book spells each of those openings one way, in both languages" +
    (twoWays.length + twoWaysJa.length ? " — " + twoWays.concat(twoWaysJa).join(", ") : ""));
  const norm = (s) => s.replace(/（[^）]*）$/, "").replace(/（[^）]*）・/, "・").replace(/：/g, "・");
  const disagree = [];
  const seen = new Set();
  for (const [k, id] of Object.entries(ChessEco.BOOK_ID_BY_ENTRY)) {
    const name = k.slice(k.indexOf("|") + 1);
    if (name.includes(":")) continue;
    for (const [lang, fam, book] of [["zh", OPENING_FAMILIES_ZH, CHESS_OPENING_NAMES], ["ja", OPENING_FAMILIES_JA, CHESS_OPENINGS_JA]]) {
      if (!fam[name] || norm(fam[name]) === norm(book[id])) continue;
      seen.add(k + " " + lang);
      if (!FAMILY_TOLERATED[k + " " + lang]) disagree.push(k + " " + lang + ": " + fam[name] + " ≠ book " + book[id]);
    }
  }
  assert(disagree.length === 0, "family names agree with the book where the book names the bare family" +
    (disagree.length ? " — " + disagree.join("; ") : ""));
  const staleFam = Object.keys(FAMILY_TOLERATED).filter((k) => !seen.has(k));
  assert(staleFam.length === 0, "…and the family register only shrinks" + (staleFam.length ? " (delete: " + staleFam.join(", ") + ")" : ""));

  // coverage in the reader's language: no table entry falls back to all-English
  const english = Object.values(ctx.ECO_BY_KEY).filter(([eco, name]) => ChessEco.localName({ eco, name }, "zh-CN") === name);
  assert(english.length === 0, "no table entry shows an all-English name in Chinese (" + english.length + ")");
  const joined = Object.keys(ChessEco.BOOK_ID_BY_ENTRY).length;
  assert(joined >= 100, "the book lends its translations to " + joined + " table entries");
  assert(ChessEco.ecoName("B90") === "Sicilian Defense: Najdorf Variation", "ecoName() gives the family name of a code (" + ChessEco.ecoName("B90") + ")");
  assert(ChessEco.ecoName("Z99") === null, "…and null for a code that is not one");
}

// --- 6.1 (review): the book join must survive the table arriving late -------
//
// Every context above preloads eco.js, which is *not* the runtime order: the
// table is a chunk, injected after first paint, so eco-lookup.js is evaluated
// while window.ECO_BY_KEY is undefined. BOOK_ID_BY_ENTRY used to be built by
// an eager IIFE at that moment — openingForGame returned null for every book
// line, the map came out empty and stayed empty for the rest of the session,
// and localName() fell back to the English lichess name for Chinese and
// Japanese for ever. This context reproduces the real order.
{
  const late = { console };
  late.globalThis = late;
  late.window = late;
  vm.createContext(late);
  // note the absence of eco.js here — exactly what the page sees at boot
  for (const m of ["chess.js", "eco-lookup.js", "openings.js", "openings-en.js", "openings-ja.js"]) {
    vm.runInContext(compileModuleSync(path.join(root, "src/web/js", m)), late, { filename: m });
  }
  const E = late.ChessEco;
  assert(!E.loaded(), "the table is absent while eco-lookup.js is evaluated");
  assert(E.openingForGame(["e4", "e5"]) === null, "…so a lookup answers null, as designed");

  // now the chunk lands, the way loadChunk's injected script lands
  vm.runInContext(compileModuleSync(path.join(root, "src/web/js/eco.js")), late, { filename: "eco.js" });
  const hit = E.openingForGame(["e4", "e5"]);
  assert(hit && hit.eco, "once the chunk is here the lookup works again");

  // the point of the test: the localised name, not the English fallback
  const zh = E.localName(hit, "zh-CN");
  assert(zh !== hit.name, "localName() gives the Chinese name, not the English fallback (" + zh + ")");
  assert(Object.keys(E.BOOK_ID_BY_ENTRY).length > 100,
    "…because the book join is built on first use, not at load (" + Object.keys(E.BOOK_ID_BY_ENTRY).length + " entries)");

  // and it agrees with the eager context above, so laziness changed nothing else
  const eager = ChessEco.localName(ChessEco.openingForGame(["e4", "e5"]), "zh-CN");
  assert(zh === eager, "…and it matches the preloaded context (" + zh + " / " + eager + ")");
}

// 26.0 E: the curated book (openings.js) left the first paint for
// chunk-mined.js, which can land after the ECO table. A name drawn then would
// be the family's (familyName) and turn into the book's a moment later, so
// until the book is here the game has no name at all — empty first, filled
// when the chunk arrives (v25-2-plan's second prerequisite) — and loaded()
// says no, so whenReady() callers wait for it.
{
  const late = { console };
  late.globalThis = late;
  late.window = late;
  vm.createContext(late);
  for (const m of ["chess.js", "eco-lookup.js", "eco.js", "opnames-zh-chunk.js"]) {
    vm.runInContext(compileModuleSync(path.join(root, "src/web/js", m)), late, { filename: m });
  }
  const E = late.ChessEco;
  const italian = ["e4", "e5", "Nf3", "Nc6", "Bc4"];
  assert(late.ECO_BY_KEY && late.OPENING_VARIATIONS_ZH && !late.CHESS_OPENINGS, "26.0 E: the table and its Chinese names are here, the book is not");
  assert(!E.loaded(), "26.0 E: …so the lookup is not loaded (whenReady waits for the book too)");
  assert(E.openingForGame(italian) === null, "26.0 E: …and a game has no name yet, not a provisional one");
  // the book lands, as chunk-mined.js does (mined-chunk.js re-exports openings.js)
  vm.runInContext(compileModuleSync(path.join(root, "src/web/js/openings.js")), late, { filename: "openings.js" });
  const hit = E.openingForGame(italian);
  assert(E.loaded() && hit && hit.eco === "C50" && E.localName(hit, "zh-CN") === late.CHESS_OPENING_NAMES["italian-game"],
    "26.0 E: once the book is here the name is the book's, in Chinese (" + (hit && E.localName(hit, "zh-CN")) + ")");
}

// 27.0 (R4): a book that failed to load must not take every opening name with
// it — once its chunk has failed, the table's own name stands. (No document in
// this context, so loadChunk for the book rejects, as a missing file does.)
{
  const late = { console, Promise, Error };
  late.globalThis = late;
  late.window = late;
  vm.createContext(late);
  for (const m of ["chess.js", "chunk.js", "eco-lookup.js", "eco.js", "opnames-zh-chunk.js"]) {
    vm.runInContext(compileModuleSync(path.join(root, "src/web/js", m)), late, { filename: m });
  }
  const E = late.ChessEco;
  const italian = ["e4", "e5", "Nf3", "Nc6", "Bc4"];
  assert(E.openingForGame(italian) === null && !E.loaded(), "27.0 R4: before the book's fate is known, no provisional name (26.0 E)");
  await E.ready();
  const hit = E.openingForGame(italian);
  assert(E.loaded() && hit && hit.eco === "C50" && /Italian/.test(hit.name), "27.0 R4: once the book's chunk has failed, the table's own name stands (" + (hit && hit.name) + ")");
}

if (failed) { console.error(failed + " test(s) failed"); process.exit(1); }
console.log("all passed");
