"""Generate the messy source-system samples shown in steps 1 and 2 of the app.

    python tools/generate_sources.py     -> docs/data/sources.json

Each column is (name, target, example values). `target` is an ontology node id, "DROP: reason" or
"REVIEW: reason". Sample rows are built from instances.json and bank.json (run generate_instances.py first),
then written with each system's own formats and spellings. Deterministic.
"""
import json
import random
from datetime import date, timedelta
from pathlib import Path

random.seed(11)
ROOT = Path(__file__).resolve().parent.parent

SYSTEMS = [
    ("CBS_Loan_Ledger.csv", "Core banking: loans", "Lending operations", 4120000, [
        ("SR_NO", "DROP: serial number", ["1", "2", "3", "4", "5"]),
        ("LN_ACCT_NO", "loan", ["LN0048812907", "LN0048813544", "LN0051120038", "LN0039917702", "LN0060045511"]),
        ("CIF_ID", "customer_identifier", ["CIF00812455", "812455", "CIF-01190233", "CIF00977120"]),
        ("BR_CD", "branch", ["0412", "BR-0233", "412", "BR-0705", "0620"]),
        ("PRD_CD", "product", ["HL", "H/L", "HOME LN", "PL", "P-LOAN", "CC", "MFI-JLG", "KCC", "WC-MSME", "CTL"]),
        ("OS_BAL", "gross_advances", ["18,45,000.00", "245000", "Rs. 3,12,400", "9.8 L", "42,10,550.75", "61000"]),
        ("INT_RT", "yield_on_advances", ["8.65", "8.65%", "0.1325", "17.5 pa", "21.50", "9.10"]),
        ("BM_TYPE", "rate_benchmark", ["RLLR", "EBLR", "Repo-linked", "MCLR-1Y", "MCLR", "FIX", "Fixed"]),
        ("DPD", "days_past_due", ["0", "0", "12", "45", "97", "NIL", "0 days", "63"]),
        ("ASSET_CLS", "asset_class", ["STD", "Standard", "STD", "SS", "Sub Std", "D1", "DBT-2", "LOSS"]),
        ("SMA_CAT", "sma_bucket", ["", "", "SMA0", "SMA-1", "sma 2", "SMA2"]),
        ("NPA_DT", "npa", ["", "", "", "12/08/2026", "2026-06-30", "30.06.26"]),
        ("SEC_VAL", "collateral", ["24,00,000", "0", "", "5500000", "NA"]),
        ("SEC_FLG", "secured_flag", ["Y", "N", "Secured", "UNSEC", "y"]),
        ("PROV_AMT", "npa_provisions_held", ["0", "0.00", "36,750", "1,12,000.00", ""]),
        ("PSL_CAT", "psl_category", ["", "NA", "AGRI", "Agri-SMF", "MSME-Micro", "WKR SEC"]),
        ("SECTOR_CD", "sector", ["RET", "AGR01", "MFG-TEXT", "NBFC", "TRD-WHL", ""]),
        ("RESTR_FLG", "restructured_account", ["N", "N", "", "Y"]),
        ("INT_ACCR_MTD", "interest_income_advances", ["13,299.38", "2705.21", "0", "61,455.00"]),
        ("LAST_UPD_BY", "DROP: audit field", ["batch_job_07", "SYSADMIN", "u_neha.k", "MIGRATION"]),
        ("Unnamed: 20", "DROP: empty column", ["", "", ""]),
    ]),
    ("CBS_Deposit_Ledger.csv", "Core banking: deposits", "Liabilities operations", 21000000, [
        ("AC_NO", "deposit_account", ["50100048812907", "50200011973340", "20100772219045", "50100093310021"]),
        ("CIF", "customer_identifier", ["CIF00812455", "CIF01190233", "977120", "CIF-00451200"]),
        ("SCHM_TYPE", "deposit_type", ["CA", "SB", "SBA", "Savings", "TD", "FD", "RD", "Term"]),
        ("BAL_AMT", "total_deposits", ["1,24,500.00", "5200000", "Rs 48,300", "12.5 L", "0.00"]),
        ("AVG_BAL_MTD", "avg_deposits", ["1,18,220.40", "5175000", "51,090", "1190000"]),
        ("ROI", "cost_of_deposits", ["0", "2.75", "2.75%", "7.10", "0.0685", "6.9 pa"]),
        ("INT_PAID_MTD", "interest_expense_deposits", ["0", "110.69", "30,768.50", "6,785.00"]),
        ("CUST_TYPE", "depositor_category", ["IND", "Individual", "HUF", "CORP", "Pvt Ltd", "GOVT", "Trust"]),
        ("INS_ELIG_AMT", "insured_deposits", ["1,24,500", "500000", "5,00,000", "48,300"]),
        ("MAT_DT", "term_deposit", ["", "", "14/03/2027", "2027-01-09", "09.11.26"]),
        ("KYC_STS", "kyc_status", ["Verified", "VERIFIED", "verified", "Pending", "Re-KYC due"]),
        ("BATCH_ID", "DROP: load batch id", ["B20260930A", "B20260930B"]),
    ]),
    ("Finance_GL_TrialBalance.xlsx", "General ledger", "Finance", 18400, [
        ("GL_CODE", "gl_line_item", ["110100", "110200", "210100", "130500", "310100", "320400", "410200"]),
        ("GL_DESC", "gl_line_item", ["Int on Adv", "Interest on advances", "Int. exp - deposits", "Commn/Exch/Brok",
                                     "Staff exp", "Prov for NPA", "Prov-NPA", "Int on Invt"]),
        ("PERIOD", "reporting_month_end", ["Sep-26", "2026-09", "30/09/2026", "FY27 M06"]),
        ("BR_CD", "branch", ["0412", "BR-0233", "HO", "0705"]),
        ("AMT_CR", "interest_income", ["4,12,55,300.00", "0", "88,10,400", "1,20,04,950.50"]),
        ("AMT_DR", "interest_expense", ["0", "2,98,40,120.00", "61,20,000", "0.00"]),
        ("NET_AMT", "nii", ["4,12,55,300.00", "(2,98,40,120.00)", "26,90,400", "-61,20,000"]),
        ("CCY", "DROP: always INR", ["INR", "INR", "Rs"]),
        ("REMARKS", "DROP: free text", ["", "adj entry", "reversal - see JV 4471", ""]),
    ]),
    ("Treasury_Positions.xlsx", "Treasury system", "Treasury", 1260, [
        ("ISIN", "investment", ["IN0020230085", "IN0020240019", "IN1520230112", "INE040A08377"]),
        ("SEC_DESC", "investment", ["7.18% GS 2033", "7.10 GOI 2034", "MH SDL 7.45% 2035", "HDFC BK 8.10 NCD"]),
        ("CATEGORY", "investment_category", ["HTM", "AFS", "FVTPL", "HFT", "Avl for Sale", "Held to Mat"]),
        ("BOOK_VAL", "investments", ["250.00", "1,120.50", "75", "410.25 Cr"]),
        ("MKT_VAL", "afs_reserve_amount", ["253.10", "1,109.80", "75.40", "412.00"]),
        ("YTM", "yield_on_investments", ["6.82", "6.91%", "7.12", "0.0764"]),
        ("SLR_FLG", "slr_securities", ["Y", "Y", "Yes", "N"]),
        ("COUPON_ACCR", "interest_income_investments", ["1.49", "6.63", "0.47", "2.77"]),
        ("DEALER_ID", "DROP: dealer login", ["D014", "D022", "D007"]),
    ]),
    ("Risk_Regulatory_Returns.xlsx", "Regulatory returns workbook", "Risk and compliance", 24, [
        ("RETURN_DT", "reporting_month_end", ["30-Sep-26", "2026-08-31", "31/07/2026"]),
        ("CET1", "cet1_capital", ["29,412", "29,105.4", "28,760"]),
        ("AT1", "at1_capital", ["1,400", "1400", "1,400.0"]),
        ("T2_CAP", "tier2_capital", ["2,700", "2700", "2,700"]),
        ("RWA_CR", "credit_rwa", ["1,72,940", "171860.5", "1,70,330"]),
        ("RWA_MKT", "market_rwa", ["7,310", "7275", "7,240"]),
        ("RWA_OPS", "operational_rwa", ["16,633", "16633", "16,633"]),
        ("LEV_EXP", "leverage_exposure_measure", ["2,98,120", "296440", "2,94,870"]),
        ("HQLA", "hqla_amount", ["42,480", "42,110", "41,905.6"]),
        ("NCOF_30D", "net_cash_outflows_30d", ["39,210", "38,640", "38,115"]),
        ("ASF", "available_stable_funding", ["2,21,700", "219950", "2,18,400"]),
        ("RSF", "required_stable_funding", ["1,99,150", "197200", "1,95,480"]),
        ("PREPARED_BY", "DROP: preparer name", ["R. Menon", "S. Iyer"]),
    ]),
    ("Collections_Tracker.xlsx", "Collections tracker", "Collections", 390000, [
        ("LAN", "loan", ["LN0048812907", "48813544", "LN-0051120038", "LN0039917702"]),
        ("BKT", "sma_bucket", ["X", "0-30", "Bkt1", "31-60", "B2", "61-90", "90+", "NPA"]),
        ("DEMAND", "demand_due", ["18,450", "6200", "Rs. 3,150", "42,105.50"]),
        ("COLLN", "amount_collected", ["18,450", "0", "3150", "20,000", "NIL"]),
        ("NACH_PRES", "total_presentations", ["1", "1", "2", "0"]),
        ("NACH_BOUNCE", "bounced_presentations", ["0", "1", "1", "0", ""]),
        ("AGENCY_CD", "REVIEW: no approved concept for collection agency yet", ["AG-014", "AG-102", "INHOUSE", ""]),
        ("PTP_DT", "REVIEW: promise-to-pay date has no ontology term yet", ["", "05/10/26", "2026-10-12", "next wk"]),
        ("FIELD_REMARKS", "DROP: free text", ["cust not available, will pay next wk", "paid at branch", "shifted, new addr reqd", ""]),
    ]),
    ("Channels_Service_MIS.csv", "Channels and service MIS", "Operations", 86000, [
        ("MTH", "reporting_month_end", ["Sep-26", "2026-09", "09/2026"]),
        ("BR_CD", "branch", ["0412", "BR-0233", "0705", "DIGITAL"]),
        ("CHNL", "channel", ["BR", "Branch", "ATM", "NETBNK", "INB", "MB", "Mobile", "UPI", "CC"]),
        ("TXN_CNT", "total_transactions", ["1,84,220", "96000", "12,45,870", "3.2 L"]),
        ("COMPL_CNT", "complaints_received", ["14", "3", "41", "0"]),
        ("FRAUD_AMT", "fraud_loss_amount", ["0", "0.00", "1,25,000", "48,500.00"]),
        ("HEADCOUNT", "employees_count", ["18", "22", "", "9"]),
        ("TEMP_CALC", "DROP: scratch column", ["#REF!", "0", ""]),
    ]),
]

