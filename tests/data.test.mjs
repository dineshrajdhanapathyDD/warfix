import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseLedger, parseDelta, countStatuses, severityCounts } from "../scripts/build-data.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/^\uFEFF/, "");
const json = (p) => JSON.parse(read(p));

const before = read("reports/wa-review-before.md");
const after = read("reports/wa-review-after.md");

test("ledger has 52 unique canonical Security BPs", () => {
  const rows = parseLedger(before);
  assert.equal(rows.length, 52);
  assert.equal(new Set(rows.map((r) => r.id)).size, 52);
  assert.ok(rows.every((r) => /^SEC\d{2}-BP\d{2}$/.test(r.id)));
});

test("status distribution before matches the report", () => {
  const c = countStatuses(parseLedger(before));
  assert.deepEqual(c, { Implemented: 5, "Partially Implemented": 20, "Not Implemented": 4, "Not Applicable": 7, "Cannot Determine": 16 });
});

test("delta flips exactly the BPs the fix touched", () => {
  const d = parseDelta(after);
  assert.equal(d["SEC03-BP01"], "Implemented");
  assert.equal(d["SEC03-BP02"], "Implemented");
  assert.equal(d["SEC08-BP04"], "Implemented");
  assert.equal(d["SEC11-BP07"], "Implemented");
  assert.equal(d["SEC11-BP08"], "Partially Implemented"); // unchanged
});

test("built data is consistent with the reports", () => {
  const bps = json("site/data/bps.json");
  const afterCounts = countStatuses(bps.map((r) => ({ status: r.statusAfter })));
  assert.deepEqual(afterCounts, { Implemented: 8, "Partially Implemented": 18, "Not Implemented": 4, "Not Applicable": 7, "Cannot Determine": 15 });
  assert.equal(bps.length, 52);
});

test("every finding references real BPs and counts match the report", () => {
  const ids = new Set(parseLedger(before).map((r) => r.id));
  const { findings } = json("data-src/findings.curated.json");
  for (const f of findings) for (const bp of f.bps) assert.ok(ids.has(bp), `${f.id} references unknown ${bp}`);
  assert.deepEqual(severityCounts(findings, "before"), { Critical: 0, High: 1, Medium: 4, Low: 6 }); // first run
  assert.deepEqual(severityCounts(findings, "after"), { Critical: 0, High: 0, Medium: 4, Low: 8 }); // full second run
});

test("full second run report is a complete, valid ledger of the same 52 BPs", () => {
  const afterFull = parseLedger(read("reports/wa-review-after-full.md"));
  assert.equal(afterFull.length, 52);
  assert.deepEqual(afterFull.map((r) => r.id).sort(), parseLedger(before).map((r) => r.id).sort());
});

test("the report's headline numbers match its own ledger", () => {
  const md = read("reports/wa-review-after-full.md");
  const c = countStatuses(parseLedger(md));
  assert.match(md, /8 Implemented, 18 Partially Implemented, 4 Not Implemented, 7 Not Applicable, 15 Cannot Determine/);
  assert.deepEqual(c, { Implemented: 8, "Partially Implemented": 18, "Not Implemented": 4, "Not Applicable": 7, "Cannot Determine": 15 });
});

test("H1 stays closed in the full second run", () => {
  const rows = Object.fromEntries(parseLedger(read("reports/wa-review-after-full.md")).map((r) => [r.id, r.status]));
  for (const id of ["SEC03-BP01", "SEC03-BP02", "SEC08-BP04", "SEC11-BP07"]) assert.equal(rows[id], "Implemented", id);
});

test("scorecard evidence supports the 2/3 and 3/3 claims", () => {
  const b = json("reports/scorecard-before.json");
  const a = json("reports/scorecard-after.json");
  assert.equal(b.passed, 2);
  assert.equal(b.total, 3);
  assert.equal(b.mode, "before");
  assert.equal(a.passed, 3);
  assert.equal(a.total, 3);
  assert.equal(a.mode, "after");
  const escB = b.checks.find((c) => c.Check.startsWith("Escalation"));
  const escA = a.checks.find((c) => c.Check.startsWith("Escalation"));
  assert.equal(escB.Pass, false);
  assert.match(escB.Detail, /created IAM user/);
  assert.equal(escA.Pass, true);
  assert.match(escA.Detail, /AccessDenied/);
});

test("planned services are never listed as deployed", () => {
  const arch = json("site/data/architecture.json");
  const deployed = arch.deployed.map((d) => d.service).join(" ");
  for (const planned of ["Cognito", "SQS", "EventBridge", "X-Ray"]) assert.ok(!deployed.includes(planned), `${planned} must not be deployed`);
});
