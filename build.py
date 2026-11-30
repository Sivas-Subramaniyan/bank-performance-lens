"""Validate the ontology and generate every derived file.

    python build.py                                   validate + generate
    python build.py --check validation/sample_bank.yaml   also evaluate the formulas on real figures

Source of truth: ontology/meta.yaml, ontology/domains/*.yaml, ontology/bindings.yaml.
Generated:       snowflake/*.sql, export/in_bank.ossie.yaml, build/ontology.json (read by explorer.html)
"""
import ast
import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).parent
KINDS = {"entity", "dimension", "term", "policy", "metric"}
VERIFIED = {"rbi_text", "secondary", "unverified", "practice"}
AUDIENCE = {"L0": ["investor", "internal"], "L1": ["investor", "internal"], "L2": ["internal"],
            "L3": ["internal"], "X": ["investor", "internal"]}
EDGE_FIELDS = {"INFLUENCES": ["sign", "lag_months", "mechanism", "evidence"],
               "LEADING_INDICATOR_OF": ["lead_months"], "CONSTRAINS": ["operator", "threshold"]}


def read(path):
    return yaml.safe_load((ROOT / path).read_text(encoding="utf-8"))


def write(path, text):
    p = ROOT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8", newline="\n")
    print(f"  wrote {path}")


def formula_names(formula):
    """Metric ids a formula refers to, in order, without the helper function names."""
    seen = []
    for n in ast.walk(ast.parse(formula, mode="eval")):
        if isinstance(n, ast.Name) and n.id != "annualise" and n.id not in seen:
            seen.append(n.id)
    return seen


# ------------------------------------------------------------------ load + enrich

def load():
    meta, bind = read("ontology/meta.yaml"), read("ontology/bindings.yaml")
    nodes, edges, errors = {}, [], []
    for f in sorted((ROOT / "ontology/domains").glob("*.yaml")):
        d = yaml.safe_load(f.read_text(encoding="utf-8"))
        for n in d["nodes"]:
            if n["id"] in nodes:
                errors.append(f"duplicate id {n['id']}")
            n["domain"] = d["domain"]
            nodes[n["id"]] = n
        edges += [dict(e, origin="explicit") for e in d.get("edges", [])]
    return meta, bind, nodes, edges, errors


