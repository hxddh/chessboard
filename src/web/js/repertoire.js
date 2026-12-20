/**
 * 我的开局书 —— the player's own repertoire, as lines.
 *
 * The app has had an opening trainer since 6.0, drilled from the 195 vendored
 * ECO lines. That book teaches opening *principles* through the openings
 * everybody plays. It cannot teach the one thing a player past the beginning
 * actually needs: **their own** repertoire — the four or five things they
 * intend to play, and the answers they intend to give.
 *
 * So this is the second book, and it is imported rather than authored: a PGN
 * with variations (what every repertoire tool and every coach hands out) comes
 * in, every root-to-leaf path through it becomes a line, and the lines become
 * drills on exactly the rails the ECO book already runs on —
 * `opening-tree.js` builds the tree, `drills.js` mints the ids, `srs.js`
 * schedules the review. Nothing here is a second implementation of any of
 * that; what is here is the part that did not exist: turning a file of
 * variations into that shape, and saying what the book does not cover.
 *
 * Two books, not one, because the same person's White repertoire and Black
 * repertoire are two different bodies of work — and because a drill has to
 * know which chair you sit in before it can ask you anything.
 *
 * Pure: text and rows in, rows out. No storage, no DOM, no engine.
 * @module repertoire
 */
import { ChessDrills } from "./drills.js";  // hash36: one id scheme in this app

/**
 * Lines per side. The lines live in IndexedDB (rep-lines.js, v8-2-plan T4),
 * and this is a guard, not a budget. It is the by-position records that
 * grow (rep-book.js, one per position, both FEN keys stored): measured on
 * 16-ply lines branching at random, 2,000 lines → 17,700 records, 5.6 MB,
 * indexed in 0.3 s; 5,000 → 42,500 records, 13.5 MB, 0.7 s — and an edit
 * indexes its side again. 20,000 would be ~54 MB and ~3 s an edit.
 */
const MAX_LINES = 5000;
/** Plies deep enough to be a line rather than a first move. */
const MIN_PLIES = 2;
/** Longest path this will follow — a whole annotated game is not a line. */
const MAX_PLIES = 40;
/** The same bound for an exported book (`linesFrom` exact): only a guard. */
const EXACT_PLIES = 400;
/**
 * Where a line has to begin.
 *
 * A repertoire line is a string of moves from the starting position: that is
 * what `opening-tree.js` replays and what a drill hands the player. 7.2 read
 * a `[SetUp]/[FEN]` game as a line anyway — measured: the endgame file
 * `1... Rd8 2. Rb1 Rd2` came out as a line whose very first move is illegal
 * from the array, so it minted a drill nobody could ever solve and said
 * nothing. 7.1 had already fixed the same class of bug on the library's
 * importer (`foldGame` ignoring the start FEN); this path did not inherit it.
 */
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** SAN text, one space between moves — the id must not depend on whitespace. */
function normalize(sans) {
  return (Array.isArray(sans) ? sans : String(sans || "").split(/\s+/))
    .map((s) => String(s || "").trim()).filter(Boolean).join(" ");
}

/**
 * Every root-to-leaf path through one parsed game.
 *
 * A repertoire PGN is a tree written as a mainline with variations, and the
 * variations are the whole point: they are the answers to the replies. The
 * importer for a *game* (library.js) deliberately keeps the mainline only —
 * "a game's variations are the annotator's opinion, and what this library
 * measures is what the player actually played". Here the opposite is true,
 * and for the same reason: what this book holds is what the player intends
 * to play, which is all of it.
 *
 * Depth-first, so the mainline comes out first and the book reads in the
 * order it was written.
 * @param {object} root a pgn-parser node with `children`
 * @param {number} [maxPlies] MAX_PLIES
 * @returns {string[][]} paths in SAN
 */
function pathsOf(root, maxPlies) {
  const cap = maxPlies || MAX_PLIES;
  const out = [];
  const walk = (node, acc) => {
    const kids = (node && node.children) || [];
    if (!kids.length || acc.length >= cap) {
      if (acc.length) out.push(acc.slice());
      return;
    }
    for (const kid of kids) {
      acc.push(kid.san);
      walk(kid, acc);
      acc.pop();
    }
  };
  walk(root, []);
  return out;
}

