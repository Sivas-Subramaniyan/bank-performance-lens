// Step 4: scorecard, questions, and answers that show their working.
// The engine produces every figure. Gemini, when a key is set, only reads the question and writes the summary.
import { ai } from "./ai.js";
import { ctx, $, esc, name, node, val, delta, contrib, tone, verChip, sourceLine, formulaText, spark } from "./ui.js";
import { tip, tipNode, term } from "./tips.js";
import { good } from "./engine.js";

const SCORE = ["nim", "roa", "roe", "gnpa_ratio", "cet1_ratio", "lcr", "cd_ratio", "cost_to_income"];
const SHORT = { nim: "NIM", roa: "ROA", roe: "ROE", gnpa_ratio: "Gross NPA", cet1_ratio: "CET1", lcr: "LCR", cd_ratio: "CD ratio", cost_to_income: "Cost / income" };
const TRY = ["Why did net interest margin fall this quarter?", "Which products drove the rise in the gross NPA ratio?", "Are we close to any RBI limit?",
  "Why is return on equity lower than a year ago?", "Is liquidity getting tighter, and why?", "How is the gross NPA ratio defined, and what is it today?"];
const ALIAS = { nim: ["margin"], gnpa_ratio: ["gross npa", "npa ratio", "npas", "npa", "bad loans", "asset quality"], nnpa_ratio: ["net npa"], cet1_ratio: ["cet1", "capital"],
  crar: ["capital adequacy"], lcr: ["liquidity"], roe: ["return on equity"], roa: ["return on assets"], pat: ["profit"], cost_to_income: ["cost to income", "costs", "efficiency"],
  cd_ratio: ["credit deposit", "loan to deposit"], casa_ratio: ["casa"], slippage_ratio: ["slippage"], credit_cost: ["credit cost", "provisions"], advances_growth: ["loan growth"],
  yield_on_advances: ["loan yield"], cost_of_deposits: ["deposit cost", "cost of deposit"] };
const RANK = { L0: 0, L1: 1, L3: 2, X: 3, L2: 4 };

// ---- reading the question without Gemini
function localPlan(q) {
  const text = " " + q.toLowerCase().replace(/[^a-z0-9% ]/g, " ") + " ";
  let best = null;
  ctx.E.onto.nodes.filter(n => n.kind === "metric").forEach(n => [n.name, ...(n.synonyms || []), ...(ALIAS[n.id] || [])].forEach(a => {
    const alias = a.toLowerCase().replace(/[^a-z0-9% ]/g, " ").trim();
    if (alias.length > 2 && text.includes(" " + alias + " ") && (!best || alias.length > best.len || (alias.length === best.len && RANK[n.tier] < RANK[node(best.id).tier]))) best = { id: n.id, len: alias.length };
  }));
  const has = re => re.test(text);
  const intent = has(/limit|rbi|regulat|breach|headroom|complian/) && !has(/why|defin/) ? "limits"
    : has(/which product|by product|break ?down|which segment|by segment|where/) ? "breakdown"
    : has(/why|explain|driv|caus|push|behind|fell|fall|rose|rise|drop|lower|higher|tighter|weaker|worse|chang/) ? "explain"
    : has(/defin|what is|what does|meaning|calculat|how is/) ? "define" : "value";
  if (!best && intent !== "limits") return { intent: "unknown" };
  return { intent, metric: best?.id, compare: has(/year|yoy|annual/) ? "yoy" : "qoq" };
}
const catalog = () => ctx.E.onto.nodes.filter(n => n.kind === "metric" && n.tier !== "L2").map(n => `${n.id} | ${n.name} | ${(n.synonyms || []).join(", ")}`).join("\n");

