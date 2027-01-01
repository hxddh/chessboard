/**
 * Sparring personalities — what kind of mistakes the opponent makes.
 *
 * Up to 1.9 the only dial was strength. Turning Stockfish down makes it play
 * worse moves, but it does not make it play *human* moves: at every tier it is
 * still a machine that punishes you with quiet precision and never once walks
 * into the thing you are trying to learn. A beginner who has just been taught
 * the fork has no way to practise it, because no setting produces an opponent
 * who would ever step into one.
 *
 * A personality is not a strength setting. It is a preference applied over the
 * engine's own candidate list:
 *
 * - **greedy** takes material almost regardless of consequence. This is the
 *   one that makes the tactics lessons pay off — it grabs the pawn your knight
 *   was defending, and your fork appears on the board instead of in a puzzle.
 *   Measured over positions offering Black a losing capture: it takes the bait
 *   60% of the time, against 13% for the same engine with no personality.
 * - **principled** plays the opening the way lesson 28 teaches it: centre
 *   first, minor pieces out, castle early, queen stays home. Measured: 70% of
 *   its moves develop a minor piece (the plain engine, 25%), it castles when
 *   it can, and it never once took the bait above. Playing against your own
 *   textbook is the fastest way to see what it looks like.
 * - **attacker** points everything at your king. Measured over middlegame
 *   positions: every one of its moves landed within three squares of the enemy
 *   king (the plain engine, 40%), average distance 2.9 against 4.1. It does
 *   not check much more often than the engine does — a check bad enough to be
 *   outside the slack is a bad move, not an attacking one — it simply keeps
 *   arriving. It teaches defence, which is the half of chess the puzzle set
 *   could not reach until this version.
 *
 * The guard rails: a personality only ever reorders moves the engine already
 * considered, never invents one, and each has a slack in centipawns beyond
 * which it will not indulge itself. Without that a "greedy" opponent would
 * hang its queen on move 3 and the game would be over before anything was
 * learned. Forced mates are never traded away — see `pick`.
 * @module persona
 */
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  /**
   * id → how far below the engine's own best move this personality is willing
   * to go (centipawns) and how it scores a candidate.
   *
   * The slacks are the whole safety story, so they are stated plainly:
   * `greedy` is allowed to lose most of a piece for a capture (that is the
   * point), `attacker` about half of one for an assault, `principled` only a
   * fraction of a pawn — it is a style, not a handicap.
   */
  const SLACK = { greedy: 450, attacker: 320, principled: 90, solid: 120 };

  const IDS = ["off", "greedy", "principled", "attacker", "solid"];

  /** files/ranks distance between two squares */
  function dist(a, b) {
    return Math.max(
      Math.abs(a.charCodeAt(0) - b.charCodeAt(0)),
      Math.abs(Number(a[1]) - Number(b[1])),
    );
  }

  function kingSquare(g, colour) {
    const rows = g.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = rows[r][c];
        if (sq && sq.type === "k" && sq.color === colour) {
          return "abcdefgh"[c] + (8 - r);
        }
      }
    }
    return null;
  }

  const CENTRE = { d4: 1, e4: 1, d5: 1, e5: 1 };
  const SOLID_PAWN = { d4: 1, e4: 1, d5: 1, e5: 1, c3: 1, c6: 1, d3: 1, d6: 1, e3: 1, e6: 1 };
  const BACK = { w: "1", b: "8" };

  /**
   * @param {object} mv chess.js verbose move, already made on `after`
   * @param {object} after position with the move played
   * @param {object} before position before the move
   */
  /**
   * 30.0: each style's first move — what a player of that kind opens with,
   * as a move of the first full move (uci → bonus). Like the rest of the
   * score it only reorders moves the net already rates as human (pick.js
   * draws them; a style weighs only those within half the drawn move's
   * probability), so it shapes the opening without adding a weak move.
   * White's first move; Black's answer to 1.e4 and to 1.d4.
   * 42.1: a style's equals keep the draw — at 35 to 25 every principled game
   * opened 1.e4, since d4, whenever drawn, lost the comparison to it. 1.Nf3
   * (55 as a developing move, 25 here) comes to the same 80 as a centre pawn.
   */
  const OPENING = {
    attacker: { w: { e2e4: 40 }, e4: { c7c5: 40 }, d4: { g8f6: 30, g7g6: 30 } },
    principled: { w: { e2e4: 35, d2d4: 35, g1f3: 25 }, e4: { e7e5: 40 }, d4: { d7d5: 40 } },
    solid: { w: { d2d4: 40, c2c4: 25 }, e4: { c7c6: 40, e7e6: 35 }, d4: { d7d5: 30, e7e6: 25 } },
  };
  const FIRST = new Set(["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR",
    "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR", "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR"]);
  function openingBonus(id, mv, before) {
    const t = OPENING[id];
    // the start itself, or one of the two first moves the table answers — nothing else is "the opening move"
    const placement = before ? before.fen().split(" ")[0] : "";
    if (!t || !FIRST.has(placement)) return 0;
    // Black's answer: to what stands on e4 or d4 (the engine's position comes from a FEN, no history)
    const at = (sq) => { const p = before.get(sq); return !!p && p.type === "p" && p.color === "w"; };
    const row = mv.color === "w" ? t.w : at("e4") ? t.e4 : at("d4") ? t.d4 : null;
    return (row && row[mv.from + mv.to]) || 0;
  }

  /**
   * 42.1: with nothing left opposite but a king, or a king and pawns, there is
   * a mate to find and no style to show: 凯, who likes a check, checked with
   * his rook for fifty moves and won 39% of those endings, where people of his
   * rating win about 64%.
   */
  const bare = (before, color) => !(color === "w" ? /[qrbn]/ : /[QRBN]/).test(before.fen().split(" ")[0]);

  function score(id, mv, after, before) {
    if (before && bare(before, mv.color)) return 0;
    return styleScore(id, mv, after, before) + openingBonus(id, mv, before);
  }

  function styleScore(id, mv, after, before) {
    let s = 0;
    if (id === "greedy") {
      // material is the whole personality: every point of it outweighs any
      // positional consideration, which is exactly the mistake being modelled
      if (mv.captured) s += 100 * (VALUE[mv.captured] || 0);
      if (mv.promotion) s += 80;
      // and it will not decline a capture merely because the square is guarded
      if (after.in_check()) s += 10;
      return s;
    }
    if (id === "attacker") {
      if (after.in_check()) s += 90;
      const enemyKing = kingSquare(after, after.turn());
      if (enemyKing) {
        const d = dist(mv.to, enemyKing);
        if (d <= 1) s += 60; else if (d === 2) s += 40; else if (d === 3) s += 15;
        // a sacrifice near the king is the signature move of this style
        if (mv.captured && d <= 2) s += 30;
      }
      if (mv.piece === "p" && mv.from[1] !== mv.to[1] && enemyKing &&
          dist(mv.to, enemyKing) <= 3) s += 25;    // pawn storm
      return s;
    }
    if (id === "principled") {
      const moveNo = Number(before.fen().split(" ")[5]) || 1;
      const home = BACK[mv.color];
      if (mv.flags.includes("k") || mv.flags.includes("q")) s += 70;   // castling
      if ((mv.piece === "n" || mv.piece === "b") && mv.from[1] === home) s += 55;
      if (mv.piece === "p" && CENTRE[mv.to]) s += 45;
      if (mv.piece === "q" && moveNo <= 8) s -= 80;                    // queen too early
      if (mv.piece === "k" && !mv.flags.includes("k") && !mv.flags.includes("q") &&
          moveNo <= 12) s -= 60;                                       // losing the castle
      if (mv.piece === "r" && mv.from[1] === home && moveNo > 8) s += 20;
      return s;
    }
    if (id === "solid") {
      const moveNo = Number(before.fen().split(" ")[5]) || 1;
      const home = BACK[mv.color];
      if (mv.flags.includes("k") || mv.flags.includes("q")) s += 65;   // castle early
      if (mv.captured && VALUE[mv.captured] >= VALUE[mv.piece] && VALUE[mv.captured] >= 3) {
        s += mv.captured === "q" ? 60 : 45;                            // simplifying equal/favorable trades
      }
      if ((mv.piece === "n" || mv.piece === "b") && mv.from[1] === home && moveNo <= 12) s += 35;
      if (mv.piece === "p" && SOLID_PAWN[mv.to] && moveNo <= 10) s += 25;
      if (mv.piece === "p" && moveNo <= 12 && /[abgh]/.test(mv.from[0]) && Math.abs(Number(mv.to[1]) - Number(mv.from[1])) === 2) s -= 25;
      if (mv.piece === "q" && moveNo <= 8 && !mv.captured) s -= 50;
      return s;
    }
    return 0;
  }

  /**
   * Re-rank the engine's candidates according to `id`.
   *
   * @param {string} fen position the candidates were searched from
   * @param {Array<{uci: string, score: number|null}>} cands MultiPV lines,
   *   best first, scores in centipawns from the mover's point of view
   * @param {string} id personality id
   * @param {Function} Chess chess.js constructor
   * @param {number} [ceiling] v8-0-plan B4: the score of the move the rung
   *   itself chose. A style then picks only among moves no better than that
   *   one (and within its slack below it). Without it the style chose near
   *   the *best* line, which undid a UCI_Elo rung's deliberate mistakes: in
   *   the round-robin, 1450 with the greedy style played ~450 Elo above
   *   1700 without one. A style may cost a rung strength; it must not add it.
   * @returns {string|null} chosen UCI move, or null to leave the choice alone
   */
  function pick(fen, cands, id, Chess, ceiling) {
    if (!id || id === "off" || !Array.isArray(cands) || cands.length < 2) return null;
    if (!SLACK[id] || typeof Chess !== "function") return null;
    const scored = cands.filter((c) => c && c.uci && c.score != null);
    if (scored.length < 2) return null;
    const best = Math.max(...scored.map((c) => c.score));
    // A personality that throws away a mate it has already found reads as a
    // broken engine rather than a characterful one.
    if (best >= 100000 - 50) return null;
    const top = Number.isFinite(ceiling) ? Math.min(best, ceiling) : best;
    const allowed = scored.filter((c) => c.score >= top - SLACK[id] && c.score <= top + 10);
    if (allowed.length < 2) return null;
    const before = new Chess(fen);
    let bestMove = null, bestScore = -Infinity;
    for (const c of allowed) {
      const g = new Chess(fen);
      const mv = g.move({
        from: c.uci.slice(0, 2), to: c.uci.slice(2, 4),
        promotion: c.uci.length > 4 ? c.uci[4] : undefined,
      });
      if (!mv) continue;
      // the engine's own opinion still counts for something, so the style
      // score is added to it rather than replacing it — a personality breaks
      // the tie between reasonable moves, it does not pick blind
      const s = score(id, mv, g, before) + (c.score - best) / 8;
      if (s > bestScore) { bestScore = s; bestMove = c.uci; }
    }
    return bestMove;
  }

  /**
   * v8-0-plan B4: a style as a lean rather than a choice — the style score of
   * each candidate, aligned with `cands`, or null where the style has no say
   * (outside its slack, or an illegal line). engine.js multiplies a
   * win-chance rung's sampling weights by it, so the rung still decides how
   * good the move is and the style only which of the likely ones it prefers.
   * `pick` above overrules the draw instead, which is right for the Elo
   * rungs (they have no draw) and would make a weak rung strong.
   *
   * @returns {Array<number|null>|null} null when the style says nothing
   */
  function lean(fen, cands, id, Chess) {
    if (!id || id === "off" || !SLACK[id] || typeof Chess !== "function") return null;
    if (!Array.isArray(cands) || cands.length < 2) return null;
    const scored = cands.filter((c) => c && c.score != null);
    if (!scored.length) return null;
    const best = Math.max(...scored.map((c) => c.score));
    if (best >= 100000 - 50) return null;
    const before = new Chess(fen);
    return cands.map((c) => {
      if (!c || !c.uci || c.score == null || c.score < best - SLACK[id]) return null;
      const g = new Chess(fen);
      const mv = g.move({
        from: c.uci.slice(0, 2), to: c.uci.slice(2, 4),
        promotion: c.uci.length > 4 ? c.uci[4] : undefined,
      });
      return mv ? score(id, mv, g, before) : null;
    });
  }

  export const ChessPersona = { IDS, SLACK, pick, lean, score };
