// Runnable check of the engine on the synthetic bank: node tools/check.mjs
// Fails if a headline ratio leaves a plausible range or an identity does not hold.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createEngine, fmt, fmtDelta } from "../docs/js/engine.js";

const load = f => JSON.parse(readFileSync(new URL("../docs/data/" + f, import.meta.url), "utf8"));
const E = createEngine(load("ontology.json"), load("bank.json"));
const show = ["nim", "yield_on_advances", "cost_of_deposits", "roa", "roe", "cost_to_income", "gnpa_ratio", "nnpa_ratio", "pcr", "slippage_ratio",
  "credit_cost", "sma2_ratio", "cet1_ratio", "crar", "leverage_ratio", "cd_ratio", "casa_ratio", "lcr", "nsfr", "advances_growth", "deposit_growth",
  "psl_achievement", "psl_agri_achievement", "price_to_book", "collection_efficiency", "pat", "gross_advances", "total_deposits"];
const qs = E.quarters.slice(-5);
console.log("metric".padEnd(24) + qs.map(q => q.key.padStart(13)).join(""));
show.forEach(id => console.log(id.padEnd(24) + qs.map(q => fmt(E.byId[id], E.value(id, q.idx)).padStart(13)).join("")));

const L = E.latest.idx, v = id => E.value(id, L);
const range = (id, lo, hi) => assert.ok(v(id) > lo && v(id) < hi, `${id} = ${v(id)} is outside ${lo}..${hi}`);
range("nim", 0.028, 0.045); range("roa", 0.007, 0.02); range("roe", 0.08, 0.2); range("gnpa_ratio", 0.01, 0.05);
range("cet1_ratio", 0.10, 0.18); range("lcr", 1.0, 1.5); range("cd_ratio", 0.8, 1.0); range("cost_to_income", 0.35, 0.6);

// identities
const A = E.previous.idx;
const ex = E.explain("nim");
const sumVar = ex.variance.rows.reduce((s, r) => s + r.contribution, 0);
assert.ok(Math.abs(sumVar - ex.delta) < 1e-9, `NIM rate and mix effects (${sumVar}) must add up to the change (${ex.delta})`);
for (const id of ["nim", "roe", "gnpa_ratio", "crar", "cost_to_income"]) {
  const d = E.drivers(id, A, L), s = d.reduce((x, r) => x + r.contribution, 0), t = E.value(id, L) - E.value(id, A);
  assert.ok(Math.abs(s - t) < 1e-9, `${id}: driver contributions must add up to the change`);
}
const prodSum = E.bank.products.reduce((s, p) => s + E.value("gross_npa", L, { product: p.id }), 0);
assert.ok(Math.abs(prodSum - v("gross_npa")) < 1, "gross NPA by product must add up to the bank");
assert.ok(Math.abs(E.simulate({}).metrics[0].sim - v("nim")) < 1e-12, "a simulation with no lever moved must equal the baseline");
assert.ok(E.simulate({ repo: -50 }).metrics[0].sim < v("nim"), "a repo cut must lower NIM for this EBLR-heavy book");

console.log(`\nWhy did NIM move ${E.previous.key} -> ${E.latest.key}? ${fmtDelta(E.byId.nim, ex.delta)}`);
ex.variance.rows.slice(0, 5).forEach(r => console.log("  " + (r.label + " " + r.kind).padEnd(32) + (r.contribution * 1e4).toFixed(1).padStart(7) + " bps"));
console.log("Causes:", ex.causes.slice(0, 5).map(c => `${c.from}->${c.to}:${c.verdict}`).join("  "));
console.log("Limits:", E.limits(L).filter(l => l.status !== "ok").map(l => `${l.metric} ${fmt(E.byId[l.metric], l.value)} ${l.operator} ${l.threshold} ${l.status}`).join(" | "));
const gx = E.explain("gnpa_ratio");
console.log("GNPA drivers:", gx.drivers.map(d => `${d.id} ${(d.contribution * 1e4).toFixed(1)}bps`).join(", "), "| by product:", gx.products.slice(0, 3).map(p => `${p.id} ${fmtDelta(E.byId.gnpa_ratio, p.delta)}`).join(", "));
console.log("Repo -50 bps:", E.simulate({ repo: -50 }).metrics.slice(0, 3).map(m => `${m.id} ${fmt(E.byId[m.id], m.base)} -> ${fmt(E.byId[m.id], m.sim)}`).join(", "));
console.log("\nAll checks passed.");
