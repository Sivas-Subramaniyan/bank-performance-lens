# Bank Performance Lens

A guided, six-step walkthrough that shows how a shared ontology turns a bank's messy source systems into performance answers that show their working. Built for presenting to senior stakeholders at an Indian bank.

**Live app:** https://sivas-subramaniyan.github.io/bank-performance-lens/

Everything in the app is synthetic. "Udaya Bank" does not exist and no real bank's data is used.

## The walkthrough

| Step | What the audience sees |
|---|---|
| 1. Collect | Seven source systems with 81 messy columns and 424 sample rows, and three teams giving three different NPA ratios |
| 2. Define | Each column mapped to one approved definition (RBI's where RBI has one); the three answers become one |
| 3. Populate | The ontology filled in: 342 sample records (loans, customers, deposits, collateral, branches) load in five stages, are typed with ontology classes and linked, then 7,920 monthly values and RBI limits are attached. The result is an explorable graph of about 390 nodes |
| 4. Connect | The ontology as a graph: headline metrics in the centre, drivers around them, RBI limits attached |
| 5. Ask | A scorecard and plain-English questions. Each answer comes with exact drivers, a product split, causes tested against the data, and a reasoning trace |
| 6. Simulate | Six levers (repo rate, CASA share, loan growth, deposit growth, slippage ratio, costs) carried through to margin, asset quality, capital and liquidity |

Populate graph: chips hide or show groups (customers, loans, deposits, data points…); Highlight traces NPA loans, early stress, unsecured loans or the data points; click a branch, product or segment for a summary of its loans and NPAs; drag to pull nodes out and double-click to isolate one.

Tooltips: hover the small "i" on any card, or any dotted-underlined metric name, for its definition, formula, latest value and source. In the knowledge graph, drag a node to pull it out (it stays where dropped), double-click a node or use "Isolate selected" to see only its neighbourhood (1 or 2 steps), and use "Release pinned", "Fit to view" or "Reset layout" to tidy up.

Presenter aids (no button on screen): press **N** for a small corner card with a three-line talk track (say, show, land), or **P** to open the notes in a separate window you keep on your own screen; arrow keys in that window drive the deck. The left and right arrow keys move between steps. The shortcuts are also listed under Settings. Detail sits behind dropdowns so each screen reads at a glance.

## How it works

- `docs/` is the app: static HTML, CSS and JavaScript, served by GitHub Pages. There is no server and no build step.
- `docs/js/engine.js` is the calculator. It knows no banking: it reads every formula, limit and causal link from `docs/data/ontology.json` and evaluates them over `docs/data/bank.json`.
- "Why did X move?" is answered by changing each formula input from one period to the next, one at a time (net interest margin uses the rate and mix method). Causes are the ontology's `INFLUENCES` links, each tested against the data.
- Simulation shocks a few primary inputs with stated pass-through assumptions, then re-runs every formula. The assumptions are listed in the app under "Method".

## Gemini (optional)

Questions work without a key: the built-in engine handles the suggested questions and simple typed ones. To ask anything in your own words, open **Settings** in the app and paste a Gemini API key. Gemini reads the question and writes the summary; every number still comes from the engine. The key is stored only in your browser and is sent only to Google.

## Run and regenerate

```
python -m http.server 5197 --directory docs      # then open http://localhost:5197
python build.py                                  # validate the ontology, regenerate SQL and docs/data/ontology.json
python tools/generate_bank.py                    # regenerate the synthetic bank (24 months, 106 primary inputs)
python tools/generate_instances.py               # regenerate the account-level sample for the Populate step
python tools/generate_sources.py                 # regenerate the messy source rows (built from the instances and the bank data)
node tools/check.mjs                             # engine checks: ranges, identities, simulation
```

The synthetic bank has three stories built in so the app has something to find: repo rate cuts compressing margin, stress in unsecured retail and microfinance, and loans outgrowing deposits.

## What is not verified

- Free-text questions through Gemini were tested with a stubbed response, not a real key.
- Nothing has been run in Snowflake (see below).
- 31 RBI items, including the capital minimums, were not read from RBI's own text (see below).
- The causal links are hypotheses. The app tests their direction on synthetic data, which proves the mechanism works, not that the links hold at a real bank.

---

# The ontology behind it

Shaped like Snowflake's Business Ontology (domains, nodes, relationships, representations), using RBI's definitions where RBI has one, plus a driver graph for root-cause analysis and forecasting. Version 0.1.0, built 2026-11-29.

## The four layers

| Layer | Holds | Count | Where it lives |
|---|---|---|---|
| 0. Physical base | Month-end tables | 14 tables | `ontology/bindings.yaml` → `snowflake/01_base_schema.sql` |
| 1. Concepts | Entities, dimensions, RBI terms and policies | 68 nodes | `ontology/domains/*.yaml` |
| 2. Metrics | Headline, driver, component, operational, external | 202 nodes | `ontology/domains/*.yaml` → `snowflake/02_semantic_view.sql` |
| 3. Driver graph | Formula, causal, leading-indicator and RBI-limit links | 448 edges | `ontology/domains/*.yaml` |

The ontology is the dictionary. The Semantic View is the calculator. Nothing in Layers 1 to 3 computes a number.

Metric tiers: 10 headline (L0), 67 driver (L1), 103 component (L2), 14 operational (L3), 8 external (X).

## Files

```
ontology/
  meta.yaml                  domains, tiers, edge types, RBI source registry, FIBO prefixes
  domains/*.yaml             SOURCE OF TRUTH: nodes and edges, one file per domain (9)
  bindings.yaml              SOURCE OF TRUTH: tables, columns, and which column each atomic metric reads
  bian_service_domains.txt   BIAN names used, checked against BIAN's public repository
build.py                     validates, then generates everything below
snowflake/01_base_schema.sql      generated: CREATE TABLE for the 14 tables
snowflake/02_semantic_view.sql    generated: IN_BANK_SV, one metric per ontology metric
snowflake/03_ontology_install.sql generated: loads the ontology into Snowflake Business Ontology
export/in_bank.ossie.yaml         generated: Apache Ossie export, FIBO IRIs attached (experimental)
build/ontology.json               generated: data for the explorer
explorer.html                     a plain browser for the ontology
docs/                             the Performance Lens app (GitHub Pages)
tools/                            synthetic data generators and engine checks
validation/sample_bank.yaml       real figures for the formula check
```

Edit only the two sources of truth. Then run:

```
python build.py
python build.py --check validation/sample_bank.yaml
```

To view the plain ontology explorer: `python -m http.server 5197`, then open `http://localhost:5197/explorer.html`.

## How a node is written

```yaml
- id: gnpa_ratio
  name: Gross NPA Ratio
  kind: metric            # entity | dimension | term | policy | metric
  tier: L0                # L0 headline, L1 driver, L2 component, L3 operational, X external
  nature: ratio           # flow | stock | average | ratio | rate  -> sets additivity
  unit: percent           # ratios are stored as fractions
  direction: lower_is_better
  formula: gross_npa / gross_advances     # ids of other metrics; build.py turns these into DERIVES edges and SQL
  definition: ...
  synonyms: [GNPA %, Gross NPA %]
  dims: [customer_segment, product, sector, geography]
  equivalents:            # other frameworks, never the definition
    - {framework: EBA, concept: NPL ratio / NPE ratio, match: differs, why: "..."}
  source: {ref: iracp_2025, para: "42", verified: rbi_text}
```

Optional fields: `fibo` (a FIBO class), `bian` (a BIAN service domain, required on L3 metrics), `measures` (an entity), `neg` (formula inputs that lower the metric), `binds` (table or column for non-metric nodes).

## Edge types

| Type | Snowflake-native | Written as | Use |
|---|---|---|---|
| `DERIVES` | yes | generated from `formula`, or explicit for definitions | Exact inputs. Root-cause analysis walks these first. |
| `MEASURES`, `CLASSIFIES`, `SCOPES`, `IDENTIFIED_BY` | yes | `measures:` or explicit | Structure |
| `DECOMPOSES_INTO` | no (CUSTOM) | generated from `dims` | An additive metric splits by a dimension |
| `INFLUENCES` | no (CUSTOM) | explicit, with `sign`, `lag_months`, `mechanism`, `evidence` | Causal links for hypotheses and forecasting |
| `LEADING_INDICATOR_OF` | no (CUSTOM) | explicit, with `lead_months` | Early warning |
| `CONSTRAINS` | no (CUSTOM) | explicit, with `operator`, `threshold` | An RBI policy limits a metric |

`evidence: rule` means the link follows from an accounting or regulatory rule. `evidence: hypothesis` means it is expected but not measured on any bank's data.

## What build.py checks

The build fails unless all of these hold:

- Ids are unique; every edge endpoint exists; edge types and their required fields are present
- Every formula parses, and every name in it is a metric
- `DERIVES` edges form no cycle
- Every atomic metric is bound to a real column, and every binding is used
- Every headline metric resolves to bound atomic leaves
- No column shares a name with a different metric on the same table (Snowflake would resolve the name to the metric)
- Every RBI-sourced node has a URL and an as-of date
- Every L3 metric has a BIAN service domain from the checked list
- Every `equivalents` entry says `same` or `differs`, with a reason when it differs

## How much is verified

| Status | Nodes | Meaning |
|---|---|---|
| `rbi_text` | 45 | Read in RBI's own published text on 2026-11-29 |
| `secondary` | 28 | Confirmed only through a search summary or commentary |
| `unverified` | 31 | Attributed to RBI but written from general knowledge. Check before use. |
| `practice` | 166 | Market convention; RBI does not define it (most ratios and all atomic measures) |

Read from RBI text: NPA triggers, overdue, out of order, sub-standard, doubtful and loss assets, provisioning rates, upgradation, PCR definition, priority sector targets and categories, ANBC, the PCA threshold matrix, large exposure limits.

**Not read from RBI text, because the PDFs sit behind a captcha:** the capital minimums (CET1 5.5%, Tier 1 7%, CRAR 9%, buffer 2.5%), the NSFR minimum, CRR and SLR definitions. The SMA day buckets and the LCR rule changes come from secondary sources. `capital_minimums` and `nsfr_requirement` are left in draft in the Snowflake install script for this reason.

Two dated rule changes are encoded: the extra 2.5% LCR run-off on digitally enabled retail deposits (from 1 April 2026), and the Expected Credit Loss framework (from 1 April 2027).

FIBO classes were checked against the FIBO source files on GitHub. Only 13 nodes carry a FIBO IRI, because FIBO has no classes for bank performance metrics.

## Formula check against a real bank

`validation/sample_bank.yaml` holds HDFC Bank's Q2 FY27 standalone figures, taken from press coverage (the bank's own filing could not be fetched).