// ---- evidence building blocks
function waterfall(rootId, rows, keep = 5) {
  const max = Math.max(...rows.map(r => Math.abs(r.c)), 1e-12);
  if (rows.length > keep + 1) return bars(rootId, rows.slice(0, keep), max) + `<details><summary>${rows.length - keep} smaller effects</summary>${bars(rootId, rows.slice(keep), max)}</details>`;
  return bars(rootId, rows, max);
}
function bars(rootId, rows, max) {
  return `<div class="wf">${rows.map(r => { const w = Math.abs(r.c) / max * 50, g = good(node(rootId), r.c);
    return `<span class="lab">${r.label}${r.sub ? `<small class="num">${r.sub}</small>` : ""}</span><span class="track"><i class="${g == null ? "n" : g ? "g" : "b"}" style="width:${w}%;left:${r.c < 0 ? 50 - w : 50}%"></i></span><span class="val num ${g == null ? "" : g ? "up" : "down"}">${contrib(rootId, r.c)}</span>`; }).join("")}</div>`;
}
const verdictChip = c => ({ consistent: `<span class="chip consistent">data agrees</span>`, against: `<span class="chip against">moved the other way</span>`, offsetting: `<span class="chip">cushioned the change</span>`, flat: `<span class="chip">source barely moved</span>`, rule: `<span class="chip good">follows from a rule</span>` }[c.verdict]);
function causeList(causes) {
  const row = c => `<div class="cause"><div class="h"><b>${term(c.from)}</b><span class="muted">${c.edge.type === "INFLUENCES" ? "→" : "moves before"}</span><b>${term(c.to)}</b>${verdictChip(c)}</div>
    <p>${c.srcFrom != null ? `<span class="num">${val(c.from, c.srcFrom)} → ${val(c.from, c.srcTo)}.</span> ` : ""}${esc(c.edge.mechanism || `Usually leads by ${c.edge.lead_months} months.`)}</p></div>`;
  const useful = causes.filter(c => c.verdict !== "flat"), top = useful.slice(0, 4), rest = [...useful.slice(4), ...causes.filter(c => c.verdict === "flat")];
  return top.map(row).join("") + (rest.length ? `<details><summary>${rest.length} more links checked</summary>${rest.map(row).join("")}</details>` : "");
}
const productTable = (id, rows, title) => `<h3>${esc(title)}</h3><div class="scroll"><table><tr><th>Product</th><th>Segment</th><th class="r">Before</th><th class="r">Now</th><th class="r">Change</th></tr>
  ${rows.map(p => `<tr><td>${esc(p.name)}</td><td class="muted">${esc(p.segment)}</td><td class="r num">${val(id, p.from)}</td><td class="r num">${val(id, p.to)}</td><td class="r num ${tone(id, p.delta)}">${delta(id, p.delta)}</td></tr>`).join("")}</table></div>`;
const section = (title, body) => `<div style="display:flex;flex-direction:column;gap:8px"><h3>${title}</h3>${body}</div>`;

