import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../src/engine.js";

const sample = JSON.parse(readFileSync(new URL("../samples/sample-data.json", import.meta.url)));
const tx = (o) => ({ id: "T", customerId: "C1", timestamp: "2026-11-01T00:00:00Z", amount: 100,
  currency: "USD", direction: "debit", counterparty: "X", counterpartyCountry: "US", ...o });

test("structuring: 4 just-under-threshold debits fire CT-001 high/critical", () => {
  const a = E.detectStructuring(sample.transactions.filter((t) => t.customerId === "CUST-001"));
  assert.equal(a.length, 1); assert.equal(a[0].ruleId, "CT-001");
  assert.equal(a[0].evidence.count, 4); assert.equal(a[0].evidence.total, 37500);
});
test("structuring: ordinary salary/spending does not fire", () => {
  assert.equal(E.detectStructuring(sample.transactions.filter((t) => t.customerId === "CUST-002")).length, 0);
});
test("structuring: amounts at/above threshold are not structuring evidence", () => {
  const txs = [10000, 11000, 12000].map((amount, i) => tx({ id: `A${i}`, amount, timestamp: `2026-11-0${i + 1}T00:00:00Z` }));
  assert.equal(E.detectStructuring(txs).length, 0);
});
test("rapid pass-through: 79k of 80k out in 5.5h fires CT-002", () => {
  const a = E.detectRapidPassThrough(sample.transactions);
  assert.equal(a.length, 1); assert.equal(a[0].evidence.ratio, 0.988); assert.equal(a[0].evidence.hoursBetween, 5.5);
});
test("rapid pass-through: slow / partial outflow does not fire", () => {
  const txs = [tx({ id: "1", direction: "credit", amount: 10000 }),
    tx({ id: "2", amount: 5000, timestamp: "2026-11-05T00:00:00Z" })];
  assert.equal(E.detectRapidPassThrough(txs).length, 0);
});
test("dormant burst: 5 tx in 48h after ~172 days fires CT-003", () => {
  const a = E.detectDormantBurst(sample.transactions);
  assert.equal(a.length, 1); assert.equal(a[0].customerId, "CUST-004"); assert.ok(a[0].evidence.dormantDays >= 90);
});
test("dormant burst: active account does not fire", () => {
  assert.equal(E.detectDormantBurst(sample.transactions.filter((t) => t.customerId === "CUST-002")).length, 0);
});
test("round amounts: 5k/6k/7k/8k pattern fires CT-004", () => {
  const a = E.detectRoundAmounts(sample.transactions);
  assert.ok(a.some((x) => x.customerId === "CUST-003" && x.ruleId === "CT-004"));
});
test("round amounts: non-round amounts do not fire", () => {
  const txs = [1001, 2002, 3003, 4004].map((amount, i) => tx({ id: `R${i}`, amount }));
  assert.equal(E.detectRoundAmounts(txs).length, 0);
});
test("corridor scoring: tier-3 large transfer scores highest, domestic scores 0", () => {
  assert.equal(E.corridorScore(tx({ counterpartyCountry: "US", amount: 90000 })).score, 0);
  assert.ok(E.corridorScore(tx({ counterpartyCountry: "KP", amount: 79000 })).score >= 90);
  assert.ok(E.corridorScore(tx({ counterpartyCountry: "NG", amount: 500 })).score <
            E.corridorScore(tx({ counterpartyCountry: "MM", amount: 500 })).score);
});
test("high-risk corridor alert aggregates per customer with countries", () => {
  const a = E.detectHighRiskCorridor(sample.transactions);
  const c3 = a.find((x) => x.customerId === "CUST-003");
  assert.ok(c3); assert.deepEqual([...c3.evidence.countries].sort(), ["KP", "MM"]);
});
test("fuzzy screening: near-miss spelling matches sample watchlist", () => {
  const m = E.screenWatchlist("Viktor Samplevichh");
  assert.equal(m.length, 1); assert.ok(m[0].similarity >= 0.9);
});
test("fuzzy screening: unrelated name does not match; reordered tokens match", () => {
  assert.equal(E.screenWatchlist("Marcus Example").length, 0);
  assert.ok(E.nameSimilarity("Samplevich Viktor", "Viktor Samplevich") >= 0.8);
  assert.equal(E.normalizeName("  José   O'Brien "), "jose o brien");
});
test("watchlist detection covers customers and counterparties", () => {
  const a = E.detectWatchlistHits(sample.transactions, sample.customers);
  assert.ok(a.length >= 2); assert.ok(a.every((x) => x.ruleId === "CT-006" && x.severity === "critical"));
});
test("customer risk: high-risk KYC profile rates Critical, clean profile Low", () => {
  const hi = E.customerRiskRating(sample.customers[2].kyc);
  const lo = E.customerRiskRating(sample.customers[1].kyc);
  assert.equal(hi.rating, "Critical"); assert.ok(hi.score >= 75); assert.ok(hi.factors.length >= 4);
  assert.equal(lo.rating, "Low"); assert.equal(lo.score, 0);
});
test("customer risk: score is capped at 100 and cadence shortens with rating", () => {
  const r = E.customerRiskRating({ country: "KP", pep: true, adverseMedia: true, occupation: "casino",
    entityType: "shell", expectedMonthlyVolume: 999999, accountAgeDays: 1, sourceOfFundsVerified: false });
  assert.equal(r.score, 100); assert.equal(r.reviewCadence, "6 months");
});
test("analyzeTransactions: sample data yields sorted alerts + summary", () => {
  const { alerts, summary } = E.analyzeTransactions({ transactions: sample.transactions, customers: sample.customers });
  assert.equal(summary.transactionCount, 19);
  assert.equal(summary.alertCount, alerts.length);
  assert.ok(alerts.length >= 6);
  assert.equal(alerts[0].severity, "critical");
  assert.ok(alerts.every((a) => a.id && a.ruleId && a.evidence && a.status === "open"));
  // Clean customer CUST-002 must have no alerts.
  assert.ok(!alerts.some((a) => a.customerId === "CUST-002"));
});
test("SAR narrative: draft-aid label, subject, totals, evidence IDs", () => {
  const { alerts } = E.analyzeTransactions({ transactions: sample.transactions, customers: sample.customers });
  const mine = alerts.filter((a) => a.customerId === "CUST-001");
  const text = E.generateSARNarrative({ customer: sample.customers[0], alerts: mine, transactions: sample.transactions });
  assert.match(text, /DRAFT AID ONLY/); assert.match(text, /not a SAR filing/);
  assert.match(text, /Adaeze Synthetic/); assert.match(text, /37500\.00/); assert.match(text, /TX-001/);
});
test("CSV parser: headers, quoted commas, invalid rows dropped", () => {
  const csv = 'id,customerId,timestamp,amount,direction,counterparty,counterpartyCountry\n' +
    'X1,C9,2026-11-01T00:00:00Z,9500,debit,"Alpha, Ltd",AE\n' +
    'X2,C9,not-a-date,100,debit,Beta,US\n';
  const rows = E.parseTransactionsCSV(csv);
  assert.equal(rows.length, 1); assert.equal(rows[0].counterparty, "Alpha, Ltd"); assert.equal(rows[0].amount, 9500);
});
test("rule catalogue covers CT-001..CT-007", () => {
  assert.deepEqual(E.RULES.map((r) => r.id), ["CT-001", "CT-002", "CT-003", "CT-004", "CT-005", "CT-006", "CT-007"]);
});

