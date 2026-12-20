/**
 * "v6.0.0" against "6.0.1": numeric, segment by segment. 31.0 §6.3: 关于's
 * 检查更新 and the weekly check (about-lazy.js) both ask; one copy.
 * @module version-cmp
 */

/**
 * @param {string} tag the release's tag
 * @param {string} mine this build's version
 * @returns {boolean} the tag is the later version
 */
export function newerVersion(tag, mine) {
  const num = (v) => String(v || "").replace(/^v/, "").split(".").map((x) => parseInt(x, 10) || 0);
  const a = num(tag), b = num(mine);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}