# One question, several answers. `expr` is evaluated by the engine; `factor` scales the approved figure (illustrative).
CONFLICTS = [
    {"node": "gnpa_ratio", "question": "What is our NPA ratio?", "answers": [
        {"who": "Collections", "definition": "Loans more than 60 days past due, as a share of the portfolio", "factor": 1.62},
        {"who": "Finance", "definition": "Facilities more than 90 days past due, counted facility by facility", "factor": 0.91},
        {"who": "Risk", "definition": "RBI norm: 90 days overdue, out-of-order accounts and crop-season rules, classified borrower-wise", "approved": True}]},
    {"node": "nim", "question": "What is our net interest margin?", "answers": [
        {"who": "Treasury", "definition": "Net interest income over average total assets", "expr": "annualise(nii) / avg_total_assets"},
        {"who": "Investor deck", "definition": "Net interest income over closing loans and investments", "expr": "annualise(nii) / (gross_advances + investments)"},
        {"who": "Finance", "definition": "Net interest income over average interest-earning assets", "approved": True}]},
    {"node": "cost_to_income", "question": "What is our cost-to-income ratio?", "answers": [
        {"who": "Business units", "definition": "Operating cost over income, leaving out treasury gains", "expr": "operating_expenses / (total_income - treasury_income)"},
        {"who": "Operations", "definition": "Operating cost over net interest income only", "expr": "operating_expenses / nii"},
        {"who": "Finance", "definition": "Operating expenses over net total income", "approved": True}]},
]

