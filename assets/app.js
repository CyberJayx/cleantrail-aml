// CleanTrail UI. All user/imported data is rendered with textContent /
// createElement only — no HTML-string injection anywhere in this file.
import { analyzeTransactions, customerRiskRating, generateSARNarrative, parseTransactionsCSV } from "../src/engine.js";

// Preloaded SYNTHETIC sample (mirrors samples/sample-data.json).
const SAMPLE = {"customers":[{"id":"CUST-001","kyc":{"accountAgeDays":720,"country":"NG","expectedMonthlyVolume":20000,"occupation":"retail trader","sourceOfFundsVerified":true},"name":"Adaeze Synthetic"},{"id":"CUST-002","kyc":{"accountAgeDays":1500,"country":"US","expectedMonthlyVolume":8000,"occupation":"software engineer","sourceOfFundsVerified":true},"name":"Marcus Example"},{"id":"CUST-003","kyc":{"accountAgeDays":40,"country":"MM","expectedMonthlyVolume":150000,"occupation":"money service agent","pep":true,"sourceOfFundsVerified":false},"name":"Viktor Samplevichh"},{"id":"CUST-004","kyc":{"accountAgeDays":2000,"country":"GB","expectedMonthlyVolume":3000,"occupation":"teacher","sourceOfFundsVerified":true},"name":"Lena Dormant"}],"notice":"SYNTHETIC SAMPLE DATA — invented customers and transactions for demonstration only. Not real people, accounts, or sanctions data.","transactions":[{"amount":9500,"channel":"wire","counterparty":"Supplier Alpha","counterpartyCountry":"AE","currency":"USD","customerId":"CUST-001","direction":"debit","id":"TX-001","timestamp":"2026-11-02T09:10:00Z"},{"amount":9200,"channel":"wire","counterparty":"Supplier Alpha","counterpartyCountry":"AE","currency":"USD","customerId":"CUST-001","direction":"debit","id":"TX-002","timestamp":"2026-11-02T15:40:00Z"},{"amount":9800,"channel":"wire","counterparty":"Supplier Beta","counterpartyCountry":"AE","currency":"USD","customerId":"CUST-001","direction":"debit","id":"TX-003","timestamp":"2026-11-03T08:05:00Z"},{"amount":9000,"channel":"wire","counterparty":"Supplier Beta","counterpartyCountry":"AE","currency":"USD","customerId":"CUST-001","direction":"debit","id":"TX-004","timestamp":"2026-11-03T19:20:00Z"},{"amount":4200,"channel":"ach","counterparty":"Employer Inc","counterpartyCountry":"US","currency":"USD","customerId":"CUST-002","direction":"credit","id":"TX-010","timestamp":"2026-11-05T10:00:00Z"},{"amount":1350,"channel":"ach","counterparty":"Landlord LLC","counterpartyCountry":"US","currency":"USD","customerId":"CUST-002","direction":"debit","id":"TX-011","timestamp":"2026-11-06T12:00:00Z"},{"amount":212.44,"channel":"card","counterparty":"Grocery Store","counterpartyCountry":"US","currency":"USD","customerId":"CUST-002","direction":"debit","id":"TX-012","timestamp":"2026-11-07T09:00:00Z"},{"amount":80000,"channel":"wire","counterparty":"Demo Trading Holding","counterpartyCountry":"MM","currency":"USD","customerId":"CUST-003","direction":"credit","id":"TX-020","timestamp":"2026-11-10T08:00:00Z"},{"amount":79000,"channel":"wire","counterparty":"Offshore Example Ltd","counterpartyCountry":"KP","currency":"USD","customerId":"CUST-003","direction":"debit","id":"TX-021","timestamp":"2026-11-10T13:30:00Z"},{"amount":5000,"channel":"cash","counterparty":"Cash Agent","counterpartyCountry":"MM","currency":"USD","customerId":"CUST-003","direction":"debit","id":"TX-022","timestamp":"2026-11-12T09:00:00Z"},{"amount":6000,"channel":"cash","counterparty":"Cash Agent","counterpartyCountry":"MM","currency":"USD","customerId":"CUST-003","direction":"debit","id":"TX-023","timestamp":"2026-11-15T09:00:00Z"},{"amount":7000,"channel":"cash","counterparty":"Cash Agent","counterpartyCountry":"MM","currency":"USD","customerId":"CUST-003","direction":"debit","id":"TX-024","timestamp":"2026-11-18T09:00:00Z"},{"amount":8000,"channel":"cash","counterparty":"Cash Agent","counterpartyCountry":"MM","currency":"USD","customerId":"CUST-003","direction":"debit","id":"TX-025","timestamp":"2026-11-21T09:00:00Z"},{"amount":450,"channel":"ach","counterparty":"Utility Co","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-030","timestamp":"2026-06-01T10:00:00Z"},{"amount":1200,"channel":"online","counterparty":"New Payee 1","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-031","timestamp":"2026-11-20T08:00:00Z"},{"amount":1300,"channel":"online","counterparty":"New Payee 2","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-032","timestamp":"2026-11-20T11:00:00Z"},{"amount":1100,"channel":"online","counterparty":"New Payee 3","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-033","timestamp":"2026-11-20T16:00:00Z"},{"amount":1400,"channel":"online","counterparty":"New Payee 4","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-034","timestamp":"2026-11-21T09:00:00Z"},{"amount":1250,"channel":"online","counterparty":"New Payee 5","counterpartyCountry":"GB","currency":"USD","customerId":"CUST-004","direction":"debit","id":"TX-035","timestamp":"2026-11-21T18:00:00Z"}]};

