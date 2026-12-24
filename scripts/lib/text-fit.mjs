/**
 * 35.0: is any text on the page cut off, or printed over other text or another
 * control? Runs in the page (`page.evaluate(textFit)`), returns one line a fault.
 *
 * Measured on the glyphs' own line boxes (a Range's client rects), not on the
 * elements: four buttons 66px wide with 120px labels are four boxes that do
 * not touch, and four labels on top of each other — which is how 我的开局书's
 * empty card shipped in 34.0. Text that ends in an ellipsis is a design's
 * choice and passes; so does what scrolls into view.
 */
export function textFit() {
  const out = [], runs = [];
  const skip = ".sr-only, #status, .storage-fault, .toast, [aria-hidden=true], .board-wrap, .btn-label";
  const shown = (e) => {
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (c.visibility === "hidden" || +c.opacity < 0.05 || c.clip !== "auto") return false;
    }
    return true;
  };
  const name = (s) => "「" + s.trim().replace(/\s+/g, " ").slice(0, 30) + "」";
  for (const e of document.querySelectorAll("body *")) {
    if (!e.getClientRects().length || e.closest(skip)) continue;
    const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    // a button that shows only its drawing: what words it has are for a screen reader (skipped above, or a pixel wide)
    const icon = !texts.length && e.matches("button, summary") && !!e.querySelector("svg") &&
      ![...e.querySelectorAll("*")].some((x) => !x.closest(skip) && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && x.getBoundingClientRect().width > 1);
    if ((!texts.length && !icon) || !shown(e)) continue;
    let rects = [];
    if (icon) rects = [...e.querySelectorAll("svg")].map((s) => { const b = s.getBoundingClientRect(); return new DOMRect(b.x - 4, b.y, b.width + 8, b.height); }); // a word that touches one is over it
    for (const n of texts) { const r = document.createRange(); r.selectNodeContents(n); rects.push(...r.getClientRects()); }
    rects = rects.filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const label = icon ? "〔" + (e.id || e.className) + "〕" : name(e.textContent);
    // what of it can be seen: the clipping boxes around it
    let clip = { left: 0, right: innerWidth, top: 0, bottom: innerHeight }, dots = false, over = 0;
    const right = Math.max(...rects.map((r) => r.right)), left = Math.min(...rects.map((r) => r.left));
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p), b = p.getBoundingClientRect();
      if (c.textOverflow === "ellipsis" || c.webkitLineClamp !== "none") dots = true;
      if (c.overflowX !== "visible" || c.overflowY !== "visible") {
        const box = { left: b.left + p.clientLeft, right: b.left + p.clientLeft + p.clientWidth, top: b.top, bottom: b.bottom };
        if (c.overflowX !== "visible" && p.scrollWidth > p.clientWidth + 1) over = Math.max(over, right - box.right, box.left - left);
        clip = { left: Math.max(clip.left, box.left), right: Math.min(clip.right, box.right), top: Math.max(clip.top, box.top), bottom: Math.min(clip.bottom, box.bottom) };
      }
      if (c.position === "fixed") break;
    }
    const btn = e.closest("button, summary");
    if (btn && !dots) { const b = btn.getBoundingClientRect(); over = Math.max(over, right - b.right, b.left - left); }
    const seen = rects.map((r) => ({ left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right), top: Math.max(r.top, clip.top), bottom: Math.min(r.bottom, clip.bottom) }))
      .filter((r) => r.right - r.left > 2 && r.bottom - r.top > 2);
    if (!seen.length) continue;
    if (over > 1.5 && !dots) out.push("截断 " + label + " " + Math.round(over) + "px");
    runs.push({ e, label, seen });
  }
  // a layer over the page (a menu, a dialog) covers it on purpose: only what is on top at its own middle counts
  const top = ({ e, seen }) => seen.some((r) => { const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return h && (h === e || e.contains(h) || h.contains(e)); });
  const live = runs.filter(top);
  // 36.0: …and so does a bar that stays at the foot of what scrolls, where it has a ground of its own to cover it with
  const bar = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (c.position === "sticky") return /^rgba\(.*, 0(\.\d+)?\)$|transparent/.test(c.backgroundColor) ? null : p; } return null; };
  const under = (a, b) => { const p = bar(a.e); return !!p && !p.contains(b.e); };
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      if (under(a, b) || under(b, a)) continue;
      const hit = a.seen.some((r) => b.seen.some((s) => Math.min(r.right, s.right) - Math.max(r.left, s.left) > 2 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 5));
      if (hit) out.push("重叠 " + a.label + " × " + b.label);
    }
  }
  return out;
}
