import { readFileSync } from "node:fs";
import * as E from "../src/engine.js";
const s = JSON.parse(readFileSync(new URL("../samples/sample-data.json", import.meta.url)));
const r = E.analyzeTransactions({ transactions: s.transactions, customers: s.customers });
console.log(JSON.stringify(r.summary));
for (const a of r.alerts) console.log(a.id, a.ruleId, a.severity, a.score, a.customerId, "|", a.title);
