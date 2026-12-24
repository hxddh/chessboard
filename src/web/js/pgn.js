/**
 * PGN text utilities — pure string work, no game state and no DOM.
 * Kept out of app.js so the parsing rules can be read (and tested) on their
 * own; scripts/test-chess.mjs exercises them directly.
 * @module pgn
 */
  /** The four result tokens a movetext can end with. */
  const RESULTS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

  /**
   * Movetext without its trailing result token.
   *
   * chess.js's pgn() appends the result when the header has one, and the
   * exporter appends its own: an imported `… 1-0` came back out as `… 1-0 *`
   * (v6-plan D1). The exporter owns the token, so the movetext must not.
   * @param {string} movetext
   * @returns {string}
   */
  function stripResult(movetext) {
    // 23.0 (review-22.0 §5A.2 X4): the old pattern opened with \s* and
    // backtracked through every run of spaces — quadratic, 4.5 s on a
    // comment of 80,000 spaces. Now no regex at all: the last token is looked at
    const s = String(movetext || "").trimEnd();
    let i = s.length;
    while (i > 0 && !/\s/.test(s[i - 1])) i--;
    return RESULTS.has(s.slice(i)) ? s.slice(0, i).trimEnd() : s;
  }

  /** Above these, chess.js's load_pgn is not asked to read a text (legacyReadable). */
  const LEGACY_MAX_CHARS = 64 * 1024;
  const LEGACY_MAX_DEPTH = 64;

  /**
   * Whether a text the parser could not place may be handed to chess.js's
   * load_pgn as a last try. 23.0 (review-22.0 §5A.2 X1): load_pgn strips
   * variations with `while (rav.test(ms)) ms = ms.replace(rav, '')`, which is
   * quadratic in the nesting — 20,000 nested `(` took 4.5 s on the main
   * thread, 400 KB about two minutes — and the text is whatever file was
   * opened, pasted or dropped. Real games are neither that long nor that deep.
   * @param {string} text
   * @returns {boolean}
   */
  function legacyReadable(text) {
    const s = String(text || "");
    if (s.length > LEGACY_MAX_CHARS) return false;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c === 40 && ++depth > LEGACY_MAX_DEPTH) return false;
      else if (c === 41 && depth > 0) depth--;
    }
    return true;
  }

  /**
   * Split a PGN file into individual games.
   *
   * A `[Event ...]` tag always opens a game, so every occurrence at the start
   * of a line begins a new one. Files with a single game (or none at all, i.e.
   * bare movetext) come back as one entry, so callers can treat the result
   * uniformly.
   * @param {string} text
   * @returns {string[]} non-empty game chunks, in file order
   */
  function splitGames(text) {
    const t = String(text || "");
    if (!t.trim()) return [];
    // 34.0: any tag line after a line that is not one, not [Event alone: one
    // bad game in a file whose tags open with [White cost every other game
    const starts = [];
    let inTags = false;
    for (let at = 0; at < t.length;) {
      const nl = t.indexOf("\n", at), end = nl < 0 ? t.length : nl;
      const line = t.slice(at, end).trim();
      const isTag = /^\[[A-Za-z]\w*\s+"/.test(line);
      if (isTag && (!inTags || /^\[Event\s/.test(line))) starts.push(at);
      if (line) inTags = isTag;
      at = end + 1;
    }
    if (starts.length <= 1) return [t.trim()];
    starts[0] = 0;
    const out = [];
    for (let i = 0; i < starts.length; i++) {
      const chunk = t.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : undefined).trim();
      if (chunk) out.push(chunk);
    }
    return out;
  }

  /** Value of a PGN tag, or "" when absent. */
  function tag(text, name) {
    const m = new RegExp("^\\[" + name + '\\s+"([^"]*)"\\]', "m").exec(String(text || ""));
    return m ? m[1] : "";
  }

  /**
   * One-line summary for a game picker: 白 vs 黑 · 结果 · N 着.
   * The move count is a cheap token estimate — it never parses the game, so a
   * malformed chunk still yields a usable label instead of throwing.
   */
  function summary(text) {
    const white = tag(text, "White") || "?";
    const black = tag(text, "Black") || "?";
    const result = tag(text, "Result") || "*";
    const event = tag(text, "Event");
    const date = tag(text, "Date");
    const movetext = String(text || "").split(/\n\s*\n/).slice(1).join("\n") || "";
    const plies = (movetext.match(/[a-hKQRBNO][^\s]*/g) || [])
      .filter((tk) => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tk) && !/^\d+\.+$/.test(tk)).length;
    return { white, black, result, event, date, plies };
  }

  /**
   * The position a game starts from, when its tag pairs declare one.
   *
   * A PGN whose movetext is empty is still a complete PGN — `[SetUp "1"]` plus
   * `[FEN ...]` and no moves is exactly what "edit a position, then save or
   * export it" produces. chess.js's load_pgn rejects that shape (it insists on
   * movetext), so every caller that trusts load_pgn alone silently dropped
   * such a game; they ask here first instead.
   * @param {string} text
   * @returns {string|null} the FEN, or null when the game starts from the
   *   standard array
   */
  function startFen(text) {
    const s = String(text || "");
    if (!/^\[SetUp\s+"1"\]/m.test(s)) return null;
    const m = /^\[FEN\s+"([^"]+)"\]/m.exec(s);
    return m ? m[1].trim() || null : null;
  }

  export const ChessPgn = { splitGames, tag, summary, startFen, stripResult, legacyReadable };