CLEANUPS = [
    ("Sub Std", "SUBSTANDARD", "asset_class"), ("DBT-2", "DOUBTFUL", "asset_class"), ("sma 2", "SMA-2", "sma_bucket"),
    ("Bkt1", "SMA-0", "sma_bucket"), ("RLLR", "EBLR", "rate_benchmark"), ("MCLR-1Y", "MCLR", "rate_benchmark"),
    ("H/L", "Home Loans", "product"), ("SBA", "SAVINGS", "deposit_type"), ("FD", "TERM", "deposit_type"),
    ("30.06.26", "2026-06-30", "reporting_month_end"), ("Rs. 3,12,400", "312400.00", "gross_advances"),
    ("9.8 L", "980000.00", "gross_advances"), ("8.65%", "0.0865", "yield_on_advances"), ("Pvt Ltd", "WHOLESALE", "depositor_category"),
    ("NETBNK", "INTERNET", "channel"), ("Avl for Sale", "AFS", "investment_category"),
]




# ---------------------------------------------------------------------------- sample rows
# Rows are built from the same records the Populate step loads (instances.json) and the same monthly
# figures the app computes with (bank.json), then written the way each source system would write them:
# mixed number formats, spellings and dates. Each row stays true to itself (a 97-day-overdue card is
# sub-standard and accrues no interest; a current account pays no interest).
REPORT_DATE = date(2026, 9, 30)
R = random.Random(29)