| Metric | Computed | Reported | Result |
|---|---|---|---|
| Net total income (Rs crore) | 48,449 | 48,450 | Pass |
| Cost-to-income | 39.15% | 39.1% | Pass |
| Gross NPA ratio | 1.11% | 1.11% | Pass |
| Net NPA ratio | 0.37% | 0.37% | Pass |
| Credit cost | 0.45% | 0.44% | Pass |
| NIM, CASA ratio, CRAR | not computed | 3.32%, 31.6%, 18.9% | Inputs not published in the sources used |

## Snowflake: what is and isn't tested

Nothing has been run in Snowflake. There was no Snowflake connection for this build.

- `01_base_schema.sql` and `02_semantic_view.sql` use generally available features and should run on any standard account. The Semantic View was written against the `CREATE SEMANTIC VIEW` reference and its validation rules.
- `03_ontology_install.sql` needs Business Ontology, which is in private preview. Its calls match Snowflake's own bank demo (`bank-ontology-demo`, November 2026): a pre-flight check, `formula` and `formulaSource` on every metric, short labels on CUSTOM relationships, `entityQualifier` on table-level metric bindings, `objectName` on table bindings, descriptions within 280 characters, and a read-back at the end. One thing is still unconfirmed: the demo only uses the ENTITY, TERM and METRIC kinds, while our dimension and policy nodes use the DIMENSION and POLICY kinds that Snowflake's guide lists.
- Balances use `NON ADDITIVE BY` a month-end dimension. Flows are annualised as `x * 12 / months in the query window`, so ratios are correct at month, quarter or year grain.
- Year-on-year growth uses a stored year-ago column. Replace it with a `LAG` window metric once tested.

## Known simplifications

- Net NPA is gross NPA less provisions held. RBI's full computation also deducts interest suspense, DICGC/ECGC claims and some floating provisions.
- Gross NPA is computed from its movement (opening + slippages − upgrades − recoveries − write-offs). Reconcile it to the stock of NPA-classified loan positions when data is loaded.
- Credit cost uses NPA provisions. Some banks use total provisions.
- The Ossie export targets a draft spec (0.3.0.dev0) that forbids metric-to-metric references, so derived ratios carry Snowflake expressions and are not portable yet.

## Next steps

1. Confirm the 31 unverified RBI items, starting with the capital minimums.
2. Run the three SQL files in Snowflake and fix what the preview API rejects.
3. Load data. RBI's Database on Indian Economy (DBIE) has bank-wise balance sheet, earnings and asset-quality tables that map to the atomic metrics.
4. Measure the `hypothesis` links on that data and record sign, lag and strength.
5. Add small finance bank and NBFC variants with an `applies_to` flag.