/**
 * The lines in a parsed PGN file, deepest-first within each game.
 *
 * Games that start somewhere other than the initial array are skipped and
 * counted, so the caller can say why rather than quietly importing nothing —
 * see START_FEN.
 * v8-1-plan T3: `exact` reads a file this app exported from a book
 * (rep-book.js toPgn, tagged `[RepSide]`) exactly as written — its one-move
 * branches and its deep ones included. By position a book can hold both: a
 * transposition or a repetition ends a branch early, and continues one past
 * any single line's depth. MIN_PLIES and MAX_PLIES are rules for a file
 * someone else wrote; applied to our own they would lose moves.
 * @param {object[]} games parsed games, each with a `root`
 * @param {boolean} [exact]
 * @returns {{lines: string[], skipped: number}} SAN text per line
 */
function linesFrom(games, exact) {
  const out = [];
  let skipped = 0;
  for (const g of games || []) {
    if (!g || !g.root) continue;
    if (g.root.fen && g.root.fen !== START_FEN) { skipped++; continue; }
    for (const path of pathsOf(g.root, exact ? EXACT_PLIES : MAX_PLIES)) {
      if (path.length < (exact ? 1 : MIN_PLIES)) continue;
      out.push(normalize(path));
    }
  }
  return { lines: out, skipped };
}

/**
 * Merge lines into a side's book.
 *
 * Two rules, both of which fall out of what a repertoire is rather than out
 * of convenience:
 *
 * **A line already in the book is not added twice** — re-importing a file
 * after editing one variation must leave the rest of the book, and the
 * progress attached to it, exactly where it was. Identity is the moves, so
 * this survives a renamed file, a re-exported PGN, a different move-number
 * style.
 *
 * **A line that is a prefix of one already there adds nothing.** The deeper
 * line already contains every question the shorter one would ask, and both
 * in the book would mean drilling the same first eight plies twice under two
 * ids. The converse also holds: a new line that *extends* one in the book
 * replaces it.
 *
 * One pass, not a pass per line (7.4 D4). 7.2 compared every incoming line
 * against the whole book so far, so a 20000-leaf file cost 90.8 s on the main
 * thread before the cap cut it to 400. Sorting the keys `sans + " "` puts every
 * line that extends L after L with nothing but other extensions of L in
 * between, so "is L a prefix of something here" is a look at its neighbour.
 * Names are asked for last, for the survivors only.
 *
 * @param {object[]} lines the book's current entries
 * @param {string[]} fresh normalised SAN texts
 * @param {(sans: string) => {eco: string, name: string}|null} nameOf
 * @returns {{lines: object[], added: number, dup: number, dropped: string[], replaced: string[]}}
 *          `replaced` are the ids of shorter lines a deeper one took over from;
 *          `dropped` the ids the cap pushed out (and new lines it never let
 *          in). Two lists because they are two different sentences: only the
 *          cap is worth telling the player about (7.4 D3). The caller owes
 *          both the same cleanup. `added` counts new lines that are in the
 *          book at the end — not ones a later, deeper line in the same file
 *          took over, and not ones the cap turned away.
 */
function addLines(lines, fresh, nameOf) {
  const old = (lines || []).slice();
  const have = new Set(old.map((l) => l.sans));
  const incoming = [];
  const seen = new Set();
  let dup = 0;
  for (const sans of fresh || []) {
    if (!sans) continue;
    if (have.has(sans) || seen.has(sans)) { dup++; continue; }
    seen.add(sans);
    incoming.push(sans);
  }
  // every distinct line, old and new; a line is covered when its sorted
  // neighbour extends it
  const keys = [...have, ...seen].map((x) => x + " ").sort();
  const covered = new Set();
  for (let i = 0; i + 1 < keys.length; i++) {
    if (keys[i + 1].startsWith(keys[i])) covered.add(keys[i].slice(0, -1));
  }
  const out = [];
  const replaced = [];
  // a book line that something deeper now extends leaves the book; its id
  // goes with it, and whatever hangs off that id has to go too
  for (const l of old) {
    if (covered.has(l.sans)) replaced.push(l.id);
    else out.push(l);
  }
  const firstNew = out.length;
  for (const sans of incoming) {
    // contained in something deeper, in the book or in this same file
    if (covered.has(sans)) { dup++; continue; }
    // `rep-`, never `op-`: a repertoire line is very often exactly a line
    // the built-in book also holds, and `drillId` derives its id from the
    // ECO code and the moves — so the two would share an id, and solving
    // one would silently mark the other solved. Derived from the moves
    // ALONE, not from the name: the ECO code arrives later (fillNames),
    // and an id that changed when a name turned up would take the progress
    // hanging off it with it — the very failure drills.js is a monument to.
    out.push({ id: "rep-" + ChessDrills.hash36(sans), sans, eco: "", name: "" });
  }
  // oldest out first, the same rule the library uses when it fills up
  const cut = Math.max(0, out.length - MAX_LINES);
  const dropped = out.slice(0, cut).map((l) => l.id);
  const kept = out.slice(cut);
  const added = out.length - Math.max(firstNew, cut);
  for (let i = Math.max(0, firstNew - cut); i < kept.length; i++) {
    const named = (nameOf && nameOf(kept[i].sans)) || null;
    if (named) { kept[i].eco = named.eco; kept[i].name = named.name; }
  }
  return { lines: kept, added, dup, dropped, replaced };
}