test("funnel: 6 distinct payers in, 95% out within 7 days fires CT-007", () => {
  const credits = [0,1,2,3,4,5].map((i) => tx({ id: `F${i}`, direction: "credit", amount: 1000,
    counterparty: `Payer ${i}`, timestamp: `2026-11-0${i + 1}T00:00:00Z` }));
  const debit = tx({ id: "FO", amount: 5700, counterparty: "Onward", timestamp: "2026-11-07T00:00:00Z" });
  const a = E.detectFunnelAccount([...credits, debit]);
  assert.equal(a.length, 1); assert.equal(a[0].ruleId, "CT-007");
  assert.equal(a[0].evidence.distinctPayers, 6); assert.equal(a[0].evidence.outRatio, 0.95);
});
test("funnel: single regular payer (salary) does not fire", () => {
  const credits = [0,1,2,3,4,5].map((i) => tx({ id: `S${i}`, direction: "credit", amount: 1000,
    counterparty: "Employer Ltd", timestamp: `2026-11-0${i + 1}T00:00:00Z` }));
  assert.equal(E.detectFunnelAccount([...credits, tx({ id: "SO", amount: 5700, timestamp: "2026-11-07T00:00:00Z" })]).length, 0);
});
test("funnel: many payers with no rapid onward movement does not fire", () => {
  const credits = [0,1,2,3,4,5].map((i) => tx({ id: `M${i}`, direction: "credit", amount: 1000,
    counterparty: `Payer ${i}`, timestamp: `2026-11-0${i + 1}T00:00:00Z` }));
  assert.equal(E.detectFunnelAccount([...credits, tx({ id: "MO", amount: 500, timestamp: "2026-11-07T00:00:00Z" })]).length, 0);
});
