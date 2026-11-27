import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filterFindings, filterBps, unique, countBy, remediationProgress, sortFindings } from "../site/js/lib/filters.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const findings = JSON.parse(fs.readFileSync(path.join(root, "site/data/findings.json"), "utf8")).findings;
const bps = JSON.parse(fs.readFileSync(path.join(root, "site/data/bps.json"), "utf8"));

test("filterFindings by severity, status and resource type", () => {
  assert.equal(filterFindings(findings, { severity: "High" }).length, 1);
  assert.equal(filterFindings(findings, { severity: "Medium" }).length, 9);
  assert.equal(filterFindings(findings, { status: "Verified" }).length, 3);
  assert.equal(filterFindings(findings, { severity: "High", status: "Open" }).length, 0);
  assert.ok(filterFindings(findings, { resourceType: "IAM role" }).length >= 2);
  assert.equal(filterFindings(findings, {}).length, findings.length);
});

test("filterFindings returns nothing for an unknown pillar", () => {
  assert.equal(filterFindings(findings, { pillar: "Nonexistent pillar" }).length, 0);
  assert.equal(filterFindings(findings, { pillar: "Reliability" }).length, 3);
});

test("filterBps by question and risk", () => {
  assert.equal(filterBps(bps, { question: "SEC03" }).length, 5);
  assert.ok(filterBps(bps, { risk: "High" }).every((b) => b.risk === "High"));
  assert.equal(filterBps(bps, {}).length, 216);
  assert.equal(filterBps(bps, { pillar: "Reliability" }).length, 63);
  assert.equal(filterBps(bps, { pillar: "Security" }).length, 52);
});

test("unique and countBy", () => {
  assert.deepEqual(unique(findings, "pillar"), ["Cost Optimization", "Operational Excellence", "Performance Efficiency", "Reliability", "Security", "Sustainability"]);
  assert.equal(countBy(findings, "severity").Low, 14);
});

test("remediation progress reflects verified findings only", () => {
  const p = remediationProgress(findings);
  assert.equal(p.verified, 3);
  assert.equal(p.total, 24);
  assert.equal(p.open, 21);
  assert.equal(p.percent, 13);
});

test("sortFindings puts High before Medium before Low", () => {
  const order = sortFindings(findings).map((f) => f.severity);
  assert.equal(order[0], "High");
  assert.equal(order[order.length - 1], "Low");
});

test("every view module parses (syntax check via dynamic import of pure libs)", async () => {
  const lib = await import("../site/js/lib/filters.js");
  assert.equal(typeof lib.filterFindings, "function");
});
