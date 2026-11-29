// Step 3: the ontology as a graph. Headline metrics in the centre, their drivers around them.
/* global d3 */
import { ctx, $, esc, name, node, val, delta, tone, kindChip, verChip, sourceLine, formulaText, spark, DOMAIN_COLOR } from "./ui.js";

const VIEWS = [["drivers", "Performance drivers"], ["all", "All metrics"], ["rules", "RBI rules"]];
const RING = { drivers: { L0: 0.3, L1: 0.68, X: 1 }, all: { L0: 0.13, L1: 0.42, L3: 0.6, L2: 0.82, X: 1 }, rules: { policy: 0.22, metric: 0.62, term: 1 } };
const layouts = new Map();

function graphData(view) {
  const E = ctx.E, all = E.onto.nodes;
  let shown;
  if (view === "rules") {
    const limited = new Set(E.onto.edges.filter(e => e.type === "CONSTRAINS").map(e => e.to));
    shown = all.filter(n => n.kind === "policy" || n.kind === "term" || limited.has(n.id));
  } else shown = all.filter(n => n.kind === "metric" && (view === "all" || ["L0", "L1", "X"].includes(n.tier)));
  const ids = new Set(shown.map(n => n.id)), links = [], seen = new Set();
  const add = (s, t, kind) => { const k = s + ">" + t + kind; if (s !== t && !seen.has(k)) { seen.add(k); links.push({ source: s, target: t, kind }); } };
  // formula links, skipping over hidden components so a driver still connects to its headline metric
  const up = (x, target, guard) => (E.inputs[x] || []).forEach(i => { if (ids.has(i)) add(i, target, "formula"); else if (!guard.has(i)) { guard.add(i); up(i, target, guard); } });
  shown.forEach(n => up(n.id, n.id, new Set()));
  E.onto.edges.forEach(e => {
    if (!ids.has(e.from) || !ids.has(e.to)) return;
    if (e.type === "INFLUENCES" || e.type === "LEADING_INDICATOR_OF") add(e.from, e.to, "causal");
    if (e.type === "CONSTRAINS") add(e.from, e.to, "rule");
    if (view === "rules" && e.type === "DERIVES" && e.origin === "explicit") add(e.from, e.to, "formula");
  });
  const ringOf = n => RING[view][view === "rules" ? (n.kind === "metric" ? "metric" : n.kind) : n.tier] ?? 0.8;
  return { nodes: shown.map(n => ({ id: n.id, ring: ringOf(n), r: n.tier === "L0" || n.kind === "policy" ? 11 : n.tier === "L1" ? 7 : 5, always: n.tier === "L0" || n.kind === "policy" })), links };
}

function layout(view, W, H) {
  const key = `${view}|${W}|${H}`;
  if (layouts.has(key)) return layouts.get(key);
  const data = graphData(view), R = Math.min(W, H) / 2 - 46;
  data.nodes.forEach((n, i) => { const a = i * 2.399963; n.x = W / 2 + Math.cos(a) * n.ring * R; n.y = H / 2 + Math.sin(a) * n.ring * R; });
  d3.forceSimulation(data.nodes)
    .force("link", d3.forceLink(data.links).id(d => d.id).distance(34).strength(0.12))
    .force("charge", d3.forceManyBody().strength(-55))
    .force("ring", d3.forceRadial(d => d.ring * R, W / 2, H / 2).strength(0.95))
    .force("collide", d3.forceCollide(d => d.always ? d.r + 20 : d.r + 4))   // labelled nodes need room for their label
    .stop().tick(280);
  layouts.set(key, data);
  return data;
}

