# CleanTrail — AML Transaction Monitoring & Case Management

Part of the **Aegis Finance Suite** by **Cyberjay** (blue-team / fintech-security portfolio).

> **Sample-vs-live boundary:** everything in this repo is synthetic. Customers,
> transactions, the watchlist, and jurisdiction tiers are invented samples,
> clearly labelled in the UI and data files. There is no live sanctions data,
> no real customer data, and no SAR-filing capability. The narrative generator
> produces a *draft aid for analyst review*, not a filing.

## Problem

Small fintechs and money-service businesses need transaction monitoring but
often start with spreadsheets: alerts with no evidence trail, inconsistent
severity, and case notes that can't be audited. CleanTrail demonstrates the
core loop a monitoring analyst actually uses — deterministic detection rules
with evidence, a severity-ranked alert queue, a case view (timeline,
counterparty network, KYC risk rating), a disposition workflow, and an
exportable case file — in a zero-dependency static app that runs entirely in
the browser, so imported data never leaves the machine.

## Architecture

```
index.html          Responsive dark fintech-SOC UI shell (accessible labels/focus)
assets/style.css    Design system; mobile + desktop breakpoints
assets/app.js       UI logic. Renders ALL user/imported data via textContent /
                    createElement — no HTML-string injection anywhere.
src/engine.js       Pure detection logic (ES module, browser + Node). No DOM,
                    no dependencies, deterministic alert IDs per run.
tests/engine.test.mjs  node:test suite (23 tests)
package.json        type:module + test script (zero dependencies)
samples/            Synthetic sample-data.json + transactions.csv
```

Data flow: transactions + customers (+ watchlist) → `analyzeTransactions()` →
alerts `{id, ruleId, severity, score, customerId, title, evidence}` →
UI queue/case view → disposition (in-memory) → exportable case JSON /
draft narrative.

## Rule catalogue

| Rule | Name | Logic (defaults) | Default severity |
|---|---|---|---|
| CT-001 | Structuring / smurfing | ≥3 tx in 72h, each 80–100% of 10,000 threshold, total ≥ threshold | high (critical if total ≥2× threshold) |
| CT-002 | Rapid pass-through | Debit ≥90% of a credit within 24h, credit ≥5,000 | high (critical ≥98%) |
| CT-003 | Dormant-account burst | ≥5 tx in 48h after ≥90 days inactivity | medium |
| CT-004 | Round-amount pattern | ≥4 multiples of 1,000 (≥1,000) within 30 days | low |
| CT-005 | High-risk corridor | Counterparty country on **sample** tier list; score = tier×20 + amount points | medium–critical by tier |
| CT-006 | Watchlist fuzzy screening | Name similarity ≥0.80 vs **sample** watchlist (Levenshtein + token Jaccard, diacritic-insensitive) | critical |
| CT-007 | Funnel / money-mule pattern | ≥5 distinct payers credit within 7 days and ≥70% of that total leaves in the same window (both legs required; salary from one payer does not fire) | high (critical ≥90% out) |

Customer risk rating scores KYC factors (sample country tier, PEP, adverse
media, cash-intensive occupation, opaque entity, expected volume, account
age, unverified source of funds) to 0–100 → Low/Medium/High/Critical with a
suggested review cadence (36/24/12/6 months).

## Demo walkthrough (real output)

Run the engine on the bundled synthetic sample (19 transactions, 4 customers):

```bash
node -e 'import("./src/engine.js").then(async E => {
  const fs = await import("node:fs");
  const s = JSON.parse(fs.readFileSync("samples/sample-data.json", "utf8"));
  const r = E.analyzeTransactions({ transactions: s.transactions, customers: s.customers });
  console.log(JSON.stringify(r.summary));
  for (const a of r.alerts) console.log(a.id, a.ruleId, a.severity, a.score, a.customerId, "|", a.title);
});'
```

Actual output (captured 2026-12-19, Node v24):

```
{"transactionCount":19,"customerCount":4,"alertCount":7,"bySeverity":{"critical":5,"high":0,"medium":1,"low":1}}
AL-006-007 CT-006 critical 99 CUST-003 | Name "Demo Trading Holding" matches SAMPLE watchlist entry "Demo Trading Holdings" (similarity 0.952)
AL-006-006 CT-006 critical 98 CUST-003 | Name "Viktor Samplevichh" matches SAMPLE watchlist entry "Viktor Samplevich" (similarity 0.944)
AL-002-002 CT-002 critical 95 CUST-003 | 98.8% of a 80000.00 credit left within 24h
AL-005-005 CT-005 critical 90 CUST-003 | 6 transaction(s) involving sample high-risk jurisdiction(s): MM, KP
AL-001-001 CT-001 critical 80 CUST-001 | 4 transactions just under 10000 within 72h (total 37500.00)
AL-003-003 CT-003 medium 70 CUST-004 | 5 transactions in 48h after 171 days dormant
AL-004-004 CT-004 low 60 CUST-003 | 6 round-amount transactions (multiples of 1,000) within 30 days
```

