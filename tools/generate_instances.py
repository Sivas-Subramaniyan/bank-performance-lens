"""Generate the account-level sample that the Populate step loads into the ontology.

    python tools/generate_instances.py     -> docs/data/instances.json

Every record is typed with an ontology class (`cls` is an ontology node id) and linked to other records.
It is a sample (90 loans, 70 deposit accounts) chosen to show every stage of asset quality, so it holds
more stressed accounts than the book does. The bank-level figures come from
bank.json. Stress is built in where the bank-level story puts it: unsecured retail and microfinance,
concentrated in two branches. Deterministic; nothing here is real.
"""
import json
import random
from pathlib import Path

random.seed(23)
ROOT = Path(__file__).resolve().parent.parent

FIRST = ["Aarav", "Ananya", "Rohan", "Priya", "Vikram", "Kavya", "Arjun", "Meera", "Sanjay", "Divya", "Rahul", "Sneha",
         "Karthik", "Lakshmi", "Amit", "Pooja", "Suresh", "Nandini", "Farhan", "Ishita", "Manoj", "Revathi", "Deepak", "Aisha"]
LAST = ["Sharma", "Iyer", "Patel", "Reddy", "Nair", "Deshmukh", "Verma", "Menon", "Rao", "Kulkarni", "Shah", "Pillai",
        "Gupta", "Chatterjee", "Joshi", "Khan", "Bhat", "Agarwal"]
FIRMS = ["Sahyadri Agro Foods", "Kaveri Weaving Mills", "Narmada Steel Fabricators", "Deccan Cold Chain", "Konkan Marine Exports",
         "Vindhya Auto Components", "Godavari Rice Traders", "Malabar Spice Processors", "Aravalli Packaging", "Tapi Pharma Labs",
         "Nilgiri Tea Estates", "Satpura Building Materials", "Chambal Logistics", "Western Ghats Hospitality", "Coromandel Polymers",
         "Thar Solar Projects", "Brahmaputra Infra Developers", "Krishna Dairy Cooperative"]
GROUPS = [("grp_deccan", "Deccan Industries Group"), ("grp_coromandel", "Coromandel Holdings Group"), ("grp_thar", "Thar Energy Group")]
SECTORS = ["Textiles", "Food processing", "Steel and metals", "Logistics", "Pharmaceuticals", "Hospitality", "Infrastructure", "Renewable energy"]
STATES = ["Maharashtra", "Karnataka", "Tamil Nadu", "Gujarat", "Delhi", "Telangana"]
BRANCHES = [("BR-0412", "Andheri East", "Maharashtra"), ("BR-0233", "Koregaon Park", "Maharashtra"), ("BR-0118", "Nagpur Main", "Maharashtra"),
            ("BR-0518", "Koramangala", "Karnataka"), ("BR-0527", "Hubli Station Road", "Karnataka"), ("BR-0809", "T. Nagar", "Tamil Nadu"),
            ("BR-0844", "Madurai Town", "Tamil Nadu"), ("BR-0705", "CG Road", "Gujarat"), ("BR-0731", "Surat Ring Road", "Gujarat"),
            ("BR-0301", "Connaught Place", "Delhi"), ("BR-0620", "Banjara Hills", "Telangana"), ("BR-0001", "Mumbai Corporate Office", "Maharashtra")]
STRESS_BRANCHES = {"BR-0118", "BR-0844"}
# id, segment, benchmark, secured, ticket range (crore), stress (chance of being delinquent), sector-bearing
PRODUCTS = {
    "home": ("Retail", "EBLR", True, (0.25, 1.4), 0.06, False), "vehicle": ("Retail", "FIXED", True, (0.05, 0.18), 0.10, False),
    "personal": ("Retail", "FIXED", False, (0.02, 0.12), 0.30, False), "cards": ("Retail", "FIXED", False, (0.003, 0.02), 0.36, False),
    "mfi": ("Retail", "FIXED", False, (0.0003, 0.0008), 0.42, False), "agri": ("Agriculture", "MCLR", True, (0.02, 0.2), 0.14, False),
    "msme": ("MSME", "EBLR", True, (0.3, 4.5), 0.16, True), "corp": ("Corporate", "MCLR", True, (25, 180), 0.05, True),
}
LOAN_MIX = {"home": 14, "vehicle": 9, "personal": 14, "cards": 12, "mfi": 14, "agri": 9, "msme": 11, "corp": 7}
STAGES = [  # days past due, bucket label, ontology class of the bucket node, asset class
    ((0, 0), "Regular", "asset_class", "STANDARD"), ((1, 30), "SMA-0", "sma", "STANDARD"), ((31, 60), "SMA-1", "sma", "STANDARD"),
    ((61, 90), "SMA-2", "sma", "STANDARD"), ((91, 365), "Sub-standard", "substandard_asset", "SUBSTANDARD"),
    ((366, 1460), "Doubtful", "doubtful_asset", "DOUBTFUL"), ((1461, 2200), "Loss", "loss_asset", "LOSS")]


