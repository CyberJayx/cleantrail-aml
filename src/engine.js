// CleanTrail engine — pure AML detection logic. Zero dependencies.
// Works in the browser (ES module) and Node (ES module / tests).
// Defensive tooling only. All watchlists / jurisdiction lists shipped with
// this project are SAMPLE data, clearly labelled — not live sanctions data.

export const RULES = [
  { id: "CT-001", name: "Structuring / smurfing (just under threshold)", defaultSeverity: "high",
    description: ">=3 transactions in 72h, each 80-100% of the reporting threshold, summing to at least the threshold." },
  { id: "CT-002", name: "Rapid pass-through", defaultSeverity: "high",
    description: "Outbound transfer >=90% of a recent inbound credit within 24h (amount >= 5,000)." },
  { id: "CT-003", name: "Dormant-account burst", defaultSeverity: "medium",
    description: ">=5 transactions within 48h after >=90 days of inactivity for that customer." },
  { id: "CT-004", name: "Round-amount pattern", defaultSeverity: "low",
    description: ">=4 round amounts (multiples of 1,000, >=1,000) within 30 days for one customer." },
  { id: "CT-005", name: "High-risk corridor / jurisdiction", defaultSeverity: "medium",
    description: "Counterparty country on the sample high-risk list, scored by amount and list tier." },
  { id: "CT-006", name: "Watchlist fuzzy name screening (sample list)", defaultSeverity: "critical",
    description: "Customer or counterparty name fuzzily matches an entry on the SAMPLE watchlist." },
  { id: "CT-007", name: "Funnel / money-mule pattern", defaultSeverity: "high",
    description: ">=5 distinct counterparties credit one customer within 7 days and >=70% of that total leaves within 7 days of the first credit." },
];

// SAMPLE jurisdiction tiers for demonstration. A production system would load
// a maintained list (e.g. FATF statements, internal country-risk policy) with
// provenance and effective dates — this list is illustrative only.
export const SAMPLE_HIGH_RISK_JURISDICTIONS = {
  // tier 3 = highest sample risk, tier 1 = elevated
  "KP": 3, "IR": 3, "SY": 3, "MM": 2, "AF": 2, "YE": 2, "SO": 2, "VE": 1, "NG": 1, "PK": 1,
};

// SAMPLE watchlist — invented names for demonstration only. NOT OFAC SDN or
// any live sanctions list. See README "Watchlist integration path".
export const SAMPLE_WATCHLIST = [
  { id: "SAMPLE-WL-001", name: "Viktor Samplevich", type: "individual", list: "SAMPLE (invented)" },
  { id: "SAMPLE-WL-002", name: "Demo Trading Holdings", type: "entity", list: "SAMPLE (invented)" },
  { id: "SAMPLE-WL-003", name: "Amina Exampleton", type: "individual", list: "SAMPLE (invented)" },
];

const DAY = 86400000;
const ts = (t) => new Date(t.timestamp ?? t.date).getTime();
const amt = (t) => Math.abs(Number(t.amount) || 0);
const byCustomer = (txs) => {
  const m = new Map();
  for (const t of txs) { if (!m.has(t.customerId)) m.set(t.customerId, []); m.get(t.customerId).push(t); }
  for (const v of m.values()) v.sort((a, b) => ts(a) - ts(b));
  return m;
};
let seq = 0;
function alert(ruleId, severity, customerId, title, evidence, score) {
  const rule = RULES.find((r) => r.id === ruleId);
  return {
    id: `AL-${ruleId.slice(3)}-${String(++seq).padStart(3, "0")}`,
    ruleId, ruleName: rule ? rule.name : ruleId, severity, customerId, title,
    score: Math.round(Math.max(0, Math.min(100, score))),
    evidence, status: "open",
  };
}
export function _resetAlertSeq() { seq = 0; }