export function renderConnect(el) {
  const S = ctx.state, E = ctx.E, st = E.onto.stats;
  el.innerHTML = `<div class="cols main-side">
    <div class="panel"><header><h3>Knowledge graph</h3><span class="sub num" id="gCount"></span>
        <div class="tabs" data-tabs="view" style="margin-left:auto">${VIEWS.map(([v, l]) => `<button data-v="${v}" aria-pressed="${S.view === v}">${l}</button>`).join("")}</div>
        <input id="gFind" list="gNames" placeholder="Find a metric or term" aria-label="Find a node" style="background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:5px 9px;width:190px"><datalist id="gNames"></datalist></header>
      <div class="graph" id="graph"><svg role="img" aria-label="Graph of the ontology"></svg></div>
      <div class="body" style="padding:10px 14px"><div class="legend">${Object.entries(E.onto.meta.domains).map(([k, d]) => `<span><i class="dot" style="background:${DOMAIN_COLOR[k]}"></i>${esc(d.name)}</span>`).join("")}</div>
        <p class="muted" style="font-size:12.5px">Solid line: formula input. Dashed line: cause or early warning. Amber line: RBI limit. Click a node to inspect it; scroll to zoom, drag to pan.</p></div></div>
    <div class="panel"><header><h3>Inspector</h3><span class="sub">${st.nodes} concepts · ${st.edges} links</span></header><div class="body" id="inspector"></div></div></div>`;
  draw();
  $("#gFind").addEventListener("change", e => { const hit = E.onto.nodes.find(n => n.name.toLowerCase() === e.target.value.trim().toLowerCase()); if (hit) pick(hit.id); });
  $("#inspector").addEventListener("click", e => { const b = e.target.closest("[data-pick]"); if (b) pick(b.dataset.pick); const a = e.target.closest("[data-ask]"); if (a) ctx.go("ask", { pending: a.dataset.ask }); });
}

function pick(id) {
  const S = ctx.state, n = node(id);
  S.selected = id;
  const need = n.kind !== "metric" ? "rules" : ["L0", "L1", "X"].includes(n.tier) ? S.view === "rules" ? "drivers" : S.view : "all";
  if (need !== S.view) { S.view = need; return renderConnect($("#view")); }
  highlight(); inspect();
}

function draw() {
  const S = ctx.state, box = $("#graph"), W = box.clientWidth, H = box.clientHeight, data = layout(S.view, W, H);
  $("#gCount").textContent = `${data.nodes.length} nodes · ${data.links.length} links`;
  $("#gNames").innerHTML = data.nodes.map(n => `<option value="${esc(name(n.id))}">`).join("");
  const svg = d3.select("#graph svg"), g = svg.append("g");
  svg.call(d3.zoom().scaleExtent([0.5, 5]).on("zoom", e => g.attr("transform", e.transform)));
  g.selectAll("line").data(data.links).join("line").attr("class", d => "edge " + (d.kind === "formula" ? "" : d.kind))
    .attr("x1", d => d.source.x).attr("y1", d => d.source.y).attr("x2", d => d.target.x).attr("y2", d => d.target.y);
  const ng = g.selectAll("g.node").data(data.nodes).join("g").attr("class", "node").attr("transform", d => `translate(${d.x},${d.y})`)
    .on("click", (e, d) => pick(d.id)).on("mouseenter", function () { d3.select(this).select("text").attr("display", null); })
    .on("mouseleave", function (e, d) { if (!d.always && !d.lit) d3.select(this).select("text").attr("display", "none"); });
  ng.append("circle").attr("r", d => d.r).attr("fill", d => DOMAIN_COLOR[node(d.id).domain]);
  ng.append("title").text(d => name(d.id));
  ng.append("text").attr("x", d => d.r + 4).attr("y", 4).text(d => name(d.id)).attr("display", d => d.always ? null : "none");
  if (!data.nodes.some(n => n.id === S.selected)) S.selected = data.nodes.find(n => n.always)?.id || data.nodes[0].id;
  highlight(); inspect();
}

function highlight() {
  const S = ctx.state, near = new Set([S.selected]);
  d3.selectAll("#graph line").each(d => { if (d.source.id === S.selected) near.add(d.target.id); if (d.target.id === S.selected) near.add(d.source.id); })
    .classed("dim", d => d.source.id !== S.selected && d.target.id !== S.selected);
  d3.selectAll("#graph g.node").each(d => { d.lit = near.has(d.id); }).classed("dim", d => !d.lit).classed("sel", d => d.id === S.selected)
    .select("text").attr("display", d => d.always || d.lit ? null : "none");
}