def enrich(meta, bind, nodes, edges, errors):
    err = errors.append
    bian_ok = {l.strip() for l in (ROOT / "ontology/bian_service_domains.txt").read_text().splitlines()
               if l.strip() and not l.startswith("#")}
    table_cols = {t["table"]: set(t["columns"]) for t in bind["tables"].values()}
    alias_cols = {a: set(t["columns"]) for a, t in bind["tables"].items()}

    for i, n in nodes.items():
        if not re.fullmatch(r"[a-z][a-z0-9_]*", i):
            err(f"{i}: id must be snake_case")
        if n.get("kind") not in KINDS:
            err(f"{i}: unknown kind {n.get('kind')}")
        if n["domain"] not in meta["domains"]:
            err(f"{i}: unknown domain {n['domain']}")
        if not n.get("definition"):
            err(f"{i}: missing definition")
        n["layer"] = 2 if n["kind"] == "metric" else 1
        n["jurisdiction"] = meta["jurisdiction"]

        src = n.get("source") or {}
        if src.get("ref") not in meta["sources"]:
            err(f"{i}: unknown source ref {src.get('ref')}")
            continue
        if src["ref"] == "practice":
            src["verified"] = "practice"      # a market convention: there is no regulatory text to verify against
        if src.get("verified") not in VERIFIED:
            err(f"{i}: source.verified must be one of {sorted(VERIFIED)}")
        n["source"] = {**meta["sources"][src["ref"]], **src}
        if n["source"]["authority"] == "RBI" and not (n["source"].get("url") and n["source"].get("as_of")):
            err(f"{i}: RBI source needs url and as_of")
        n["source"]["as_of"] = str(n["source"]["as_of"])

        if n.get("fibo"):
            prefix, _, local = n["fibo"].partition(":")
            if prefix not in meta["prefixes"]:
                err(f"{i}: unknown FIBO prefix {prefix}")
            else:
                n["fibo_iri"] = meta["prefixes"][prefix] + local
        if n.get("bian") and n["bian"] not in bian_ok:
            err(f"{i}: BIAN service domain {n['bian']} is not in bian_service_domains.txt")
        for eq in n.get("equivalents", []):
            if eq.get("match") not in ("same", "differs") or (eq["match"] == "differs" and not eq.get("why")):
                err(f"{i}: equivalent {eq.get('framework')} needs match same|differs, and why when it differs")

        if n["kind"] == "metric":
            for field in ("tier", "nature", "unit"):
                if not n.get(field):
                    err(f"{i}: metric missing {field}")
            if n.get("tier") not in meta["tiers"] or n.get("nature") not in meta["natures"]:
                err(f"{i}: bad tier or nature")
                continue
            n["additivity"] = meta["natures"][n["nature"]]
            n.setdefault("audience", AUDIENCE[n["tier"]])
            n["atomic"] = "formula" not in n
            if n["tier"] == "L3" and not n.get("bian"):
                err(f"{i}: L3 metric needs a bian service domain")
            for d in n.get("dims", []):
                if nodes.get(d, {}).get("kind") != "dimension":
                    err(f"{i}: dims entry {d} is not a dimension node")
            if n.get("measures") and nodes.get(n["measures"], {}).get("kind") != "entity":
                err(f"{i}: measures {n['measures']} is not an entity node")
        else:
            if "tier" in n or "formula" in n:
                err(f"{i}: only metrics carry tier or formula")
            if n.get("binds"):
                table, _, col = n["binds"].partition(".")
                if table not in table_cols or (col and col not in table_cols[table]):
                    err(f"{i}: binds {n['binds']} is not in bindings.yaml")

    # generated edges: formula inputs, measured entity, dimension splits
    for i, n in nodes.items():
        if n["kind"] != "metric":
            continue
        if not n["atomic"]:
            try:
                names = formula_names(n["formula"])
            except SyntaxError as e:
                err(f"{i}: formula does not parse: {e}")
                continue
            for bad in set(n.get("neg", [])) - set(names):
                err(f"{i}: neg entry {bad} is not in the formula")
            for name in names:
                if nodes.get(name, {}).get("kind") != "metric":
                    err(f"{i}: formula refers to {name}, which is not a metric")
                edges.append({"from": name, "to": i, "type": "DERIVES", "origin": "formula",
                              "sign": "-" if name in n.get("neg", []) else "+"})
        if n.get("measures"):
            edges.append({"from": i, "to": n["measures"], "type": "MEASURES", "origin": "measures"})
        if n["nature"] in ("flow", "stock"):
            for d in n.get("dims", []):
                edges.append({"from": i, "to": d, "type": "DECOMPOSES_INTO", "origin": "dims", "by": d})

    for e in edges:
        tag = f"edge {e.get('from')} -> {e.get('to')} ({e.get('type')})"
        if e.get("from") not in nodes or e.get("to") not in nodes:
            err(f"{tag}: endpoint is not a node")
        if e.get("type") not in meta["edge_types"]:
            err(f"{tag}: unknown type")
        for field in EDGE_FIELDS.get(e.get("type"), []):
            if e.get(field) in (None, ""):
                err(f"{tag}: missing {field}")

    # DERIVES must be acyclic
    inputs = {}
    for e in edges:
        if e["type"] == "DERIVES":
            inputs.setdefault(e["to"], []).append(e["from"])
    state = {}

    def visit(i, path):
        if state.get(i) == "done":
            return
        if state.get(i) == "open":
            err("DERIVES cycle: " + " -> ".join(path + [i]))
            return
        state[i] = "open"
        for j in inputs.get(i, []):
            visit(j, path + [i])
        state[i] = "done"

    for i in nodes:
        visit(i, [])

    # bindings: every atomic metric is bound, every binding is used and points at a real column
    atomic = {i for i, n in nodes.items() if n["kind"] == "metric" and n.get("atomic")}
    for i in sorted(atomic - set(bind["metrics"])):
        err(f"{i}: atomic metric has no entry in bindings.yaml")
    for i in sorted(set(bind["metrics"]) - atomic):
        err(f"bindings.yaml: {i} is not an atomic metric")
    for i, b in bind["metrics"].items():
        alias, col, where = b[0], b[1], (b[2] if len(b) > 2 else "")
        if alias not in alias_cols or col not in alias_cols[alias]:
            err(f"bindings.yaml: {i} -> {alias}.{col} does not exist")
        for a, c in re.findall(r"\b([a-z]+)\.([A-Z0-9_]+)\b", where or ""):
            if a != alias or c not in alias_cols.get(a, ()):
                err(f"bindings.yaml: {i} filter uses {a}.{c}, which does not exist on {alias}")
    # Snowflake resolves a name to a semantic expression before a column, except inside that expression's own
    # definition. So a column may share a name only with the metric that reads it.
    metric_names = {(b[0], i.upper()): i for i, b in bind["metrics"].items()}
    for i, b in bind["metrics"].items():
        used = {(b[0], b[1])} | set(re.findall(r"\b([a-z]+)\.([A-Z0-9_]+)\b", b[2] if len(b) > 2 else ""))
        for key in used:
            if metric_names.get(key, i) != i:
                err(f"bindings.yaml: {i} reads column {key[0]}.{key[1]}, which Snowflake would resolve to the metric of that name; rename the column")
    for a, t in bind["tables"].items():
        for col, target in t.get("references", {}).items():
            if col not in t["columns"] or target not in bind["tables"]:
                err(f"bindings.yaml: {a}.{col} references {target}: not found")

    # every headline metric must resolve to bound atomic leaves
    def leaves(i):
        n = nodes[i]
        return {i} if n.get("atomic", True) else set().union(*(leaves(j) for j in formula_names(n["formula"])))

    if not errors:
        for i, n in nodes.items():
            if n.get("tier") == "L0":
                for leaf in leaves(i) - set(bind["metrics"]):
                    err(f"{i}: leaf {leaf} is not bound to a table")
    return errors