def inr_fmt(x, dec=2):
    """Indian digit grouping: 4,12,55,300.00"""
    neg, x = x < 0, abs(x)
    whole, frac = f"{x:.{dec}f}".split(".") if dec else (f"{x:.0f}", "")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    s = ",".join(([head] if head else []) + groups + [tail]) if len(whole) > 3 else whole
    return ("-" if neg else "") + s + (f".{frac}" if dec else "")


def money(rupees):
    """One amount in one of the ways the systems write amounts."""
    style = R.choice(["grouped", "grouped", "plain", "rs", "lakh", "dec"])
    if style == "lakh" and 1e5 <= rupees < 1e7:
        return f"{rupees / 1e5:.1f} L".replace(".0 L", " L")
    if style == "rs":
        return "Rs. " + inr_fmt(rupees, 0)
    if style == "plain":
        return f"{rupees:.0f}"
    if style == "dec":
        return f"{rupees:.2f}"
    return inr_fmt(rupees, R.choice([0, 2]))


def a_date(d):
    return R.choice([d.strftime("%d/%m/%Y"), d.isoformat(), d.strftime("%d.%m.%y"), d.strftime("%d-%b-%y")])


def code_branch(code):
    n = code.split("-")[1]
    return "HO" if code == "BR-0001" else R.choice([code, n, n.lstrip("0"), code])


def code_cif(cif):
    return R.choice([cif, cif, cif.replace("CIF", "").lstrip("0"), cif.replace("CIF", "CIF-")])


PROD_CODE = {"home": ["HL", "H/L", "HOME LN"], "vehicle": ["AL", "AUTO", "VL"], "personal": ["PL", "P-LOAN", "PERS-LN"],
             "cards": ["CC", "CRD", "CC"], "mfi": ["MFI-JLG", "JLG", "MFI"], "agri": ["KCC", "AGRI-GL", "KCC"],
             "msme": ["WC-MSME", "CC-MSME", "WC-MSME"], "corp": ["CTL", "TL-CORP", "CTL"]}
