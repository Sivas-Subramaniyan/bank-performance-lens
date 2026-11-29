// Step 3: the ontology as a graph. Headline metrics in the centre, their drivers around them.
// Nodes can be dragged out (they stay where dropped) and any node's neighbourhood can be isolated.
/* global d3 */
import { ctx, $, esc, name, node, val, delta, tone, kindChip, verChip, sourceLine, formulaText, spark, DOMAIN_COLOR } from "./ui.js";
import { tip, nodeTip, showTipAt, hideTip } from "./tips.js";

const VIEWS = [["drivers", "Performance drivers"], ["all", "All metrics"], ["rules", "RBI rules"]];
const RING = { drivers: { L0: 0.28, L1: 0.7, X: 1 }, all: { L0: 0.12, L1: 0.42, L3: 0.62, L2: 0.84, X: 1 }, rules: { policy: 0.2, metric: 0.62, term: 1 } };
const layouts = new Map();
let current = null;            // the data being shown: { nodes, links, sim, transform }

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
  return { nodes: shown.map(n => ({ id: n.id, ring: ringOf(n), r: n.tier === "L0" || n.kind === "policy" ? 12 : n.tier === "L1" ? 8 : 5.5, always: n.tier === "L0" || n.kind === "policy" })), links };
}

// the whole view, spread out on rings: headline metrics inside, drivers and external factors outside
function fullLayout(view, W, H) {
  const key = `${view}|${W}|${H}`;
  if (layouts.has(key)) return layouts.get(key);
  const data = graphData(view), R = Math.min(W, H) * 0.62;
  data.nodes.forEach((n, i) => { const a = i * 2.399963; n.x = W / 2 + Math.cos(a) * n.ring * R; n.y = H / 2 + Math.sin(a) * n.ring * R; });
  data.sim = d3.forceSimulation(data.nodes)
    .force("link", d3.forceLink(data.links).id(d => d.id).distance(80).strength(0.06))
    .force("charge", d3.forceManyBody().strength(-170).distanceMax(500))
    .force("ring", d3.forceRadial(d => d.ring * R, W / 2, H / 2).strength(0.4))
    .force("collide", d3.forceCollide(d => d.always ? d.r + 26 : d.r + 8))
    .stop().tick(320);
  layouts.set(key, data);
  return data;
}

// one node and everything within `hops` links of it, laid out around it
function isoLayout(view, focus, hops, W, H) {
  const key = `iso|${view}|${focus}|${hops}|${W}|${H}`;
  if (layouts.has(key)) return layouts.get(key);
  const full = fullLayout(view, W, H), sid = l => l.source.id ?? l.source, tid = l => l.target.id ?? l.target;
  const dist = new Map([[focus, 0]]);
  for (let h = 1; h <= hops; h++) full.links.forEach(l => {
    const a = sid(l), b = tid(l);
    if (dist.get(a) === h - 1 && !dist.has(b)) dist.set(b, h);
    if (dist.get(b) === h - 1 && !dist.has(a)) dist.set(a, h);
  });
  const src = new Map(full.nodes.map(n => [n.id, n]));
  const nodes = [...dist].map(([id, hop]) => ({ id, hop, always: true, r: id === focus ? 14 : src.get(id).r + (hop === 1 ? 2 : 0) }));
  const links = full.links.filter(l => dist.has(sid(l)) && dist.has(tid(l))).map(l => ({ source: sid(l), target: tid(l), kind: l.kind }));
  const R = Math.min(W, H) * 0.42;
  nodes.forEach((n, i) => { const a = i * 2.399963; n.x = W / 2 + Math.cos(a) * n.hop * R / hops; n.y = H / 2 + Math.sin(a) * n.hop * R / hops; });
  const f = nodes.find(n => n.id === focus); f.fx = W / 2; f.fy = H / 2;
  const data = { nodes, links, focus, hops };
  data.sim = d3.forceSimulation(nodes)
    .force("link", d3.forceLink(links).id(d => d.id).distance(110).strength(0.1))
    .force("charge", d3.forceManyBody().strength(-420))
    .force("ring", d3.forceRadial(d => d.hop * R / hops, W / 2, H / 2).strength(0.6))
    .force("collide", d3.forceCollide(d => d.r + 34))
    .stop().tick(320);
  layouts.set(key, data);
  return data;
}