# ------------------------------------------------------------------ SQL generation

def q(s):
    return "'" + str(s).replace("'", "''") + "'"


def first_sentence(text, limit=240):
    s = re.split(r"(?<=[.!?])\s", " ".join(str(text).split()))[0]
    return s if len(s) <= limit else s[: limit - 1] + "…"


def base_schema(meta, bind):
    db, schema = meta["base_schema"].split(".")
    out = ["-- GENERATED by build.py from ontology/bindings.yaml. Do not edit by hand.",
           "-- Layer 0: the physical base. Amounts are INR crore. Runs on any standard Snowflake account.",
           f"CREATE DATABASE IF NOT EXISTS {db};", f"CREATE SCHEMA IF NOT EXISTS {db}.{schema};",
           f"CREATE SCHEMA IF NOT EXISTS {db}.SEMANTIC;", ""]
    types = {"NUMBER": "NUMBER(38,4)", "VARCHAR": "VARCHAR", "DATE": "DATE", "BOOLEAN": "BOOLEAN"}
    for t in bind["tables"].values():
        cols = [f"  {c} {types[v[0]]} COMMENT {q(v[1])}" for c, v in t["columns"].items()]
        cols.append(f"  PRIMARY KEY ({', '.join(t['primary_key'])})")
        out += [f"CREATE TABLE IF NOT EXISTS {meta['base_schema']}.{t['table']} (", ",\n".join(cols),
                f") COMMENT = {q(t['comment'])};", ""]
    return "\n".join(out)