/* ---------------- Name screening (fuzzy) ---------------- */
export function normalizeName(name) {
  return String(name ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}
export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
export function nameSimilarity(a, b) {
  const x = normalizeName(a), y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const lev = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  // Token overlap helps with reordered names ("Smith John" vs "John Smith").
  const xt = new Set(x.split(" ")), yt = new Set(y.split(" "));
  const inter = [...xt].filter((t) => yt.has(t)).length;
  const jaccard = inter / new Set([...xt, ...yt]).size;
  return Math.max(lev, jaccard);
}
export function screenWatchlist(name, watchlist = SAMPLE_WATCHLIST, threshold = 0.8) {
  return watchlist
    .map((entry) => ({ entry, similarity: Math.round(nameSimilarity(name, entry.name) * 1000) / 1000 }))
    .filter((m) => m.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity);
}

/* ---------------- Customer risk rating (KYC factors) ---------------- */
export function customerRiskRating(kyc = {}) {
  const factors = [];
  const add = (factor, points, detail) => { if (points) factors.push({ factor, points, detail }); };
  const countryTier = SAMPLE_HIGH_RISK_JURISDICTIONS[String(kyc.country ?? "").toUpperCase()] ?? 0;
  add("Country risk (sample tiers)", countryTier * 10, `country=${kyc.country ?? "unknown"}, sample tier=${countryTier}`);
  if (kyc.pep) add("Politically exposed person", 25, "PEP flag set at onboarding");
  if (kyc.adverseMedia) add("Adverse media", 20, "Adverse-media flag set (sample input)");
  const occ = String(kyc.occupation ?? "").toLowerCase();
  if (/(cash|money service|remittance|crypto|gambling|casino)/.test(occ)) add("Cash-intensive / higher-risk occupation", 15, kyc.occupation);
  if (String(kyc.entityType ?? "").toLowerCase() === "shell" || kyc.bearerShares) add("Opaque entity structure", 20, "shell / bearer-share indicators");
  if (kyc.expectedMonthlyVolume >= 100000) add("High expected volume", 10, `expectedMonthlyVolume=${kyc.expectedMonthlyVolume}`);
  if (kyc.accountAgeDays != null && kyc.accountAgeDays < 90) add("New account (<90 days)", 10, `accountAgeDays=${kyc.accountAgeDays}`);
  if (kyc.sourceOfFundsVerified === false) add("Source of funds not verified", 15, "SoF verification outstanding");
  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  const rating = score >= 75 ? "Critical" : score >= 50 ? "High" : score >= 25 ? "Medium" : "Low";
  const reviewCadence = { Low: "36 months", Medium: "24 months", High: "12 months", Critical: "6 months" }[rating];
  return { score, rating, reviewCadence, factors };
}

/* ---------------- Detection rules ---------------- */
export function detectStructuring(txs, { threshold = 10000, windowHours = 72, minCount = 3 } = {}) {
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    const near = list.filter((t) => amt(t) >= threshold * 0.8 && amt(t) < threshold);
    for (let i = 0; i < near.length; i++) {
      const win = near.filter((t) => ts(t) >= ts(near[i]) && ts(t) - ts(near[i]) <= windowHours * 3600000);
      const total = win.reduce((s, t) => s + amt(t), 0);
      if (win.length >= minCount && total >= threshold) {
        out.push(alert("CT-001", total >= threshold * 2 ? "critical" : "high", customerId,
          `${win.length} transactions just under ${threshold} within ${windowHours}h (total ${total.toFixed(2)})`,
          { transactionIds: win.map((t) => t.id), count: win.length, total: +total.toFixed(2), threshold, windowHours },
          60 + Math.min(35, win.length * 5)));
        break; // one structuring alert per customer per run
      }
    }
  }
  return out;
}

export function detectRapidPassThrough(txs, { windowHours = 24, minRatio = 0.9, minAmount = 5000 } = {}) {
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    for (const credit of list.filter((t) => t.direction === "credit" && amt(t) >= minAmount)) {
      const debit = list.find((t) => t.direction === "debit" && ts(t) >= ts(credit) &&
        ts(t) - ts(credit) <= windowHours * 3600000 && amt(t) >= amt(credit) * minRatio);
      if (debit) {
        const ratio = amt(debit) / amt(credit);
        out.push(alert("CT-002", ratio >= 0.98 ? "critical" : "high", customerId,
          `${(ratio * 100).toFixed(1)}% of a ${amt(credit).toFixed(2)} credit left within ${windowHours}h`,
          { transactionIds: [credit.id, debit.id], credit: amt(credit), debit: amt(debit),
            ratio: +ratio.toFixed(3), hoursBetween: +((ts(debit) - ts(credit)) / 3600000).toFixed(2) },
          65 + Math.min(30, ratio * 30)));
        break;
      }
    }
  }
  return out;
}

export function detectDormantBurst(txs, { dormantDays = 90, burstCount = 5, burstHours = 48 } = {}) {
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    for (let i = 1; i < list.length; i++) {
      const gapDays = (ts(list[i]) - ts(list[i - 1])) / DAY;
      if (gapDays < dormantDays) continue;
      const burst = list.filter((t) => ts(t) >= ts(list[i]) && ts(t) - ts(list[i]) <= burstHours * 3600000);
      if (burst.length >= burstCount) {
        out.push(alert("CT-003", "medium", customerId,
          `${burst.length} transactions in ${burstHours}h after ${Math.floor(gapDays)} days dormant`,
          { transactionIds: burst.map((t) => t.id), dormantDays: Math.floor(gapDays), burstCount: burst.length,
            total: +burst.reduce((s, t) => s + amt(t), 0).toFixed(2) },
          50 + Math.min(30, burst.length * 4)));
        break;
      }
    }
  }
  return out;
}

