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
  const sec = bps.filter((r) => r.pillar === "Security");
  const afterCounts = countStatuses(sec.map((r) => ({ status: r.statusAfter })));
  assert.deepEqual(afterCounts, { Implemented: 8, "Partially Implemented": 18, "Not Implemented": 4, "Not Applicable": 7, "Cannot Determine": 15 });
  assert.equal(sec.length, 52);
  assert.equal(bps.length, 216); // 52 Security + 164 from the other five pillars
});

test("every finding references real BPs and counts match the report", () => {
  const ids = new Set([...parseLedger(before), ...parseLedger(read("reports/wa-review-other-pillars.md"))].map((r) => r.id));
  const { findings } = json("data-src/findings.curated.json");
  for (const f of findings) for (const bp of f.bps) assert.ok(ids.has(bp), `${f.id} references unknown ${bp}`);
  assert.deepEqual(severityCounts(findings, "before"), { Critical: 0, High: 1, Medium: 4, Low: 6 }); // first run
  assert.deepEqual(severityCounts(findings, "after"), { Critical: 0, High: 0, Medium: 8, Low: 13 }); // all six pillars, after the Verified findings (H1, R1, G1) are removed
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

// ---- the other five pillars ----
const other = read("reports/wa-review-other-pillars.md");

test("other-pillars report is a complete ledger: 164 unique BPs across 39 questions", () => {
  const rows = parseLedger(other);
  assert.equal(rows.length, 164);
  assert.equal(new Set(rows.map((r) => r.id)).size, 164);
  assert.equal(new Set(rows.map((r) => r.question)).size, 39);
  assert.ok(rows.every((r) => !r.id.startsWith("SEC")));
});

test("other-pillars headline counts match its own ledger", () => {
  const c = countStatuses(parseLedger(other));
  assert.match(other, /31 Implemented, 65 Partially Implemented, 31 Not Implemented, 18 Not Applicable, 19 Cannot Determine/);
  assert.deepEqual(c, { Implemented: 31, "Partially Implemented": 65, "Not Implemented": 31, "Not Applicable": 18, "Cannot Determine": 19 });
});

test("per-question rollup in the report has one row for each of the 39 questions", () => {
  const rows = other.split("\n").filter((l) => /^\| (OPS|REL|PERF|COST|SUS)\d{2} /.test(l));
  assert.equal(rows.length, 39);
});

test("a Not Implemented row always cites code or IaC, never a bare absence", () => {
  for (const r of parseLedger(other).filter((x) => x.status === "Not Implemented")) {
    assert.match(r.evidence, /\[C\]|\[L\]/, `${r.id} has no code or live evidence tag`);
  }
});

test("every Medium or High best practice in either review is covered by a finding", () => {
  const covered = new Set(json("data-src/findings.curated.json").findings.flatMap((f) => f.bps));
  const rows = [...parseLedger(read("reports/wa-review-after-full.md")), ...parseLedger(other)].filter((r) => r.risk === "Medium" || r.risk === "High");
  assert.ok(rows.length >= 20);
  const uncovered = rows.filter((r) => !covered.has(r.id)).map((r) => r.id);
  assert.deepEqual(uncovered, [], `Medium or High rows with no finding: ${uncovered.join(", ")}`);
});

test("pillar scores are parsed for all six pillars", () => {
  const review = json("site/data/review.json");
  for (const p of review.pillars) {
    assert.equal(p.reviewed, true, p.name);
    assert.ok(p.score >= 1 && p.score <= 5, `${p.name} score`);
  }
  const sec = review.pillars.find((p) => p.id === "security");
  assert.equal(sec.scoreBefore, 3);
  assert.equal(sec.score, 4);
});

test("findings are grouped under real pillar names", () => {
  const names = new Set(json("site/data/review.json").pillars.map((p) => p.name));
  for (const f of json("data-src/findings.curated.json").findings) assert.ok(names.has(f.pillar), `${f.id} has pillar ${f.pillar}`);
});

// ---- remediation integrity ----
test("every Verified finding has a remediation case, a resolution note and evidence", () => {
  const { findings, remediations } = json("data-src/findings.curated.json");
  for (const f of findings.filter((x) => x.status === "Verified")) {
    const rem = remediations.find((r) => r.findingId === f.id);
    assert.ok(rem, `${f.id} is Verified but has no remediation case`);
    assert.equal(f.remediationId, rem.id);
    assert.ok(rem.stages.every((s) => s.state === "done"), `${rem.id} has stages that are not done`);
    assert.ok(rem.filesChanged.length > 0 && rem.artifacts.length > 0);
    if (rem.id !== "RM1") assert.ok(rem.evidence && rem.evidence.before && rem.evidence.after, `${rem.id} needs its own before and after evidence`);
  }
});

test("remediation cases reference real findings and have unique ids", () => {
  const { findings, remediations } = json("data-src/findings.curated.json");
  const ids = new Set(findings.map((f) => f.id));
  assert.equal(new Set(remediations.map((r) => r.id)).size, remediations.length);
  for (const r of remediations) assert.ok(ids.has(r.findingId), `${r.id} references unknown finding ${r.findingId}`);
});

test("a finding that is not fully fixed never claims Verified", () => {
  const { findings, remediations } = json("data-src/findings.curated.json");
  for (const r of remediations.filter((x) => x.stages.some((s) => s.state !== "done"))) {
    const f = findings.find((x) => x.id === r.findingId);
    assert.notEqual(f.status, "Verified", `${f.id} has an unfinished remediation but is marked Verified`);
  }
});

test("a finding with a resolution note says whether it is Verified, In progress or Open", () => {
  const { findings } = json("data-src/findings.curated.json");
  for (const f of findings.filter((x) => x.resolution)) assert.ok(["Verified", "In progress", "Open"].includes(f.status), `${f.id}: ${f.status}`);
});
