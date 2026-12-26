/**
 * 等级分的尺（38.0）：对局里算的那把，和说给人听的那把。
 *
 * The rungs were measured against each other (scripts/test-ladder.mjs), so a
 * rating here has always been a distance on the app's own ladder — right for
 * working out a game, and nobody's idea of a rating: people of 700 on Lichess
 * play about as well as a rung this ladder calls 1,100. 38.0 measured where
 * the rungs stand among people (scripts/measure-scale.mjs) and says that.
 *
 * Only what is said changed. Games are still rated on the ladder, where the
 * distances are the measured ones; a number is turned into Lichess's on its
 * way to the page, so every saved rating, curve and game reads on the new
 * scale without being rewritten, and an older version still reads the file.
 *
 * Between the first and the last measured knot this is a measurement; below
 * it nobody plays (Lichess starts at 400), and above it the ladder's own
 * distances go on, which people of 2300 agree with; nobody above them was
 * measured.
 * @module scale
 */

/** [on the ladder, on Lichess]: docs/measured.json `scale` (npm run test holds them together). */
export const KNOTS = [[605, 400], [1071, 700], [1235, 900], [1749, 2100]];

/** A rating on the ladder, as Lichess would say it. */
export function shown(r) {
  const [a] = KNOTS, z = KNOTS[KNOTS.length - 1];
  if (r <= a[0]) return Math.max(a[1] - 50, a[1] + (r - a[0]) * 0.2);
  if (r >= z[0]) return z[1] + r - z[0];
  const i = KNOTS.findIndex((k) => r < k[0]), [x0, y0] = KNOTS[i - 1], [x1, y1] = KNOTS[i];
  return y0 + (r - x0) * (y1 - y0) / (x1 - x0);
}

/** …and the way back, for a level that came from Lichess's side (a placement's puzzles). */
export function ladderOf(l) {
  const [a] = KNOTS, z = KNOTS[KNOTS.length - 1];
  if (l <= a[1]) return a[0];
  if (l >= z[1]) return z[0] + l - z[1];
  const i = KNOTS.findIndex((k) => l < k[1]), [x0, y0] = KNOTS[i - 1], [x1, y1] = KNOTS[i];
  return x0 + (l - y0) * (x1 - x0) / (y1 - y0);
}