export function detectRoundAmounts(txs, { minCount = 4, windowDays = 30 } = {}) {
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    const round = list.filter((t) => amt(t) >= 1000 && amt(t) % 1000 === 0);
    for (let i = 0; i < round.length; i++) {
      const win = round.filter((t) => ts(t) >= ts(round[i]) && ts(t) - ts(round[i]) <= windowDays * DAY);
      if (win.length >= minCount) {
        out.push(alert("CT-004", "low", customerId,
          `${win.length} round-amount transactions (multiples of 1,000) within ${windowDays} days`,
          { transactionIds: win.map((t) => t.id), amounts: win.map(amt), count: win.length },
          30 + Math.min(30, win.length * 5)));
        break;
      }
    }
  }
  return out;
}

export function corridorScore(tx, jurisdictions = SAMPLE_HIGH_RISK_JURISDICTIONS) {
  const tier = jurisdictions[String(tx.counterpartyCountry ?? "").toUpperCase()] ?? 0;
  if (!tier) return { tier: 0, score: 0 };
  const amountPoints = amt(tx) >= 50000 ? 30 : amt(tx) >= 10000 ? 20 : amt(tx) >= 1000 ? 10 : 5;
  return { tier, score: Math.min(100, tier * 20 + amountPoints) };
}
export function detectHighRiskCorridor(txs, { minAmount = 1000 } = {}) {
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    const hits = list.filter((t) => corridorScore(t).tier > 0 && amt(t) >= minAmount);
    if (!hits.length) continue;
    const worst = hits.reduce((a, b) => (corridorScore(b).score > corridorScore(a).score ? b : a));
    const { tier, score } = corridorScore(worst);
    out.push(alert("CT-005", tier >= 3 ? "critical" : tier === 2 ? "high" : "medium", customerId,
      `${hits.length} transaction(s) involving sample high-risk jurisdiction(s): ${[...new Set(hits.map((t) => t.counterpartyCountry))].join(", ")}`,
      { transactionIds: hits.map((t) => t.id), countries: [...new Set(hits.map((t) => t.counterpartyCountry))],
        maxTier: tier, total: +hits.reduce((s, t) => s + amt(t), 0).toFixed(2),
        note: "Sample jurisdiction tiers — illustrative only" }, score));
  }
  return out;
}

export function detectWatchlistHits(txs, customers = [], watchlist = SAMPLE_WATCHLIST, threshold = 0.8) {
  const out = [];
  const names = new Map(); // name -> customerId
  for (const c of customers) names.set(c.name, c.id);
  for (const t of txs) if (t.counterparty) names.set(t.counterparty, t.customerId);
  for (const [name, customerId] of names) {
    for (const m of screenWatchlist(name, watchlist, threshold)) {
      out.push(alert("CT-006", "critical", customerId,
        `Name "${name}" matches SAMPLE watchlist entry "${m.entry.name}" (similarity ${m.similarity})`,
        { screenedName: name, matchedEntry: m.entry, similarity: m.similarity,
          note: "Sample watchlist of invented names — not live sanctions data" },
        70 + m.similarity * 30));
    }
  }
  return out;
}

export function detectFunnelAccount(txs, { windowDays = 7, minPayers = 5, minOutRatio = 0.7 } = {}) {
  // Funnel/mule typology: many unrelated payers in, most funds quickly out.
  // A single regular payer (salary) or many payers with no rapid onward
  // movement must not fire: both legs are required.
  const out = [];
  for (const [customerId, list] of byCustomer(txs)) {
    const credits = list.filter((t) => t.direction === "credit" && t.counterparty);
    for (let i = 0; i < credits.length; i++) {
      const win = credits.filter((t) => ts(t) >= ts(credits[i]) && ts(t) - ts(credits[i]) <= windowDays * DAY);
      const payers = [...new Set(win.map((t) => normalizeName(t.counterparty)))];
      if (payers.length < minPayers) continue;
      const totalIn = win.reduce((sum, t) => sum + amt(t), 0);
      const debits = list.filter((t) => t.direction === "debit" && ts(t) >= ts(credits[i]) &&
        ts(t) - ts(credits[i]) <= windowDays * DAY);
      const totalOut = debits.reduce((sum, t) => sum + amt(t), 0);
      const ratio = totalIn ? totalOut / totalIn : 0;
      if (ratio < minOutRatio) continue;
      out.push(alert("CT-007", ratio >= 0.9 ? "critical" : "high", customerId,
        `${payers.length} distinct payers credited ${totalIn.toFixed(2)} within ${windowDays} days and ${(ratio * 100).toFixed(1)}% left in the same window`,
        { transactionIds: [...win.map((t) => t.id), ...debits.map((t) => t.id)],
          distinctPayers: payers.length, totalIn: +totalIn.toFixed(2),
          totalOut: +totalOut.toFixed(2), outRatio: +ratio.toFixed(3), windowDays },
        65 + Math.min(30, payers.length * 3)));
      break;
    }
  }
  return out;
}