function inspect() {
  const E = ctx.E, S = ctx.state, n = node(S.selected), out = [];
  const pickLink = id => `<button class="link" data-pick="${id}">${esc(name(id))}</button>`;
  out.push(`<div><h2>${esc(n.name)}</h2><p style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${kindChip(n)}${verChip(n)}</p></div>`);
  if (n.kind === "metric") {
    const now = E.value(n.id, E.latest.idx), before = E.value(n.id, E.previous.idx), d = now - before;
    out.push(`<div style="display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap"><div><div class="bigval num">${val(n.id, now)}</div>
      <div class="num ${tone(n.id, d)}">${Math.abs(d) > 1e-9 ? delta(n.id, d) : "no change"} <span class="muted">vs ${E.previous.key}</span></div></div>${spark(E.series(n.id))}</div>`);
  }
  out.push(`<p style="max-width:62ch">${esc(n.definition)}</p>`);
  if (n.formula) out.push(`<div class="formula">${esc(n.name)} = ${esc(formulaText(n))}</div>`);
  const limitsIn = E.incoming[n.id].filter(e => e.type === "CONSTRAINS"), limitsOut = E.outgoing[n.id].filter(e => e.type === "CONSTRAINS");
  if (limitsIn.length) out.push(`<p>${limitsIn.map(e => `<span class="chip policy num">RBI: ${esc(e.operator)} ${val(n.id, e.threshold)}</span> ${pickLink(e.from)}`).join("<br>")}</p>`);
  if (limitsOut.length) out.push(`<div><h3 style="margin-bottom:6px">Limits it sets</h3>${limitsOut.map(e => `<p>${pickLink(e.to)} <span class="chip policy num">${esc(e.operator)} ${val(e.to, e.threshold)}</span></p>`).join("")}</div>`);
  if (n.kind === "metric" && n.tier !== "L2") out.push(`<p><button class="primary" data-ask="Why did ${esc(n.name)} change this quarter?">Ask why it moved →</button></p>`);
  const ins = E.inputs[n.id] || [], feeds = E.outgoing[n.id].filter(e => e.type === "DERIVES").map(e => e.to);
  const causal = [...E.incoming[n.id].map(e => [e, e.from, "from"]), ...E.outgoing[n.id].map(e => [e, e.to, "to"])].filter(([e]) => e.type === "INFLUENCES" || e.type === "LEADING_INDICATOR_OF");
  if (ins.length) out.push(`<details><summary>Inputs (${ins.length})</summary><p style="line-height:1.9">${ins.map(pickLink).join(" · ")}</p></details>`);
  if (feeds.length) out.push(`<details><summary>Feeds into (${feeds.length})</summary><p style="line-height:1.9">${feeds.map(pickLink).join(" · ")}</p></details>`);
  if (causal.length) out.push(`<details><summary>Causes and effects (${causal.length})</summary>${causal.map(([e, other, dir]) => `<p style="margin-bottom:6px">${dir === "from" ? pickLink(other) + " → this" : "this → " + pickLink(other)}
    <span class="chip">${e.type === "INFLUENCES" ? esc(e.sign) + " lag " + esc(e.lag_months) : "leads by " + esc(e.lead_months) + " months"}</span>${e.mechanism ? `<br><span class="muted">${esc(e.mechanism)}</span>` : ""}</p>`).join("")}</details>`);
  out.push(`<details><summary>Source and lineage</summary><dl><dt>Source</dt><dd>${sourceLine(n)}${n.source.authority === "RBI" ? ` <span class="muted">(as of ${esc(n.source.as_of)})</span>` : ""}</dd>
    <dt>Owner</dt><dd>${esc(E.onto.meta.domains[n.domain].steward)}, ${esc(E.onto.meta.domains[n.domain].name)}</dd>
    ${n.fibo ? `<dt>FIBO class</dt><dd class="mono">${esc(n.fibo)}</dd>` : ""}${n.bian ? `<dt>BIAN domain</dt><dd>${esc(n.bian.replace(/([a-z])([A-Z])/g, "$1 $2"))}</dd>` : ""}
    ${n.representation?.table ? `<dt>Read from</dt><dd class="mono">${esc(n.representation.table)}.${esc(n.representation.column)}</dd>` : ""}${n.binds ? `<dt>Bound to</dt><dd class="mono">${esc(n.binds)}</dd>` : ""}
    ${n.representation ? `<dt>Snowflake metric</dt><dd class="mono">${esc(n.representation.metric)}</dd>` : ""}</dl>
    ${(n.equivalents || []).map(q => `<p class="muted" style="margin-top:6px">${esc(q.framework)}: ${esc(q.concept)} <span class="chip ${q.match === "same" ? "good" : "warn"}">${esc(q.match)}</span> ${esc(q.why)}</p>`).join("")}</details>`);
  $("#inspector").innerHTML = out.join("");
}
