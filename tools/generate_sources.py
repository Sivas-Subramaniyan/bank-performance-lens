"""Generate the messy source-system samples shown in steps 1 and 2 of the app.

    python tools/generate_sources.py     -> docs/data/sources.json

Each column is (name, target, sample values). `target` is an ontology node id, "DROP: reason" or
"REVIEW: reason". Sample rows are drawn from the value lists, so the mess is deliberate and repeatable.
"""
import json
import random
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


# Hand-written rows for the two ledgers people look at first, so each row is believable on its own
# (a 97-day-overdue card is sub-standard, a current account pays no interest).
ROWS = {
    "CBS_Loan_Ledger.csv": [r.split("|") for r in """
1|LN0048812907|CIF00812455|0412|HL|42,10,550.75|8.65|RLLR|0|STD|||61,00,000|Y|0||RET|N|30,351.05|batch_job_07|
2|LN0048813544|812455|BR-0412|P-LOAN|245000|0.1325|FIX|12|Standard|SMA0||0|N|0.00|NA|RET|N|2705.21|SYSADMIN|
3|LN0051120038|CIF-01190233|BR-0233|H/L|Rs. 18,45,000|8.65%|EBLR|0 days|STD|||2400000|Secured|0||RET||13,299.38|u_neha.k|
4|LN0039917702|CIF00977120|0705|MFI-JLG|61000|21.50|Fixed|45|STD|SMA-1|||UNSEC|0|WKR SEC|AGR01|N|1,092.92|MIGRATION|
5|LN0060045511|CIF00451200|620|WC-MSME|9.8 L|9.10|Repo-linked|63|Standard|sma 2||15,00,000|y||MSME-Micro|MFG-TEXT|N|7,431.67|batch_job_07|
6|LN0044410982|CIF00730011|BR-0705|CC|1,12,400|17.5 pa|FIX|97|SS||30.06.26|NA|N|28,100||RET|N|0|SYSADMIN|
7|LN0031177305|CIF00655190|0233|KCC|3,12,400|9.40|MCLR-1Y|NIL|STD|||5,50,000|Y|0|Agri-SMF|AGR01|N|2,447.13|u_neha.k|
8|LN0029900417|CIF00120884|HO|CTL|18,50,00,000.00|9.05|MCLR|0|STD|||24,00,00,000|Secured|0.00||NBFC|Y|13,95,208.33|batch_job_07|
9|LN0047700126|977120|0620|PL|1,96,000|0.1425|Fixed|212|Sub Std||12/08/2026|0|N|49,000.00|NA|RET|N|0|MIGRATION|
10|LN0038801553|CIF00390027|BR-0412|HOME LN|27,60,000|8.90|RLLR|410|D1||2025-09-30|38,00,000|Y|6,90,000||RET||0|SYSADMIN|
11|LN0052209871|CIF00881260|0705|MFI-JLG|38500|21.50|FIX|733|DBT-2||30.09.24||UNSEC|38,500|WKR SEC|AGR01|N|0|batch_job_07|
12|LN0041156720|CIF00214455|412|WC-MSME|64,20,000|9.35|EBLR|0|STD|||90,00,000|Y|0|MSME-Micro|TRD-WHL|N|50,022.50|u_neha.k|
""".strip().splitlines()],
    "CBS_Deposit_Ledger.csv": [r.split("|") for r in """
50100048812907|CIF00812455|SB|1,24,500.00|1,18,220.40|2.75|270.92|IND|1,24,500||Verified|B20260930A
50200011973340|CIF01190233|CA|5200000|5175000|0|0|Pvt Ltd|500000||VERIFIED|B20260930A
20100772219045|977120|FD|12.5 L|1250000|7.10|7,395.83|Individual|5,00,000|14/03/2027|verified|B20260930B
50100093310021|CIF-00451200|SBA|Rs 48,300|51,090|2.75%|117.08|IND|48,300||Pending|B20260930A
20100660018734|CIF00730011|TD|2,50,00,000|25000000|0.0685|1,42,708.33|CORP|5,00,000|2027-01-09|Verified|B20260930B
50100020045566|CIF00655190|Savings|8,940|9,210.55|2.75|21.11|Individual|8940||Re-KYC due|B20260930A
20100119087720|CIF00120884|Term|75,00,000|7500000|6.9 pa|43,125.00|Trust|5,00,000|09.11.26|VERIFIED|B20260930B
50200031190402|CIF00390027|CA|18,40,220.10|1795000|0|0|HUF|500000||Verified|B20260930A
20100455120093|CIF00881260|RD|96000|92000|6.75|517.50|IND|96000|2027-08-05|verified|B20260930B
50200090017745|CIF00214455|CA|4,10,00,000|3,95,40,000|0|0|GOVT|5,00,000||Verified|B20260930A
""".strip().splitlines()],
}


def main():
    onto = json.loads((ROOT / "docs/data/ontology.json").read_text(encoding="utf-8"))
    ids = {n["id"] for n in onto["nodes"]}
    systems = []
    for file, system, owner, rows, cols in SYSTEMS:
        columns = []
        for name, target, samples in cols:
            status, _, reason = target.partition(": ")
            if status in ("DROP", "REVIEW"):
                columns.append({"name": name, "status": status.lower(), "reason": reason, "samples": samples})
            else:
                assert target in ids, f"{file}.{name}: {target} is not an ontology node"
                columns.append({"name": name, "status": "mapped", "target": target, "samples": samples})
        sample = [[random.choice(c[2]) for c in cols] for _ in range(12)]
        for i, row in enumerate(sample):                         # keep serial numbers in order
            if cols[0][0] == "SR_NO":
                row[0] = str(i + 1)
        if file in ROWS:
            sample = ROWS[file]
            assert all(len(r) == len(cols) for r in sample), f"{file}: a hand-written row has the wrong number of cells"
        systems.append({"file": file, "system": system, "owner": owner, "rows": rows, "columns": columns, "sample": sample})
    for c in CONFLICTS:
        assert c["node"] in ids
    for _, _, node in CLEANUPS:
        assert node in ids
    out = {"systems": systems, "conflicts": CONFLICTS,
           "cleanups": [{"from": a, "to": b, "node": n} for a, b, n in CLEANUPS]}
    path = ROOT / "docs/data/sources.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    n = sum(len(s["columns"]) for s in systems)
    print(f"wrote {path.relative_to(ROOT)}: {len(systems)} systems, {n} columns, "
          f"{sum(1 for s in systems for c in s['columns'] if c['status'] == 'mapped')} mapped")


if __name__ == "__main__":
    main()
