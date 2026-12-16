// Lightweight themed shortcut tooltip for [data-key] chrome & action buttons.

export function cleanTipLabel(raw) {
  return String(raw || "").replace(/\s*[(\uff08][^)\uff09]{1,8}[)\uff09]\s*$/, "").trim();
}

export function wireKeyTips(root = document) {
  const tip = root.getElementById("kbd-tip");
  if (!tip) return;
  let active = null, timer = 0;

  const restore = (b) => {
    if (b && b.dataset.savedTitle !== undefined) {
      b.setAttribute("title", b.dataset.savedTitle);
      delete b.dataset.savedTitle;
    }
  };
  const hide = () => {
    clearTimeout(timer); timer = 0;
    restore(active); active = null; tip.hidden = true;
  };
  const place = (b) => {
    const label = cleanTipLabel(b.dataset.savedTitle || b.getAttribute("title") || b.getAttribute("aria-label"));
    const key = b.dataset.key || "";
    if (!label) { hide(); return; }
    tip.replaceChildren();
    const s = root.createElement("span");
    s.textContent = label;
    tip.appendChild(s);
    if (key) { const k = root.createElement("kbd"); k.textContent = key; tip.appendChild(k); }
    tip.hidden = false;
    const br = b.getBoundingClientRect(), tr = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, br.left + (br.width - tr.width) / 2));
    let top = br.bottom + 8;
    if (top + tr.height + 8 > window.innerHeight) top = Math.max(8, br.top - tr.height - 8);
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  };
  const show = (b, now) => {
    if (active && active !== b) restore(active);
    active = b;
    if (b.hasAttribute("title") && b.dataset.savedTitle === undefined) {
      b.dataset.savedTitle = b.getAttribute("title") || "";
      b.removeAttribute("title");
    }
    clearTimeout(timer);
    if (now) place(b);
    else timer = setTimeout(() => { if (active === b && b.isConnected) place(b); }, 280);
  };

  root.addEventListener("pointerenter", (ev) => {
    const b = ev.target && ev.target.closest ? ev.target.closest("button[data-key]") : null;
    if (b && !b.disabled) show(b, false);
  }, true);
  root.addEventListener("pointerleave", (ev) => { if (active && ev.target === active) hide(); }, true);
  root.addEventListener("focusin", (ev) => {
    const b = ev.target && ev.target.closest ? ev.target.closest("button[data-key]") : null;
    if (b && !b.disabled && b.matches(":focus-visible")) show(b, true);
  });
  root.addEventListener("focusout", () => { if (active) hide(); });
  root.addEventListener("pointerdown", () => { if (active) hide(); }, true);
  window.addEventListener("blur", hide);
}
