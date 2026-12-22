/**
 * 朗读：把教练的那句话念出来（32.0）。
 *
 * A player who has just learnt the pieces may still read slowly, and the
 * coach only wrote. The system's own voices can say it — `speechSynthesis`,
 * no dependency and nothing sent anywhere: only a voice the system marks
 * local (`localService`) is used, and where there is none for the
 * interface's language 设置 does not show the switch at all. Off until
 * turned on. A chunk (chunk-speak.js): asked for by 设置 and by the first
 * sentence to be said.
 *
 * A move is said as a move, not as its letters: 「后 吃 f7」, not 「♕xf7」.
 * @module speak
 */
const FIG = { "♔": "k", "♕": "q", "♖": "r", "♗": "b", "♘": "n", "♚": "k", "♛": "q", "♜": "r", "♝": "b", "♞": "n",
  K: "k", Q: "q", R: "r", B: "b", N: "n" };
/** `text` with its moves as words. */
export function spoken(text, t, tf) {
  return String(text)
    .replace(/([♔♕♖♗♘♚♛♜♝♞KQRBN])[a-h]?[1-8]?(x?)([a-h][1-8])/g, (_, f, x, sq) => tf(x ? "speak.takes" : "speak.to", [t("piece." + FIG[f]), sq]))
    .replace(/\b([a-h])x([a-h][1-8])/g, (_, f, sq) => tf("speak.takes", [f, sq]))
    .replace(/([a-h][1-8])[+#]/g, "$1").replace(/ [·—]+ /g, ", ");
}

/**
 * @param {object} d
 * @param {(key: string) => string} d.t
 * @param {(key: string, values: any[]) => string} d.tf
 * @param {() => string} d.lang the interface's language id
 * @param {() => void} d.onVoices the system's voices arrived (they come late in Chromium)
 * @param {object} [d.win] the window (a test's own)
 */
export function createSpeak(d) {
  const win = d.win || window, synth = win.speechSynthesis || null;
  const tag = (v) => String(v.lang).toLowerCase().replace("_", "-");
  /** The local voice for the interface's language, or null. */
  function voice() {
    if (!synth || !synth.getVoices) return null;
    const want = d.lang().toLowerCase(), base = want.split("-")[0];
    const mine = synth.getVoices().filter((v) => v.localService && tag(v).split("-")[0] === base);
    return mine.find((v) => tag(v) === want) || mine[0] || null;
  }
  if (synth && synth.addEventListener) synth.addEventListener("voiceschanged", d.onVoices);
  return {
    can: () => !!voice(),
    /** Say it, in place of whatever was being said. */
    say(text) {
      const v = voice();
      if (!v || !text) return false;
      synth.cancel();
      const u = new win.SpeechSynthesisUtterance(spoken(text, d.t, d.tf));
      u.voice = v;
      u.lang = v.lang;
      synth.speak(u);
      return true;
    },
    hush() { if (synth) synth.cancel(); },
  };
}
