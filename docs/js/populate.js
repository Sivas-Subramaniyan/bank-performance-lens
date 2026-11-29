// Step 3: populate the ontology with the bank's records and watch the knowledge graph fill in.
// Records come from data/instances.json (typed with ontology classes); data points are computed by the engine.
/* global d3 */
import { ctx, $, esc, inr, name, node, val, delta, tone, spark, DOMAIN_COLOR } from "./ui.js";
import { tip, tipNode, showTipAt, hideTip } from "./tips.js";

const CATEGORY = ["asset_class", "sma", "substandard_asset", "doubtful_asset", "loss_asset", "eblr", "mclr", "rate_benchmark", "sector", "casa", "term_deposit"];
const STAGES = [
  { title: "Read reference data", classes: ["bank", "branch", "geography", "product", "customer_segment"],
    tip: "The bank's own reference tables come first: the bank, its branches and their states, its loan products and customer segments." },
  { title: "Resolve identities", classes: ["customer", "legal_entity", "borrower_group"],
    tip: "The same customer appears under different IDs in different systems. Each spelling is matched to one customer, and companies are grouped with their connected counterparties." },
  { title: "Type each record", classes: ["loan", "deposit_account", "collateral", ...CATEGORY],
    tip: "Every loan, deposit and collateral record is typed with its ontology class, and its categories (asset class, SMA bucket, rate benchmark, sector) become shared nodes." },
  { title: "Link the records", links: true,
    tip: "Relationships from the ontology join the records: a loan is borrowed by a customer, booked at a branch, classified as an asset class, secured by collateral." },
  { title: "Attach data points", data: true,
    tip: "Monthly figures from the bank's systems are attached to the concepts they measure, every derived metric is computed from its formula, and RBI limits are tested against them." },
];
const GROUPS = [["org", "Bank, branches, places"], ["cust", "Customers"], ["loan", "Loans and collateral"], ["dep", "Deposit accounts"],
  ["cat", "Categories"], ["data", "Data points"], ["rule", "RBI rules"]];
const SHORT = { nim: "NIM", roa: "ROA", roe: "ROE", gnpa_ratio: "Gross NPA", nnpa_ratio: "Net NPA", pcr: "PCR", slippage_ratio: "Slippage", credit_cost: "Credit cost",
  casa_ratio: "CASA", cd_ratio: "CD ratio", lcr: "LCR", cet1_ratio: "CET1", crar: "CRAR", cost_to_income: "Cost / income", psl_agri_achievement: "Agri PSL",
  largest_exposure_to_tier1: "Largest exposure", yield_on_advances: "Yield", gross_advances: "Advances" };
const BANK_OBS = ["nim", "roa", "roe", "gnpa_ratio", "nnpa_ratio", "pcr", "slippage_ratio", "credit_cost", "casa_ratio", "cd_ratio", "lcr", "cet1_ratio", "crar",
  "cost_to_income", "psl_agri_achievement", "largest_exposure_to_tier1"];
const PROD_OBS = ["gnpa_ratio", "yield_on_advances", "gross_advances"];
const HIGHLIGHTS = [["", "Nothing"], ["npa", "NPA loans and what they touch"], ["sma", "Early stress (SMA) loans"], ["unsecured", "Unsecured loans"], ["data", "Data points and RBI rules"]];

let M = null;                  // the full populated model, built once
let sim = null, zoomer = null, timers = [];

const groupOf = n => ({ bank: "org", branch: "org", geography: "org", customer: "cust", legal_entity: "cust", borrower_group: "cust", loan: "loan",
  collateral: "loan", deposit_account: "dep" }[n.cls] || (n.obs ? "data" : n.policy ? "rule" : "cat"));
const shapeOf = n => n.obs ? d3.symbolDiamond : n.policy ? d3.symbolTriangle : ["cat"].includes(groupOf(n)) || ["product", "customer_segment", "geography", "reporting_month_end"].includes(n.cls) ? d3.symbolSquare : d3.symbolCircle;
const sizeOf = n => ({ bank: 900, product: 360, customer_segment: 320, branch: 220, geography: 160, reporting_month_end: 360, loan: 80, customer: 64, legal_entity: 90,
  deposit_account: 52, collateral: 46, borrower_group: 150 }[n.cls] || (n.obs ? (n.level === "bank" ? 230 : 120) : n.policy ? 260 : 140));
