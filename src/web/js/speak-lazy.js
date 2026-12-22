/**
 * 朗读's door (32.0): speak.js is a chunk, and nothing is fetched for it
 * until 设置 asks whether there is a voice, or a sentence is to be said.
 * @module speak-lazy
 */
import { loadChunk } from "./chunk.js";

/** @param {object} d speak.js's bag, plus `on()` — is it turned on — and `board()`: is the board in sight */
export function createSpeakLazy(d) {
  let real = null, asked = null, last = "", at = 0;
  const ensure = () => (asked = asked || loadChunk("chunk-speak.js", "createSpeak").then((create) => {
    real = create(d);
    d.onVoices();
    return real;
  }, (err) => { asked = null; throw err; }));
  return {
    /** has the system a voice for this language? false until the chunk has answered; it then repaints */
    can() { if (!real) ensure().catch(() => {}); return !!real && real.can(); },
    /** Say it, where 朗读 is on. Asked twice at once (a lesson opened by the
     *  mode's switch and by its own chunk's arrival) it is said once; and what
     *  is about the board (`onBoard`) not under a page that covers it — a
     *  lesson is put up at launch, behind 今天. */
    said(text, onBoard) {
      if (!d.on()) return;
      ensure().then((k) => {
        const now = Date.now();
        if ((onBoard && !d.board()) || (text === last && now - at < 1000)) return;
        last = text; at = now;
        k.say(text);
      }).catch(() => {});
    },
  };
}
