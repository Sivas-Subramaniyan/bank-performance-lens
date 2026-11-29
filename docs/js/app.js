// Shell: the five-step walkthrough, presenter notes, settings. Steps 1, 2 and 5 are drawn here.
import { createEngine } from "./engine.js";
import { ai } from "./ai.js";
import { ctx, $, esc, inr, name, node, val, delta, tone, kindChip, verChip, sourceLine } from "./ui.js";
import { tip, tipNode, term, hideTip } from "./tips.js";
import { renderConnect } from "./graph.js";
import { renderPopulate } from "./populate.js";
import { renderAsk } from "./ask.js";

const STEPS = [
  { id: "collect", label: "Collect", render: renderCollect,
    headline: "Seven bank systems each describe performance in their own words.",
    notes: [["Say", "Every team already reports on performance. They use different columns, spellings and definitions, so the same question gets different answers."],
            ["Show", "Click through the source systems. Point at the mess in the raw rows, then at the three NPA ratios."],
            ["Land", "The problem is not missing data. It is missing agreement on what the words mean."]] },
  { id: "define", label: "Define", render: renderDefine,
    headline: "Each column is mapped to one approved definition. RBI's, where RBI has one.",
    notes: [["Say", "The ontology is a dictionary the whole bank shares. AI proposes the mapping; a named steward approves it."],
            ["Show", "Open one row to see the definition and its RBI source. Then show how the three NPA answers become one."],
            ["Land", "A definition is written once, owned by one team, and traceable to the regulator's text."]] },
  { id: "populate", label: "Populate", render: renderPopulate,
    headline: "Records flow into the ontology. Each one becomes a typed, linked fact.",
    notes: [["Say", "This is the ontology filled in with the bank's own records. Every account, customer and figure is typed with an approved concept and linked to the others."],
            ["Show", "Click Populate and let the five stages run. Then set Highlight to NPA loans and click the most stressed branch or product."],
            ["Land", "The same graph answers bank-level and account-level questions, because both sit on one set of definitions."]] },
  { id: "connect", label: "Connect", render: renderConnect,
    headline: "The definitions join into one graph. Every headline number traces back to its inputs.",
    notes: [["Say", "Headline metrics sit in the centre. Each line is a formula input or a cause. Nothing here is a black box."],
            ["Show", "Click Net Interest Margin, then one of its inputs. Switch to RBI rules to see which limits bind which metrics."],
            ["Land", "Because the links are explicit, a change in any number can be traced, forwards or backwards."]] },
  { id: "ask", label: "Ask", render: renderAsk,
    headline: "Ask why a number moved. The answer follows the graph and shows its working.",
    notes: [["Say", "This is the pay-off. A question is answered by walking the graph, so every figure can be checked."],
            ["Show", "Click the NIM tile or the first question. Open the reasoning trace to show the path. Then ask about RBI limits."],
            ["Land", "Root-cause analysis that used to take an analyst a week is a question. And it is the same answer every time."]] },
  { id: "simulate", label: "Simulate", render: renderSimulate,
    headline: "Change one assumption and watch every linked number move.",
    notes: [["Say", "The same links run forwards. Move a lever and the graph carries it through to margin, asset quality, capital and liquidity."],
            ["Show", "Try the rate-cut preset, then the unsecured-stress preset. Open the method to show each adjustment."],
            ["Land", "Planning, stress testing and board questions all draw on one model of how the bank works."]] },
];

const S = ctx.state = { step: 0, sys: 0, conflict: 0, mapFilter: "all", mapSys: "all", view: "drivers", selected: "nim", compare: "qoq",
  chat: [], evidence: "", pending: null, levers: {}, notes: false };

ctx.go = (id, patch = {}) => { Object.assign(S, patch); const i = STEPS.findIndex(s => s.id === id); if (i >= 0) { S.step = i; history.replaceState(null, "", "#" + id); render(); scrollTo(0, 0); } };