def metric_sql(meta, bind, nodes):
    """Return {id: (qualified name, clause, expression)} for every metric, plus the helper month counters."""
    b = bind["metrics"]

    def ref(i):
        return f"{b[i][0]}.{i.upper()}" if nodes[i]["atomic"] else i.upper()

    def flow_alias(tree):
        """Table whose month count annualises this expression: the first flow leaf, else the first leaf."""
        found = []

        def walk(i):
            n = nodes[i]
            if n["atomic"]:
                found.append(i)
            else:
                for j in formula_names(n["formula"]):
                    walk(j)

        for name in [x.id for x in ast.walk(tree) if isinstance(x, ast.Name) and x.id != "annualise"]:
            walk(name)
        flows = [i for i in found if nodes[i]["nature"] == "flow"]
        return b[(flows or found)[0]][0]

    used_months = set()

    def to_sql(t):
        if isinstance(t, ast.BinOp):
            l, r = to_sql(t.left), to_sql(t.right)
            if isinstance(t.op, ast.Div):
                return f"({l} / NULLIF({r}, 0))"
            op = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*"}[type(t.op)]
            return f"({l} {op} {r})"
        if isinstance(t, ast.Name):
            return ref(t.id)
        if isinstance(t, ast.Constant):
            return repr(t.value)
        if isinstance(t, ast.Call) and t.func.id == "annualise":
            alias = flow_alias(t.args[0])
            used_months.add(alias)
            return f"({to_sql(t.args[0])} * 12 / NULLIF({alias}.MONTHS_IN_PERIOD, 0))"
        raise ValueError(f"unsupported formula element: {ast.dump(t)}")

    out = {}
    for i, n in nodes.items():
        if n["kind"] != "metric":
            continue
        if n["atomic"]:
            alias, col = b[i][0], b[i][1]
            where = b[i][2] if len(b[i]) > 2 else ""
            opening = len(b[i]) > 3 and b[i][3] == "opening"
            x = f"{alias}.{col}"
            if where:
                x = f"CASE WHEN {where} THEN {x} ELSE 0 END"
            clause = ""
            if n["nature"] == "flow":
                expr = f"SUM({x})"
            elif n["nature"] == "average":
                expr = f"SUM({x}) / NULLIF(COUNT(DISTINCT {alias}.MONTH_END_DATE), 0)"
            else:
                agg = "SUM" if n["nature"] == "stock" else "AVG"
                expr = f"{agg}({x})"
                clause = f" NON ADDITIVE BY ({alias}.MONTH_END{' DESC' if opening else ''})"
            out[i] = (f"{alias}.{i.upper()}", clause, expr)
        else:
            out[i] = (i.upper(), "", to_sql(ast.parse(n["formula"], mode="eval").body))
    return out, sorted(used_months)


def semantic_view(meta, bind, nodes, msql, month_aliases):
    base, tables = meta["base_schema"], bind["tables"]
    facts = [a for a, t in tables.items() if "MONTH_END_DATE" in t["columns"] and a != "calendar"]
    tbl = [f"    {a} AS {base}.{t['table']} PRIMARY KEY ({', '.join(t['primary_key'])}) COMMENT = {q(t['comment'])}"
           for a, t in tables.items()]
    rel = [f"    {a}_to_{target} AS {a} ({col}) REFERENCES {target}"
           for a, t in tables.items() for col, target in t.get("references", {}).items()]
    by_table = {t["table"]: a for a, t in tables.items()}
    dim = []
    for i, n in nodes.items():
        if n["kind"] == "dimension" and "." in n.get("binds", ""):
            table, col = n["binds"].split(".")
            syn = f" WITH SYNONYMS = ({', '.join(q(s) for s in n['synonyms'])})" if n.get("synonyms") else ""
            dim.append(f"    {by_table[table]}.{i.upper()} AS {by_table[table]}.{col}{syn} COMMENT = {q(first_sentence(n['definition']))}")
    dim += [f"    {a}.{name} AS {a}.{col}" for a, name, col in bind["extra_dimensions"]]
    dim += [f"    {a}.MONTH_END AS {a}.MONTH_END_DATE COMMENT = 'Month end of the {tables[a]['table']} row; used for non-additive balances'"
            for a in facts]
    met = [f"    {a}.MONTHS_IN_PERIOD AS COUNT(DISTINCT {a}.MONTH_END_DATE) COMMENT = 'Number of months in the query window; used to annualise flows'"
           for a in month_aliases]
    for atomic in (True, False):
        met.append(f"    -- {'atomic metrics (Layer 2 components, read from tables)' if atomic else 'derived metrics (formulas from the ontology)'}")
        for i, (name, clause, expr) in msql.items():
            n = nodes[i]
            if n["atomic"] != atomic:
                continue
            syn = f" WITH SYNONYMS = ({', '.join(q(s) for s in n['synonyms'])})" if n.get("synonyms") else ""
            met.append(f"    {name}{clause} AS {expr}{syn} COMMENT = {q(first_sentence(n['definition']))}")
    met = [m if m.lstrip().startswith("--") else m + "," for m in met]
    last = max(k for k, m in enumerate(met) if not m.lstrip().startswith("--"))
    met[last] = met[last].rstrip(",")
    return "\n".join([
        "-- GENERATED by build.py from the ontology. Do not edit by hand.",
        "-- The calculator: one Semantic View metric per ontology metric. Runs on a standard Snowflake account.",
        "-- UNTESTED: written against the CREATE SEMANTIC VIEW reference (read 2026-11-29); not run in Snowflake.",
        "-- Ratios are fractions. annualise(x) is x * 12 / months in the query window.",
        f"CREATE OR REPLACE SEMANTIC VIEW {meta['semantic_view']}",
        "  TABLES (", ",\n".join(tbl), "  )",
        "  RELATIONSHIPS (", ",\n".join(rel), "  )",
        "  DIMENSIONS (", ",\n".join(dim), "  )",
        "  METRICS (", "\n".join(met), "  )",
        f"  COMMENT = {q(meta['name'] + ' v' + str(meta['version']) + '. ' + meta['applies_to'])};", ""])