RATE = {"home": 8.65, "vehicle": 9.6, "personal": 13.25, "cards": 17.5, "mfi": 21.5, "agri": 9.4, "msme": 9.1, "corp": 9.05}
BENCH = {"EBLR": ["RLLR", "EBLR", "Repo-linked", "EBLR"], "MCLR": ["MCLR", "MCLR-1Y", "MCLR"], "FIXED": ["FIX", "Fixed", "FIX"]}
STAGE_TEXT = {"Regular": (["STD", "Standard", "STD"], ["", ""]), "SMA-0": (["STD", "Standard"], ["SMA0", "SMA-0", "Bkt1"]),
              "SMA-1": (["STD", "Standard"], ["SMA-1", "SMA1"]), "SMA-2": (["STD", "Standard"], ["SMA-2", "sma 2", "SMA2"])}
NPA_TEXT = {"SUBSTANDARD": ["SS", "Sub Std", "SUB-STD"], "DOUBTFUL": ["D1", "DBT-2", "Doubtful"], "LOSS": ["LOSS", "Loss"]}
SECTOR_CODE = {"Textiles": "MFG-TEXT", "Food processing": "MFG-FOOD", "Steel and metals": "MFG-STL", "Logistics": "SRV-LOG",
               "Pharmaceuticals": "MFG-PHRM", "Hospitality": "SRV-HOSP", "Infrastructure": "INFRA", "Renewable energy": "INFRA-RE"}
USERS = ["batch_job_07", "SYSADMIN", "u_neha.k", "MIGRATION", "u_rohit.s"]


def load_records():
    inst = json.loads((ROOT / "docs/data/instances.json").read_text(encoding="utf-8"))
    by = {n["id"]: n for n in inst["nodes"]}
    out = {}
    for e in inst["edges"]:
        out.setdefault(e["s"], {}).setdefault(e["rel"], []).append(e["t"])
    return inst, by, out


def loan_rows(inst, by, out):
    rows = []
    loans = [n for n in inst["nodes"] if n["cls"] == "loan"]
    for i, n in enumerate(loans, 1):
        a, rel = n["attrs"], out[n["id"]]
        prod = rel["is a"][0].replace("prod_", "")
        os_rs = a["outstanding_crore"] * 1e7
        npa = a["sma_bucket"] == "NPA"
        ac_text, sma_text = (R.choice(NPA_TEXT[a["asset_class"]]), "") if npa else (R.choice(STAGE_TEXT[a["sma_bucket"]][0]), R.choice(STAGE_TEXT[a["sma_bucket"]][1]))
        col = rel.get("secured by")
        unsecured = a["secured"] == "No"
        # secured loans always carry a security value: the collateral record where there is one, else the LTV-implied value
        sec_val = by[col[0]]["attrs"]["realisable_value_crore"] * 1e7 if col else 0 if unsecured else os_rs * R.uniform(1.25, 1.7)
        prov_rate = {"STANDARD": 0.004 if prod not in ("home", "agri", "msme") else 0.0025, "SUBSTANDARD": 0.25 if unsecured else 0.15,
                     "DOUBTFUL": 1.0 if unsecured else 0.4, "LOSS": 1.0}[a["asset_class"]]
        rate = RATE[prod] + R.choice([-0.25, 0, 0, 0.1, 0.25])
        accr = 0 if npa else os_rs * rate / 100 / 12
        psl = {"agri": R.choice(["AGRI", "Agri-SMF"]), "msme": "MSME-Micro", "mfi": "WKR SEC"}.get(prod, R.choice(["", "NA"]))
        sector = SECTOR_CODE[by[rel["in sector"][0]]["label"]] if "in sector" in rel else ("AGR01" if prod in ("agri", "mfi") else "RET")
        dpd = a["days_past_due"]
        rows.append([
            str(i), n["id"], code_cif(rel["borrowed by"][0]), code_branch(rel["booked at"][0]), R.choice(PROD_CODE[prod]),
            money(os_rs), R.choice([f"{rate:.2f}", f"{rate:.2f}%", f"{rate / 100:.4f}", f"{rate:g} pa"]), R.choice(BENCH[a["benchmark"]]),
            R.choice(["0", "NIL", "0 days"]) if dpd == 0 else str(dpd), ac_text, sma_text,
            a_date(REPORT_DATE - timedelta(days=dpd - 90)) if npa else "",
            (money(sec_val) if sec_val else R.choice(["0", "", "NA"])), R.choice(["N", "UNSEC", "N"]) if unsecured else R.choice(["Y", "Secured", "y"]),
            money(os_rs * prov_rate) if npa else R.choice(["0", "0.00", ""]), psl, sector,
            "Y" if R.random() < 0.04 else R.choice(["N", "N", ""]), inr_fmt(accr) if accr else "0", R.choice(USERS), ""])
    return rows


