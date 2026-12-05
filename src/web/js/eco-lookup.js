/**
 * Opening recognition by position, over the full ECO table in eco.js.
 *
 * openings.js matches a SAN prefix, which is right for *drilling* a line but
 * wrong for *naming* a game: 1.e4 e5 2.Bc4 Nc6 3.Nf3 is the Italian by
 * transposition, and a game loaded from a `[FEN]` has no prefix at all.
 * Here every position along the game is looked up and the deepest hit wins,
 * so both cases classify (v6-plan Q2.7).
 *
 * The key is ChessFide.positionKey — the same normalisation the repetition
 * rule uses (no counters, ep only when a capture is legal), and the same one
 * scripts/gen-eco.mjs wrote the table with. One function on both sides is
 * what keeps a generated table and a live board agreeing.
 *
 * Names come from lichess in English. The curated book already carries the
 * Chinese and Japanese names of its 195 lines, and those are reused rather
 * than retranslated: a lichess entry is joined to a book line when the book
 * line's deepest position in the table *is* that entry, and the ECO codes
 * agree. The join is built once at load from the book itself; nothing here
 * is typed twice. Entries with no book line (most of the table) keep their
 * variation name in English but show the *family* — the text before the
 * first colon — in the reader's language (7.5): 149 families cover all 3810
 * entries, where full translations would be 3810 strings.
 * @module eco-lookup
 */