const state = {
  customers: structuredClone(SAMPLE.customers),
  transactions: structuredClone(SAMPLE.transactions),
  alerts: [], filter: "all", selectedId: null,
  dispositions: new Map(), // alertId -> {status, reason, at} (in-memory; exportable)
};
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const SVGNS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, text) => { const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
const customerName = (id) => state.customers.find((c) => c.id === id)?.name ?? id;
const money = (n) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function run() {
  const { alerts, summary } = analyzeTransactions({ transactions: state.transactions, customers: state.customers });
  state.alerts = alerts;
  for (const a of alerts) { const d = state.dispositions.get(a.id); if (d) a.status = d.status; }
  if (!alerts.some((a) => a.id === state.selectedId)) state.selectedId = alerts[0]?.id ?? null;
  renderStats(summary); renderFilters(summary); renderAlerts(); renderCharts(summary); renderCase();
}

function renderStats(s) {
  const box = $("stats"); box.replaceChildren();
  const items = [["Transactions", s.transactionCount, ""], ["Customers", s.customerCount, ""],
    ["Alerts", s.alertCount, ""], ["Critical", s.bySeverity.critical, "critical"],
    ["High", s.bySeverity.high, "high"], ["Medium", s.bySeverity.medium, "medium"], ["Low", s.bySeverity.low, "low"]];
  for (const [label, value, cls] of items) {
    const d = el("div", null, `stat ${cls}`); d.append(el("b", String(value)), el("span", label)); box.append(d);
  }
}
function renderFilters(s) {
  const box = $("filters"); box.replaceChildren();
  for (const f of ["all", "critical", "high", "medium", "low"]) {
    const b = el("button", f === "all" ? `All (${s.alertCount})` : `${f} (${s.bySeverity[f]})`);
    b.type = "button"; b.setAttribute("aria-pressed", String(state.filter === f));
    b.setAttribute("aria-label", `Show ${f} severity alerts`);
    b.addEventListener("click", () => { state.filter = f; renderFilters(s); renderAlerts(); });
    box.append(b);
  }
}
function renderAlerts() {
  const list = $("alert-list"); list.replaceChildren();
  const shown = state.alerts.filter((a) => state.filter === "all" || a.severity === state.filter);
  if (!shown.length) { list.append(el("li", "No alerts at this severity.")); return; }
  for (const a of shown) {
    const li = el("li"); const b = el("button"); b.type = "button";
    b.setAttribute("aria-current", String(a.id === state.selectedId));
    b.setAttribute("aria-label", `Open case ${a.id}, ${a.severity}, ${a.title}`);
    const sev = el("span", a.severity, `sev ${a.severity}`);
    b.append(sev, el("span", a.title, "alert-title"),
      el("span", `${a.id} · ${a.ruleId} ${a.ruleName} · score ${a.score} · ${customerName(a.customerId)} (${a.customerId}) · status: ${a.status}`, "alert-meta"));
    b.addEventListener("click", () => { state.selectedId = a.id; renderAlerts(); renderCase(); });
    li.append(b); list.append(li);
  }
}
function barChart(rows, color) {
  const w = 520, rowH = 30, h = rows.length * rowH + 10, max = Math.max(1, ...rows.map((r) => r.value));
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", role: "presentation" });
  rows.forEach((r, i) => {
    const y = i * rowH + 6;
    svg.append(svgEl("text", { x: 0, y: y + 15, fill: "#9db0c9", "font-size": 13 }, r.label));
    svg.append(svgEl("rect", { x: 150, y, width: Math.max(2, (r.value / max) * 300), height: 18, rx: 4, fill: color }));
    svg.append(svgEl("text", { x: 458, y: y + 15, fill: "#e8eef7", "font-size": 13 }, r.display ?? String(r.value)));
  });
  return svg;
}
function renderCharts(s) {
  const sev = $("severity-chart"); sev.replaceChildren(barChart(
    ["critical", "high", "medium", "low"].map((k) => ({ label: k, value: s.bySeverity[k] })), "#38bdf8"));
  const vol = new Map();
  for (const t of state.transactions) vol.set(t.customerId, (vol.get(t.customerId) ?? 0) + Math.abs(Number(t.amount) || 0));
  const box = $("volume-chart"); box.replaceChildren(barChart(
    [...vol.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ label: id, value: v, display: money(v) })), "#2dd4bf"));
}
function selectedAlert() { return state.alerts.find((a) => a.id === state.selectedId) ?? null; }