def deposit_rows(inst, by, out):
    rows = []
    for n in [n for n in inst["nodes"] if n["cls"] == "deposit_account"]:
        a, rel = n["attrs"], out[n["id"]]
        cust = by[rel["held by"][0]]
        t, bal = a["deposit_type"], a["balance_crore"] * 1e7
        rate = {"CURRENT": 0, "SAVINGS": 2.75, "TERM": R.choice([6.75, 6.9, 7.1, 7.25])}[t]
        avg = bal * R.uniform(0.93, 1.04)
        ctype = R.choice(["IND", "Individual", "IND", "HUF"]) if cust["cls"] == "customer" else R.choice(["Pvt Ltd", "CORP", "Ltd", "LLP"])
        rows.append([
            n["id"], code_cif(cust["id"]), R.choice({"CURRENT": ["CA", "CA", "Current"], "SAVINGS": ["SB", "SBA", "Savings"], "TERM": ["TD", "FD", "Term", "RD"]}[t]),
            money(bal), money(avg), "0" if rate == 0 else R.choice([f"{rate:g}", f"{rate:g}%", f"{rate / 100:.4f}", f"{rate:g} pa"]),
            "0" if rate == 0 else inr_fmt(avg * rate / 100 / 12), ctype, money(min(bal, 5e5)),
            a_date(REPORT_DATE + timedelta(days=R.randint(40, 700))) if t == "TERM" else "",
            R.choice(["Verified", "VERIFIED", "verified", "Verified"]) if cust["attrs"].get("kyc") == "Verified" else R.choice(["Pending", "Re-KYC due"]),
            R.choice(["B20260930A", "B20260930B"])])
    return rows


def collection_rows(inst, by, out):
    rows = []
    for n in [n for n in inst["nodes"] if n["cls"] == "loan"]:
        a, rel = n["attrs"], out[n["id"]]
        prod = rel["is a"][0].replace("prod_", "")
        if prod == "corp":
            continue
        emi = n["attrs"]["outstanding_crore"] * 1e7 * {"home": 0.011, "vehicle": 0.03, "personal": 0.036, "cards": 0.11, "mfi": 0.06,
                                                         "agri": 0.02, "msme": 0.04}[prod]
        b = a["sma_bucket"]
        paid = emi if b == "Regular" else emi * R.choice([0, 0, 0.5]) if b != "NPA" else 0
        bounce = 0 if b == "Regular" else 1
        rows.append([R.choice([n["id"], n["id"][2:].lstrip("0"), "LN-" + n["id"][2:]]),
                     {"Regular": R.choice(["X", "0-30", "Bkt0"]), "SMA-0": R.choice(["0-30", "Bkt1"]), "SMA-1": R.choice(["31-60", "B2"]),
                      "SMA-2": R.choice(["61-90", "B3"]), "NPA": R.choice(["90+", "NPA"])}[b],
                     money(emi), money(paid) if paid else R.choice(["0", "NIL"]), "0" if prod == "agri" else "1", str(bounce) if prod != "agri" else "",
                     R.choice(["AG-014", "AG-102", "INHOUSE"]) if b != "Regular" else "",
                     a_date(REPORT_DATE + timedelta(days=R.randint(3, 14))) if b not in ("Regular", "NPA") else R.choice(["", "next wk"]) if b == "NPA" else "",
                     {"Regular": "", "NPA": R.choice(["cust not traceable", "legal notice sent", "settlement proposal awaited"])}.get(b, R.choice(
                         ["cust not available, will pay next wk", "paid at branch", "salary delayed, PTP taken", "shifted, new addr reqd"]))])
    return rows