// labels shown at rest; everything else is labelled on hover, on selection, and for the highlighted set
const labelled = n => ["bank", "product", "customer_segment", "branch"].includes(n.cls);

function build() {
  const E = ctx.E, inst = ctx.instances, B = E.latest.idx, A = E.previous.idx;
  const nodes = inst.nodes.map(n => ({ ...n, stage: STAGES.findIndex(s => s.classes?.includes(n.cls)) }));
  const links = inst.edges.map(e => ({ source: e.s, target: e.t, rel: e.rel, stage: 3 }));
  const addObs = (m, level, target, product) => {
    const opt = product ? { product } : {}, v = E.value(m, B, opt), p = E.value(m, A, opt), id = `obs_${m}${product ? "_" + product : ""}`;
    nodes.push({ id, cls: m, label: `${SHORT[m]} ${val(m, v)}`, stage: 4, obs: { metric: m, v, p, product }, level, attrs: { period: E.latest.key } });
    links.push({ source: id, target, rel: "measures", stage: 4 });
  };
  BANK_OBS.forEach(m => addObs(m, "bank", "bank"));
  E.bank.products.forEach(p => PROD_OBS.forEach(m => addObs(m, "product", "prod_" + p.id, p.id)));
  const byId = new Map(nodes.map(n => [n.id, n]));
  E.limits(B).forEach(l => {
    const obs = byId.get("obs_" + l.metric);
    if (!obs) return;
    const pid = "pol_" + l.policy;
    if (!byId.has(pid)) { const pn = { id: pid, cls: l.policy, label: name(l.policy), stage: 4, policy: true, attrs: {} }; nodes.push(pn); byId.set(pid, pn); }
    links.push({ source: pid, target: obs.id, rel: "limits", stage: 4, status: l.status, limit: `${l.operator} ${val(l.metric, l.threshold)}` });
    obs.status = l.status;
  });
  const classes = new Set(inst.nodes.map(n => n.cls));
  M = { nodes, links, byId, stage: -1, classes, hidden: new Set(), highlight: "", isolate: null,
    counts: [
      nodes.filter(n => n.stage === 0).length, nodes.filter(n => n.stage === 1).length, nodes.filter(n => n.stage === 2).length,
      inst.edges.length, Object.values(E.bank.series).reduce((a, s) => a + s.length, 0) + Object.values(E.bank.byProduct).reduce((a, by) => a + Object.values(by).reduce((b, s) => b + s.length, 0), 0)],
    derived: E.onto.nodes.filter(n => n.formula).length * E.quarters.length };
}