function renderCase() {
  const a = selectedAlert();
  $("case-empty").hidden = !!a; $("case-body").hidden = !a;
  if (!a) return;
  const customer = state.customers.find((c) => c.id === a.customerId) ?? { id: a.customerId, name: a.customerId, kyc: {} };
  $("case-title").textContent = `${a.id} — ${a.title}`;
  $("case-meta").textContent = `${a.ruleId} ${a.ruleName} · severity ${a.severity} · score ${a.score}/100 · customer ${customer.name} (${customer.id}) · status ${a.status}`;
  $("case-evidence").textContent = JSON.stringify(a.evidence, null, 2);
  renderRisk(customer); renderNetwork(customer); renderTimeline(a);
  const d = state.dispositions.get(a.id);
  $("disposition-status").textContent = d ? `Disposition: ${d.status} — ${d.reason || "(no reason)"} (${d.at})` : "Disposition: open";
  $("sar-text").value = "";
}
function renderRisk(customer) {
  const r = customerRiskRating(customer.kyc ?? {});
  const box = $("risk-panel"); box.replaceChildren();
  box.append(el("p", `Rating: ${r.rating} · score ${r.score}/100 · suggested review cadence ${r.reviewCadence}`));
  const bar = el("div", null, "risk-bar"); bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuenow", String(r.score)); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-label", `Customer risk score ${r.score} of 100`);
  const fill = el("div", null, "risk-fill"); fill.style.width = `${r.score}%`; bar.append(fill); box.append(bar);
  if (!r.factors.length) { box.append(el("p", "No risk factors triggered from KYC inputs.", "muted")); return; }
  const table = el("table"); const head = el("tr");
  for (const h of ["Factor", "Points", "Detail"]) head.append(el("th", h));
  table.append(head);
  for (const f of r.factors) { const tr = el("tr"); tr.append(el("td", f.factor), el("td", `+${f.points}`), el("td", f.detail)); table.append(tr); }
  box.append(table);
}
function renderNetwork(customer) {
  const txs = state.transactions.filter((t) => t.customerId === customer.id);
  const parties = [...new Map(txs.map((t) => [t.counterparty || "Unknown", t])).values()].slice(0, 8);
  const w = 560, h = 300, cx = w / 2, cy = h / 2;
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", role: "presentation" });
  parties.forEach((t, i) => {
    const ang = (i / Math.max(1, parties.length)) * Math.PI * 2;
    const x = cx + Math.cos(ang) * 200, y = cy + Math.sin(ang) * 105;
    svg.append(svgEl("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: "#24344f", "stroke-width": 2 }));
    svg.append(svgEl("circle", { cx: x, cy: y, r: 26, fill: "#16233a", stroke: "#38bdf8" }));
    svg.append(svgEl("text", { x, y: y + 42, "text-anchor": "middle", fill: "#9db0c9", "font-size": 11 },
      `${t.counterparty || "Unknown"} (${t.counterpartyCountry || "?"})`));
  });
  svg.append(svgEl("circle", { cx, cy, r: 34, fill: "#2dd4bf" }));
  svg.append(svgEl("text", { x: cx, y: cy + 4, "text-anchor": "middle", fill: "#04211c", "font-size": 12, "font-weight": 700 }, customer.id));
  const box = $("network"); box.replaceChildren(svg);
  box.append(el("p", `Centre: ${customer.name}. Nodes: ${parties.length} counterparty(ies) from this customer's transactions.`, "muted"));
}
function renderTimeline(a) {
  const evidence = new Set(a.evidence?.transactionIds ?? []);
  const txs = state.transactions.filter((t) => t.customerId === a.customerId)
    .sort((x, y) => new Date(x.timestamp) - new Date(y.timestamp));
  const list = $("timeline"); list.replaceChildren();
  for (const t of txs) {
    const li = el("li", `${String(t.timestamp).slice(0, 16).replace("T", " ")} · ${t.id} · ${t.direction} ${money(t.amount)} ${t.currency ?? ""} · ${t.counterparty || ""} (${t.counterpartyCountry || "?"}) via ${t.channel ?? "n/a"}${evidence.has(t.id) ? " · ★ evidence" : ""}`);
    if (evidence.has(t.id)) li.className = "evidence-tx";
    list.append(li);
  }
}
function setDisposition(status) {
  const a = selectedAlert(); if (!a) return;
  const reason = $("disposition-reason").value.trim();
  state.dispositions.set(a.id, { status, reason, at: new Date().toISOString() });
  a.status = status; renderAlerts(); renderCase();
}
$("btn-escalate").addEventListener("click", () => setDisposition("escalated"));
$("btn-close").addEventListener("click", () => setDisposition("closed"));
$("btn-reopen").addEventListener("click", () => setDisposition("open"));
$("btn-export").addEventListener("click", () => {
  const a = selectedAlert(); if (!a) return;
  const customer = state.customers.find((c) => c.id === a.customerId) ?? { id: a.customerId };
  const payload = { exportedAt: new Date().toISOString(), tool: "CleanTrail (sample/demo)",
    alert: a, customer, customerRisk: customerRiskRating(customer.kyc ?? {}),
    disposition: state.dispositions.get(a.id) ?? { status: a.status },
    transactions: state.transactions.filter((t) => t.customerId === a.customerId) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = `cleantrail-case-${a.id}.json`;
  document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
});
$("btn-sar").addEventListener("click", () => {
  const a = selectedAlert(); if (!a) return;
  const customer = state.customers.find((c) => c.id === a.customerId) ?? { id: a.customerId, name: a.customerId };
  $("sar-text").value = generateSARNarrative({ customer,
    alerts: state.alerts.filter((x) => x.customerId === a.customerId),
    transactions: state.transactions, analystNote: $("disposition-reason").value.trim() });
});
$("import-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    const text = await file.text();
    let txs;
    if (file.name.toLowerCase().endsWith(".json")) {
      const data = JSON.parse(text);
      txs = Array.isArray(data) ? data : data.transactions;
      if (Array.isArray(data.customers)) state.customers = data.customers;
    } else txs = parseTransactionsCSV(text);
    if (!Array.isArray(txs) || !txs.length) throw new Error("No valid transactions found in file.");
    state.transactions = txs; state.dispositions.clear(); state.selectedId = null; run();
    $("import-status").textContent = `Imported ${txs.length} transaction(s) from ${file.name}; rules re-run locally.`;
  } catch (err) { $("import-status").textContent = `Import failed: ${err.message}`; }
});
$("reset-sample").addEventListener("click", () => {
  state.customers = structuredClone(SAMPLE.customers);
  state.transactions = structuredClone(SAMPLE.transactions);
  state.dispositions.clear(); state.selectedId = null; run();
  $("import-status").textContent = "Reset to synthetic sample data.";
});
run();
