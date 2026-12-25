/**
 * Maia-3: a network that plays the move a person of a given rating would.
 *
 * 13.0 brought the Maia nets of 2020, one a rating band, 1100 to 1900. Since
 * 37.0 it is Maia-3 (CSSLab, 2026; AGPL-3.0, third_party/maia3/): one
 * network that takes the ratings of both players as numbers, so every
 * opponent and every reader is asked for by rating instead of by the nearest
 * of five bands, and it was trained above 1900 as well.
 *
 * The forward pass is src/human-net/net.c, WebAssembly SIMD written for this
 * app; this module puts a position in and reads the moves out:
 *
 *   openNet({ wasm, weights })          the two files → a net
 *   encode(fens)                        the last eight positions → 64 × 96
 *   movePolicy(net, fens, legal, elo)   the legal moves with their probabilities
 *
 * scripts/test-human.mjs holds each to what the published PyTorch model says.
 * @module human/maia-net
 */

/** What the network was trained over; past these it is a guess, so it is not asked. */
export const ELO_MIN = 600, ELO_MAX = 2600;

/**
 * Everything below, as one function that refers to nothing outside itself:
 * human/worker.js builds its worker from this function's own text.
 */
export function maiaCore() {
  const WIDTH = 256, HEADS = 8; // the 5M model
  const PLANES = 96, IN = PLANES + 256, HISTORY = 8;
  const KIND = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

  /** @param {{wasm: Uint8Array, weights: Uint8Array}} files */
  function openNet(files) {
    const x = new WebAssembly.Instance(new WebAssembly.Module(files.wasm), {}).exports;
    const size = files.weights.length, at = x.alloc(size);
    if (!at) throw new Error("maia: no memory");
    new Uint8Array(x.memory.buffer).set(files.weights, at);
    const input = x.init(at, size, WIDTH, HEADS);
    if (!input) throw new Error("maia: the weights are not the 5M model's");
    return { x, input };
  }

  /**
   * One row a square, a1 first, as the side to move sees the board: for each
   * of the last eight positions (oldest first; a shorter game repeats its
   * first one) twelve planes, its own pieces p n b r q k and then the
   * other side's. `put(i)` is told every 1; the rest is 0.
   */
  function encode(fens, put) {
    const last = fens.slice(-HISTORY);
    while (last.length < HISTORY) last.unshift(last[0]);
    last.forEach((fen, h) => {
      // each position from its own mover's side, as the model was trained
      const [board, turn] = fen.split(" ");
      const black = turn === "b";
      let r = 7, f = 0;
      for (const ch of board) {
        if (ch === "/") { r--; f = 0; continue; }
        if (ch <= "9") { f += Number(ch); continue; }
        const kind = ch.toLowerCase(), own = (ch !== kind) !== black;
        put(((black ? 7 - r : r) * 8 + f) * IN + h * 12 + KIND[kind] + (own ? 0 : 6));
        f++;
      }
    });
  }

  /**
   * @param {{x: object, input: number}} net
   * @param {string[]} fens the game so far, the position to move in last
   * @param {string[]} legal its legal moves, UCI
   * @param {number} elo the rating of the player to move, playing someone like themself
   * @returns {Array<{uci: string, p: number}>} most likely first
   */
  function movePolicy(net, fens, legal, elo) {
    if (!legal.length) return [];
    const { x, input } = net;
    const cells = new Float32Array(x.memory.buffer, input, 64 * IN);
    cells.fill(0);
    encode(fens, (i) => { cells[i] = 1; });
    const out = new Float32Array(x.memory.buffer, x.run(elo, elo), 64 * 64 + 256);
    const black = fens[fens.length - 1].split(" ")[1] === "b";
    const rank = (c) => (black ? 8 - Number(c) : Number(c) - 1);
    const rows = legal.map((uci) => {
      const from = uci.charCodeAt(0) - 97, to = uci.charCodeAt(2) - 97;
      const l = uci[4] ? out[4096 + (from * 8 + to) * 4 + "qrbn".indexOf(uci[4])]
        : out[(rank(uci[1]) * 8 + from) * 64 + rank(uci[3]) * 8 + to];
      return { uci, l };
    });
    const top = Math.max(...rows.map((r) => r.l));
    let sum = 0;
    for (const r of rows) { r.p = Math.exp(r.l - top); sum += r.p; }
    return rows.map((r) => ({ uci: r.uci, p: r.p / sum })).sort((a, b) => b.p - a.p);
  }

  return { openNet, encode, movePolicy };
}

const core = maiaCore();
export const openNet = core.openNet, encode = core.encode, movePolicy = core.movePolicy;