/** The book as `opening-tree.js` rows: [eco, id, sanSequence]. */
function rowsOf(lines) {
  return (lines || []).map((l) => [l.eco || "REP", l.id, l.sans]);
}

/**
 * The ECO codes this book covers.
 *
 * A line's code is the code of its deepest named position, which is what
 * `ChessEco.openingForGame` answers — the same call the library uses to name
 * a game. So "covered" means the same thing on both sides of the comparison
 * that `gaps()` makes, which is the only way that comparison means anything.
 */
function coveredEcos(lines) {
  const out = new Set();
  for (const l of lines || []) if (l && l.eco) out.add(l.eco);
  return out;
}

/**
 * Openings this player actually plays that the book says nothing about.
 *
 * The reason this is worth more in 7.2 than the same list would have been in
 * 7.0: before 7.1 the app could compute a set difference against the built-in
 * book and say "you have no preparation here", which is a sentence about a
 * list. `diagnose().ecos` is a sentence about the player — how many games,
 * won and lost — so the gap can be ordered by what it has actually cost
 * them, and the worst gap goes first.
 *
 * Sorted by losses, then by games: the opening you keep losing in and have
 * nothing written down about is the one to write down first.
 *
 * @param {object[]} ecos `Library.diagnose().ecos` rows
 * @param {Set<string>} covered from `coveredEcos`
 * @param {number} minGames ignore an opening met once — that is not a gap yet
 */
function gaps(ecos, covered, minGames) {
  const floor = Number.isFinite(minGames) ? minGames : 2;
  return (ecos || [])
    .filter((e) => e && e.eco && e.n >= floor && !covered.has(e.eco))
    .sort((a, b) => b.loss - a.loss || b.n - a.n)
    .slice(0, 8);
}

/**
 * 30.0: the book's moves from a position, by move order — the fallback for
 * the two questions below when the book's by-position records (rep-book.js,
 * in chunk-rep.js) are not in yet. Prefix walk: no chess rules needed.
 */
function prefixMoves(lines, sans, n) {
  const out = new Set();
  for (const l of lines || []) {
    const m = l.sans.split(" ");
    if (m.length <= n) continue;
    let ok = true;
    for (let i = 0; i < n; i++) if (m[i] !== sans[i]) { ok = false; break; }
    if (ok) out.add(m[n]);
  }
  return out;
}

/**
 * v10-0-plan T4: where a game left this side's book, as the review asks it.
 *
 * 30.0: by position when the caller can say what the book plays from each
 * position (`pos.movesAt(key)`, rep-book.js's records, and `pos.keys`: the
 * game's position keys before each move and after the last). A position is
 * a position whichever order reached it, so 1. Nf3 d5 2. d4 is in a book
 * that says 1. d4 d5 2. Nf3 — and a game that leaves the book's order but
 * comes back to one of its positions later has not left it: the walk picks
 * up from there, and the answer says so (`transposed`). Without `pos`, the
 * 29.0 walk by move order.
 *
 *   empty    the side has no book at all
 *   silent   the book stops here: the side's move (or the one after the
 *            opponent's reply) is the first it does not answer
 *   differs  the book plays something else here (`book`: what it plays)
 *   left     the opponent played a move the book does not have here
 *   inBook   the game stayed in the book for all of the first `maxPly` plies
 *
 * @param {object[]} lines the side's book ({sans})
 * @param {string[]} sans the game's moves from the starting position
 * @param {"w"|"b"} side whose book
 * @param {number} [maxPly] how far the opening reaches (24 plies)
 * @param {{keys: string[], movesAt: (key: string) => Set<string>|null}} [pos]
 * @returns {{kind: string, ply?: number, book?: string[], transposed?: boolean}}
 */
