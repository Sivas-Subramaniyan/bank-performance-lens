"""Generate the synthetic bank: 24 months of every atomic (primary input) metric in the ontology.

    python tools/generate_bank.py        -> docs/data/bank.json

Deterministic (fixed seed). Amounts are INR crore, rates are fractions. Nothing here is real data.
The bank is a mid-size private lender. Three stories are built in so the app has something to find:
  1. Repo rate cuts reprice EBLR loans fast and deposits slowly, so NIM compresses.
  2. Unsecured retail and microfinance stress: slippages rise, led by SMA-2 and bounce rates.
  3. Loans outgrow deposits: CD ratio rises, CASA falls, LCR and CET1 drift down.
"""
import json
import random
from pathlib import Path

random.seed(7)
ROOT = Path(__file__).resolve().parent.parent
WARMUP, KEEP = 14, 24
MONTHS = []
y, m = 2023, 8
for _ in range(WARMUP + KEEP):
    MONTHS.append(f"{y}-{m:02d}")
    y, m = (y + 1, 1) if m == 12 else (y, m + 1)
N = len(MONTHS)


def noise(pct=0.01):
    return 1 + random.uniform(-pct, pct)


def path(t, start, end):
    """Linear drift from start to end across the whole simulation."""
    return start + (end - start) * t / (N - 1)


def repo(t):
    mth = MONTHS[max(0, min(N - 1, t))]
    for since, rate in (("2026-08", 0.0525), ("2026-04", 0.0550), ("2025-12", 0.0575), ("2025-06", 0.0600)):
        if mth >= since:
            return rate
    return 0.0650


def avg_repo(t, start, end):
    """Mean repo over months t-start .. t-end (inclusive), used for lagged repricing."""
    return sum(repo(t - k) for k in range(end, start + 1)) / (start - end + 1)


# id, name, segment, benchmark, secured, opening book, growth p.a. (start, end), spread or fixed yield,
# slippage p.a. (start, end), PCR target, risk weight, ticket size (crore), instalment share of book per month, TAT days
PRODUCTS = [
    ("home",     "Home Loans",           "Retail",      "EBLR",  True,  29000, (0.15, 0.13), 0.0235, (0.006, 0.007), 0.40, 0.45, 0.28,   0.011, 9.0),
    ("vehicle",  "Vehicle Loans",        "Retail",      "FIXED", True,  13500, (0.13, 0.11), 0.0960, (0.018, 0.022), 0.55, 0.80, 0.06,   0.030, 2.5),
    ("personal", "Personal Loans",       "Retail",      "FIXED", False, 15000, (0.24, 0.10), 0.1330, (0.034, 0.068), 0.80, 1.25, 0.035,  0.036, 1.2),
    ("cards",    "Credit Cards",         "Retail",      "FIXED", False,  5600, (0.26, 0.16), 0.1750, (0.050, 0.082), 0.82, 1.25, 0.004,  0.110, 0.6),
    ("mfi",      "Microfinance",         "Retail",      "FIXED", False,  7200, (0.14, -0.08), 0.2150, (0.035, 0.105), 0.78, 1.00, 0.0004, 0.060, 3.0),
    ("agri",     "Agri and Gold Loans",  "Agriculture", "MCLR",  True,  14500, (0.11, 0.12), 0.0120, (0.022, 0.024), 0.50, 0.75, 0.012,  0.020, 4.0),
    ("msme",     "MSME Working Capital", "MSME",        "EBLR",  True,  23000, (0.17, 0.15), 0.0360, (0.019, 0.031), 0.52, 0.85, 0.25,   0.040, 11.0),
    ("corp",     "Corporate Term Loans", "Corporate",   "MCLR",  True,  37000, (0.09, 0.10), 0.0060, (0.005, 0.007), 0.60, 0.95, 45.0,   0.015, 24.0),
]
EXPOSURE_FACTOR = {"corp": 1.45, "msme": 1.20}


def mclr(t):
    return 0.0895 + 0.6 * (avg_repo(t, 9, 3) - 0.065)


def slip_rate(p, t):
    """Monthly slippage rate. Unsecured stress builds from late 2025; microfinance peaks in early 2026."""
    pid, lo, hi = p[0], *p[8]
    stress = max(0.0, min(1.0, (t - (N - 13)) / 9))          # ramps over the last year
    rate = lo + (hi - lo) * stress
    if pid == "mfi":
        peak = max(0.0, 1 - abs(t - (N - 6)) / 5)             # hump centred six months before the end
        rate = lo + (hi - lo) * (0.35 * stress + 0.65 * peak)
    if pid == "agri" and MONTHS[max(0, min(N - 1, t))][5:] in ("06", "12"):
        rate *= 1.6                                           # crop-season slippages
    return rate / 12