export function renderPopulate(el) {
  if (!M) build();
  const S = ctx.state, inst = ctx.instances;
  timers.forEach(clearTimeout); timers = [];
  sim?.stop();
  el.innerHTML = `
    <div class="pipeline stages" id="stages"></div>
    <div class="cols main-side">
      <div class="panel"><header><h3>Populated knowledge graph ${tip("The ontology filled in with a sample of the bank's records. Every node is a record or a figure, typed with an ontology class; every line is a relationship the ontology defines.")}</h3>
          <span class="sub num" id="pCount"></span>
          <span style="margin-left:auto;display:flex;gap:8px" id="pActions"></span></header>
        <div class="gtools" id="pTools"></div>
        <div class="graph" id="pGraph"><svg role="img" aria-label="Populated knowledge graph"></svg>
          <div class="gempty" id="pEmpty"><p><b>The ontology has no data yet.</b></p><p>Load ${inst.nodes.length} records from the bank's systems and attach ${inr.format(M.counts[4])} monthly values.</p><button class="primary" data-run>Populate the ontology</button></div></div>
        <div class="body" style="padding:10px 14px"><div class="legend">
          <span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" style="fill:var(--line-strong)"/></svg>Record (loan, customer, branch)</span>
          <span><svg width="12" height="12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" style="fill:var(--line-strong)"/></svg>Category (product, asset class)</span>
          <span><svg width="12" height="12" aria-hidden="true"><path d="M6 0L12 6L6 12L0 6Z" style="fill:var(--line-strong)"/></svg>Data point (a figure)</span>
          <span><svg width="12" height="12" aria-hidden="true"><path d="M6 1L11 11H1Z" style="fill:var(--line-strong)"/></svg>RBI rule</span>
          <span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" style="fill:none;stroke:var(--bad);stroke-width:2"/></svg>NPA loan</span></div>
          <p class="muted" style="font-size:12.5px">Colour shows the ontology domain, as in Connect. Drag a node to pull it out; double-click to isolate it. Use the chips to hide groups and Highlight to trace stress.</p></div></div>
      <div class="panel"><header><h3>Record ${tip("Everything known about the selected node: its ontology class, its attributes, a summary of the loans linked to it, and every relationship.")}</h3></header><div class="body" id="pInspector"></div></div>
    </div>`;
  const box = $("#pGraph"), W = box.clientWidth, H = box.clientHeight, svg = d3.select("#pGraph svg"), g = svg.append("g");
  g.append("g").attr("class", "links"); g.append("g").attr("class", "nodes");
  zoomer = d3.zoom().scaleExtent([0.2, 6]).on("zoom", e => { g.attr("transform", e.transform); M.transform = e.transform; svg.style("--k", e.transform.k); });
  svg.call(zoomer).on("dblclick.zoom", null);
  M.W = W; M.H = H;
  sim = d3.forceSimulation()
    .force("link", d3.forceLink().id(d => d.id).distance(d => d.rel === "is a" ? 60 : d.rel === "measures" ? 70 : d.rel === "for period" ? 170 : 44).strength(d => d.rel === "for period" ? 0.03 : 0.45))
    .force("charge", d3.forceManyBody().strength(-95).distanceMax(420))
    .force("collide", d3.forceCollide(d => Math.sqrt(sizeOf(d)) / 1.6 + 5))
    .force("x", d3.forceX(W / 2).strength(0.035)).force("y", d3.forceY(H / 2).strength(0.035))
    .on("tick", paintPositions)
    .on("end", () => { if (!M.fitted && M.stage === 4) { M.fitted = true; fit(true); } });
  svg.call(zoomer.transform, M.transform || d3.zoomIdentity);
  if (M.stage >= 0) { apply(0.12); $("#pEmpty").hidden = true; }
  stages(); tools(); inspect();
  el.onclick = e => {
    const t = e.target.closest("button, [data-pid]");
    if (!t) return;
    if (t.id === "pRun" || t.dataset.run !== undefined) run(false);
    if (t.id === "pReplay") run(true);
    if (t.dataset.pid) select(t.dataset.pid);
    if (t.dataset.group) { M.hidden.has(t.dataset.group) ? M.hidden.delete(t.dataset.group) : M.hidden.add(t.dataset.group); classes(); tools(); }
    if (t.id === "pFit") fit(true);
    if (t.id === "pRelease") { M.nodes.forEach(n => { if (n.pinned) { n.fx = n.fy = null; n.pinned = false; } }); classes(); sim.alpha(0.5).restart(); tools(); }
    if (t.id === "pAll") { M.isolate = null; apply(0.5); tools(); }
    if (t.dataset.iso) isolate(t.dataset.iso);
    if (t.dataset.ask) ctx.go("ask", { pending: t.dataset.ask });
  };
  el.onchange = e => { if (e.target.id === "pHighlight") { M.highlight = e.target.value; classes(); } };
}

// ---- running the five stages
function run(replay) {
  if (replay) { M.stage = -1; M.isolate = null; M.fitted = false; M.nodes.forEach(n => { n.x = n.y = n.vx = n.vy = undefined; n.fx = n.fy = null; n.pinned = false; }); }
  if (M.stage >= 4 && !replay) return;
  timers.forEach(clearTimeout); timers = [];
  $("#pEmpty").hidden = true;
  const instant = matchMedia("(prefers-reduced-motion: reduce)").matches, from = M.stage + 1;
  for (let s = from; s <= 4; s++) timers.push(setTimeout(() => { if (!document.contains($("#pGraph"))) return; M.stage = s; apply(0.9); stages(); tools(); if (s === 4) { inspect(); timers.push(setTimeout(() => { M.fitted = true; fit(true); }, 500)); } }, instant ? 0 : (s - from) * 1300 + 150));
  if (!M.selected) M.selected = "bank";
}