def edge_label(e):
    """Short verb phrases, as in Snowflake's own demo ('holds', 'manages'); the full detail stays in the YAML."""
    if e["type"] == "INFLUENCES":
        return f"influences ({e['sign']}, {e['lag_months']} months)"
    if e["type"] == "LEADING_INDICATOR_OF":
        return f"leads by {e['lead_months']} months"
    if e["type"] == "CONSTRAINS":
        return f"limits ({e['operator']} {e['threshold']})"
    if e["type"] == "DECOMPOSES_INTO":
        return "splits by"
    return ""


DESC_MAX = 280   # Snowflake's demo cuts long descriptions at 280 characters plus an ellipsis; we stay inside that


def node_description(n):
    s = n["source"]
    tag = f" [Source: {s['authority']}" + (f" {s['ref']}" if s["ref"] != "practice" else "") + \
          (f", para {s['para']}" if s.get("para") else "") + f"; {s['verified']}]"
    text, room = " ".join(n["definition"].split()), DESC_MAX - len(tag)
    if len(text) > room:      # keep whole sentences where possible; the full text stays in the YAML and the app
        cut = text[:room - 1]
        text = cut[:cut.rfind(". ") + 1] if cut.rfind(". ") > room // 2 else cut.rsplit(" ", 1)[0] + "…"
    return text + tag