function render() {
  hideTip();
  const step = STEPS[S.step];
  $("#steps").innerHTML = STEPS.map((s, i) => `<button data-step="${s.id}" class="${i < S.step ? "done" : ""}" ${i === S.step ? 'aria-current="step"' : ""}><i>${i + 1}</i><span>${s.label}</span></button>`).join("");
  $("#stepno").textContent = `STEP ${S.step + 1} OF ${STEPS.length}`;
  $("#headline").textContent = step.headline;
  $("#back").hidden = S.step === 0;
  $("#next").hidden = S.step === STEPS.length - 1;
  if (S.step < STEPS.length - 1) $("#next").textContent = `Next: ${STEPS[S.step + 1].label} →`;
  $("#notes").hidden = !S.notes;
  $("#notes").innerHTML = step.notes.map(([k, t]) => `<div><b>${k}</b>${esc(t)}</div>`).join("") + `<span class="keys">N hide · P separate window</span>`;
  syncNotesWindow();
  $("#settingsBtn").textContent = ai.ready ? "Settings · Gemini on" : "Settings";
  $("#view").onclick = null;                       // each step installs its own handler
  step.render($("#view"));
}

// ------------------------------------------------------------------ presenter notes in their own window
// Keep this window on the presenter's screen while the main window is shared. Arrow keys in it drive the deck.
let notesWin = null;
function openNotesWindow() {
  notesWin = window.open("", "lens-notes", "width=480,height=420");
  if (!notesWin) return;
  notesWin.document.open();
  notesWin.document.write(`<!doctype html><meta charset="utf-8"><title>Presenter notes · Performance Lens</title>
<style>body{margin:0;padding:22px 24px;border-top:4px solid #86bc25;font:16px/1.55 "Open Sans","Segoe UI",Arial,sans-serif;color:#000}
.s{font:600 12px ui-monospace,Consolas,monospace;letter-spacing:.12em;text-transform:uppercase;color:#046a38;margin:0 0 16px}
p{margin:0 0 16px} b{display:block;font-size:11.5px;letter-spacing:.09em;text-transform:uppercase;color:#53565a}
.k{font-size:12px;color:#75787b}</style><div id="n"></div><p class="k">← → move the deck from here.</p>`);
  notesWin.document.close();
  notesWin.addEventListener("keydown", keyNav);
  S.notes = false;
  render();
}
function syncNotesWindow() {
  if (!notesWin || notesWin.closed) return;
  const step = STEPS[S.step];
  notesWin.document.getElementById("n").innerHTML = `<p class="s">Step ${S.step + 1} of ${STEPS.length} · ${step.label}</p>` +
    step.notes.map(([k, t]) => `<p><b>${k}</b>${esc(t)}</p>`).join("");
}

// ------------------------------------------------------------------ shared: one question, several answers
function conflictPanel(reveal) {
  const E = ctx.E, c = ctx.sources.conflicts[S.conflict], n = node(c.node), idx = E.latest.idx, approved = E.value(c.node, idx);
  const answers = c.answers.map(a => ({ ...a, v: a.approved ? approved : a.expr ? E.evalExpr(a.expr, idx) : approved * a.factor }));
  return `<div class="panel"><header><h3>${reveal ? "One approved definition" : "One question, three answers"} ${tip(reveal ? "The bank keeps one definition per term, owned by one team and traced to its source. The other answers are retired, not averaged." : "Today each team computes the same term its own way. All three figures are for the same quarter and the same loan book.")}</h3>
      <div class="tabs" data-tabs="conflict">${ctx.sources.conflicts.map((x, i) => `<button data-v="${i}" aria-pressed="${i === S.conflict}">${esc(name(x.node).replace(/ Ratio$/, ""))}</button>`).join("")}</div></header>
    <div class="hook"><div><h2>${esc(c.question)} ${tipNode(c.node)}</h2><p class="muted">${reveal ? `The bank adopts one definition, owned by ${esc(ctx.E.onto.meta.domains[n.domain].steward.toLowerCase())}.` : `${esc(E.latest.key)}. Three teams, three figures. Which one goes to the board?`}</p></div>
      <div class="answers">${answers.map(a => `<div class="answer ${reveal ? (a.approved ? "approved" : "rejected") : ""}"><h3>${esc(a.who)} ${a.approved ? tipNode(c.node) : tip(`${a.who} uses its own definition. The figure is right on its own terms, but it cannot be compared with the regulator's figure or with other teams.`)}</h3><span class="v num">${val(c.node, a.v)}</span><span>${esc(a.definition)}</span>${reveal && a.approved ? `<span class="chip good">Approved</span>` : ""}</div>`).join("")}</div></div>
    ${reveal ? `<div class="body" style="padding-top:0"><details><summary>The approved definition and its source</summary><p style="max-width:75ch">${esc(n.definition)}</p><p class="muted" style="margin-top:6px">Source: ${sourceLine(n)} ${verChip(n)}</p></details></div>` : ""}</div>`;
}