def simulate():
    S = {}                      # bank-level series
    P = {}                      # product-level series: P[metric][product] = list

    def put(key, value):
        S.setdefault(key, []).append(value)

    def putp(key, pid, value):
        P.setdefault(key, {}).setdefault(pid, []).append(value)

    st = {p[0]: {"gross": p[5], "npa": p[5] * (p[8][0] * 1.1), "held": 0.0,
                 "yield": p[7] if p[3] == "FIXED" else 0.0, "sma1": 0.0, "sma2": 0.0} for p in PRODUCTS}
    for p in PRODUCTS:
        st[p[0]]["held"] = st[p[0]]["npa"] * p[9]
    deposits = sum(p[5] for p in PRODUCTS) / 0.895
    td_rate, sa_rate = 0.0715, 0.030
    net_worth, two_outstanding = 22600.0, 5200.0
    hist = {"adv": [], "dep": [], "rwa": []}

    for t in range(N):
        mth = MONTHS[t]
        qend = mth[5:] in ("03", "06", "09", "12")
        fy_start = mth[5:] == "04"
        tot = {k: 0.0 for k in ("gross", "avg", "ii", "slip", "prov", "npa", "held", "std_open", "wo", "eblr", "mclr",
                                "fixed", "unsec", "exposure", "credit_rwa", "rsa")}
        # ---------------- loans, product by product
        for p in PRODUCTS:
            pid, _, _, bench, secured, _, growth, spread, _, pcr, rw, ticket, emi, tat = p
            s = st[pid]
            g_open, npa_open, held_open = s["gross"], s["npa"], s["held"]
            std_open = g_open - npa_open
            g_annual = path(t, *growth)
            if pid == "corp" and qend:
                g_annual += 0.05                                  # corporate drawdowns bunch at quarter ends
            r = slip_rate(p, t) * noise(0.06)
            slippages = r * std_open
            upgrades = 0.014 * npa_open * noise(0.08)
            recoveries = 0.016 * npa_open * noise(0.08)
            write_offs = (0.012 if secured else 0.045) * npa_open * (3.0 if qend else 0.35) * noise(0.05)
            npa_close = npa_open + slippages - upgrades - recoveries - write_offs
            g_close = g_open * (1 + g_annual) ** (1 / 12) * noise(0.002)
            std_close = g_close - npa_close
            avg_bal = (g_open + g_close) / 2

            if bench == "EBLR":
                yld = avg_repo(t, 3, 1) + spread                  # resets within a quarter
            elif bench == "MCLR":
                yld = mclr(t) + spread                            # resets on a lag
            else:
                new_rate = spread + 0.5 * (repo(t) - 0.065)
                s["yield"] += (new_rate - s["yield"]) / 30        # fixed book reprices only as it turns over
                yld = s["yield"]
            interest = ((std_open + std_close) / 2) * yld / 12 - slippages * yld * 2 / 12 + recoveries * 0.10

            used = write_offs * min(1.0, held_open / npa_open)
            top_up = max(0.0, pcr * npa_close - (held_open - used))
            charge = (write_offs - used) + top_up
            held_close = held_open - used + top_up

            sma2 = 1.7 * slip_rate(p, t + 1) * std_close * noise(0.05)
            sma1 = 2.0 * slip_rate(p, t + 2) * std_close * noise(0.05)
            lead = slip_rate(p, t + 1)
            demand = ((std_open + std_close) / 2) * emi
            collected = demand * min(0.999, 0.996 - 5.5 * lead) * noise(0.002)
            accounts = std_close / ticket
            presentations = 0 if pid == "corp" else accounts * noise(0.01)
            bounces = presentations * ((0.035 if secured else 0.09) + 14 * lead)
            delinquent_open = (s["sma1"] + s["sma2"]) * 1.9
            rolled = delinquent_open * min(0.6, 0.22 + 30 * lead) * noise(0.03)
            cured = delinquent_open * max(0.15, 0.46 - 25 * lead) * noise(0.03)
            disbursed = max(0.0, g_close - g_open + demand * 0.7)
            sanctions = disbursed / ticket
            tat_days = tat * (1 - 0.25 * t / N) * (1.15 if pid in ("msme", "home") and t > N - 7 else 1.0)
            exposure = g_close * EXPOSURE_FACTOR.get(pid, 1.03)

            for key, val in (("gross_advances", g_close), ("avg_advances", avg_bal), ("interest_income_advances", interest),
                             ("slippages", slippages), ("upgrades", upgrades), ("recoveries", recoveries),
                             ("write_offs", write_offs), ("opening_gross_npa", npa_open),
                             ("opening_standard_advances", std_open), ("npa_provisions_held", held_close),
                             ("provisions_npa", charge), ("sma1_amount", sma1), ("sma2_amount", sma2),
                             ("restructured_standard_advances", std_close * path(t, 0.009, 0.005) * (0.4 if pid == "home" else 1)),
                             ("demand_due", demand), ("amount_collected", collected),
                             ("total_presentations", presentations), ("bounced_presentations", bounces),
                             ("opening_delinquent_balance", delinquent_open), ("rolled_forward_balance", rolled),
                             ("cured_balance", cured), ("total_exposure", exposure),
                             ("loans_sanctioned_count", sanctions), ("loan_tat_days_total", sanctions * tat_days),
                             ("eblr_linked_advances", g_close if bench == "EBLR" else 0.0),
                             ("mclr_linked_advances", g_close if bench == "MCLR" else 0.0),
                             ("fixed_rate_advances", g_close if bench == "FIXED" else 0.0),
                             ("unsecured_advances", 0.0 if secured else g_close)):
                putp(key, pid, val)
            s.update(gross=g_close, npa=npa_close, held=held_close, sma1=sma1, sma2=sma2)
            tot["gross"] += g_close; tot["avg"] += avg_bal; tot["ii"] += interest; tot["slip"] += slippages
            tot["prov"] += charge; tot["npa"] += npa_close; tot["held"] += held_close; tot["wo"] += write_offs
            tot["std_open"] += std_open; tot["exposure"] += exposure; tot["credit_rwa"] += g_close * rw
            tot["unsec"] += 0.0 if secured else g_close
            tot[{"EBLR": "eblr", "MCLR": "mclr", "FIXED": "fixed"}[bench]] += g_close
            tot["rsa"] += g_close * {"EBLR": 1.0, "MCLR": 0.7, "FIXED": 0.2}[bench]
        corp_exposure = P["total_exposure"]["corp"][-1]

        # ---------------- deposits and funding
        dep_open = deposits
        deposits *= (1 + path(t, 0.118, 0.098)) ** (1 / 12) * (1.006 if mth[5:] == "03" else 0.999 if fy_start else 1.0) * noise(0.002)
        casa_ratio = path(t, 0.392, 0.335) + (0.006 if mth[5:] == "03" else 0)
        ca, sa = deposits * casa_ratio * 0.28, deposits * casa_ratio * 0.72
        td = deposits - ca - sa
        avg_dep = (dep_open + deposits) / 2
        card_rate = repo(t) + 0.0095
        td_rate += (card_rate - td_rate) / 14                     # term deposits reprice only as they mature
        if mth >= "2026-04":
            sa_rate = 0.0275
        ie_dep = avg_dep * ((1 - casa_ratio) * td_rate + casa_ratio * 0.72 * sa_rate) / 12

        investments = deposits * path(t, 0.272, 0.252)
        gsec = repo(t) + 0.0085 + 0.0008 * random.uniform(-1, 1)
        gsec_prev = S["gsec_10y_yield"][-1] if t else gsec
        inv_yield = path(t, 0.0698, 0.0676)
        money_market = deposits * 0.034
        ndtl_guess = deposits * 1.06
        crr_bal = ndtl_guess * 0.0335
        net_adv = tot["gross"] - tot["held"]
        total_assets = net_adv + investments + money_market + crr_bal + 7000 * (1.02) ** (t / 12)
        other_liabilities = total_assets * 0.031
        borrow_open = S["borrowings"][-1] if t else None
        borrowings = max(4000.0, total_assets - deposits - net_worth - other_liabilities)
        avg_borrow = (borrowings + (borrow_open if borrow_open is not None else borrowings)) / 2
        ie_borrow = avg_borrow * (avg_repo(t, 4, 1) + 0.016) / 12
        ndtl = deposits + 0.55 * borrowings

        # ---------------- profit and loss
        ii_inv = investments * inv_yield / 12
        ii_other = money_market * (repo(t) - 0.0025) / 12
        season = 1.25 if mth[5:] == "03" else 1.08 if qend else 1.0
        fee = 0.0128 * tot["avg"] / 12 * season * noise(0.02)
        treasury = 42 - (gsec - gsec_prev) * 100 * 55 + random.uniform(-12, 12)
        misc = 48 * noise(0.1) + 0.012 * two_outstanding / 12
        years = t / 12
        hike = 1.045 if mth >= "2026-04" else 1.0
        staff = 172 * (1.115 ** years) * hike * noise(0.01)
        other_opex = 236 * (1.165 ** years) * noise(0.015)
        fraud_loss = 16 * noise(0.3) + (95 if mth == "2026-05" else 0)
        prov_other = 0.004 * (tot["gross"] - (hist["adv"][-1] if hist["adv"] else tot["gross"])) + 6 * noise(0.3) + fraud_loss * 0.5
        nii = tot["ii"] + ii_inv + ii_other - ie_dep - ie_borrow
        pbt = nii + fee + treasury + misc - staff - other_opex - tot["prov"] - prov_other
        tax = max(0.0, pbt * 0.252)
        pat = pbt - tax
        dividends = pat * 0.18
        nw_open = net_worth
        net_worth += pat - dividends
        two_outstanding += tot["wo"] * 0.85 - two_outstanding * 0.012

        # ---------------- capital, liquidity, ALM
        market_rwa = 6500 * (1.06 ** years)
        op_rwa = 14000 * (1.09 ** int(years + 0.34))
        rwa = tot["credit_rwa"] + 0.055 * tot["exposure"] + market_rwa + op_rwa
        cet1 = net_worth - 1050
        tier1 = cet1 + 1400
        imb = 0.006 if mth >= "2026-04" else 0.0                  # extra run-off on digitally enabled deposits
        hqla = deposits * path(t, 0.206, 0.187) * noise(0.004)
        outflows = deposits * (path(t, 0.160, 0.167) + imb) * noise(0.004)
        retail_share = path(t, 0.625, 0.588)
        asf = deposits * (0.92 * retail_share + 0.5 * (1 - retail_share)) + net_worth + 0.5 * borrowings + 2700
        rsf = asf / (path(t, 1.215, 1.115) * noise(0.004))
        rsl = td * 0.55 + sa * 0.30 + borrowings * 0.8
        rsa = tot["rsa"] + money_market + 0.25 * investments

        # ---------------- write bank-level series
        for key, val in (
            ("current_account_deposits", ca), ("savings_deposits", sa), ("term_deposits", td),
            ("retail_deposits", deposits * retail_share), ("insured_deposits", deposits * path(t, 0.345, 0.318)),
            ("top20_depositor_amount", deposits * path(t, 0.091, 0.116)), ("borrowings", borrowings),
            ("avg_deposits", avg_dep), ("avg_borrowings", avg_borrow), ("interest_expense_deposits", ie_dep),
            ("interest_expense_borrowings", ie_borrow), ("deposit_beta", path(t, 0.37, 0.44)),
            ("deposits_year_ago", hist["dep"][-12] if len(hist["dep"]) >= 12 else deposits / 1.115),
            ("advances_year_ago", hist["adv"][-12] if len(hist["adv"]) >= 12 else tot["gross"] / 1.15),
            ("rwa_year_ago", hist["rwa"][-12] if len(hist["rwa"]) >= 12 else rwa / 1.15),
            ("investments", investments), ("avg_investments", investments * 0.997), ("avg_money_market_assets", money_market),
            ("interest_income_investments", ii_inv), ("interest_income_other", ii_other), ("treasury_income", treasury),
            ("slr_securities", ndtl * path(t, 0.226, 0.199)), ("crr_balance", ndtl * 0.0335), ("ndtl_amount", ndtl),
            ("hqla_amount", hqla), ("net_cash_outflows_30d", outflows),
            ("available_stable_funding", asf), ("required_stable_funding", rsf),
            ("afs_reserve_amount", -(gsec - 0.066) * 100 * 3.1 * investments * 0.25 / 100),
            ("rate_sensitive_assets_1y", rsa), ("rate_sensitive_liabilities_1y", rsl),
            ("delta_eve", tier1 * path(t, 0.078, 0.094)), ("nii_at_risk_100bp", (rsa - rsl) * 0.01 * 0.55),
            ("cet1_capital", cet1), ("at1_capital", 1400.0), ("tier2_capital", 2700.0),
            ("credit_rwa", tot["credit_rwa"] + 0.055 * tot["exposure"]), ("market_rwa", market_rwa),
            ("operational_rwa", op_rwa), ("leverage_exposure_measure", total_assets * 1.13),
            ("fee_income", fee), ("other_non_interest_income", misc), ("staff_cost", staff),
            ("other_operating_expenses", other_opex), ("provisions_other", prov_other), ("tax_expense", tax),
            ("dividends_declared", dividends), ("total_assets", total_assets),
            ("avg_total_assets", (total_assets + (S["total_assets"][-1] if t else total_assets)) / 2),
            ("net_worth", net_worth), ("avg_net_worth", (net_worth + nw_open) / 2), ("shares_outstanding", 310.0),
            ("anbc_amount", (hist["adv"][-12] if len(hist["adv"]) >= 12 else tot["gross"] / 1.15) * 1.02),
            ("top20_borrower_exposure", corp_exposure * path(t, 0.27, 0.31)),
            ("largest_single_exposure", tier1 * path(t, 0.142, 0.187)),
            ("technical_write_offs_outstanding", two_outstanding),
            ("total_transactions", 9.2e7 * (1.20 ** years) * noise(0.02)),
            ("accounts_count", 2.10e7 * (1.07 ** years)), ("customers_count", 1.25e7 * (1.065 ** years)),
            ("customers_lost", 1.25e7 * (1.065 ** years) * (0.0011 + (0.0004 if t > N - 7 else 0)) * noise(0.05)),
            ("employees_count", 48000 * (1.045 ** years)), ("branches_count", round(1420 + 3.8 * t)),
            ("complaints_received", 21000 * (1.05 ** years) * (1.35 if t > N - 7 else 1.0) * noise(0.04)),
            ("fraud_loss_amount", fraud_loss),
            ("repo_rate", repo(t)), ("gsec_10y_yield", gsec), ("cpi_inflation", path(t, 0.052, 0.031) + random.uniform(-0.003, 0.003)),
            ("gdp_growth", path(t, 0.074, 0.066) + random.uniform(-0.002, 0.002)),
            ("system_credit_growth", path(t, 0.142, 0.112)), ("system_deposit_growth", path(t, 0.118, 0.102)),
            ("system_liquidity", 60000 * (1 if mth >= "2025-06" else -1) * noise(0.5)),
        ):
            put(key, val)
        put("digital_transactions", S["total_transactions"][-1] * path(t, 0.86, 0.915))
        put("product_holdings", S["customers_count"][-1] * path(t, 2.25, 2.42))
        anbc = S["anbc_amount"][-1]
        put("psl_advances", anbc * 0.447 * noise(0.004)); put("psl_agri_advances", anbc * path(t, 0.183, 0.174))
        put("psl_micro_advances", anbc * 0.086 * noise(0.01)); put("psl_weaker_advances", anbc * 0.136 * noise(0.01))
        bvps = net_worth / 310
        put("share_price", bvps * path(t, 1.95, 1.55) * noise(0.03))
        hist["adv"].append(tot["gross"]); hist["dep"].append(deposits); hist["rwa"].append(rwa)

    # product series also roll up to the bank level
    for key, by in P.items():
        S[key] = [sum(by[p[0]][t] for p in PRODUCTS) for t in range(N)]
    cut = lambda xs: [round(v, 6 if abs(v) < 5 else 2) for v in xs[WARMUP:]]
    return {"months": MONTHS[WARMUP:],
            "products": [{"id": p[0], "name": p[1], "segment": p[2], "benchmark": p[3], "secured": p[4]} for p in PRODUCTS],
            "series": {k: cut(v) for k, v in S.items()},
            "byProduct": {k: {pid: cut(v) for pid, v in by.items()} for k, by in P.items()}}


def main():
    data = simulate()
    onto = json.loads((ROOT / "docs/data/ontology.json").read_text(encoding="utf-8"))
    atomic = {n["id"] for n in onto["nodes"] if n["kind"] == "metric" and n.get("atomic")}
    missing, extra = sorted(atomic - set(data["series"])), sorted(set(data["series"]) - atomic)
    assert not missing, f"no synthetic series for: {missing}"
    assert not extra, f"series that are not atomic metrics: {extra}"
    out = ROOT / "docs/data/bank.json"
    lines = ["{", f'"months": {json.dumps(data["months"])},', f'"products": {json.dumps(data["products"])},', '"series": {']
    lines.append(",\n".join(f'"{k}": {json.dumps(v)}' for k, v in sorted(data["series"].items())))
    lines.append('},\n"byProduct": {')
    lines.append(",\n".join(f'"{k}": {json.dumps(v)}' for k, v in sorted(data["byProduct"].items())))
    lines.append("}\n}")
    out.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {out.relative_to(ROOT)}: {len(data['months'])} months, {len(data['series'])} metrics, "
          f"{len(data['byProduct'])} split by product, {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
