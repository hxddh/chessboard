/**
 * 够得着吗（38.0）：复盘要讲的那一步，比你强一点的人走不走得出来。
 *
 * A review that is about one move is worth it only when that move could have
 * been played: of the moves 37.0's reviews chose, one in five was one that
 * fewer than a tenth of people 400 points above would find. Asked here, of
 * the few candidates (review-grade.js oneThing), once a pass is done.
 * @module human/reach
 */

/** How far above the player the people asked about are: near enough to be next, far enough to know more. */
export const ABOVE = 400;

/**
 * @param {(elo: number, fens: string[], legal: string[]) => Promise<{pol: Array<{uci: string, p: number}>}>} policy human/worker.js's
 * @param {object} Chess chess.js
 * @param {{fens: string[], sans: string[], bests: Array<string|null>}} pass the reviewed game (`bests` in UCI)
 * @param {number[]} plies the candidates
 * @param {number} elo the player's level, on Lichess's scale
 * @returns {Promise<Map<number, {up: number, same: number}>>} by ply: how many
 *   at elo + 400 play the best move, and how many at elo the one that was played
 */
export async function reachOf(policy, Chess, pass, plies, elo) {
  const out = new Map();
  for (const i of plies) {
    const g = new Chess(pass.fens[i]), fens = pass.fens.slice(Math.max(0, i - 7), i + 1);
    const uci = (m) => m.from + m.to + (m.promotion || "");
    const legal = g.moves({ verbose: true }).map(uci), m = g.move(pass.sans[i]), best = pass.bests[i];
    if (!m || !best) continue;
    const share = async (at, move) => ((await policy(at, fens, legal)).pol.find((r) => r.uci === move) || { p: 0 }).p;
    out.set(i, { up: await share(elo + ABOVE, best), same: await share(elo, uci(m)) });
  }
  return out;
}