// ---- the answer engine: plan -> {text, evidence, trace, follow, facts}
function answer(plan) {
  const E = ctx.E, B = E.latest, A = plan.compare === "yoy" ? E.yearAgo : E.previous, id = plan.metric, n = id && node(id);
  if (plan.intent === "unknown") return { text: `I can answer questions about this bank's metrics: what a number is, how it is defined, why it moved, which products drove it, and how close it is to an RBI limit. Try one of the suggestions, or name a metric such as net interest margin, gross NPA ratio or LCR.`, follow: TRY.slice(0, 3) };

  if (plan.intent === "limits") {
    const all = E.limits(B.idx), flagged = all.filter(l => l.status !== "ok"), br = flagged.filter(l => l.status === "breach");
    const say = l => `${name(l.metric)} is ${val(l.metric, l.value)} against ${l.operator.startsWith(">") ? "a floor" : "a cap"} of ${val(l.metric, l.threshold)}`;
    return { text: `${br.length ? `${br.length} RBI limit${br.length > 1 ? "s are" : " is"} breached` : "No RBI limit is breached"} and ${flagged.length - br.length} ${flagged.length - br.length === 1 ? "is" : "are"} close, out of ${all.length} tracked in ${B.key}. ${flagged.map(say).join(". ")}.`,
      evidence: section(`RBI limits, ${B.key}`, `<div class="scroll"><table><tr><th>Metric</th><th class="r">Value</th><th class="r">Limit</th><th>Status</th><th>Policy</th></tr>${all.map(l => `<tr><td>${term(l.metric)}</td><td class="r num">${val(l.metric, l.value)}</td><td class="r num">${esc(l.operator)} ${val(l.metric, l.threshold)}</td><td><span class="chip ${l.status}">${l.status === "ok" ? "comfortable" : l.status === "near" ? "close" : "breached"}</span></td><td class="muted">${esc(name(l.policy))}</td></tr>`).join("")}</table></div>`),
      trace: [`Read every <code>CONSTRAINS</code> link in the ontology: ${all.length} limits set by ${new Set(all.map(l => l.policy)).size} RBI policies.`, `Computed each limited metric for ${B.key} from its formula.`, `Flagged a limit as close when headroom is under 10% of the limit.`],
      follow: flagged.slice(0, 2).map(l => `Why did ${name(l.metric)} change this quarter?`),
      facts: { period: B.key, limits_tracked: all.length, flagged: flagged.map(l => ({ metric: name(l.metric), value: val(l.metric, l.value), limit: `${l.operator} ${val(l.metric, l.threshold)}`, status: l.status, policy: name(l.policy) })) } };
  }

  const now = E.value(id, B.idx), before = E.value(id, A.idx), d = now - before;
  const head = `<div style="display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap"><div><h4>${esc(n.name)} ${tipNode(id)}</h4><div class="bigval num">${val(id, now)}</div><div class="num ${tone(id, d)}">${delta(id, d)} <span class="muted">vs ${A.key} (${val(id, before)})</span></div></div>${spark(E.series(id))}</div>`;
  const defTrace = `Matched the question to <code>${id}</code> (${esc(n.name)}), owned by ${esc(E.onto.meta.domains[n.domain].steward)}. Definition source: ${sourceLine(n)}.`;

  if (plan.intent === "define" || plan.intent === "value") {
    const yoy = now - E.value(id, E.yearAgo.idx);
    return { text: `${n.name} is ${val(id, now)} in ${B.key}, ${Math.abs(d) < 1e-9 ? "unchanged" : (d > 0 ? "up " : "down ") + delta(id, Math.abs(d)).replace("+", "")} on ${E.previous.key} and ${yoy > 0 ? "up " : "down "}${delta(id, Math.abs(yoy)).replace("+", "")} on a year ago. ${plan.intent === "define" ? n.definition : ""}`,
      evidence: head + section("Definition", `<p style="max-width:70ch">${esc(n.definition)}</p>${n.formula ? `<div class="formula">${esc(n.name)} = ${esc(formulaText(n))}</div>` : ""}<p class="muted">Source: ${sourceLine(n)} ${verChip(n)}</p>`) +
        ((n.equivalents || []).length ? section("Not the same as", n.equivalents.filter(q => q.match === "differs").map(q => `<p><b>${esc(q.framework)}: ${esc(q.concept)}.</b> <span class="muted">${esc(q.why)}</span></p>`).join("")) : ""),
      trace: [defTrace, n.formula ? `Evaluated <code>${esc(n.formula)}</code> over the three months of ${B.key}.` : `Read from <code>${esc(n.representation.table)}.${esc(n.representation.column)}</code>.`, `Snowflake Semantic View metric: <code>${esc(n.representation.metric)}</code>.`],
      follow: [`Why did ${n.name} change this quarter?`, `Which products drove ${n.name}?`],
      facts: { metric: n.name, period: B.key, value: val(id, now), change_on_previous_quarter: delta(id, d), change_on_year_ago: delta(id, yoy), definition: n.definition, source: n.source.document } };
  }

  const ex = E.explain(id, A.idx, B.idx), verb = Math.abs(d) < 1e-9 ? "was unchanged at" : d > 0 ? `rose ${delta(id, d).slice(1)} to` : `fell ${delta(id, d).slice(1)} to`;
  const text = [`${n.name} ${verb} ${val(id, now)} in ${B.key}, from ${val(id, before)} in ${A.key}.`], ev = [head], trace = [defTrace];
  const facts = { metric: n.name, period: B.key, compared_with: A.key, value_now: val(id, now), value_before: val(id, before), change: delta(id, d) };

  if (plan.intent === "breakdown") {
    const rows = ex.products, where = !rows && ex.where, target = rows ? id : where?.id;
    if (!target) return { text: `${n.name} cannot be split by product, because some of its inputs (funding, capital or bank-level costs) are not booked by product. ${text[0]}`, evidence: head, trace: [defTrace], follow: [`Why did ${n.name} change this quarter?`] };
    const list = rows || where.products, top = list.slice(0, 3);
    text.push(`${rows ? "By product" : `The input that moved most is ${name(target)}`}: ${top.map(p => `${p.name} ${delta(target, p.delta)} (to ${val(target, p.to)})`).join(", ")}.`);
    ev.push(productTable(target, list, `${name(target)} by product, ${A.key} → ${B.key}`));
    trace.push(`Recomputed <code>${target}</code> for each of ${list.length} products from product-level inputs, for both periods.`);
    return { text: text.join(" "), evidence: ev.join(""), trace, follow: [`Why did ${n.name} change this quarter?`, "Are we close to any RBI limit?"],
      facts: { ...facts, split_of: name(target), by_product: list.map(p => ({ product: p.name, segment: p.segment, before: val(target, p.from), now: val(target, p.to), change: delta(target, p.delta) })) } };
  }

  // explain
  if (ex.variance) {
    const rows = ex.variance.rows.filter(r => Math.abs(r.contribution) > 2e-6), [r1, r2] = rows;
    const NOUN = { Loans: "loan", Investments: "investment", Deposits: "deposit", Borrowings: "borrowing" };
    const lab = r => r.kind === "rate" ? `${NOUN[r.label] || "money-market"} ${r.sign > 0 ? "yields" : "costs"}` : `the share of ${r.label.toLowerCase()} in earning assets`;
    text.push(`The largest effect was ${lab(r1)}: ${contrib(id, r1.contribution)}${r2 ? `, ${Math.sign(r2.contribution) !== Math.sign(r1.contribution) ? "partly offset by" : "followed by"} ${lab(r2)} (${contrib(id, r2.contribution)})` : ""}.`);
    const p = [...ex.variance.products].sort((x, y) => x.rate - y.rate).slice(0, 2), mix = [...ex.variance.products].sort((x, y) => x.mix - y.mix)[0];
    text.push(`Within loans, ${p.map(x => `${x.name} (${x.benchmark === "FIXED" ? "fixed rate" : x.benchmark + "-linked"}) yields went from ${(x.from * 100).toFixed(2)}% to ${(x.to * 100).toFixed(2)}%`).join(" and ")}.`);
    if (mix.mix < -1e-4) text.push(`${mix.name}, a high-yield book, fell from ${(mix.shareFrom * 100).toFixed(1)}% to ${(mix.shareTo * 100).toFixed(1)}% of loans, which cost another ${contrib(id, mix.mix).slice(1)}.`);
    ev.push(section("Exact drivers: rate and mix effects", waterfall(id, rows.map(r => ({ label: `${node(r.node) ? `<span class="term" data-tip-node="${r.node}">${esc(r.label)}</span>` : esc(r.label)}: ${r.kind === "rate" ? (r.sign > 0 ? "yield" : "cost") : "share of earning assets"}`, sub: `${(r.from * 100).toFixed(2)}% → ${(r.to * 100).toFixed(2)}%`, c: r.contribution })))));
    ev.push(section("Loans, product by product", waterfall(id, ex.variance.products.map(x => ({ label: esc(x.name), sub: `${x.benchmark} · yield ${(x.from * 100).toFixed(2)}% → ${(x.to * 100).toFixed(2)}% · share ${(x.shareFrom * 100).toFixed(1)}% → ${(x.shareTo * 100).toFixed(1)}%`, c: x.rate + x.mix })))));
    trace.push(`Applied the ontology's <code>nii_variance_method</code> policy: for each asset and liability class, rate effect = prior share × change in rate; mix effect = change in share × new rate. The effects add up exactly to the change.`);
    facts.drivers = rows.slice(0, 6).map(r => ({ driver: `${r.label} ${r.kind}`, from: (r.from * 100).toFixed(2) + "%", to: (r.to * 100).toFixed(2) + "%", effect: contrib(id, r.contribution) }));
    facts.loan_products = ex.variance.products.slice(0, 4).map(x => ({ product: x.name, benchmark: x.benchmark, yield_before: (x.from * 100).toFixed(2) + "%", yield_now: (x.to * 100).toFixed(2) + "%", effect: contrib(id, x.rate + x.mix) }));
  } else if (ex.drivers.length) {
    const [d1, d2] = ex.drivers;
    text.push(`${name(d1.id)} moved from ${val(d1.id, d1.from)} to ${val(d1.id, d1.to)}, which accounts for ${contrib(id, d1.contribution)} of the change${d2 && Math.abs(d2.contribution) > Math.abs(d1.contribution) * 0.1 ? `; ${name(d2.id)} accounts for ${contrib(id, d2.contribution)}` : ""}.`);
    ev.push(section("Exact drivers: the formula's inputs", `<div class="formula">${esc(n.name)} = ${esc(formulaText(n))}</div>` + waterfall(id, ex.drivers.map(r => ({ label: term(r.id), sub: `${val(r.id, r.from)} → ${val(r.id, r.to)}`, c: r.contribution })))));
    facts.drivers = ex.drivers.map(r => ({ driver: name(r.id), from: val(r.id, r.from), to: val(r.id, r.to), effect: contrib(id, r.contribution) }));
    if (ex.drill?.drivers.length) {
      const top = ex.drivers.find(r => r.id === ex.drill.id), total = ex.drill.drivers.reduce((s, r) => s + r.contribution, 0) || 1;
      ev.push(section(`Inside ${esc(name(ex.drill.id))}`, waterfall(id, ex.drill.drivers.map(r => ({ label: term(r.id), sub: `${val(r.id, r.from)} → ${val(r.id, r.to)}`, c: top.contribution * r.contribution / total })))));
      facts.inside_top_driver = ex.drill.drivers.slice(0, 4).map(r => ({ driver: name(r.id), from: val(r.id, r.from), to: val(r.id, r.to) }));
    }
    trace.push(`Changed each input of <code>${esc(n.formula)}</code> from its ${A.key} value to its ${B.key} value, one at a time. The interaction between inputs is spread in proportion, so the effects add up to the change.`);
  }
  const prod = ex.products ? [id, ex.products] : ex.where ? [ex.where.id, ex.where.products] : null;
  if (prod && !ex.variance) {
    const worst = prod[1].slice(0, 2);
    text.push(`By product, ${worst.map(p => `${p.name} moved most on ${name(prod[0])} (${delta(prod[0], p.delta)})`).join(" and ")}.`);
    ev.push(productTable(prod[0], prod[1], `${name(prod[0])} by product`));
    facts.by_product = prod[1].slice(0, 5).map(p => ({ product: p.name, metric: name(prod[0]), before: val(prod[0], p.from), now: val(prod[0], p.to), change: delta(prod[0], p.delta) }));
  }
  const agree = ex.causes.find(c => c.verdict === "consistent" && c.strength >= 0.3);
  if (agree) text.push(`The data agrees with a known cause: ${name(agree.from)} went from ${val(agree.from, agree.srcFrom)} to ${val(agree.from, agree.srcTo)}. ${agree.edge.mechanism || ""}`);
  if (ex.causes.length) ev.push(section(`Causes tested against the data (${ex.causes.length})`, causeList(ex.causes)));
  trace.push(`Walked the formula tree of <code>${id}</code> (${E.tree(id).size} metrics) and collected every <code>INFLUENCES</code> and <code>LEADING_INDICATOR_OF</code> link into it: ${ex.causes.length} links. For each, checked whether the source moved in the direction the link predicts.`);
  trace.push(`Every figure comes from Snowflake Semantic View metrics of the same name, starting from <code>${esc(n.representation.metric)}</code>.`);
  facts.causes = ex.causes.filter(c => c.verdict !== "flat").slice(0, 5).map(c => ({ cause: name(c.from), affects: name(c.to), verdict: c.verdict, cause_before: c.srcFrom != null ? val(c.from, c.srcFrom) : undefined, cause_now: c.srcTo != null ? val(c.from, c.srcTo) : undefined, mechanism: c.edge.mechanism }));
  const next = ex.drivers.find(r => node(r.id).formula && node(r.id).tier !== "L2");
  return { text: text.join(" "), evidence: ev.join(""), trace, facts,
    follow: [next && `Why did ${name(next.id)} change this quarter?`, prod && `Which products drove ${name(prod[0])}?`, "Are we close to any RBI limit?"].filter(Boolean) };
}

