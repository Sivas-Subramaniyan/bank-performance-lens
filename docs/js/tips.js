// One tooltip for the whole app. Hover (or focus, or tap) any element with data-tip="text" or data-tip-node="metric_id".
// tip() and tipNode() make the small "i" markers; data-tip-node on a name makes the name itself hoverable.
import { ctx, esc, node, name, val, formulaText, TIER, VER } from "./ui.js";

const box = document.createElement("div");
box.className = "tooltip";
box.setAttribute("role", "tooltip");
box.id = "tooltip";
box.hidden = true;
document.body.append(box);

// focusable=false for markers inside buttons (a focusable element cannot sit inside a button)
export const tip = (text, focusable = true) =>
  `<span class="tip" ${focusable ? 'tabindex="0" role="button"' : ""} data-tip="${esc(text)}" aria-label="${esc(text)}">i</span>`;
export const tipNode = (id, focusable = true) =>
  `<span class="tip" ${focusable ? 'tabindex="0" role="button"' : ""} data-tip-node="${id}" aria-label="About ${esc(name(id))}">i</span>`;
export const term = (id, label = name(id)) => `<span class="term" data-tip-node="${id}">${esc(label)}</span>`;

export function nodeTip(id) {
  const n = node(id), E = ctx.E;
  if (!n) return "";
  const def = n.definition.length > 300 ? n.definition.slice(0, 297).replace(/\s\S*$/, "") + "…" : n.definition;
  const now = n.kind === "metric" ? E.value(id, E.latest.idx) : null;
  return `<b>${esc(n.name)}</b><span class="m">${n.tier ? TIER[n.tier] + " metric" : n.kind === "policy" ? "RBI policy" : n.kind}</span>` +
    (now != null && !Number.isNaN(now) ? `<span class="v">${E.latest.key}: ${val(id, now)}</span>` : "") +
    `<p>${esc(def)}</p>` + (n.formula ? `<p class="f">= ${esc(formulaText(n))}</p>` : "") +
    `<span class="m">${n.source.verified === "practice" ? "Market convention" : `${esc(n.source.authority)} · ${VER[n.source.verified]}`}</span>`;
}

let anchor = null, timer = 0;
function place(x, y, below) {
  box.hidden = false;
  const r = box.getBoundingClientRect(), pad = 10;
  let left = Math.min(Math.max(pad, x - r.width / 2), innerWidth - r.width - pad);
  let top = below.bottom + 8;
  if (top + r.height > innerHeight - pad) top = below.top - r.height - 8;   // no room below: show above
  box.style.left = left + "px";
  box.style.top = Math.max(pad, top) + "px";
}
function showFor(el) {
  const html = el.dataset.tipNode ? nodeTip(el.dataset.tipNode) : `<p>${esc(el.dataset.tip)}</p>`;
  if (!html) return;
  box.innerHTML = html;
  anchor = el;
  el.setAttribute("aria-describedby", "tooltip");
  const r = el.getBoundingClientRect();
  box.hidden = false;
  place(r.left + r.width / 2, r.bottom, r);
}
export function hideTip() {
  clearTimeout(timer);
  box.hidden = true;
  anchor?.removeAttribute("aria-describedby");
  anchor = null;
}
// for SVG marks: show at the pointer
export function showTipAt(html, x, y) {
  clearTimeout(timer);
  box.innerHTML = html;
  anchor = null;
  place(x, y, { top: y - 12, bottom: y + 12 });
}

const target = e => e.target.closest?.("[data-tip], [data-tip-node]");
document.addEventListener("mouseover", e => {
  const t = target(e);
  if (!t || t === anchor) return;
  clearTimeout(timer);
  timer = setTimeout(() => showFor(t), 140);
});
document.addEventListener("mouseout", e => {
  const t = target(e);
  if (t && !t.contains(e.relatedTarget)) hideTip();
});
document.addEventListener("focusin", e => { const t = target(e); if (t) showFor(t); });
document.addEventListener("focusout", e => { if (target(e)) hideTip(); });
// a tap or click on an "i" marker shows its tip and does nothing else (it may sit inside a clickable card)
document.addEventListener("click", e => {
  const t = e.target.closest?.(".tip");
  if (!t) return;
  e.stopPropagation(); e.preventDefault();
  if (anchor === t) hideTip(); else showFor(t);
}, true);
document.addEventListener("keydown", e => { if (e.key === "Escape") hideTip(); });
addEventListener("scroll", hideTip, true);
