/**
 * An opening's family in the column's heading, whole (40.0).
 *
 * Beside a small window's board the heading is 284px wide and its large type
 * holds ten characters: 「尼姆佐－印度防御」 fits, and a longer family ended in
 * 「…」. A name that does not fit is set in the body's size, on the same line
 * box, so the notation under it stands still. Asked again only when the name
 * or the window's width is another one.
 * @module fit-name
 */
/** @param {HTMLElement} el #opening-line, just filled */
export function fitName(el) {
  const name = el.querySelector(".ol-name");
  if (!name) return;
  // 42.1: under the report's card the name shares the keys' line, in another
  // size — asked each time, as the card comes after the name does
  const key = document.querySelector("#sec-moves[data-card]") ? "" : name.textContent + "|" + window.innerWidth;
  if (key && el.dataset.fit === key) return;
  el.classList.remove("long");
  if (!name.clientWidth) return; // not laid out: ask again
  el.classList.toggle("long", name.scrollWidth > name.clientWidth);
  el.dataset.fit = key;
}