import { Chess } from "./chess.js";
import { loadChunk, chunkReady } from "./chunk.js";
import { ChessFide } from "./fide.js";
import { ChessTree } from "./game-tree.js";
import { MINED_CHUNK, BOOK_GLOBAL } from "./lazy-content.js";

  /** The table's key for the position `chess` is at. */
  function positionKey(chess) {
    return ChessFide.positionKey(chess.fen(), chess);
  }

  // 6.1: the table is 462 KB — a third of everything index.html parsed before
  // the first paint, for a label that appears beside a game once one exists.
  // It is its own chunk now (scripts/bundle.mjs builds js/chunk-eco.js) and
  // arrives when something first asks. Until then every lookup answers null,
  // which is what the caller already renders when a position is not in the
  // book, so nothing downstream needed a new state to understand.
  const ECO_GLOBAL = "ECO_BY_KEY";
  const table = () => (typeof window !== "undefined" ? window[ECO_GLOBAL] : globalThis[ECO_GLOBAL]) || null;
  /** Fetch the table if it is not here yet. @returns {Promise<void>} */
  // 15.0 P: the Chinese family and variation names come with it (chunk-opnames-zh.js)
  const NAMES_GLOBAL = "OPENING_VARIATIONS_ZH";
  // 26.0 E: and the curated book (openings.js), which left the first paint
  // for chunk-mined.js. A game's name is the book's translation when the
  // entry is one of the book's lines (localName), so a name drawn before the
  // book came would be a different one a moment later; openingForGame and
  // openingAt answer null until it is here — the name is empty first and
  // filled when the chunk arrives, as it already was for the table.
  const bookRows = () => { const r = globalThis[BOOK_GLOBAL]; return Array.isArray(r) ? r : null; };
  // 27.0 (R4): a book that failed to load must not take every opening name
  // with it — before 26.0 the names needed only the table. Once its chunk has
  // failed, the table's own names stand (a later ready() tries the book again)
  const bookState = { failed: false };
  const bookOk = () => !!bookRows() || bookState.failed;
  function ready() {
    return Promise.all([loadChunk("chunk-eco.js", ECO_GLOBAL), loadChunk("chunk-opnames-zh.js", NAMES_GLOBAL),
      loadChunk(MINED_CHUNK.file, BOOK_GLOBAL).then(() => { bookState.failed = false; }, () => { bookState.failed = true; })]).then(() => undefined);
  }
  /** Is the table here? Callers render without it and re-render on ready(). */
  function loaded() { return chunkReady(ECO_GLOBAL) && chunkReady(NAMES_GLOBAL) && bookOk(); }
  // One shared wait, so a caller that redraws on every move does not stack a
  // callback per move on the one load. The latch lives here rather than beside
  // the caller: app.js keeps its state in the store and nothing else (see the
  // module-level-let rule in scripts/test-chess.mjs), and this is not app
  // state — it is this module's own bookkeeping about its own chunk.
  const waiters = [];
  let loading = false;
  /** Call `fn` once, when the table has arrived. No-op if it already has. */
  function whenReady(fn) {
    if (loaded()) return;
    waiters.push(fn);
    if (loading) return;
    loading = true;
    ready().then(() => { for (const w of waiters.splice(0)) { try { w(); } catch (_) { /* a redraw is not worth a throw */ } } })
      .catch(() => { waiters.length = 0; loading = false; });
  }

  /** The table entry for exactly this position, or null. */
  function lookupPosition(chess) {
    const t = table();
    if (!t) return null;
    const hit = t[positionKey(chess)];
    return hit ? { eco: hit[0], name: hit[1] } : null;
  }

  /**
   * The deepest position along a game that the table knows.
   *
   * Deepest rather than first because ECO is a tree: 1.e4 is B00, 1.e4 c5 is
   * B20, and the line keeps refining until the book runs out. The game is
   * replayed from `startFen` (null = standard start) — from a chess.js
   * instance its history is replayed on a scratch board so the caller's
   * board is not undone and rebuilt.
   *
   * @param {object|string[]} chessOrSanList a chess.js instance, or SAN moves
   * @param {string|null} [startFen] where the SAN list starts; ignored when a
   *   chess.js instance is passed (its own start position is recovered)
   * @returns {{eco: string, name: string, ply: number}|null} ply = how many
   *   moves in the hit was found (0 = the start position itself)
   */
  function openingForGame(chessOrSanList, startFen) {
    let sans, from;
    if (Array.isArray(chessOrSanList)) {
      sans = chessOrSanList;
      from = startFen || null;
    } else {
      // recover the start position without touching the caller's board:
      // undo to the root, read it, replay — history() is preserved by the replay
      const g = chessOrSanList;
      sans = g.history();
      for (let i = 0; i < sans.length; i++) g.undo();
      from = g.fen();
      for (const san of sans) g.move(san);
    }
    const t = table();
    if (!t || !bookOk()) return null;
    const g = from ? new Chess(from) : new Chess();
    let best = null;
    const probe = (ply) => {
      const hit = t[positionKey(g)];
      if (hit) best = { eco: hit[0], name: hit[1], ply };
    };
    probe(0);
    for (let i = 0; i < sans.length; i++) {
      if (!g.move(sans[i])) break;
      probe(i + 1);
    }
    return best;
  }

  /**
   * openingForGame for the line root → `nodeId` of a game tree, without the
   * replay (v8-0-plan F2). Each node keeps the deepest hit on the path to it,
   * so a new move costs one table probe and stepping through a finished game
   * costs none. Cached only once the table is here: before that every answer
   * is null, and a null remembered then would outlive the table's arrival.
   * @returns {{eco: string, name: string, ply: number}|null}
   */
  function openingAt(tree, nodeId) {
    const t = table();
    if (!t || !bookOk()) return null;
    const best = ChessTree.derive(tree, nodeId, "eco", (n, above) => {
      const hit = t[ChessTree.nodeKey(n)];
      return hit ? { eco: hit[0], name: hit[1], ply: ChessTree.depthOf(tree, n.id) } : (above || null);
    });
    return best ? { eco: best.eco, name: best.name, ply: best.ply } : null;
  }

  /**
   * The broadest English name filed under an ECO code, or null.
   * Built on first use rather than at load: the table it reads is a chunk now
   * and is usually not here yet when this module is evaluated (6.1).
   */
  let NAME_BY_ECO = null;
  function nameByEco() {
    const t = table();
    if (!t) return null;
    if (NAME_BY_ECO) return NAME_BY_ECO;
    const out = {};
    for (const [eco, name] of Object.values(t)) {
      // the shortest name is the family name; longer ones are its variations
      if (!out[eco] || name.length < out[eco].length) out[eco] = name;
    }
    NAME_BY_ECO = out;
    return out;
  }
  function ecoName(eco) {
    const tbl = nameByEco();
    return (tbl && tbl[eco]) || null;
  }

  /**
   * lichess `eco|name` → openings.js line id, from the book's own lines.
   *
   * Built by playing each book line and taking the table's deepest hit, kept
   * only when the codes agree — a book line filed under C88 whose deepest
   * position lichess files under C92 is a different (finer) claim, and lending
   * the C88 name to it would be wrong. First line to claim an entry keeps it.
   */
  // Built on first use, not at load. It plays every book line through
  // openingForGame, which needs the table — and the table is a chunk now (6.1),
  // absent while this module is evaluated. Built eagerly it came out empty and
  // stayed empty, so localName() fell back to English for every entry in
  // Chinese and Japanese. The static test missed it because it preloads eco.js.
  let BOOK_ID_BY_ENTRY = null;
  function bookIdByEntry() {
    if (BOOK_ID_BY_ENTRY) return BOOK_ID_BY_ENTRY;
    if (!table() || !bookRows()) return null;
    const out = {};
    for (const [eco, id, moves] of bookRows()) {
      const hit = openingForGame(moves.split(" "));
      if (!hit || hit.eco !== eco) continue;
      const k = hit.eco + "|" + hit.name;
      if (!out[k]) out[k] = id;
    }
    BOOK_ID_BY_ENTRY = out;
    return out;
  }

  // v8-0-plan F5: every table but the Chinese one is in a language chunk
  // (lazy-content.js), so those are read off the window when asked — the
  // current language's chunk is there before anything names an opening.
  const onWindow = (name) => () => globalThis[name] || null;
  // 26.0 E: the Chinese ones too, now that they ride in chunk-mined.js with the book
  const LOCAL = { "zh-CN": onWindow("CHESS_OPENING_NAMES"), ja: onWindow("CHESS_OPENINGS_JA"), en: onWindow("CHESS_OPENINGS_EN") };
  // Family names: the Japanese ones are in chunk-lang-ja.js (v8-0-plan F5);
  // 15.0 P: the Chinese ones in chunk-opnames-zh.js, which ready() fetches
  // with the table. Until then a name stays lichess's English, and a caller
  // that names games from a PGN header asks for them (library-ui libEcoName).
  const FAMILY = { "zh-CN": onWindow("OPENING_FAMILIES_ZH"), ja: onWindow("OPENING_FAMILIES_JA") };
  // 7.8 (v7-8-plan §6): the most frequent variation names too, one
  // comma-separated segment at a time, keyed by lichess's English segment
  const VARIATION = { "zh-CN": onWindow("OPENING_VARIATIONS_ZH"), ja: onWindow("OPENING_VARIATIONS_JA") };
  const LIST_SEP = { "zh-CN": "，", ja: "、" };

  /**
   * `"Two Knights Defense, Fried Liver Attack"` → `"双马防御，炸肝攻击"`.
   * Never mixed (7.9 §5: 「古典变例，Center Attack」 reads as unfinished), and
   * since 22.0 never English under a translated family either: the segments
   * this language has, up to the first it has not.
   */
  function variationName(rest, lang) {
    const tbl = VARIATION[lang] && VARIATION[lang]();
    if (!tbl || !rest) return rest;
    const segs = rest.split(",").map((s) => s.trim());
    // 22.0 B5: as far as the table goes, and no further. 7.9 kept a
    // variation whole in English when any segment was missing, so a Chinese
    // panel was headed 「法兰西防御：Hecht-Reefschläger Variation」; the name
    // now stops at the last segment that has one in this language — the
    // family alone when the first does not. The ECO code beside it still
    // tells the lines apart.
    const known = segs.findIndex((s) => !tbl[s]);
    return (known < 0 ? segs : segs.slice(0, known)).map((s) => tbl[s]).join(LIST_SEP[lang]);
  }

  /**
   * `"Italian Game: Giuoco Piano"` → `"意大利开局：<the variation in zh>"`, or
   * just the family (`"意大利开局"`) when variationName() has no translation for
   * the variation's first segment — never an English segment in a CJK name
   * (22.0 B5; through 21.0 the untranslated variation stayed in English). Null
   * when the family is not in `lang`'s table. A name with no colon is all
   * family. Both CJK languages join with the full-width colon, as the rest
   * of their copy does (scripts/cjk-punct.mjs).
   */
  function familyName(name, lang) {
    const tbl = FAMILY[lang] && FAMILY[lang]();
    if (!tbl || !name) return null;
    const i = name.indexOf(":");
    const fam = tbl[i < 0 ? name : name.slice(0, i)];
    if (!fam) return null;
    const rest = i < 0 ? "" : variationName(name.slice(i + 1).trim(), lang);
    return rest ? fam + "：" + rest : fam;
  }

  /**
   * The name to show for a table entry in `lang`.
   *
   * The book's translation when the entry is one of the book's lines, else
   * the family translated with as much of the variation as has a translation
   * (familyName), else the lichess English name. English also prefers lichess: the book's English
   * is a translation of its Chinese, the table's is the source.
   * @param {{eco: string, name: string}} entry from lookupPosition / openingForGame
   * @param {"zh-CN"|"en"|"ja"} lang
   */
  /**
   * 14.0 A3: the book id for one entry, indexing only the book's lines under
   * its ECO code (a handful) — the whole index replayed all 195 lines on the
   * first name asked for, a long task at launch.
   */
  const idsByEco = new Map();
  function bookIdOf(entry) {
    if (BOOK_ID_BY_ENTRY) return BOOK_ID_BY_ENTRY[entry.eco + "|" + entry.name];
    if (!table() || !bookRows()) return undefined;
    let ids = idsByEco.get(entry.eco);
    if (!ids) {
      ids = {};
      for (const [eco, id, moves] of bookRows()) {
        if (eco !== entry.eco) continue;
        const hit = openingForGame(moves.split(" "));
        if (!hit || hit.eco !== eco) continue;
        const k = hit.eco + "|" + hit.name;
        if (!ids[k]) ids[k] = id;
      }
      idsByEco.set(entry.eco, ids);
    }
    return ids[entry.eco + "|" + entry.name];
  }

  function localName(entry, lang) {
    if (!entry) return null;
    if (lang === "en") return entry.name;
    const id = bookIdOf(entry);
    const tbl = LOCAL[lang] && LOCAL[lang]();
    return (id && tbl && tbl[id]) || familyName(entry.name, lang) || entry.name;
  }

  export const ChessEco = {
    positionKey, lookupPosition, openingForGame, openingAt, ecoName, localName, familyName, ready, loaded, whenReady,
    get BOOK_ID_BY_ENTRY() { return bookIdByEntry() || {}; },
    get size() { const t = table(); return t ? Object.keys(t).length : 0; },
  };