export function renderConnect(el) {
  const S = ctx.state, E = ctx.E, st = E.onto.stats;
  if (S.isolate && S.isolate.view !== S.view) S.isolate = null;
  el.innerHTML = `<div class="cols main-side">
    <div class="panel"><header><h3>Knowledge graph ${tip("Every concept in the ontology and the links between them. Headline metrics sit in the centre, drivers around them, external factors on the outside.")}</h3><span class="sub num" id="gCount"></span>
        <div class="tabs" data-tabs="view" style="margin-left:auto">${VIEWS.map(([v, l]) => `<button data-v="${v}" aria-pressed="${S.view === v}">${l}</button>`).join("")}</div>
        <input id="gFind" list="gNames" placeholder="Find a metric or term" aria-label="Find a node" class="find"><datalist id="gNames"></datalist></header>
      <div class="gtools" id="gTools"></div>
      <div class="graph" id="graph"><svg role="img" aria-label="Graph of the ontology"></svg></div>
      <div class="body" style="padding:10px 14px"><div class="legend">${Object.entries(E.onto.meta.domains).map(([k, d]) => `<span data-tip="${esc(d.name)}: definitions owned by the ${esc(d.steward.toLowerCase())}."><i class="dot" style="background:${DOMAIN_COLOR[k]}"></i>${esc(d.name)}</span>`).join("")}</div>
        <p class="muted" style="font-size:12.5px">Solid line: formula input. Dashed green line: cause or early warning. Blue line: RBI limit. Drag a node to pull it out; it stays where you drop it. Double-click a node to isolate it. Scroll to zoom, drag the background to pan.</p></div></div>
    <div class="panel"><header><h3>Inspector ${tip("Everything the ontology holds about the selected node: today's value, definition, formula, RBI limits, inputs, causes and where the data comes from.")}</h3><span class="sub">${st.nodes} concepts · ${st.edges} links</span></header><div class="body" id="inspector"></div></div></div>`;
  draw();
  $("#gFind").addEventListener("change", e => { const hit = E.onto.nodes.find(n => n.name.toLowerCase() === e.target.value.trim().toLowerCase()); if (hit) pick(hit.id); });
  $("#inspector").addEventListener("click", e => { const b = e.target.closest("[data-pick]"); if (b) pick(b.dataset.pick); const a = e.target.closest("[data-ask]"); if (a) ctx.go("ask", { pending: a.dataset.ask }); });
  $("#gTools").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "gIsolate") isolate(S.selected, +$("#gHops").value);
    if (b.id === "gFull") { S.isolate = null; renderConnect($("#view")); }
    if (b.id === "gFit") fit(true);
    if (b.id === "gRelease") release();
    if (b.id === "gReset") { [...layouts.keys()].filter(k => k.includes(`|${S.view}|`) || k.startsWith(S.view + "|")).forEach(k => layouts.delete(k)); renderConnect($("#view")); }
  });
  $("#gTools").addEventListener("change", e => { if (e.target.id === "gHops" && S.isolate) isolate(S.isolate.id, +e.target.value); });
}

function isolate(id, hops = 1) {
  const S = ctx.state, n = node(id);
  if (S.view !== "rules" && n.kind !== "metric") S.view = "rules";
  if (S.view !== "all" && n.kind === "metric" && !["L0", "L1", "X"].includes(n.tier)) S.view = "all";
  S.selected = id;
  S.isolate = { id, hops, view: S.view };
  renderConnect($("#view"));
}

function pick(id) {
  const S = ctx.state, n = node(id);
  S.selected = id;
  if (S.isolate) {
    if (current.nodes.some(x => x.id === id)) { highlight(); inspect(); return; }
    return isolate(id, S.isolate.hops);          // walking out of the isolated set re-centres on the new node
  }
  const need = n.kind !== "metric" ? "rules" : ["L0", "L1", "X"].includes(n.tier) ? S.view === "rules" ? "drivers" : S.view : "all";
  if (need !== S.view) { S.view = need; return renderConnect($("#view")); }
  highlight(); inspect();
}

function tools() {
  const S = ctx.state, pins = current.nodes.filter(n => n.pinned).length;
  const hops = `<select id="gHops" aria-label="How far to reach"><option value="1" ${S.isolate?.hops !== 2 ? "selected" : ""}>1 step</option><option value="2" ${S.isolate?.hops === 2 ? "selected" : ""}>2 steps</option></select>`;
  $("#gTools").innerHTML = (S.isolate
    ? `<span class="chip tier">Isolated: ${esc(name(S.isolate.id))}</span>${hops}<button id="gFull">Show full graph</button>`
    : `<button id="gIsolate" data-tip="Show only the selected node and the nodes linked to it">Isolate selected</button>${hops}`) +
    `<span class="sep"></span><button id="gFit">Fit to view</button><button id="gRelease" ${pins ? "" : "disabled"}>Release pinned${pins ? ` (${pins})` : ""}</button><button id="gReset">Reset layout</button>`;
}

function fitTransform(W, H) {
  const xs = current.nodes.map(n => n.x), ys = current.nodes.map(n => n.y), pad = 70;
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad + 90, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const k = Math.max(0.35, Math.min(1.6, W / (x1 - x0), H / (y1 - y0)));
  return d3.zoomIdentity.translate(W / 2 - k * (x0 + x1) / 2, H / 2 - k * (y0 + y1) / 2).scale(k);
}
let zoomer = null;
function fit(animate) {
  const box = $("#graph"), svg = d3.select("#graph svg"), t = fitTransform(box.clientWidth, box.clientHeight);
  (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? svg.transition().duration(450) : svg).call(zoomer.transform, t);
}