Customer risk ratings on the same sample: CUST-001 Low (10), CUST-002 Low (0),
CUST-003 **Critical (95, 6-month review)**, CUST-004 Low (0). Note the clean
customer (CUST-002, salary/rent/groceries) produces **zero alerts** — the
negative case is covered by tests, not just the hits.

In the UI: filter the queue by severity, open the CT-001 case to see the four
evidence transactions highlighted on the timeline, escalate/close with a
reason, export the case JSON, and generate the draft narrative. Import
`samples/transactions.csv` (or your own CSV/JSON) to re-run all rules locally.

## Watchlist integration path (not implemented, by design)

The shipped watchlist contains three invented names. A production version
would: (1) ingest the OFAC SDN list (and relevant consolidated lists) from the
official source on a schedule, storing list version/effective date with every
screening result for audit; (2) screen against aliases and identifiers
(DOB, passport, etc.), not name alone; (3) apply the institution's match
threshold and disposition policy with four-eyes review for true matches;
(4) re-screen the whole book on every list update. CleanTrail implements the
matching mechanics (normalisation, fuzzy similarity, evidence) so that swap
is a data-source change, not a rewrite. It must never be described as using
live sanctions data until that pipeline exists.

## Run it

```bash
# tests (23 passing)
node --test tests/engine.test.mjs     # or: node --test
# UI — any static server, e.g.
python3 -m http.server 8000           # then open http://localhost:8000
```

No build step, no dependencies, no external CDN/assets. (Opening via
`file://` may block ES-module imports in some browsers; use a local server.)

## Framework mapping

- FATF Recommendation 10 (customer due diligence / ongoing scrutiny of
  transactions against the customer profile) and Recommendation 20
  (suspicious transaction reporting): CleanTrail covers the detection and
  evidence-trail part only; the filing decision stays with the MLRO.
- Typologies follow published AML red-flag guidance: structuring just below
  a reporting threshold, rapid pass-through/layering, dormant-account
  reactivation, high-risk geography, watchlist screening, and funnel /
  money-mule accounts (many payers in, funds quickly onward). Near-threshold
  amounts alone are an alert for review, not proof of evasion intent.

## Limitations

- Rules are deterministic thresholds — no ML, no behavioural baselining per
  customer segment, no currency conversion (amounts compared as-is).
- One alert per rule per customer per run (first matching window); production
  systems would deduplicate/suppress across runs with case linkage.
- Jurisdiction tiers and KYC weights are illustrative policy, not a
  calibrated risk model; thresholds need tuning against labelled outcomes.
- Dispositions persist in memory only (export JSON to keep them); no auth,
  no multi-analyst queue, no audit log backend.
- Fuzzy matching is name-only; transliteration and alias handling are basic.

## Roadmap

1. Maintained-list ingestion (OFAC SDN + FATF) with versioned provenance.
2. Per-customer expected-activity baselines and deviation scoring.
3. Alert suppression/dedup across runs; SLA timers and assignment.
4. Backend persistence with append-only audit log and role-based access.
5. Backtesting harness: rule precision/recall on labelled synthetic sets.

## Interview talking points

- **Evidence-first alerts:** every alert carries rule ID, score, and the exact
  transaction IDs/metrics that fired it — an analyst (or auditor) can replay
  the decision. Ask me how I'd keep that property when adding ML scoring.
- **False-positive discipline:** the sample includes a clean customer who must
  produce zero alerts; tests assert both hits *and* non-hits per rule.
- **XSS-safe by construction:** imported counterparty names are attacker-
  controlled strings in a real SOC tool, so the UI renders everything with
  `textContent`/`createElement` — no HTML-string injection to audit.
- **Honest data boundaries:** sample watchlist/jurisdictions are labelled
  everywhere, with a documented path to real OFAC SDN ingestion — claiming
  live sanctions coverage you don't have is a compliance failure, not a feature.
- **Pure engine, thin UI:** detection logic is DOM-free and unit-tested in
  Node; the same module runs in the browser, so what tests verify is what
  ships.