const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n+/g, "</p><p>");

async function ask(question) {
  const S = ctx.state;
  question = question.trim();
  if (!question || S.busy) return;
  S.chat.push({ role: "q", html: esc(question) });
  S.busy = true; paintChat();
  let plan = null, by = "Ontology engine", note = "";
  if (ai.ready) { try { plan = await ai.plan(question, catalog()); if (plan.metric && !node(plan.metric)) plan = null; } catch (e) { note = e.message; } }
  if (!plan || (plan.intent !== "limits" && plan.intent !== "unknown" && !plan.metric)) plan = localPlan(question);
  const a = answer(plan);
  let html = `<p>${esc(a.text)}</p>`;
  if (ai.ready && a.facts && !note) { try { html = `<p>${md(await ai.narrate(question, a.facts))}</p>`; by = `Gemini (${ai.model}) wrote the summary · figures from the ontology engine`; } catch (e) { note = e.message; } }
  if (note) by += ` · Gemini was not used: ${note}`;
  S.evidence = (a.evidence || "") + (a.trace ? `<details><summary>Reasoning trace: ${a.trace.length} steps</summary><ol class="trace">${a.trace.map(t => `<li>${t}</li>`).join("")}</ol></details>` : "");
  S.chat.push({ role: "a", html, by, follow: a.follow || [] });
  S.busy = false; paintChat(); paintEvidence();
}