def ontology_install(meta, bind, nodes, edges, msql):
    out = ["-- GENERATED by build.py from the ontology. Do not edit by hand.",
           "-- Loads the ontology into Snowflake Business Ontology (Horizon Catalog, private preview).",
           "-- UNTESTED on a live account. The calls match Snowflake's own bank demo (bank-ontology-demo, sql/03_ontology.sql,",
           "-- November 2026): itemKind, formula and formulaSource, CUSTOM labels as the 4th argument, entityQualifier on",
           "-- table-level METRIC bindings, objectName on TABLE bindings, and descriptions within 280 characters.",
           "-- Still to confirm: itemKind DIMENSION and POLICY. Snowflake's guide lists both kinds, but its demo only uses",
           "-- ENTITY, TERM and METRIC. If either is rejected, change the kind to TERM in build.py.",
           "-- Policy nodes whose figures were not read from RBI text are left in DRAFT, so they are not served to AI.",
           "-- Run 01_base_schema.sql and 02_semantic_view.sql first, in one session, as a role that can create domains.", ""]
    names = ", ".join(q(d["name"]) for d in meta["domains"].values())
    out += ["-- 0. Pre-flight: Business Ontology must be enabled and the domain names free (domains are account-wide).",
            "EXECUTE IMMEDIATE $$", "DECLARE", "  clash VARCHAR;",
            "  not_enabled EXCEPTION (-20001, 'Business Ontology is not enabled on this account (private preview).');",
            "  domain_exists EXCEPTION (-20002, 'A domain this script creates already exists. Remove it or rename the domains in ontology/meta.yaml.');",
            "BEGIN", "  BEGIN",
            "    SELECT LISTAGG(d.value:name::VARCHAR, ', ') INTO :clash",
            "      FROM TABLE(FLATTEN(INPUT => PARSE_JSON(SYSTEM$GET_GLOSSARY_SUMMARY()):domains)) d",
            f"     WHERE d.value:name::VARCHAR IN ({names});",
            "  EXCEPTION WHEN OTHER THEN RAISE not_enabled;", "  END;",
            "  IF (clash IS NOT NULL AND clash <> '') THEN RAISE domain_exists; END IF;",
            "  RETURN 'Pre-flight passed';", "END;", "$$;", "", "-- 1. Domains"]
    for key, d in meta["domains"].items():
        desc = f"{d['name']}. Steward: {d['steward']}. [{meta['name']} v{meta['version']}]"
        out.append(f"SET d_{key} = (SELECT PARSE_JSON(SYSTEM$CREATE_GLOSSARY_DOMAIN({q(d['name'])}, {q(desc)})):domainId::STRING);")
    out += ["", "-- 2. Nodes (drafted, then approved: the steward step)"]
    drafts = []
    for i, n in nodes.items():
        s = n["source"]
        term = {"name": n["name"], "domainName": meta["domains"][n["domain"]]["name"], "itemKind": n["kind"].upper(),
                "description": node_description(n), "synonyms": n.get("synonyms", []), "sourceType": "MANUAL"}
        if n["kind"] == "metric":   # every metric records its formula and where it is computed, as in Snowflake's demo
            term["formula"] = n["formula"] if n.get("formula") else msql[i][2]
            term["formulaSource"] = meta["semantic_view"]
        out.append(f"SET t_{i} = (SELECT PARSE_JSON(SYSTEM$DRAFT_GLOSSARY_TERM($${json.dumps(term, ensure_ascii=False)}$$)):termId::STRING);")
        if n["kind"] == "policy" and s["verified"] == "unverified":
            drafts.append(n["name"])
        else:
            out.append(f"SELECT SYSTEM$APPROVE_GLOSSARY_TERM($t_{i});")
    out += ["", f"-- Left in draft ({len(drafts)}): " + "; ".join(drafts), "", "-- 3. Relationships"]
    for e in edges:
        native = meta["edge_types"][e["type"]]["native"]
        out.append(f"SELECT SYSTEM$CREATE_GLOSSARY_RELATIONSHIP($t_{e['from']}, $t_{e['to']}, "
                   f"{q(e['type'] if native else 'CUSTOM')}, {q('' if native else edge_label(e))}, 'MANUAL');")
    out += ["", "-- 4. Representations: bind each node to the object that implements it"]
    for i, n in nodes.items():
        if n["kind"] == "metric":
            ref = {"refType": "SEMANTIC_VIEW", "fqn": meta["semantic_view"]}
            if n["atomic"]:   # a table-level metric names its logical table, e.g. LOAN.GROSS_ADVANCES
                ref.update(subObjectType="METRIC", entityQualifier=msql[i][0].split(".")[0].upper(), subObjectName=i.upper())
            else:
                ref.update(subObjectType="DERIVED_METRIC", subObjectName=i.upper())
            rel = "RELATED_SEMANTIC_VIEW"
        elif n.get("binds"):
            table, _, col = n["binds"].partition(".")
            ref = {"refType": "COLUMN", "fqn": f"{meta['base_schema']}.{table}", "dimensionName": col} if col else \
                  {"refType": "TABLE", "fqn": f"{meta['base_schema']}.{table}", "objectName": table}
            rel = "DESCRIBES"
        else:
            continue
        out.append(f"SELECT SYSTEM$CREATE_GLOSSARY_ASSOCIATION($t_{i}, $${json.dumps(ref)}$$, {q(rel)}, 'MANUAL');")
    out += ["", "-- 5. Read back: domains, active nodes, drafts, relationships and representations",
            "SELECT SYSTEM$GET_GLOSSARY_SUMMARY();"]
    return "\n".join(out) + "\n"