/* ---------------- Orchestration ---------------- */
const SEV_RANK = { critical: 4, high: 3, medium: 2, low: 1 };
export function analyzeTransactions({ transactions = [], customers = [], watchlist = SAMPLE_WATCHLIST, options = {} } = {}) {
  _resetAlertSeq();
  const alerts = [
    ...detectStructuring(transactions, options.structuring),
    ...detectRapidPassThrough(transactions, options.passThrough),
    ...detectDormantBurst(transactions, options.dormant),
    ...detectRoundAmounts(transactions, options.roundAmount),
    ...detectHighRiskCorridor(transactions, options.corridor),
    ...detectWatchlistHits(transactions, customers, watchlist, options.watchlistThreshold),
    ...detectFunnelAccount(transactions, options.funnel),
  ].sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity] || b.score - a.score);
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const a of alerts) bySeverity[a.severity]++;
  return { alerts, summary: { transactionCount: transactions.length, customerCount: customers.length,
    alertCount: alerts.length, bySeverity } };
}

/* ---------------- SAR-style narrative (draft aid only) ---------------- */
export function generateSARNarrative({ customer = {}, alerts = [], transactions = [], analystNote = "" } = {}) {
  const ids = new Set(alerts.flatMap((a) => a.evidence?.transactionIds ?? []));
  const involved = transactions.filter((t) => ids.has(t.id)).sort((a, b) => ts(a) - ts(b));
  const total = involved.reduce((s, t) => s + amt(t), 0);
  const period = involved.length
    ? `${new Date(ts(involved[0])).toISOString().slice(0, 10)} to ${new Date(ts(involved[involved.length - 1])).toISOString().slice(0, 10)}`
    : "no dated transactions in evidence";
  const lines = [
    "DRAFT AID ONLY — generated narrative for analyst review. This is not a SAR filing and must be verified, completed and approved through the institution's normal reporting process.",
    "",
    `Subject: ${customer.name ?? "Unknown customer"} (customer ID: ${customer.id ?? "n/a"})`,
    `Activity period: ${period}. Transactions in evidence: ${involved.length}, totalling ${total.toFixed(2)} (mixed currencies not converted).`,
    "",
    "What was observed:",
    ...alerts.map((a) => `- [${a.ruleId} / ${a.severity}] ${a.title}. Evidence transactions: ${(a.evidence?.transactionIds ?? []).join(", ") || "n/a"}.`),
    "",
    "Why it is considered unusual:",
    "The pattern(s) above are inconsistent with ordinary account activity as described in the rule catalogue and may indicate attempts to evade reporting thresholds, layering through rapid pass-through, or exposure to higher-risk corridors / screened names. No legitimate explanation has been recorded in this draft.",
    analystNote ? `\nAnalyst note: ${analystNote}` : "",
    "",
    "Recommended next steps: verify source of funds and purpose with the customer, review KYC and expected activity, consider account restrictions per policy, and escalate to the MLRO / compliance for a filing decision.",
  ];
  return lines.filter((l) => l !== null).join("\n");
}

/* ---------------- CSV import ---------------- */
export function parseTransactionsCSV(text) {
  const rows = String(text).trim().split(/\r?\n/).filter(Boolean);
  if (rows.length < 2) return [];
  const split = (line) => { // minimal CSV: handles quoted commas
    const out = []; let cur = "", q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim()); return out;
  };
  const head = split(rows[0]).map((h) => h.toLowerCase());
  return rows.slice(1).map((line, i) => {
    const cells = split(line); const r = {};
    head.forEach((h, j) => { r[h] = cells[j] ?? ""; });
    return {
      id: r.id || `IMP-${i + 1}`, customerId: r.customerid || r.customer_id || "IMPORTED",
      timestamp: r.timestamp || r.date, amount: Number(r.amount) || 0,
      currency: r.currency || "USD", direction: (r.direction || "debit").toLowerCase(),
      counterparty: r.counterparty || "", counterpartyCountry: (r.counterpartycountry || r.country || "").toUpperCase(),
      channel: r.channel || "import",
    };
  }).filter((t) => t.timestamp && !Number.isNaN(new Date(t.timestamp).getTime()));
}
