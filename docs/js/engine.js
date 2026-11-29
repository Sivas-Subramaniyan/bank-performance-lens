// The calculator. It knows no banking: every formula, limit and causal link is read from the ontology.
// Works in the browser and in Node (tools/check.mjs).

const FISCAL_Q = m => { const mm = +m.slice(5), y = +m.slice(2, 4); return mm >= 4 && mm <= 6 ? [1, y + 1] : mm >= 7 && mm <= 9 ? [2, y + 1] : mm >= 10 ? [3, y + 1] : [4, y]; };

export function createEngine(onto, bank) {
  const byId = Object.fromEntries(onto.nodes.map(n => [n.id, n]));
  const incoming = {}, outgoing = {};
  onto.nodes.forEach(n => { incoming[n.id] = []; outgoing[n.id] = []; });
  onto.edges.forEach(e => { outgoing[e.from].push(e); incoming[e.to].push(e); });

  // ---- periods: fiscal quarters built from month-end data
  const quarters = [];
  bank.months.forEach((m, i) => {
    const [q, fy] = FISCAL_Q(m), key = `Q${q} FY${fy}`;
    if (!quarters.length || quarters[quarters.length - 1].key !== key) quarters.push({ key, idx: [] });
    quarters[quarters.length - 1].idx.push(i);
  });
  const full = quarters.filter(q => q.idx.length === 3);
  const latest = full[full.length - 1], previous = full[full.length - 2], yearAgo = full[full.length - 5];

  // ---- formulas: "annualise(nii) / avg_earning_assets" -> function(v, ann)
  const inputs = {}, fns = {};
  onto.nodes.forEach(n => {
    if (!n.formula) return;
    inputs[n.id] = [...new Set((n.formula.match(/[a-z_][a-z0-9_]*/g) || []).filter(t => t !== "annualise"))];
    fns[n.id] = new Function("v", "ann", "return " + n.formula.replace(/[a-z_][a-z0-9_]*/g, t => t === "annualise" ? "ann" : `v("${t}")`));
  });

  // value of a metric over a set of months; `product` slices loan metrics; `ov` overrides atomic values (simulation)
  function value(id, idx, { product = null, ov = null } = {}) {
    const n = byId[id];
    if (ov && id in ov) return ov[id];
    if (n.formula) return fns[id](x => value(x, idx, { product, ov }), x => x * 12 / idx.length);
    const s = product ? bank.byProduct[id]?.[product] : bank.series[id];
    if (!s) return NaN;                                         // this metric cannot be sliced by product
    if (n.nature === "flow") return idx.reduce((a, i) => a + s[i], 0);
    if (n.nature === "average") return idx.reduce((a, i) => a + s[i], 0) / idx.length;
    return s[n.representation?.opening ? idx[0] : idx[idx.length - 1]];   // balances and rates: never summed across dates
  }
  // an ad-hoc formula in the same language (used to show how other teams compute the same term)
  const evalExpr = (formula, idx) => new Function("v", "ann", "return " + formula.replace(/[a-z_][a-z0-9_]*/g, t => t === "annualise" ? "ann" : `v("${t}")`))(x => value(x, idx), x => x * 12 / idx.length);
  const series = (id, product = null) => full.map(q => ({ q: q.key, v: value(id, q.idx, { product }) }));
  const leaves = (id, acc = new Set()) => { byId[id].formula ? inputs[id].forEach(x => leaves(x, acc)) : acc.add(id); return acc; };
  const sliceable = id => [...leaves(id)].every(x => bank.byProduct[x]);
  const tree = (id, acc = new Map(), d = 0) => { if (!acc.has(id)) { acc.set(id, d); (inputs[id] || []).forEach(x => tree(x, acc, d + 1)); } return acc; };

  // ---- exact drivers: change each direct input from period A to B, one at a time; spread the interaction pro rata
  function drivers(id, A, B, opt = {}) {
    if (!byId[id].formula) return [];
    const a = {}, b = {};
    inputs[id].forEach(x => { a[x] = value(x, A, opt); b[x] = value(x, B, opt); });
    const f = env => fns[id](x => env[x], x => x * 12 / A.length);
    const base = f(a), total = value(id, B, opt) - value(id, A, opt);
    const rows = inputs[id].map(x => ({ id: x, from: a[x], to: b[x], raw: f({ ...a, [x]: b[x] }) - base }));
    const sum = rows.reduce((s, r) => s + r.raw, 0), absSum = rows.reduce((s, r) => s + Math.abs(r.raw), 0) || 1;
    rows.forEach(r => { r.contribution = r.raw + (total - sum) * Math.abs(r.raw) / absSum; });
    return rows.sort((x, y) => Math.abs(y.contribution) - Math.abs(x.contribution));
  }

  // ---- NIM uses the ontology's NII Variance Method: rate and mix effects per asset and liability class
  const NIM_CLASSES = [
    ["Loans", "avg_advances", "interest_income_advances", 1, "yield_on_advances"],
    ["Investments", "avg_investments", "interest_income_investments", 1, "yield_on_investments"],
    ["Balances with RBI and banks", "avg_money_market_assets", "interest_income_other", 1, "interest_income_other"],
    ["Deposits", "avg_deposits", "interest_expense_deposits", -1, "cost_of_deposits"],
    ["Borrowings", "avg_borrowings", "interest_expense_borrowings", -1, "interest_expense_borrowings"],
  ];
  function nimVariance(A, B) {
    const rate = (bal, flow, idx, o) => value(flow, idx, o) * 12 / idx.length / value(bal, idx, o);
    const wt = (bal, idx, o) => value(bal, idx, o) / value("avg_earning_assets", idx);
    const rows = [];
    NIM_CLASSES.forEach(([label, bal, flow, sign, node]) => {
      const wA = wt(bal, A), wB = wt(bal, B), yA = rate(bal, flow, A), yB = rate(bal, flow, B);
      rows.push({ label, node, kind: "rate", sign, from: yA, to: yB, contribution: sign * wA * (yB - yA) });
      rows.push({ label, node, kind: "mix", sign, from: wA, to: wB, contribution: sign * (wB - wA) * yB });
    });
    // loans, product by product: which book repriced
    const wA = wt("avg_advances", A);
    const products = bank.products.map(p => {
      const o = { product: p.id }, sA = value("avg_advances", A, o) / value("avg_advances", A), sB = value("avg_advances", B, o) / value("avg_advances", B);
      const yA = rate("avg_advances", "interest_income_advances", A, o), yB = rate("avg_advances", "interest_income_advances", B, o);
      return { ...p, from: yA, to: yB, shareFrom: sA, shareTo: sB, rate: wA * sA * (yB - yA), mix: wA * (sB - sA) * yB };
    }).sort((x, y) => (x.rate + x.mix) - (y.rate + y.mix));
    return { rows: rows.sort((x, y) => Math.abs(y.contribution) - Math.abs(x.contribution)), products };
  }

  // ---- causes: links that are not formulas. Did the source move the way the link says it should?
  const isCausal = e => e.type === "INFLUENCES" || e.type === "LEADING_INDICATOR_OF";
  function causes(id, A, B) {
    const out = [], members = tree(id), seen = new Set(), base = value(id, A), total = value(id, B) - base;
    // what the root would do if only this member took its new value: its size ranks a cause, its sign says
    // whether the cause explains the change or cushioned it
    const effect = m => (value(id, A, { ov: { [m]: value(m, B) } }) - base) || 0;
    const add = (e, depth, weight, explains) => {
      if (seen.has(e.from + ">" + e.to)) return;
      seen.add(e.from + ">" + e.to);
      const row = { edge: e, depth, from: e.from, to: e.to, verdict: "rule", weight, explains, score: weight * 0.5 };
      if (byId[e.from].kind === "metric") {
        const sA = value(e.from, A), sB = value(e.from, B), tA = value(e.to, A), tB = value(e.to, B);
        const ds = sB - sA, dt = tB - tA, rel = Math.abs(ds) / (Math.abs(sA) || 1);
        const expect = e.sign === "±" || e.type === "LEADING_INDICATOR_OF" ? Math.sign(ds) : Math.sign(ds) * (e.sign === "-" ? -1 : 1);
        const flat = rel < 0.02 && (byId[e.from].unit !== "percent" || Math.abs(ds) < 0.0005);   // under 2% and under 5 bps
        Object.assign(row, { srcFrom: sA, srcTo: sB, tgtFrom: tA, tgtTo: tB, strength: Math.min(1, rel / 0.03), score: weight * Math.min(1, rel / 0.03),
          verdict: flat ? "flat" : expect !== Math.sign(dt) ? "against" : explains ? "consistent" : "offsetting" });
      }
      out.push(row);
    };
    members.forEach((depth, m) => { const eff = effect(m), w = Math.min(Math.abs(eff), Math.abs(total));
      incoming[m].filter(isCausal).forEach(e => add(e, depth, w, Math.sign(eff) === Math.sign(total))); });
    // one hop further back: what moves the causes themselves (repo rate -> loan yield -> margin)
    const explaining = r => r.explains && r.verdict === "consistent" ? 0 : 1;
    out.slice().sort((x, y) => explaining(x) - explaining(y) || y.score - x.score).forEach(r => { if (byId[r.from].kind === "metric" && !members.has(r.from))
      incoming[r.from].filter(isCausal).forEach(e => add(e, r.depth + 1, r.score, r.explains && r.verdict === "consistent")); });
    const rank = { consistent: 0, rule: 1, offsetting: 2, against: 3, flat: 4 }, ext = r => byId[r.from].tier === "X" ? 0 : 1;
    return out.sort((x, y) => rank[x.verdict] - rank[y.verdict] || y.score - x.score || ext(x) - ext(y) || x.depth - y.depth);
  }

  // ---- RBI limits: every CONSTRAINS edge, tested against the data
  function limits(idx, opt = {}) {
    const seen = new Set(), out = [];
    onto.edges.filter(e => e.type === "CONSTRAINS").forEach(e => {
      const key = e.to + e.operator + e.threshold;
      if (seen.has(key)) return;
      seen.add(key);
      const v = value(e.to, idx, opt), gap = e.operator.startsWith(">") ? v - e.threshold : e.threshold - v;
      out.push({ metric: e.to, policy: e.from, operator: e.operator, threshold: e.threshold, value: v, headroom: gap,
        status: gap < 0 ? "breach" : gap < Math.abs(e.threshold) * 0.10 ? "near" : "ok" });
    });
    const rank = { breach: 0, near: 1, ok: 2 };
    return out.sort((x, y) => rank[x.status] - rank[y.status] || x.headroom / Math.abs(x.threshold) - y.headroom / Math.abs(y.threshold));
  }

  const byProduct = (id, A, B) => !sliceable(id) ? null : bank.products.map(p => {
    const from = value(id, A, { product: p.id }), to = value(id, B, { product: p.id });
    return { ...p, from, to, delta: to - from };
  }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

  // ---- one call that answers "why did X move"
  function explain(id, A = previous.idx, B = latest.idx) {
    const n = byId[id], from = value(id, A), to = value(id, B);
    const res = { id, from, to, delta: to - from, drivers: drivers(id, A, B), causes: causes(id, A, B), products: byProduct(id, A, B) };
    if (id === "nim") res.variance = nimVariance(A, B);
    // drill into the biggest driver that has inputs of its own
    const top = res.drivers.find(d => byId[d.id].formula);
    if (top) res.drill = { id: top.id, drivers: drivers(top.id, A, B), products: byProduct(top.id, A, B) };
    // the largest additive input that can be split by product: where the change came from
    const add = [...tree(id).keys()].filter(x => ["flow", "stock"].includes(byId[x].nature) && sliceable(x) && x !== id)
      .map(x => ({ id: x, d: Math.abs(value(x, B) - value(x, A)) / (Math.abs(value(x, A)) || 1) }))
      .filter(x => byId[x.id].tier !== "L2" || ["slippages"].includes(x.id)).sort((x, y) => y.d - x.d)[0];
    if (add && !res.products) res.where = { id: add.id, products: byProduct(add.id, A, B) };
    return res;
  }

  // ---- simulation: shock the latest quarter's atomic inputs, then re-run every formula
  const LEVERS = [
    { id: "repo", label: "Repo rate", unit: "bps", min: -100, max: 100, step: 25, link: "repo_rate → yield_on_advances, cost_of_deposits" },
    { id: "casa", label: "CASA share of deposits", unit: "pp", min: -5, max: 5, step: 0.5, link: "casa_ratio → cost_of_deposits" },
    { id: "loans", label: "Loan growth", unit: "pp", min: -10, max: 10, step: 1, link: "advances_growth → cd_ratio, rwa_growth, lcr" },
    { id: "deposits", label: "Deposit growth", unit: "pp", min: -10, max: 10, step: 1, link: "total_deposits → cd_ratio, lcr" },
    { id: "slippage", label: "Slippage ratio", unit: "pp", min: -2, max: 4, step: 0.25, link: "slippages → gross_npa, provisions_npa, interest_income_advances" },
    { id: "opex", label: "Operating cost growth", unit: "pp", min: -10, max: 10, step: 1, link: "operating_expenses → cost_to_income" },
  ];
  function simulate(lv) {
    const idx = latest.idx, f = idx.length / 12, base = {}, ov = {}, steps = [];
    onto.nodes.filter(n => n.kind === "metric" && !n.formula).forEach(n => { base[n.id] = value(n.id, idx); });
    Object.assign(ov, base);
    const bump = (id, d, why) => { ov[id] += d; steps.push({ id, delta: d, why }); };
    const g = k => lv[k] || 0;

    if (g("repo")) {
      const dr = g("repo") / 10000, beta = base.deposit_beta;
      bump("interest_income_advances", dr * (base.eblr_linked_advances + 0.8 * base.mclr_linked_advances + 0.1 * base.fixed_rate_advances) * f,
        "EBLR loans reprice in full, MCLR loans 80% and fixed-rate loans 10% within a year");
      bump("interest_income_other", dr * base.avg_money_market_assets * f, "Balances with RBI and banks reprice at once");
      bump("interest_income_investments", dr * 0.15 * base.avg_investments * f, "15% of the investment book rolls over in a year");
      bump("interest_expense_deposits", dr * beta * (base.term_deposits + base.savings_deposits) * f, `Deposit beta of ${beta.toFixed(2)} on savings and term deposits`);
      bump("interest_expense_borrowings", dr * base.avg_borrowings * f, "Borrowings reprice in full");
      if (dr > 0) bump("slippages", base.slippages * 0.03 * g("repo") / 25, "Hypothesis: each 25 bps rise adds 3% to slippages through instalment burden");
    }
    if (g("casa")) {
      const shift = g("casa") / 100 * (base.current_account_deposits + base.savings_deposits + base.term_deposits);
      const tdRate = (base.interest_expense_deposits / f - 0.0275 * base.savings_deposits) / base.term_deposits;
      bump("term_deposits", -shift, "Balance moves between term deposits and CASA");
      bump("savings_deposits", shift * 0.72, "72% of CASA is savings"); bump("current_account_deposits", shift * 0.28, "28% of CASA is current account");
      bump("interest_expense_deposits", -shift * (tdRate - 0.72 * 0.0275) * f, `Term deposits cost ${(tdRate * 100).toFixed(2)}%, savings 2.75%, current accounts nothing`);
    }
    const dep0 = base.current_account_deposits + base.savings_deposits + base.term_deposits;
    let gap = 0;
    if (g("loans")) {
      const k = g("loans") / 100, dAdv = base.gross_advances * k; gap += dAdv;
      ["gross_advances", "avg_advances", "eblr_linked_advances", "mclr_linked_advances", "fixed_rate_advances", "unsecured_advances", "total_exposure"].forEach(x => bump(x, base[x] * k, "Loan book scales with growth"));
      bump("interest_income_advances", base.interest_income_advances * k, "New loans earn the current yield");
      bump("credit_rwa", base.credit_rwa * k * 0.95, "New loans carry the book's average risk weight");
      ["total_assets", "avg_total_assets", "leverage_exposure_measure"].forEach(x => bump(x, dAdv, "Balance sheet grows"));
      bump("provisions_other", dAdv * 0.004, "0.40% standard-asset provision on new loans");
    }
    if (g("deposits")) {
      const k = g("deposits") / 100, dDep = dep0 * k; gap -= dDep;
      ["current_account_deposits", "savings_deposits", "term_deposits", "avg_deposits", "retail_deposits", "insured_deposits"].forEach(x => bump(x, base[x] * k, "Deposits scale with growth"));
      bump("interest_expense_deposits", base.interest_expense_deposits * k, "New deposits cost the current rate");
      bump("hqla_amount", dDep * 0.19, "19% of new deposits is held as liquid assets"); bump("net_cash_outflows_30d", dDep * 0.17, "New deposits add run-off");
    }
    if (gap) {
      const cost = base.interest_expense_borrowings / f / base.avg_borrowings;
      bump("borrowings", gap, "The gap between loan and deposit growth is funded by borrowings"); bump("avg_borrowings", gap, "Funding gap");
      bump("interest_expense_borrowings", gap * cost * f, `Borrowings cost ${(cost * 100).toFixed(2)}%`);
      bump("hqla_amount", -Math.max(0, gap) * 0.25, "A quarter of the gap is met by running down liquid assets");
      bump("net_cash_outflows_30d", Math.max(0, gap) * 0.4, "Wholesale funding carries high run-off");
    }
    if (g("slippage")) {
      const d = g("slippage") / 100 * base.opening_standard_advances * f, yld = base.interest_income_advances / f / base.avg_advances;
      bump("slippages", d, "Slippage ratio applied to opening standard advances");
      bump("provisions_npa", d * 0.20, "New NPAs provided at 20% (15% secured, 25% unsecured)"); bump("npa_provisions_held", d * 0.20, "Provisions held rise with the charge");
      bump("interest_income_advances", -d * yld * 2 / 12, "Two months of accrued interest reversed on new NPAs");
    }
    if (g("opex")) ["staff_cost", "other_operating_expenses"].forEach(x => bump(x, base[x] * g("opex") / 100, "Costs scale with growth"));

    // profit change flows into capital: retained share of one year's run-rate
    const pat0 = value("pat", idx), pbt1 = value("pbt", idx, { ov }), taxRate = base.tax_expense / value("pbt", idx);
    ov.tax_expense = Math.max(0, pbt1 * taxRate);
    const dPat = value("pat", idx, { ov }) - pat0, retained = 1 - base.dividends_declared / pat0;
    if (Math.abs(dPat) > 1e-6) { bump("cet1_capital", dPat / f * retained, "One year of the profit change, less dividends, adds to CET1"); ov.net_worth += dPat / f * retained; ov.dividends_declared += dPat * (1 - retained); }

    const show = ["nim", "roa", "roe", "cost_to_income", "gnpa_ratio", "nnpa_ratio", "credit_cost", "cet1_ratio", "crar", "cd_ratio", "casa_ratio", "lcr"];
    return { metrics: show.map(id => ({ id, base: value(id, idx), sim: value(id, idx, { ov }) })),
      limits: limits(idx, { ov }), baseLimits: limits(idx), steps, pat: { base: pat0 / f, sim: value("pat", idx, { ov }) / f } };
  }

  return { onto, bank, byId, incoming, outgoing, inputs, quarters: full, latest, previous, yearAgo, value, evalExpr, series, tree, leaves, sliceable,
    drivers, nimVariance, causes, limits, byProduct, explain, simulate, LEVERS };
}

// ---- formatting (shared by the page and the checks)
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export function fmt(node, v) {
  if (v == null || Number.isNaN(v)) return "n/a";
  switch (node.unit) {
    case "percent": return (v * 100).toFixed(Math.abs(v) < 0.1 ? 2 : 1) + "%";
    case "inr_crore": return "₹" + inr.format(v) + " cr";
    case "inr": return "₹" + v.toFixed(1);
    case "bps": return v.toFixed(1) + " bps";
    case "days": return v.toFixed(1) + " days";
    case "count": return v >= 1e7 ? (v / 1e7).toFixed(2) + " cr" : inr.format(v);
    default: return Math.abs(v) >= 100 ? inr.format(v) : v.toFixed(2);
  }
}
export function fmtDelta(node, d) {
  if (d == null || Number.isNaN(d)) return "";
  const s = d > 0 ? "+" : d < 0 ? "−" : "", a = Math.abs(d);
  if (node.unit === "percent") return s + (a * 10000 >= 100 ? (a * 100).toFixed(2) + " pp" : (a * 10000).toFixed(0) + " bps");
  if (node.unit === "inr_crore") return s + "₹" + inr.format(a) + " cr";
  if (node.unit === "count") return s + (a >= 1e7 ? (a / 1e7).toFixed(2) + " cr" : inr.format(a));
  return s + (a >= 100 ? inr.format(a) : a.toFixed(2));
}
// is this change good news? uses the ontology's `direction`
export const good = (node, d) => !d || !node.direction || !/better/.test(node.direction) ? null : (node.direction === "higher_is_better") === (d > 0);