function checkGame(lines, sans, side, maxPly, pos) {
  if (!lines || !lines.length) return { kind: "empty" };
  const want = Math.min((sans || []).length, Number.isFinite(maxPly) ? maxPly : 24);
  const byPos = !!(pos && pos.movesAt && pos.keys && pos.keys.length > want);
  const at = (i) => {
    if (!byPos) return prefixMoves(lines, sans, i);
    const m = pos.movesAt(pos.keys[i]);
    return m && m.size ? m : new Set();
  };
  let transposed = false;
  const done = (o) => (transposed ? Object.assign(o, { transposed }) : o);
  for (let i = 0; i < want;) {
    const next = at(i);
    const mine = side === "b" ? i % 2 === 1 : i % 2 === 0;
    if (!next.size) return done(mine ? { kind: "silent", ply: i } : i + 1 < want ? { kind: "silent", ply: i + 1 } : { kind: "inBook" });
    if (next.has(sans[i])) { i++; continue; }
    if (byPos) {
      // off the book's order here — back on one of its positions later?
      let j = i + 1;
      while (j < want && !at(j).size) j++;
      if (j < want) { transposed = true; i = j; continue; }
    }
    return done(mine ? { kind: "differs", ply: i, book: [...next] } : { kind: "left", ply: i });
  }
  return done({ kind: "inBook" });
}

/**
 * The sparring partner's book reply after `sans`, or null when out of book.
 *
 * 30.0: by position when the caller has the book's records (`pos.key`, the
 * position on the board, and `pos.movesAt`) — so a transposition stays in
 * the book and a take-back into it finds it again. Each distinct move is one
 * candidate, weighted by `pos.weightOf(san)` (your answer to it is weak or
 * overdue: sparWeight), not by how many of the PGN's lines pass through it —
 * 29.0's rule, which drilled whatever the file happened to repeat.
 * @param {Array<{sans: string}>} lines the book of the side the player sits on
 * @param {string[]} sans the game so far
 * @param {() => number} [rng]
 * @param {{key: string, movesAt: Function, weightOf?: (san: string) => number}} [pos]
 * @returns {string|null}
 */
function pickSparReply(lines, sans, rng, pos) {
  if (!lines || !lines.length) return null;
  const set = pos && pos.movesAt && pos.key ? pos.movesAt(pos.key) : prefixMoves(lines, sans || [], (sans || []).length);
  if (!set || !set.size) return null;
  const moves = [...set];
  const w = moves.map((san) => Math.max(0, Number(pos && pos.weightOf ? pos.weightOf(san) : 1) || 0));
  const total = w.reduce((a, x) => a + x, 0);
  if (!(total > 0)) return moves[0];
  let r = (rng || Math.random)() * total;
  for (let i = 0; i < moves.length; i++) { r -= w[i]; if (r < 0) return moves[i]; }
  return moves[moves.length - 1];
}

/**
 * How much a sparring reply is worth drilling: 1, plus 2 when the player's
 * answer to it is a card they missed last time, plus 1 when it is due. The
 * card is the player's own move in the position the reply leads to.
 * @param {object|null} card srs entry {s, n, due} of the player's answer
 * @param {number} now ms epoch
 */
function sparWeight(card, now) {
  if (!card) return 1;
  let w = 1;
  if (card.n > 0 && card.s === 0) w += 2;
  if (Number(card.due) <= now) w += 1;
  return w;
}

export const ChessRepertoire = {
  checkGame, pickSparReply, sparWeight,
  MAX_LINES, MIN_PLIES, MAX_PLIES, START_FEN,
  normalize, pathsOf, linesFrom, addLines, rowsOf, coveredEcos, gaps,
};
