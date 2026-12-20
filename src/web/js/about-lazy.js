/**
 * 关于's door: the button, and the chunk that is the dialog's code
 * (about-ui.js, chunk-about.js) fetched the first time it is pressed.
 *
 * 21.0 E: 关于 is opened a few times in an app's life, and its 2 KB sat in
 * every first paint; 21.0's teaching changes needed that room under 19.0's
 * 827,000-byte line, which stays where it is.
 * @module about-lazy
 */
import { loadChunk } from "./chunk.js";
import { newerVersion } from "./version-cmp.js";

/** 31.0 §6.3: the update check runs on its own at most once a week. */
export const WEEK_MS = 7 * 86400000;

/**
 * Is a weekly check due: only with 允许联网同步 on, only in the desktop app
 * (the page itself has no network: connect-src 'self'), and only when the
 * last check that got an answer is more than a week old — or in the future,
 * a clock that was wrong then.
 * @param {object|null} sync the stored "sync" value (sync-ui.js)
 * @param {number} now ms
 * @param {boolean} hasHost the native shell is there
 */
export function updateDue(sync, now, hasHost) {
  if (!hasHost || !sync || sync.v !== 1 || sync.on !== true) return false;
  const at = Number(sync.checkedAt);
  return !(at > 0 && at <= now && now - at < WEEK_MS);
}

/**
 * The weekly check: asks GitHub Releases' latest tag through the shell
 * (sync.zig checkUpdate, the same call as 关于's button), stamps the answer's
 * time into "sync" as `checkedAt`, and says so in a toast when there is a
 * later version. Nothing is downloaded and nothing is installed; the link is
 * 关于's to copy.
 * @param {{Persist: object, Host: object, APP_VERSION: string, toast: Function, tf: Function, now?: number}} d
 * @returns {Promise<string|null>} the newer tag, "" when up to date, null when not asked or no answer
 */
export function weeklyUpdate(d) {
  const now = d.now || Date.now();
  const read = () => d.Persist.read("sync").value;
  if (!d.APP_VERSION || !updateDue(read(), now, !!(d.Host.hasZero && d.Host.hasZero()))) return Promise.resolve(null);
  return Promise.resolve(d.Host.checkUpdate()).then((r) => {
    if (!r || r.error || !r.tag) return null;
    const cur = read();
    // turned off while the answer was on its way: not stamped, not said
    if (!cur || cur.on !== true) return null;
    d.Persist.setJson("sync", Object.assign({}, cur, { checkedAt: now }));
    if (!newerVersion(r.tag, d.APP_VERSION)) return "";
    d.toast(d.tf("msg.update.weekly", [r.tag]));
    return r.tag;
  }, () => null);
}

/**
 * @param {object} d the bag about-ui.js's wireAbout() takes
 * @returns {HTMLElement|null} the dialog (app.js registers it with Dlg's Escape)
 */
export function wireAboutLazy(d) {
  const doc = d.doc;
  const modal = doc.getElementById("about-modal");
  const btn = doc.getElementById("about-open");
  if (!modal || !btn) return modal;
  const state = { asked: null };
  btn.onclick = () => {
    if (state.asked) return;
    // wireAbout() puts its own handler on the button; this click is then its
    state.asked = loadChunk("chunk-about.js", "wireAbout").then((wire) => {
      wire(d);
      btn.onclick();
    }, () => { state.asked = null; });
  };
  return modal;
}