def ossie_export(meta, bind, nodes, edges, msql):
    datasets = []
    for a, t in bind["tables"].items():
        mets = [{"name": i.upper(), "expression": {"sql": expr.replace(f"{a}.", "source.")},
                 "description": first_sentence(nodes[i]["definition"])}
                for i, (name, clause, expr) in msql.items() if nodes[i]["atomic"] and name.startswith(a + ".")]
        datasets.append({"name": a, "source": f"{meta['base_schema']}.{t['table']}", "primary_key": t["primary_key"],
                         "description": t["comment"],
                         "fields": [{"name": c, "expression": {"sql": c}, "description": v[1],
                                     **({"dimension": {"is_time": True}} if c == "MONTH_END_DATE" else {})}
                                    for c, v in t["columns"].items()],
                         **({"metrics": mets} if mets else {})})
    rels = [{"name": f"{a}_to_{target}", "from": a, "to": target, "from_columns": [col],
             "to_columns": bind["tables"][target]["primary_key"]}
            for a, t in bind["tables"].items() for col, target in t.get("references", {}).items()]
    derived = [{"name": name, "description": first_sentence(nodes[i]["definition"]),
                "expression": {"sql": expr, "dialects": [{"dialect": "SNOWFLAKE", "expression": expr}]}}
               for i, (name, clause, expr) in msql.items() if not nodes[i]["atomic"]]
    concepts = []
    for i, n in nodes.items():
        c = {"concept": n["name"], "type": "EntityType" if n["kind"] == "entity" else "ValueType",
             "description": " ".join(n["definition"].split()),
             "extends": ["Any"] if n["kind"] == "entity" else ["Decimal" if n["kind"] == "metric" else "String"]}
        if n.get("fibo_iri"):
            c["iri"] = n["fibo_iri"]
        c["annotations"] = {k: n[k] for k in ("id", "kind", "tier", "formula", "jurisdiction", "bian") if n.get(k)}
        c["annotations"]["source"] = n["source"]["document"]
        rel = [{"name": f"{e['type'].lower()}_{e['to']}", "roles": [{"concept": nodes[e["to"]]["name"]}],
                "verbalizes": [f"{{{n['name']}}} {e['type'].lower().replace('_', ' ')} {{{nodes[e['to']]['name']}}}"],
                "annotations": {k: v for k, v in e.items() if k not in ("from", "to", "type", "origin")}}
               for e in edges if e["from"] == i]
        if rel:
            c["relationships"] = rel
        concepts.append(c)
    doc = {"version": "0.3.0.dev0", "name": "in_bank", "description": f"{meta['name']} v{meta['version']}",
           "ai_context": "Ratios are fractions. Amounts are INR crore. Definitions follow RBI directions for scheduled commercial banks.",
           "datasets": datasets, "relationships": rels, "metrics": derived,
           "ontology": {"name": "InBankOntology", "prefixes": meta["prefixes"], "ontology": concepts}}
    head = ("# GENERATED by build.py. EXPERIMENTAL export to Apache Ossie (formerly Open Semantic Interchange).\n"
            "# Written against draft spec 0.3.0.dev0, which is mutable and not validated here.\n"
            "# Known gap: the draft forbids metric-to-metric references, so the model-level metrics below\n"
            "# (the derived ratios) carry Snowflake expressions and are not portable yet.\n"
            "# The 'ontology' block follows ontology/ontology.md; 'iri' points at FIBO where a class exists.\n")
    return head + yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=120)


# ------------------------------------------------------------------ formula check on real figures