function paintChat() {
  const S = ctx.state, box = $("#chat");
  if (!box) return;
  box.innerHTML = (S.chat.length ? "" : `<div class="try"><b>Try one:</b>${TRY.map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`) +
    S.chat.map(m => m.role === "q" ? `<div class="msg q">${m.html}</div>` : `<div class="msg a">${m.html}${m.follow.length ? `<div class="follow">${m.follow.map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>` : ""}<span class="by">${esc(m.by)}</span></div>`).join("") +
    (S.busy ? `<div class="msg a muted">Working through the graph…</div>` : "");
  box.scrollTop = box.scrollHeight;
}
const paintEvidence = () => { const el = $("#evidence"); if (el) el.innerHTML = ctx.state.evidence || `<p class="empty">Evidence appears here</p>`; };

export function renderAsk(el) {
  const S = ctx.state, E = ctx.E, A = S.compare === "yoy" ? E.yearAgo : E.previous, limited = Object.fromEntries(E.limits(E.latest.idx).map(l => [l.metric, l]));
  el.innerHTML = `
    <div class="panel"><header><h3>Scorecard, ${E.latest.key} ${tip("Eight headline metrics for the latest quarter, compared with the previous quarter or a year ago. A chip shows the RBI limit where one applies.")}</h3><span class="sub">click a tile to ask why it moved</span>
        <div class="tabs" data-tabs="compare" style="margin-left:auto"><button data-v="qoq" aria-pressed="${S.compare === "qoq"}">vs last quarter</button><button data-v="yoy" aria-pressed="${S.compare === "yoy"}">vs last year</button></div></header>
      <div class="body"><div class="score">${SCORE.map(id => { const v = E.value(id, E.latest.idx), d = v - E.value(id, A.idx), l = limited[id];
        return `<button class="tile" data-q="Why did ${esc(name(id))} change ${S.compare === "yoy" ? "over the last year" : "this quarter"}?"><span class="k">${SHORT[id]} ${tipNode(id, false)}</span><span class="v num">${val(id, v)}</span>
          <span class="d num ${tone(id, d)}">${delta(id, d)}</span><span class="b">${l ? `<span class="chip ${l.status}">RBI ${esc(l.operator)} ${val(id, l.threshold)}</span>` : `<span class="muted">${esc(name(id))}</span>`}</span></button>`; }).join("")}</div></div></div>
    <div class="cols half">
      <div class="panel"><header><h3>Ask the graph ${tip("Questions are answered by walking the ontology: the formula tree first, then the causal links. Every number in an answer is computed, never written by the AI.")}</h3><span class="sub">${ai.ready ? `Gemini on (${esc(ai.model)})` : "built-in engine · add a Gemini key in Settings for free-text questions"}</span>
          <button id="newChat" style="margin-left:auto;padding:4px 10px">New chat</button></header>
        <div class="chat" id="chat"></div>
        <form class="askbox" id="askForm"><input id="askInput" placeholder="Ask about the bank's performance…" aria-label="Your question" autocomplete="off"><button class="primary">Ask</button></form></div>
      <div class="panel"><header><h3>Evidence ${tip("How the answer was reached: exact drivers that add up to the change, a split by product, causes tested against the data, and the reasoning trace.")}</h3><span class="sub">computed from the ontology's formulas</span></header><div class="body" id="evidence"></div></div>
    </div>`;
  paintChat(); paintEvidence();
  el.onclick = e => { const b = e.target.closest("[data-q]"); if (b) ask(b.dataset.q); if (e.target.closest("#newChat")) { S.chat = []; S.evidence = ""; paintChat(); paintEvidence(); } };
  $("#askForm").onsubmit = e => { e.preventDefault(); const v = $("#askInput").value; $("#askInput").value = ""; ask(v); };
  if (S.pending) { const q = S.pending; S.pending = null; ask(q); }
}