function visible() {
  const st = M.stage;
  let ns = M.nodes.filter(n => n.stage <= st), ls = M.links.filter(l => l.stage <= st && (st >= 3));
  if (M.isolate) {
    const keep = new Set([M.isolate]);
    ls.forEach(l => { const a = l.source.id ?? l.source, b = l.target.id ?? l.target; if (a === M.isolate) keep.add(b); if (b === M.isolate) keep.add(a); });
    ns = ns.filter(n => keep.has(n.id));
    ls = ls.filter(l => keep.has(l.source.id ?? l.source) && keep.has(l.target.id ?? l.target));
  }
  return { ns, ls };
}

function apply(heat) {
  const { ns, ls } = visible(), W = M.W, H = M.H;
  ns.forEach(n => {
    if (n.x == null) {              // new nodes start near a node they link to, or near the centre
      const l = M.links.find(l => (l.source.id ?? l.source) === n.id && M.byId.get(l.target.id ?? l.target)?.x != null);
      const t = l && M.byId.get(l.target.id ?? l.target);
      n.x = (t ? t.x : W / 2) + (Math.random() - 0.5) * 80; n.y = (t ? t.y : H / 2) + (Math.random() - 0.5) * 80;
    }
  });
  sim.nodes(ns); sim.force("link").links(ls);
  const gl = d3.select("#pGraph g.links"), gn = d3.select("#pGraph g.nodes");
  gl.selectAll("line").data(ls, d => (d.source.id ?? d.source) + ">" + (d.target.id ?? d.target) + d.rel).join("line")
    .attr("class", d => "edge" + (d.rel === "limits" ? " rule" : ""));
  gn.selectAll("g.node").data(ns, d => d.id).join(enter => {
    const g = enter.append("g").attr("class", "node");
    g.append("path").attr("d", d => d3.symbol(shapeOf(d), sizeOf(d))()).attr("fill", d => DOMAIN_COLOR[node(d.cls).domain]);
    g.append("text").attr("x", d => Math.sqrt(sizeOf(d)) / 1.6 + 4).attr("y", 4).text(d => d.label);
    g.on("click", (e, d) => select(d.id))
      .on("dblclick", (e, d) => { e.stopPropagation(); isolate(d.id); })
      .on("mouseenter", (e, d) => showTipAt(tipFor(d), e.clientX, e.clientY))
      .on("mousemove", (e, d) => showTipAt(tipFor(d), e.clientX, e.clientY))
      .on("mouseleave", hideTip)
      .call(d3.drag()
        .on("start", (e, d) => { hideTip(); if (!e.active) sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
        .on("drag", (e, d) => { d.fx = e.x; d.fy = e.y; })
        .on("end", (e, d) => { if (!e.active) sim.alphaTarget(0); d.pinned = true; classes(); tools(); }));
    return g;
  });
  $("#pCount").textContent = M.stage < 0 ? "" : `${ns.length} nodes · ${ls.length} links · ${new Set(ns.map(n => n.cls)).size} ontology classes`;
  classes();
  // settle part of the layout at once (all of it on the last stage), then let it animate the rest
  sim.alpha(heat);
  if (heat > 0.5) for (let i = 0, n = M.stage === 4 ? 220 : 60; i < n; i++) sim.tick();
  paintPositions();
  sim.restart();
}

function paintPositions() {
  d3.selectAll("#pGraph g.links line").attr("x1", d => d.source.x).attr("y1", d => d.source.y).attr("x2", d => d.target.x).attr("y2", d => d.target.y);
  d3.selectAll("#pGraph g.node").attr("transform", d => `translate(${d.x},${d.y})`);
}

// filters, highlight, selection and labels as classes, so nothing is rebuilt
function classes() {
  let hl = null;
  if (M.highlight) {
    const seed = M.nodes.filter(n => M.highlight === "data" ? n.obs || n.policy
      : n.cls === "loan" && (M.highlight === "npa" ? n.attrs.sma_bucket === "NPA" : M.highlight === "sma" ? /^SMA/.test(n.attrs.sma_bucket) : n.attrs.secured === "No"));
    hl = new Set(seed.map(n => n.id));
    if (M.highlight !== "data") M.links.forEach(l => { const a = l.source.id ?? l.source, b = l.target.id ?? l.target; if (hl.has(a) && l.stage <= M.stage) hl.add(b); });
  }
  const near = new Set(M.picked ? [M.selected] : []);   // the default selection does not light up labels
  if (M.picked) M.links.forEach(l => { const a = l.source.id ?? l.source, b = l.target.id ?? l.target; if (a === M.selected) near.add(b); if (b === M.selected) near.add(a); });
  const hidden = n => M.hidden.has(groupOf(n));
  d3.selectAll("#pGraph g.node")
    .classed("gone", d => hidden(d)).classed("dim", d => hl ? !hl.has(d.id) : false)
    .classed("sel", d => d.id === M.selected).classed("pinned", d => !!d.pinned)
    .classed("npa", d => d.cls === "loan" && d.attrs.sma_bucket === "NPA").classed("breach", d => d.status === "breach")
    .select("text").attr("display", d => labelled(d) || near.has(d.id) || M.isolate || (M.highlight === "data" && hl?.has(d.id)) ? null : "none");
  d3.selectAll("#pGraph g.links line")
    .classed("gone", d => hidden(d.source) || hidden(d.target))
    .classed("dim", d => hl ? !(hl.has(d.source.id) && hl.has(d.target.id)) : false)
    .classed("lit", d => d.source.id === M.selected || d.target.id === M.selected);
}

function stages() {
  const at = M.stage;
  const big = [M.counts[0], M.counts[1], M.counts[2], M.counts[3], M.counts[4]].map((n, i) => i <= at ? inr.format(n) : "–");
  const sub = [
    "bank, branches, products, segments",
    `customers from ${ctx.instances.rawCustomerIds} raw customer IDs`,
    `records typed into ${M.classes.size} ontology classes`,
    "relationships between records",
    `monthly values · ${inr.format(M.derived)} computed metric values`,
  ];
  $("#stages").innerHTML = STAGES.map((s, i) => `<div class="${i < at ? "done" : i === at ? "active" : ""}"><h3>${i + 1} ${s.title} ${tip(s.tip)}</h3>
    <div class="big num">${big[i]}</div><p>${sub[i]}</p>${i === 1 && at >= 1 ? `<details><summary>${ctx.instances.resolution.length} examples</summary>${ctx.instances.resolution.map(r =>
      `<p class="mono" style="font-size:11.5px">${r.raw.map(esc).join(" · ")} → <b>${esc(r.label)}</b></p>`).join("")}</details>` : ""}</div>`).join("");
}

function tools() {
  $("#pActions").innerHTML = M.stage < 0 ? `<button id="pRun" class="primary">Populate the ontology</button>` : M.stage >= 4 ? `<button id="pReplay">Replay the load</button>` : `<span class="muted">Loading…</span>`;
  const pins = M.nodes.filter(n => n.pinned).length;
  $("#pTools").innerHTML = (M.stage < 0 ? `<span class="muted">Populate the ontology to explore it.</span>` :
    GROUPS.map(([k, l]) => `<button data-group="${k}" aria-pressed="${!M.hidden.has(k)}" class="chipbtn">${l}</button>`).join("") +
    `<label class="hl">Highlight <select id="pHighlight">${HIGHLIGHTS.map(([v, l]) => `<option value="${v}" ${M.highlight === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` +
    (M.isolate ? `<span class="chip tier">Isolated: ${esc(M.byId.get(M.isolate).label)}</span><button id="pAll">Show all</button>` : "") +
    `<span class="sep"></span><button id="pFit">Fit to view</button><button id="pRelease" ${pins ? "" : "disabled"}>Release pinned${pins ? ` (${pins})` : ""}</button>`);
}

function fit(animate) {
  const ns = sim.nodes().filter(n => !M.hidden.has(groupOf(n)));
  if (!ns.length) return;
  const pad = 40, xs = ns.map(n => n.x), ys = ns.map(n => n.y);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad + 80, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const k = Math.max(0.2, Math.min(2.2, M.W / (x1 - x0), M.H / (y1 - y0)));
  const t = d3.zoomIdentity.translate(M.W / 2 - k * (x0 + x1) / 2, M.H / 2 - k * (y0 + y1) / 2).scale(k), svg = d3.select("#pGraph svg");
  (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? svg.transition().duration(500) : svg).call(zoomer.transform, t);
}

function isolate(id) { M.isolate = id; M.selected = id; M.picked = true; apply(0.8); tools(); inspect(); setTimeout(() => fit(true), 700); }
function select(id) {
  M.selected = id; M.picked = true;
  if (M.isolate && !visible().ns.some(n => n.id === id)) return isolate(id);
  classes(); inspect();
}

// ---- tooltips and the record panel
const money = v => v >= 1 ? `₹${inr.format(Math.round(v * 100) / 100)} cr` : v >= 0.01 ? `₹${(v * 100).toFixed(1)} lakh` : `₹${inr.format(Math.round(v * 1e7))}`;
const fmtAttr = (k, v) => /_crore$/.test(k) ? money(v) : esc(v);
const attrName = k => k.replace(/_crore$/, "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
function tipFor(n) {
  const extra = n.obs ? `<span class="v">${val(n.obs.metric, n.obs.v)}</span>` : n.cls === "loan" ? `<span>${money(n.attrs.outstanding_crore)} · ${esc(n.attrs.sma_bucket)}</span>` : "";
  return `<b>${esc(n.obs ? name(n.obs.metric) + (n.obs.product ? " · " + M.byId.get("prod_" + n.obs.product).label : "") : n.label)}</b><span class="m">${esc(name(n.cls))}</span>${extra}`;
}

function loanSummary(ids) {
  const loans = ids.map(id => M.byId.get(id)).filter(n => n?.cls === "loan");
  if (!loans.length) return "";
  const npa = loans.filter(n => n.attrs.sma_bucket === "NPA"), sma = loans.filter(n => /^SMA/.test(n.attrs.sma_bucket));
  const os = loans.reduce((a, n) => a + n.attrs.outstanding_crore, 0), npaOs = npa.reduce((a, n) => a + n.attrs.outstanding_crore, 0);
  return `<div class="summary"><div><span class="k">Loans in sample</span><b class="num">${loans.length}</b></div>
    <div><span class="k">NPA</span><b class="num ${npa.length ? "down" : ""}">${npa.length} (${Math.round(npa.length / loans.length * 100)}%)</b></div>
    <div><span class="k">SMA</span><b class="num">${sma.length}</b></div><div><span class="k">Outstanding</span><b class="num">${money(os)}</b></div>
    ${npa.length ? `<div><span class="k">NPA outstanding</span><b class="num down">${money(npaOs)}</b></div>` : ""}</div>`;
}

function inspect() {
  const box = $("#pInspector");
  if (!box) return;
  if (M.stage < 4) { box.innerHTML = `<p class="muted">${M.stage < 0 ? "Populate the ontology to load the records. Then click any node to see what the ontology knows about it." : "Loading…"}</p>`; return; }
  const n = M.byId.get(M.selected) || M.byId.get("bank"), E = ctx.E, out = [];
  const links = M.links.filter(l => (l.source.id ?? l.source) === n.id || (l.target.id ?? l.target) === n.id);
  out.push(`<div><h2>${esc(n.obs ? name(n.obs.metric) : n.label)}</h2><p style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
    <span class="chip tier">${esc(name(n.cls))}</span>${tipNode(n.cls)}<span class="muted" style="font-size:12.5px">${n.obs ? "data point" : n.policy ? "RBI rule" : groupOf(n) === "cat" ? "category" : "record"}</span></p></div>`);
  if (n.obs) {
    const m = n.obs.metric, d = n.obs.v - n.obs.p, prod = n.obs.product && M.byId.get("prod_" + n.obs.product);
    out.push(`<div style="display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap"><div><div class="bigval num">${val(m, n.obs.v)}</div>
      <div class="num ${tone(m, d)}">${delta(m, d)} <span class="muted">vs ${E.previous.key}</span></div></div>${spark(E.series(m, n.obs.product || null))}</div>
      <p class="muted">${prod ? `${esc(prod.label)}, ` : "Whole bank, "}${E.latest.key}. ${esc(node(m).definition.split(". ")[0])}.</p>`);
    if (n.status) out.push(`<p><span class="chip ${n.status}">${n.status === "ok" ? "Within RBI limit" : n.status === "near" ? "Close to RBI limit" : "RBI limit breached"}</span></p>`);
    out.push(`<p><button class="primary" data-ask="${prod ? `Which products drove ${esc(name(m))}?` : `Why did ${esc(name(m))} change this quarter?`}">${prod ? "Compare products →" : "Ask why it moved →"}</button></p>`);
  }
  if (n.policy) out.push(`<p>${esc(node(n.cls).definition)}</p>` + links.filter(l => l.rel === "limits").map(l => { const o = l.target.id ? l.target : M.byId.get(l.target);
    return `<p><button class="link" data-pid="${o.id}">${esc(name(o.obs.metric))}</button> ${val(o.obs.metric, o.obs.v)} <span class="chip policy num">${esc(l.limit)}</span> <span class="chip ${l.status}">${l.status === "ok" ? "comfortable" : l.status === "near" ? "close" : "breached"}</span></p>`; }).join(""));
  const attrs = Object.entries(n.attrs || {});
  if (attrs.length) out.push(`<dl>${attrs.map(([k, v]) => `<dt>${esc(attrName(k))}</dt><dd>${fmtAttr(k, v)}</dd>`).join("")}</dl>`);
  // loans linked directly, or through products for a segment
  const other = l => (l.source.id ?? l.source) === n.id ? (l.target.id ?? l.target) : (l.source.id ?? l.source);
  let loanIds = links.map(other);
  if (n.cls === "customer_segment") loanIds = M.links.filter(l => l.rel === "is a" && M.byId.get(l.target.id ?? l.target)?.cls === "product" && links.some(x => other(x) === (l.target.id ?? l.target))).map(l => l.source.id ?? l.source);
  if (n.cls === "geography") { const br = new Set(links.map(other)); loanIds = M.links.filter(l => l.rel === "booked at" && br.has(l.target.id ?? l.target)).map(l => l.source.id ?? l.source); }
  if (n.cls !== "loan") out.push(loanSummary(loanIds));
  if (!n.obs) out.push(`<p><button data-iso="${n.id}">Isolate in graph</button></p>`);
  const groups = {};
  links.forEach(l => { const outgoing = (l.source.id ?? l.source) === n.id, key = outgoing ? l.rel : `${l.rel} (from)`; (groups[key] ||= []).push(other(l)); });
  const label = id => { const x = M.byId.get(id); return x.obs ? `${name(x.obs.metric)}${x.obs.product ? " · " + M.byId.get("prod_" + x.obs.product).label : ""}` : x.label; };
  const list = ids => ids.map(id => `<button class="link" data-pid="${id}">${esc(label(id))}</button>`).join(" · ");
  out.push(`<details ${links.length <= 12 ? "open" : ""}><summary>Relationships (${links.length})</summary>${Object.entries(groups).map(([rel, ids]) =>
    `<p style="margin-bottom:6px;line-height:1.8"><span class="muted">${esc(rel.replace(" (from)", ""))}${rel.endsWith("(from)") ? " ←" : " →"}</span> ${ids.length > 14 ? `${list(ids.slice(0, 14))} <span class="muted">and ${ids.length - 14} more</span>` : list(ids)}</p>`).join("")}</details>`);
  box.innerHTML = out.join("");
}