def check(nodes, path):
    sample = read(path)
    env_inputs, ppy = sample["inputs"], sample["periods_per_year"]
    cache = {}

    def value(i):
        if i in env_inputs:
            return env_inputs[i]
        if i not in cache:
            n = nodes[i]
            if n.get("atomic", True):
                raise KeyError(i)
            names = {j: value(j) for j in formula_names(n["formula"])}
            cache[i] = eval(n["formula"], {"__builtins__": {}}, {**names, "annualise": lambda x: x * ppy})
        return cache[i]

    print(f"\nFormula check: {sample['bank']}, {sample['period']}")
    print(f"  {'metric':<22}{'computed':>12}{'reported':>12}{'diff':>10}  result")
    failed = 0
    for i, r in sample["reported"].items():
        try:
            got = value(i)
        except KeyError as e:
            print(f"  {i:<22}{'-':>12}{r['value']:>12.4f}{'':>10}  SKIP (no input for {e.args[0]})")
            continue
        ok = abs(got - r["value"]) <= r.get("tolerance", 0.0005)
        failed += not ok
        print(f"  {i:<22}{got:>12.4f}{r['value']:>12.4f}{got - r['value']:>10.4f}  {'PASS' if ok else 'FAIL'}"
              + (f"  ({r['note']})" if r.get("note") else ""))
    return failed


# ------------------------------------------------------------------ main

def main():
    meta, bind, nodes, edges, errors = load()
    errors = enrich(meta, bind, nodes, edges, errors)
    if errors:
        print(f"VALIDATION FAILED ({len(errors)}):")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    kinds, tiers, etypes, ver = {}, {}, {}, {}
    for n in nodes.values():
        kinds[n["kind"]] = kinds.get(n["kind"], 0) + 1
        ver[n["source"]["verified"]] = ver.get(n["source"]["verified"], 0) + 1
        if n["kind"] == "metric":
            tiers[n["tier"]] = tiers.get(n["tier"], 0) + 1
    for e in edges:
        etypes[e["type"]] = etypes.get(e["type"], 0) + 1
    print(f"Validation passed: {len(nodes)} nodes, {len(edges)} edges")
    print("  kinds:", kinds, "\n  metric tiers:", tiers, "\n  edges:", etypes, "\n  verified:", ver)

    msql, month_aliases = metric_sql(meta, bind, nodes)
    for i, (name, clause, expr) in msql.items():
        nodes[i]["representation"] = {"semantic_view": meta["semantic_view"], "metric": i.upper(), "sql": expr}
        b = bind["metrics"].get(i)
        if b:   # the app reads these to aggregate months the same way the Semantic View does
            nodes[i]["representation"].update(table=bind["tables"][b[0]]["table"], column=b[1],
                                              opening=len(b) > 3 and b[3] == "opening")
    write("snowflake/01_base_schema.sql", base_schema(meta, bind))
    write("snowflake/02_semantic_view.sql", semantic_view(meta, bind, nodes, msql, month_aliases))
    write("snowflake/03_ontology_install.sql", ontology_install(meta, bind, nodes, edges, msql))
    write("export/in_bank.ossie.yaml", ossie_export(meta, bind, nodes, edges, msql))
    data = {"meta": {k: meta[k] for k in ("name", "version", "jurisdiction", "applies_to", "semantic_view", "units",
                                          "conventions", "layers", "tiers", "edge_types", "domains")},
            "stats": {"nodes": len(nodes), "edges": len(edges), "kinds": kinds, "tiers": tiers,
                      "edge_types": etypes, "verified": ver, "tables": len(bind["tables"])},
            "tables": {t["table"]: {"comment": t["comment"], "columns": len(t["columns"])} for t in bind["tables"].values()},
            "nodes": list(nodes.values()), "edges": edges}
    # one record per line, so the file diffs and reads cleanly; explorer.html fetches it by relative URL
    dump = lambda x: json.dumps(x, ensure_ascii=False, default=str)
    parts = [f'"{k}": {dump(data[k])}' for k in ("meta", "stats", "tables")]
    parts += [f'"{k}": [\n' + ",\n".join(dump(r) for r in data[k]) + "\n]" for k in ("nodes", "edges")]
    for path in ("build/ontology.json", "docs/data/ontology.json"):   # docs/ is the deployed app
        write(path, "{\n" + ",\n".join(parts) + "\n}\n")

    if "--check" in sys.argv:
        failed = check(nodes, sys.argv[sys.argv.index("--check") + 1])
        if failed:
            sys.exit(f"{failed} formula check(s) failed")


if __name__ == "__main__":
    main()