def gl_rows(inst, bank):
    branches = [n for n in inst["nodes"] if n["cls"] == "branch"]
    last = len(bank["months"]) - 1
    s = bank["series"]
    per_branch = 1 / 1500                                # the bank has about 1,500 branches; these are 12 of them
    lines = [("110100", ["Int on Adv", "Interest on advances", "INT-ADV"], s["interest_income_advances"][last], "cr"),
             ("210100", ["Int. exp - deposits", "Interest on deposits", "INT EXP DEP"], s["interest_expense_deposits"][last], "dr"),
             ("130500", ["Commn/Exch/Brok", "Commission and fees", "FEE INC"], s["fee_income"][last], "cr"),
             ("310100", ["Staff exp", "Staff expenses", "SAL & ALLOW"], s["staff_cost"][last], "dr"),
             ("320400", ["Prov for NPA", "Prov-NPA", "Provision - NPA"], s["provisions_npa"][last], "dr")]
    rows = []
    for b in branches:
        scale = per_branch * (8 if b["id"] == "BR-0001" else R.uniform(0.6, 1.6))
        for code, desc, amt, side in lines:
            v = amt * 1e7 * scale * R.uniform(0.85, 1.15)
            rows.append([code, R.choice(desc), R.choice(["Sep-26", "2026-09", "30/09/2026", "FY27 M06"]), code_branch(b["id"]),
                         inr_fmt(v) if side == "cr" else "0", inr_fmt(v) if side == "dr" else R.choice(["0", "0.00"]),
                         inr_fmt(v) if side == "cr" else R.choice([f"({inr_fmt(v)})", "-" + inr_fmt(v)]), R.choice(["INR", "INR", "Rs"]),
                         R.choice(["", "", "", "adj entry", "reversal - see JV 4471"])])
    return rows


def treasury_rows():
    rows = []
    for i in range(42):
        kind = R.choice(["GS", "GS", "GS", "SDL", "SDL", "TB", "CORP"])
        yr = R.randint(2027, 2054)
        cpn = round(R.uniform(6.4, 7.6), 2)
        desc = {"GS": f"{cpn:.2f}% GS {yr}", "SDL": f"{R.choice(['MH', 'KA', 'TN', 'GJ', 'UP'])} SDL {cpn:.2f}% {yr}", "TB": f"{R.choice([91, 182, 364])} DTB",
                "CORP": f"{R.choice(['PSU PWR', 'NBFC', 'HFC', 'INFRA'])} {cpn + 0.6:.2f} NCD {yr}"}[kind]
        isin = ("IN00" if kind in ("GS", "TB") else "IN15" if kind == "SDL" else "INE9") + f"{R.randint(10**7, 10**8 - 1)}"
        cat = R.choice(["HTM", "HTM", "AFS", "Avl for Sale", "FVTPL", "Held to Mat", "HFT"])
        book = round(R.uniform(25, 1500), 2)
        ytm = round(cpn + R.uniform(-0.3, 0.3), 2)
        rows.append([isin, desc, cat, R.choice([f"{book:.2f}", inr_fmt(book), f"{book:.2f} Cr"]), f"{book * R.uniform(0.97, 1.02):.2f}",
                     R.choice([f"{ytm:.2f}", f"{ytm:.2f}%", f"{ytm / 100:.4f}"]), "N" if kind == "CORP" else R.choice(["Y", "Yes", "Y"]),
                     f"{book * cpn / 100 / 12:.2f}", R.choice(["D014", "D022", "D007"])])
    return rows


def returns_rows(bank):
    s, rows = bank["series"], []
    for i, m in enumerate(bank["months"]):
        y, mo = map(int, m.split("-"))
        d = (date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1))
        f = lambda k: R.choice([inr_fmt(s[k][i], 0), f"{s[k][i]:.1f}", inr_fmt(s[k][i], 1)])
        rows.append([R.choice([d.strftime("%d-%b-%y"), d.isoformat(), d.strftime("%d/%m/%Y")]), f("cet1_capital"), f("at1_capital"), f("tier2_capital"),
                     f("credit_rwa"), f("market_rwa"), f("operational_rwa"), f("leverage_exposure_measure"), f("hqla_amount"), f("net_cash_outflows_30d"),
                     f("available_stable_funding"), f("required_stable_funding"), R.choice(["R. Menon", "S. Iyer"])])
    return rows