def main():
    onto = json.loads((ROOT / "docs/data/ontology.json").read_text(encoding="utf-8"))
    bank = json.loads((ROOT / "docs/data/bank.json").read_text(encoding="utf-8"))
    classes = {n["id"] for n in onto["nodes"]}
    pname = {p["id"]: p["name"] for p in bank["products"]}
    nodes, edges = [], []

    def add(id_, cls, label, **attrs):
        assert cls in classes, f"{cls} is not an ontology class"
        nodes.append({"id": id_, "cls": cls, "label": label, "attrs": attrs})
        return id_

    def link(s, t, rel):
        edges.append({"s": s, "t": t, "rel": rel})

    add("bank", "bank", "Udaya Bank", type="Scheduled commercial bank", headquarters="Mumbai")
    for s in ["Retail", "Agriculture", "MSME", "Corporate"]:
        add(f"seg_{s.lower()}", "customer_segment", s)
    for p, (seg, bench, secured, *_rest) in PRODUCTS.items():
        add(f"prod_{p}", "product", pname[p], segment=seg, benchmark=bench, secured="Yes" if secured else "No")
        link(f"prod_{p}", f"seg_{seg.lower()}", "for segment")
        link("bank", f"prod_{p}", "offers")
    for b in ["EBLR", "MCLR", "FIXED"]:
        add(f"bm_{b.lower()}", {"EBLR": "eblr", "MCLR": "mclr", "FIXED": "rate_benchmark"}[b], {"FIXED": "Fixed rate"}.get(b, b))
    for st in STATES:
        add(f"geo_{st.lower().replace(' ', '_')}", "geography", st)
    for code, bname, st in BRANCHES:
        add(code, "branch", bname, code=code, state=st)
        link(code, f"geo_{st.lower().replace(' ', '_')}", "located in")
        link("bank", code, "operates")
    for (lo, hi), label, cls, ac in STAGES:
        add(f"st_{label.lower().replace('-', '').replace(' ', '')}", cls, label, days_past_due=f"{lo}" if lo == hi else f"{lo} to {hi}", asset_class=ac)
    for sec in SECTORS:
        add(f"sec_{sec.lower().replace(' ', '_')}", "sector", sec)
    for gid, gname in GROUPS:
        add(gid, "borrower_group", gname)
    for t, label in [("CURRENT", "Current account"), ("SAVINGS", "Savings account"), ("TERM", "Term deposit")]:
        add(f"dt_{t.lower()}", "term_deposit" if t == "TERM" else "casa", label)

    # customers: individuals for retail and agri, firms for MSME and corporate
    customers, n_ind, n_firm = {}, 0, 0
    def new_customer(segment, branch):
        nonlocal n_ind, n_firm
        if segment in ("MSME", "Corporate"):
            label = FIRMS[n_firm % len(FIRMS)] + (" Ltd" if segment == "Corporate" else "")
            n_firm += 1
            cls = "legal_entity"
        else:
            label = f"{random.choice(FIRST)} {random.choice(LAST)}"
            n_ind += 1
            cls = "customer"
        cid = f"CIF{random.randint(100000, 999999):08d}"
        add(cid, cls, label, cif=cid, segment=segment, kyc=random.choice(["Verified"] * 9 + ["Re-KYC due"]), home_branch=branch)
        link(cid, f"seg_{segment.lower()}", "in segment")
        customers.setdefault(segment, []).append(cid)
        return cid

    # loans
    lid = 0
    branch_codes = [b[0] for b in BRANCHES if b[0] != "BR-0001"]
    for p, count in LOAN_MIX.items():
        seg, bench, secured, (lo, hi), stress, has_sector = PRODUCTS[p]
        for _ in range(count):
            lid += 1
            branch = "BR-0001" if p == "corp" else random.choice(
                [*branch_codes, "BR-0118", "BR-0844", "BR-0118", "BR-0844"] if p in ("mfi", "personal", "cards") else branch_codes)
            boost = 2.2 if branch in STRESS_BRANCHES else 1.0
            pool = customers.get(seg, [])
            cust = random.choice(pool) if pool and random.random() < 0.25 else new_customer(seg, branch)
            r = random.random()
            if r < stress * boost * 0.6:
                stage = random.choice([4, 4, 4, 5, 5, 6]) if p in ("cards", "mfi", "personal") else random.choice([4, 4, 5])
            elif r < stress * boost:
                stage = random.choice([1, 1, 2, 2, 3])
            else:
                stage = 0
            (dlo, dhi), slabel, _, ac = STAGES[stage]
            dpd = random.randint(dlo, dhi)
            amount = round(random.uniform(lo, hi), 4)
            id_ = add(f"LN{4800000 + lid * 137:010d}", "loan", f"{pname[p]} {lid:03d}", outstanding_crore=amount, days_past_due=dpd,
                      asset_class=ac, sma_bucket=slabel if stage <= 3 else "NPA", benchmark=bench, secured="Yes" if secured else "No")
            link(id_, f"prod_{p}", "is a")
            link(id_, cust, "borrowed by")
            link(id_, branch, "booked at")
            link(id_, f"st_{slabel.lower().replace('-', '').replace(' ', '')}", "classified as")
            link(id_, f"bm_{bench.lower()}", "priced on")
            if has_sector:
                sec = random.choice(SECTORS)
                link(id_, f"sec_{sec.lower().replace(' ', '_')}", "in sector")
            if secured and (p in ("msme", "corp", "agri") or random.random() < 0.3):
                kind = {"home": "Residential property", "vehicle": "Vehicle hypothecation", "agri": "Gold ornaments" if random.random() < 0.5 else "Agricultural land",
                        "msme": "Stock and receivables", "corp": "Plant and machinery"}[p]
                cid = add(f"COL{lid:04d}", "collateral", kind, realisable_value_crore=round(amount * random.uniform(1.1, 1.8), 4))
                link(id_, cid, "secured by")
    # corporate borrowers in groups
    for i, cid in enumerate(customers.get("Corporate", [])):
        link(cid, GROUPS[i % len(GROUPS)][0], "part of")

    # deposit accounts: mostly existing customers, some deposit-only customers
    for k in range(70):
        seg = random.choice(["Retail"] * 6 + ["MSME", "Corporate", "Agriculture"])
        pool = customers.get(seg, [])
        cust = random.choice(pool) if pool and random.random() < 0.6 else new_customer(seg, random.choice(branch_codes))
        # companies cannot hold savings accounts in India: current accounts and term deposits only
        t = random.choice(["CURRENT"] * 3 + ["TERM"] * 2) if seg in ("MSME", "Corporate") else random.choice(["SAVINGS"] * 5 + ["CURRENT"] + ["TERM"] * 3)
        bal = round(random.uniform(0.0005, 0.05) if seg in ("Retail", "Agriculture") else random.uniform(0.2, 25), 4)
        aid = add(f"{50100000000000 + k * 7919}", "deposit_account", f"{t.title()} {k + 1:03d}", balance_crore=bal, deposit_type=t,
                  insured="Yes" if bal <= 0.05 else "Partly")
        link(aid, cust, "held by")
        link(aid, f"dt_{t.lower()}", "is a")
        link(aid, next(n["attrs"]["home_branch"] for n in nodes if n["id"] == cust), "booked at")

    # entity resolution examples shown in the Populate step: raw identifiers that resolve to one customer
    sample = random.sample([n for n in nodes if n["cls"] in ("customer", "legal_entity")], 5)
    resolution = [{"to": n["id"], "label": n["label"], "raw": [n["id"], n["id"].replace("CIF", "").lstrip("0"), n["id"].replace("CIF", "CIF-"),
                                                                 n["id"].lower()][: random.choice([2, 3, 4])]} for n in sample]
    raw_ids = sum(len(r["raw"]) for r in resolution) + len([n for n in nodes if n["cls"] in ("customer", "legal_entity")]) - len(resolution)

    ids = {n["id"] for n in nodes}
    assert all(e["s"] in ids and e["t"] in ids for e in edges), "an edge points at a missing record"
    out = {"note": "Synthetic account-level sample. Not real data.", "nodes": nodes, "edges": edges, "resolution": resolution,
           "rawCustomerIds": raw_ids}
    path = ROOT / "docs/data/instances.json"
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    by = {}
    for n in nodes:
        by[n["cls"]] = by.get(n["cls"], 0) + 1
    npa = sum(1 for n in nodes if n["cls"] == "loan" and n["attrs"]["sma_bucket"] == "NPA")
    print(f"wrote {path.relative_to(ROOT)}: {len(nodes)} records, {len(edges)} links, {npa} NPA loans; {by}")


if __name__ == "__main__":
    main()