// ------------------------------------------------------------------ step 1: collect
function renderCollect(el) {
  const src = ctx.sources, cols = src.systems.flatMap(s => s.columns), count = st => cols.filter(c => c.status === st).length;
  const st = ctx.E.onto.stats, sys = src.systems[S.sys];
  el.innerHTML = `
    <div class="pipeline">
      <div><h3>1 Collect ${tip("Exports pulled from each system as they are today, with no clean-up. Row counts are the full tables; the screen shows a sample.")}</h3><div class="big num">${src.systems.length} <small>source systems</small></div><p>${inr.format(src.systems.reduce((a, s) => a + s.rows, 0))} raw rows</p></div>
      <div><h3>2 Profile ${tip("Each column is profiled for its type, blanks and formats before it is mapped.")}</h3><div class="big num">${cols.length} <small>columns</small></div><p>types, gaps, formats</p></div>
      <div><h3>3 Define ${tip("Each column is linked to one ontology concept. AI proposes the match; the concept's steward approves it. Junk columns such as audit fields and free text are dropped.")}</h3><div class="big num">${count("mapped")} <small>mapped · ${count("drop")} junk</small></div><p>AI proposes, a steward approves</p></div>
      <div><h3>4 Standardise ${tip("Rules that turn different spellings and formats of the same value into one. For example, 'Sub Std' and 'SS' both become SUBSTANDARD.")}</h3><div class="big num">${src.cleanups.length} <small>value rules</small></div><p>spellings and formats made one</p></div>
      <div><h3>5 Connect ${tip("The concepts and the links between them: formula inputs, causes and RBI limits. Every metric has a formula or a named source.")}</h3><div class="big num">${st.nodes} <small>concepts · ${st.edges} links</small></div><p>${st.kinds.metric} metrics, each with a formula or a source</p></div>
    </div>
    ${conflictPanel(false)}
    <div class="cols side-main">
      <div class="panel"><header><h3>Source systems ${tip("The systems the data comes from. The bar under each shows how many of its columns were mapped (green), need a steward (amber) or were dropped (red). Click one to see its raw rows.")}</h3></header><div class="body">${src.systems.map((s, i) => {
        const n = s.columns.length, m = s.columns.filter(c => c.status === "mapped").length, d = s.columns.filter(c => c.status === "drop").length, r = n - m - d;
        return `<button class="sys" data-sys="${i}" aria-pressed="${i === S.sys}"><span class="f">${esc(s.file)}</span><span class="s">${esc(s.system)} ${tip(`Owned by ${s.owner}. ${inr.format(s.rows)} rows in the full table.`, false)}</span>
          <span class="muted num">${inr.format(s.rows)} rows × ${n} columns</span><span class="bar"><i class="m" style="width:${m / n * 100}%"></i><i class="w" style="width:${r / n * 100}%"></i><i class="d" style="width:${d / n * 100}%"></i></span>
          <span class="muted"><b class="num">${m}</b> mapped · <b class="num">${d}</b> dropped${r ? ` · <b class="num">${r}</b> to review` : ""}</span></button>`; }).join("")}</div></div>
      <div class="panel"><header><h3>${esc(sys.file)}</h3><span class="sub">${esc(sys.system)} · owner: ${esc(sys.owner)} · ${sys.sample.length} sample rows</span>
          <span style="margin-left:auto;display:flex;gap:6px"><span class="chip mapped">mapped</span><span class="chip review">to review</span><span class="chip drop">junk</span></span></header>
        <div class="scroll rawwrap"><table class="raw"><thead><tr>${sys.columns.map(c => `<th class="${c.status}">${esc(c.name)}<small>${c.status === "mapped" ? term(c.target) : `<span class="term" data-tip="${esc(c.reason)}">${c.status === "drop" ? "dropped" : "to review"}</span>`}</small></th>`).join("")}</tr></thead>
          <tbody>${sys.sample.map(r => `<tr>${r.map((v, i) => `<td class="${sys.columns[i].status}">${v === "" ? '<span class="muted">null</span>' : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>
    </div>`;
}

// ------------------------------------------------------------------ step 2: define
function renderDefine(el) {
  const src = ctx.sources;
  const rows = src.systems.flatMap((s, si) => s.columns.map(c => ({ ...c, si, file: s.file })))
    .filter(c => (S.mapSys === "all" || c.si === +S.mapSys) && (S.mapFilter === "all" || c.status === S.mapFilter));
  const total = src.systems.reduce((a, s) => a + s.columns.length, 0);
  el.innerHTML = `<div class="cols main-side">
    <div class="panel"><header><h3>Column → ontology mapping ${tip("Every source column and the concept it maps to. Open a row for the definition, its source, and a link to the concept in the graph.")}</h3><span class="sub num">${rows.length} of ${total} columns</span>
        <div class="tabs" data-tabs="mapFilter" style="margin-left:auto">${[["all", "All"], ["mapped", "Mapped"], ["review", "To review"], ["drop", "Dropped"]].map(([v, l]) => `<button data-v="${v}" aria-pressed="${S.mapFilter === v}">${l}</button>`).join("")}</div>
        <select id="mapSys" aria-label="Source system"><option value="all">All systems</option>${src.systems.map((s, i) => `<option value="${i}" ${S.mapSys === String(i) ? "selected" : ""}>${esc(s.system)}</option>`).join("")}</select></header>
      <div class="scroll" style="max-height:66vh">${rows.map(c => {
        const n = c.target && node(c.target);
        return `<details class="maprow"><summary><span><span class="mono"><b>${esc(c.name)}</b></span><br><span class="muted" style="font-size:12px">${esc(c.file.replace(/\..*$/, ""))}</span></span>
          <span class="samples">${[...new Set(c.samples.filter(Boolean))].slice(0, 6).map(v => `<span>${esc(v)}</span>`).join("")}</span><span class="muted">→</span>
          <span>${n ? `<b>${term(n.id)}</b> ${kindChip(n)}` : `<span class="chip ${c.status}">${c.status === "drop" ? "Drop" : "Needs a steward"}</span> <span class="muted">${esc(c.reason)}</span>`}</span></summary>
          <div class="more">${n ? `<p>${esc(n.definition)}</p><p class="muted">Source: ${sourceLine(n)} ${verChip(n)}${n.fibo ? ` · FIBO class <span class="mono">${esc(n.fibo)}</span>` : ""}</p>
            <p><button class="link" data-open="${n.id}">See it in the graph →</button></p>` : `<p class="muted">${c.status === "drop" ? "Not carried into the ontology. The column stays in the source system." : "The AI found no concept it could map to with confidence. A steward decides whether to add one."}</p>`}</div></details>`; }).join("") || `<p class="empty">No columns match this filter.</p>`}</div></div>
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
      ${conflictPanel(true).replace('<div class="hook">', '<div class="hook" style="grid-template-columns:minmax(0,1fr)">')}
      <div class="panel"><header><h3>Value clean-up ${tip("Rules that make each value consistent before it is used: one spelling per category, ISO dates, plain numbers in rupees and ratios as fractions.")}</h3><span class="sub">${src.cleanups.length} rules</span></header><div class="body"><div class="clean">${src.cleanups.slice(0, 6).map(cleanRow).join("")}</div>
        <details><summary>All ${src.cleanups.length} rules</summary><div class="clean">${src.cleanups.slice(6).map(cleanRow).join("")}</div></details></div></div>
    </div></div>`;
}
const cleanRow = c => `<span class="a">${esc(c.from)}</span><span class="muted">→</span><span class="b">${esc(c.to)}</span><small>${term(c.node)}</small>`;

// ------------------------------------------------------------------ step 5: simulate
const LEVER_TIPS = {
  repo: "A change in RBI's policy repo rate. EBLR loans reprice in full within a quarter, MCLR loans 80% and fixed-rate loans 10% within a year. Deposit costs follow by the deposit beta.",
  casa: "Moves balances between term deposits and current and savings accounts. Current accounts pay nothing and savings accounts pay 2.75%, so a higher CASA share lowers the cost of deposits.",
  loans: "Faster or slower growth in the loan book. New loans earn today's yield, add risk-weighted assets and a 0.40% standard-asset provision. Any gap over deposit growth is funded by borrowings.",
  deposits: "Faster or slower deposit growth. New deposits cost today's rate and add liquid assets and expected outflows to the LCR.",
  slippage: "More or fewer standard loans turning NPA. New NPAs are provided at 20% and two months of accrued interest is reversed.",
  opex: "Faster or slower growth in staff and other operating costs.",
};
const PRESETS = [["Rate cut 50 bps", { repo: -50 }], ["Unsecured stress", { slippage: 1.5, loans: -3 }], ["Deposit drive", { deposits: 5, casa: 2 }], ["Growth push", { loans: 8, opex: 4 }]];
function renderSimulate(el) {
  const E = ctx.E;
  el.innerHTML = `<div class="cols side-main" style="grid-template-columns:330px minmax(0,1fr)">
    <div class="panel"><header><h3>Assumptions ${tip("Each lever is a change from today's run-rate, held for a year, other things equal. Pick a preset to start from a common scenario.")}</h3><button id="resetLevers" style="margin-left:auto;padding:4px 10px">Reset</button></header><div class="body">
      <div class="presets">${PRESETS.map(([l], i) => `<button data-preset="${i}">${l}</button>`).join("")}</div>
      <div>${E.LEVERS.map(l => `<div class="lever"><label for="lv_${l.id}">${l.label} ${tip(LEVER_TIPS[l.id])}</label><output id="out_${l.id}"></output>
        <input id="lv_${l.id}" data-lever="${l.id}" type="range" min="${l.min}" max="${l.max}" step="${l.step}" value="${S.levers[l.id] || 0}">
        <small>Carried by: ${l.link.replace(/[a-z_0-9]+/g, t => node(t) ? esc(name(t)) : t)}</small></div>`).join("")}</div>
      <p class="muted" style="font-size:12.5px">Each lever is a change from today's run-rate, held for a year, other things equal.</p></div></div>
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0" id="simOut"></div></div>`;
  paintSim();
}
function paintSim() {
  const E = ctx.E, res = E.simulate(S.levers), moved = E.LEVERS.some(l => S.levers[l.id]);
  E.LEVERS.forEach(l => { const v = S.levers[l.id] || 0, o = $("#out_" + l.id); o.textContent = v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} ${l.unit}` : "no change"; o.className = v ? "" : "zero"; $("#lv_" + l.id).value = v; });
  const lim = res.limits.filter(l => l.status !== "ok"), was = Object.fromEntries(res.baseLimits.map(l => [l.metric + l.operator, l.status]));
  $("#simOut").innerHTML = `
    <div class="panel"><header><h3>Impact on the bank ${tip("Twelve headline metrics recomputed from the ontology's formulas after the levers change the bank's inputs. Annual profit is the quarter's run-rate times four.")}</h3><span class="sub">${moved ? `${E.latest.key} run-rate, before → after` : "move a lever or pick a preset"}</span>
        <span style="margin-left:auto" class="num">Annual profit: <b>${val("pat", res.pat.base)}</b>${moved ? ` → <b class="${tone("pat", res.pat.sim - res.pat.base)}">${val("pat", res.pat.sim)}</b>` : ""}</span></header>
      <div class="body"><div class="impact">${res.metrics.map(m => { const d = m.sim - m.base, ch = Math.abs(d) > 1e-7;
        return `<div class="tile ${ch ? "changed" : ""}"><span class="k">${esc(name(m.id).replace("Capital to Risk-Weighted Assets Ratio", "Capital adequacy (CRAR)"))} ${tipNode(m.id)}</span><span class="v num">${val(m.id, m.sim)}</span>
          <span class="d num ${ch ? tone(m.id, d) : "muted"}">${ch ? delta(m.id, d) : "no change"}</span><span class="b num">was ${val(m.id, m.base)}</span></div>`; }).join("")}</div></div></div>
    <div class="panel"><header><h3>RBI limits ${tip("Every regulatory limit in the ontology, tested against the scenario. Close means headroom of less than 10% of the limit.")}</h3><span class="sub">${lim.length ? `${lim.length} need attention` : "all comfortable"}</span></header><div class="body">
      ${lim.map(l => `<div class="limitrow"><span class="chip ${l.status}">${l.status === "breach" ? "Breached" : "Close"}</span><b>${term(l.metric)}</b>
        <span class="num">${val(l.metric, l.value)} against ${l.operator.startsWith(">") ? "a floor" : "a cap"} of ${val(l.metric, l.threshold)}</span>
        ${was[l.metric + l.operator] !== l.status ? `<span class="chip bad">new in this scenario</span>` : ""}<span class="muted">${term(l.policy)}</span></div>`).join("") || `<p class="muted">No limit is breached or close.</p>`}
      <details><summary>All ${res.limits.length} limits</summary><table><tr><th>Metric</th><th class="r">Value</th><th class="r">Limit</th><th>Status</th></tr>${res.limits.map(l => `<tr><td>${term(l.metric)}</td><td class="r num">${val(l.metric, l.value)}</td><td class="r num">${esc(l.operator)} ${val(l.metric, l.threshold)}</td><td><span class="chip ${l.status}">${l.status}</span></td></tr>`).join("")}</table></details></div></div>
    <div class="panel"><div class="body"><details><summary>Method: ${res.steps.length} adjustments to the bank's inputs</summary>
      <p class="muted" style="max-width:75ch;margin-bottom:8px">Each lever changes a few primary inputs. Every other number is then recomputed from the ontology's formulas. The pass-through rates are stated assumptions, not estimates from this bank's history.</p>
      <div class="scroll"><table><tr><th>Input changed</th><th class="r">Change</th><th>Why</th></tr>${res.steps.map(s => `<tr><td>${esc(name(s.id))}</td><td class="r num">${delta(s.id, s.delta)}</td><td>${esc(s.why)}</td></tr>`).join("")}</table></div></details></div></div>`;
}

// ------------------------------------------------------------------ settings
function openSettings() {
  $("#geminiKey").value = ai.key;
  $("#keyStatus").textContent = ai.ready ? `Gemini is on, using ${ai.model}.` : "";
  const sel = $("#geminiModel");
  sel.innerHTML = ai.model ? `<option>${esc(ai.model)}</option>` : `<option value="">Check the key to list models</option>`;
  sel.disabled = !ai.model;
  $("#settings").showModal();
}
async function checkKey() {
  const key = $("#geminiKey").value.trim(), status = $("#keyStatus"), sel = $("#geminiModel");
  if (!key) { status.textContent = "Paste a key first."; return false; }
  status.textContent = "Checking with Google…";
  try {
    const models = await ai.listModels(key);
    if (!models.length) throw new Error("This key has no Gemini text models.");
    const pick = models.includes(ai.model) ? ai.model : models.find(m => /flash/.test(m) && !/lite|preview|exp/.test(m)) || models.find(m => /flash/.test(m)) || models[0];
    sel.innerHTML = models.map(m => `<option ${m === pick ? "selected" : ""}>${esc(m)}</option>`).join("");
    sel.disabled = false;
    status.textContent = `Key works. ${models.length} models available.`;
    return true;
  } catch (e) { status.textContent = e.message; return false; }
}

// ------------------------------------------------------------------ events
document.addEventListener("click", e => {
  const t = e.target.closest("button, [data-open]");
  if (!t) return;
  if (t.dataset.step) return ctx.go(t.dataset.step);
  if (t.id === "back") return ctx.go(STEPS[S.step - 1].id);
  if (t.id === "next") return ctx.go(STEPS[S.step + 1].id);
  if (t.id === "settingsBtn") return openSettings();
  if (t.id === "closeSettings") return $("#settings").close();
  if (t.id === "checkKey") return void checkKey();
  if (t.id === "clearKey") { ai.clear(); $("#settings").close(); return render(); }
  if (t.id === "saveKey") return void (async () => { if ($("#geminiModel").disabled && !(await checkKey())) return; ai.save($("#geminiKey").value, $("#geminiModel").value); $("#settings").close(); render(); })();
  if (t.dataset.sys) { S.sys = +t.dataset.sys; return render(); }
  if (t.dataset.open) return ctx.go("connect", { selected: t.dataset.open, view: node(t.dataset.open).kind === "metric" ? (["L0", "L1", "X"].includes(node(t.dataset.open).tier) ? "drivers" : "all") : "rules" });
  const tabs = t.closest("[data-tabs]");
  if (tabs && t.dataset.v != null) { const k = tabs.dataset.tabs; S[k] = k === "conflict" ? +t.dataset.v : t.dataset.v; return render(); }
  if (t.id === "resetLevers") { S.levers = {}; return paintSim(); }
  if (t.dataset.preset) { S.levers = { ...PRESETS[+t.dataset.preset][1] }; return paintSim(); }
});
document.addEventListener("input", e => {
  if (e.target.dataset.lever) { S.levers[e.target.dataset.lever] = +e.target.value; paintSim(); }
  if (e.target.id === "mapSys") { S.mapSys = e.target.value; render(); }
});
function keyNav(e) {
  if (e.target.closest?.("input, select, textarea, dialog") || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "ArrowRight" && S.step < STEPS.length - 1) ctx.go(STEPS[S.step + 1].id);
  if (e.key === "ArrowLeft" && S.step > 0) ctx.go(STEPS[S.step - 1].id);
  if (e.key === "n" || e.key === "N") { S.notes = !S.notes; render(); }
  if (e.key === "p" || e.key === "P") openNotesWindow();
}
document.addEventListener("keydown", keyNav);
addEventListener("hashchange", () => { const i = STEPS.findIndex(s => "#" + s.id === location.hash); if (i >= 0 && i !== S.step) { S.step = i; render(); } });

$("#settingsForm").addEventListener("submit", e => { e.preventDefault(); $("#saveKey").click(); });   // Enter saves instead of closing

// ------------------------------------------------------------------ boot
try {
  const get = f => fetch(`data/${f}.json`).then(r => { if (!r.ok) throw new Error(`${f}.json: ${r.status}`); return r.json(); });
  const [onto, bank, sources, instances] = await Promise.all(["ontology", "bank", "sources", "instances"].map(get));
  ctx.E = createEngine(onto, bank);
  ctx.sources = sources;
  ctx.instances = instances;
  S.step = Math.max(0, STEPS.findIndex(s => "#" + s.id === location.hash));
  render();
} catch (e) {
  $("#view").innerHTML = `<p class="loading">Could not load the data (${esc(e.message)}). Serve the docs folder over HTTP, for example: python -m http.server --directory docs</p>`;
}