def channel_rows(inst, bank):
    s, last = bank["series"], len(bank["months"]) - 1
    total = s["total_transactions"][last] / 1500
    digital = s["digital_transactions"][last] / s["total_transactions"][last]
    rows = []
    share = {"BR": (1 - digital) * 0.55, "ATM": (1 - digital) * 0.45, "INB": digital * 0.18, "MB": digital * 0.32, "UPI": digital * 0.50}
    names = {"BR": ["BR", "Branch"], "ATM": ["ATM"], "INB": ["NETBNK", "INB"], "MB": ["MB", "Mobile"], "UPI": ["UPI"]}
    for b in [n for n in inst["nodes"] if n["cls"] == "branch" and n["id"] != "BR-0001"]:
        size, staff = R.uniform(0.6, 1.5), R.randint(9, 26)
        for ch, sh in share.items():
            rows.append([R.choice(["Sep-26", "2026-09", "09/2026"]), code_branch(b["id"]), R.choice(names[ch]), money(total * size * sh).replace("Rs. ", ""),
                         str(R.randint(0, 6 if ch in ("BR", "ATM") else 3)), R.choice(["0", "0.00"]) if R.random() > 0.08 else inr_fmt(R.randint(20, 250) * 1000),
                         str(staff) if ch == "BR" else "", R.choice(["", "0", "#REF!"])])
    return rows


def main():
    onto = json.loads((ROOT / "docs/data/ontology.json").read_text(encoding="utf-8"))
    bank = json.loads((ROOT / "docs/data/bank.json").read_text(encoding="utf-8"))
    inst, by, out = load_records()
    ids = {n["id"] for n in onto["nodes"]}
    built = {"CBS_Loan_Ledger.csv": loan_rows(inst, by, out), "CBS_Deposit_Ledger.csv": deposit_rows(inst, by, out),
             "Finance_GL_TrialBalance.xlsx": gl_rows(inst, bank), "Treasury_Positions.xlsx": treasury_rows(),
             "Risk_Regulatory_Returns.xlsx": returns_rows(bank), "Collections_Tracker.xlsx": collection_rows(inst, by, out),
             "Channels_Service_MIS.csv": channel_rows(inst, bank)}
    systems = []
    for file, system, owner, rows, cols in SYSTEMS:
        sample = built[file]
        assert all(len(r) == len(cols) for r in sample), f"{file}: a row has the wrong number of cells"
        columns = []
        for i, (name, target, _) in enumerate(cols):
            seen = list(dict.fromkeys(r[i] for r in sample if r[i]))       # distinct values, in order, for step 2
            status, _, reason = target.partition(": ")
            col = {"name": name, "samples": seen[:8] or [""]}
            if status in ("DROP", "REVIEW"):
                col.update(status=status.lower(), reason=reason)
            else:
                assert target in ids, f"{file}.{name}: {target} is not an ontology node"
                col.update(status="mapped", target=target)
            columns.append(col)
        systems.append({"file": file, "system": system, "owner": owner, "rows": rows, "columns": columns, "sample": sample})
    for c in CONFLICTS:
        assert c["node"] in ids
    for _, _, node in CLEANUPS:
        assert node in ids
    out_doc = {"systems": systems, "conflicts": CONFLICTS, "cleanups": [{"from": a, "to": b, "node": n} for a, b, n in CLEANUPS]}
    path = ROOT / "docs/data/sources.json"
    path.write_text(json.dumps(out_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(f"wrote {path.relative_to(ROOT)}: " + ", ".join(f"{s['file']} {len(s['sample'])} rows" for s in systems) +
          f"; {sum(len(s['sample']) for s in systems)} rows, {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
