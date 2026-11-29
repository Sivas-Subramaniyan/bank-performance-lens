// Small helpers shared by every screen.
import { fmt, fmtDelta, good } from "./engine.js";

export const ctx = { E: null, sources: null, go: null, state: {} };   // filled in by app.js
export const $ = (s, root = document) => root.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const inr = new Intl.NumberFormat("en-IN");
export const TIER = { L0: "Headline", L1: "Driver", L2: "Component", L3: "Operational", X: "External" };
export const VER = { rbi_text: "Read in RBI text", secondary: "Secondary source", unverified: "Not verified", practice: "Market convention" };
export const DOMAIN_COLOR = { finance: "#0b8a8c", advances: "#5fa646", funding: "#2f7fd1", asset_quality: "#d1483f", treasury: "#c9861a",
  capital: "#7a5cc2", customer: "#d0569b", operations: "#7b8794", macro: "#e07b39" };

export const node = id => ctx.E.byId[id];
export const name = id => node(id)?.name ?? id;
export const val = (id, v) => fmt(node(id), v);
export const delta = (id, d) => fmtDelta(node(id), d);
// a change shown in the unit of `rootId` (ratios in basis points)
export const contrib = (rootId, c) => { if (node(rootId).unit !== "percent") return delta(rootId, c);
  const bps = Math.abs(c * 1e4); return (c > 0 ? "+" : c < 0 ? "−" : "") + (bps >= 100 ? (bps / 100).toFixed(2) + " pp" : bps.toFixed(1) + " bps"); };
export const tone = (id, d) => { const g = good(node(id), d); return g == null ? "" : g ? "up" : "down"; };
export const kindChip = n => `<span class="chip ${n.kind === "policy" ? "policy" : n.tier ? "tier" : ""}">${n.tier ? TIER[n.tier] + " metric" : n.kind === "policy" ? "RBI policy" : n.kind}</span>`;
export const verChip = n => `<span class="chip ${n.source.verified}">${VER[n.source.verified]}</span>`;
export const sourceLine = n => (n.source.url ? `<a href="${esc(n.source.url)}" target="_blank" rel="noopener">${esc(n.source.document)}</a>` : esc(n.source.document)) +
  (n.source.para ? `, para ${esc(n.source.para)}` : "");
// a formula with each metric id shown by name
export const formulaText = n => n.formula.replace(/[a-z_][a-z0-9_]*/g, t => t === "annualise" ? "annualised" : node(t) ? name(t) : t).replace(/\*/g, "×").replace(/\//g, "÷");

export function spark(points, w = 150, h = 36) {
  const vs = points.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const xy = points.map((p, i) => [4 + i * (w - 8) / (points.length - 1), h - 5 - (p.v - lo) / span * (h - 10)]);
  const [lx, ly] = xy[xy.length - 1];
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Trend over ${points.length} quarters"><path d="M${xy.map(p => p.map(n => n.toFixed(1)).join(",")).join("L")}"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3"/></svg>`;
}
