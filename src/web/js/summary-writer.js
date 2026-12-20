/**
 * 31.0 §6.1: when profile/player-summary.json is written (player-summary.js
 * builds it, in chunk-player.js). The writer is all the first paint holds:
 * `touch()` after anything that may have changed the picture, and the file
 * is written SUMMARY_MS later, once, if its content moved.
 * @module summary-writer
 */

export const SUMMARY_KEY = "player-summary";
export const SUMMARY_MS = 15000;

/**
 * @param {{host: object, build: () => (object|Promise<object>), delay?: number}} d
 */
export function createSummaryWriter(d) {
  const can = d.host && typeof d.host.appdataWriteKey === "function";
  const delay = d.delay == null ? SUMMARY_MS : d.delay;
  let timer = null, last = "";
  async function flush() {
    timer = null;
    let text;
    try {
      const o = await d.build();
      // the time stamp alone is not a change
      const sig = JSON.stringify(Object.assign({}, o, { at: "" }));
      if (sig === last) return false;
      text = JSON.stringify(o, null, 1) + "\n";
      if ((await d.host.appdataWriteKey(SUMMARY_KEY, text)) === false) return false;
      last = sig;
      return true;
    } catch (_) { return false; }
  }
  return {
    can,
    touch() { if (can && !timer) timer = setTimeout(flush, delay); },
    flush,
  };
}

export const ChessSummaryWriter = { createSummaryWriter, SUMMARY_KEY, SUMMARY_MS };
