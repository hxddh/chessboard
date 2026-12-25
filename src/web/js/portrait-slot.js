/**
 * 头像的位置（37.0）：the bundle's side of portraits.js.
 *
 * A slot asks for a face by id. The drawings come with the personas
 * (chunk-opponents.js, right after the first frame), so a slot painted
 * before that keeps its round, muted place and is filled when they land.
 * @module portrait-slot
 */
let svg = null;
const waiting = new Set();

function fill(slot) {
  // our own fixed markup, not data (like the vendored piece SVGs)
  slot.replaceChildren();
  slot.insertAdjacentHTML("afterbegin", svg(slot.dataset.icon.slice(3)));
}

/** Put `id`'s portrait into `slot`, unless it is already the one there — the strips repaint on every commit. */
export function setPortrait(slot, id) {
  if (!slot) return;
  const key = "pt:" + id;
  if (slot.dataset.icon === key) return;
  slot.dataset.icon = key;
  slot.classList.add("portrait");
  if (svg) { fill(slot); return; }
  slot.replaceChildren();
  waiting.add(slot);
}

/** The drawings are here (opponents-lazy.js): every slot still asking for one gets it. */
export function portraitsReady(portraitSvg) {
  svg = portraitSvg;
  for (const slot of waiting) if (/^pt:/.test(slot.dataset.icon || "")) fill(slot);
  waiting.clear();
}