function release() {
  current.nodes.forEach(n => { if (n.pinned) { n.fx = n.fy = null; n.pinned = false; } });
  d3.selectAll("#graph g.node").classed("pinned", false);
  current.sim.alpha(0.6).restart();
  tools();
}

function draw() {
  hideTip();                                        // the node under the pointer may be about to disappear
  const S = ctx.state, box = $("#graph"), W = box.clientWidth, H = box.clientHeight;
  current = S.isolate ? isoLayout(S.view, S.isolate.id, S.isolate.hops, W, H) : fullLayout(S.view, W, H);
  $("#gCount").textContent = `${current.nodes.length} nodes · ${current.links.length} links`;
  $("#gNames").innerHTML = current.nodes.map(n => `<option value="${esc(name(n.id))}">`).join("");
  const svg = d3.select("#graph svg"), g = svg.append("g");
  zoomer = d3.zoom().scaleExtent([0.3, 5]).on("zoom", e => { g.attr("transform", e.transform); current.transform = e.transform; svg.style("--k", e.transform.k); });
  svg.call(zoomer).on("dblclick.zoom", null);

  const lines = g.selectAll("line").data(current.links).join("line").attr("class", d => "edge " + (d.kind === "formula" ? "" : d.kind));
  const ng = g.selectAll("g.node").data(current.nodes).join("g").attr("class", d => "node" + (d.pinned ? " pinned" : "") + (d.id === current.focus ? " focus" : ""))
    .on("click", (e, d) => pick(d.id))
    .on("dblclick", (e, d) => { e.stopPropagation(); isolate(d.id, S.isolate?.hops || 1); })
    .on("mouseenter", function (e, d) { d3.select(this).select("text").attr("display", null); showTipAt(nodeTip(d.id), e.clientX, e.clientY); })
    .on("mousemove", (e, d) => showTipAt(nodeTip(d.id), e.clientX, e.clientY))
    .on("mouseleave", function (e, d) { hideTip(); if (!d.always && !d.lit) d3.select(this).select("text").attr("display", "none"); });
  ng.append("circle").attr("r", d => d.r).attr("fill", d => DOMAIN_COLOR[node(d.id).domain]);
  ng.append("text").attr("x", d => d.r + 4).attr("y", 4).text(d => name(d.id)).attr("display", d => d.always ? null : "none");

  const paint = () => {
    lines.attr("x1", d => d.source.x).attr("y1", d => d.source.y).attr("x2", d => d.target.x).attr("y2", d => d.target.y);
    ng.attr("transform", d => `translate(${d.x},${d.y})`);
  };
  paint();
  current.sim.on("tick", paint);
  ng.call(d3.drag()
    .on("start", (e, d) => { hideTip(); if (!e.active) current.sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
    .on("drag", (e, d) => { d.fx = e.x; d.fy = e.y; })
    .on("end", function (e, d) {
      if (!e.active) current.sim.alphaTarget(0);
      if (d.id !== current.focus) { d.pinned = true; d3.select(this).classed("pinned", true); }   // pulled-out nodes stay put
      tools();
    }));

  if (!current.nodes.some(n => n.id === S.selected)) S.selected = current.focus || current.nodes.find(n => n.always)?.id || current.nodes[0].id;
  svg.call(zoomer.transform, current.transform || fitTransform(W, H));
  tools(); highlight(); inspect();
}

function highlight() {
  const S = ctx.state, near = new Set([S.selected]);
  d3.selectAll("#graph line").each(d => { if (d.source.id === S.selected) near.add(d.target.id); if (d.target.id === S.selected) near.add(d.source.id); })
    .classed("dim", d => d.source.id !== S.selected && d.target.id !== S.selected);
  d3.selectAll("#graph g.node").each(d => { d.lit = near.has(d.id); }).classed("dim", d => !d.lit && !S.isolate).classed("sel", d => d.id === S.selected)
    .select("text").attr("display", d => d.always || d.lit ? null : "none");
}

function inspect() {
  const E = ctx.E, S = ctx.state, n = node(S.selected), out = [];
  const pickLink = id => `<button class="link" data-pick="${id}" data-tip-node="${id}">${esc(name(id))}</button>`;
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
  const actions = [n.kind === "metric" && n.tier !== "L2" && `<button class="primary" data-ask="Why did ${esc(n.name)} change this quarter?">Ask why it moved →</button>`,
    !(S.isolate && S.isolate.id === n.id) && `<button data-isolate="${n.id}">Isolate in graph</button>`].filter(Boolean);
  if (actions.length) out.push(`<p style="display:flex;gap:8px;flex-wrap:wrap">${actions.join("")}</p>`);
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
  $("#inspector [data-isolate]")?.addEventListener("click", e => isolate(e.target.dataset.isolate, S.isolate?.hops || 1));
}
