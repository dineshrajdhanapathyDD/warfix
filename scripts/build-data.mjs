// Builds site/data/*.json (and lambda/live/findings.json) from the real review artifacts.
// Usage: node scripts/build-data.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PILLARS = [
  { id: "operational-excellence", name: "Operational Excellence", prefix: "OPS" },
  { id: "security", name: "Security", prefix: "SEC" },
  { id: "reliability", name: "Reliability", prefix: "REL" },
  { id: "performance-efficiency", name: "Performance Efficiency", prefix: "PERF" },
  { id: "cost-optimization", name: "Cost Optimization", prefix: "COST" },
  { id: "sustainability", name: "Sustainability", prefix: "SUS" },
];
const STATUSES = ["Implemented", "Partially Implemented", "Not Implemented", "Not Applicable", "Cannot Determine"];
const BP_ID = /^[A-Z]{2,5}\d{2}-BP\d{2}$/;

const clean = (s) => s.replace(/\*\*/g, "").trim();

function section(md, heading) {
  const start = md.indexOf(heading);
  if (start < 0) throw new Error(`Section not found: ${heading}`);
  const rest = md.slice(start + heading.length);
  const next = rest.search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next);
}

function tableRows(block) {
  return block
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()))
    .filter((cells) => !cells.every((c) => /^-+$/.test(c)));
}

/** Parse the "Full BP Ledger" table of the before report. */
export function parseLedger(md) {
  const rows = tableRows(section(md, "## Full BP Ledger"))
    .filter((c) => BP_ID.test(c[0]))
    .map((c) => {
      if (c.length !== 5) throw new Error(`Ledger row for ${c[0]} has ${c.length} columns, expected 5`);
      const [id, status, risk, evidence, recommendation] = c;
      const st = clean(status);
      if (!STATUSES.includes(st)) throw new Error(`Unknown status "${st}" for ${id}`);
      return { id, question: id.split("-")[0], status: st, risk: clean(risk), evidence, recommendation };
    });
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.id)) throw new Error(`Duplicate BP id ${r.id}`);
    seen.add(r.id);
  }
  return rows;
}

/** Parse the per-question table of the before report. */
export function parseQuestions(md) {
  return tableRows(section(md, "## Per-question assessment"))
    .filter((c) => /^[A-Z]{2,5}\d{2}\s/.test(c[0]))
    .map((c) => {
      const m = c[0].match(/^([A-Z]{2,5}\d{2})\s+(.*)$/);
      return { id: m[1], title: m[2], status: clean(c[1]), risk: clean(c[2]) };
    });
}

/** Parse the "Pillar scorecard" table: lower-cased pillar name -> integer score 1-5. */
export function parsePillarScores(md) {
  const out = {};
  for (const c of tableRows(section(md, "## Pillar scorecard"))) {
    const score = Number(c[1]);
    if (c.length >= 2 && Number.isInteger(score) && score >= 1 && score <= 5) out[c[0].toLowerCase()] = score;
  }
  return out;
}

/** Pillar name for a question id such as OPS03 or SEC11. */
export function pillarOf(questionId) {
  const prefix = questionId.replace(/\d+$/, "");
  const p = PILLARS.find((x) => x.prefix === prefix);
  if (!p) throw new Error(`No pillar for question ${questionId}`);
  return p.name;
}

/** Parse the delta table of the after report: BP id -> after status. */
export function parseDelta(md) {
  const out = {};
  for (const c of tableRows(section(md, "# Well-Architected Review (delta)").split("## Updated totals")[0])) {
    const m = c[0] && c[0].match(/^([A-Z]{2,5}\d{2}-BP\d{2})\b/);
    if (m && c.length >= 3) {
      const status = clean(c[2]).split(",")[0].trim(); // "Partially Implemented, Medium" -> status only
      if (!STATUSES.includes(status)) throw new Error(`Unknown after-status "${status}" for ${m[1]}`);
      out[m[1]] = status;
    }
  }
  return out;
}

export function countStatuses(rows) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of rows) counts[r.status] += 1;
  return counts;
}

export function severityCounts(findings, state) {
  const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  for (const f of findings) {
    if (state === "after" && f.status === "Verified") continue;
    if (state === "before" && f.introducedIn === "after") continue; // not present in the first review
    counts[f.severity] += 1;
  }
  return counts;
}

const SERVICE_NAMES = {
  "AWS::S3::Bucket": "Amazon S3",
  "AWS::CloudFront::Distribution": "Amazon CloudFront",
  "AWS::ApiGateway::RestApi": "Amazon API Gateway",
  "AWS::Lambda::Function": "AWS Lambda",
  "AWS::DynamoDB::Table": "Amazon DynamoDB",
  "AWS::IAM::Role": "AWS IAM",
  "AWS::IAM::ManagedPolicy": "AWS IAM",
  "AWS::Logs::LogGroup": "Amazon CloudWatch Logs",
  "AWS::Bedrock::Guardrail": "Amazon Bedrock",
  "AWS::SNS::Topic": "Amazon SNS",
  "AWS::CloudWatch::Alarm": "Amazon CloudWatch alarms",
  "AWS::Budgets::Budget": "AWS Budgets",
};

/** Derive the deployed service list from CloudFormation templates of stacks verified as deployed. */
export function deriveArchitecture(stacks, outDir) {
  const services = {};
  for (const stack of stacks) {
    const file = path.join(outDir, `${stack}.template.json`);
    if (!fs.existsSync(file)) throw new Error(`Missing template ${file}; run cdk synth`);
    const tpl = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    for (const [logical, res] of Object.entries(tpl.Resources)) {
      const svc = SERVICE_NAMES[res.Type];
      if (!svc) continue;
      (services[svc] ||= new Set()).add(`${stack}: ${logical.replace(/[0-9A-F]{8}$/, "")}`);
    }
  }
  if (stacks.includes("warfix-dev-live")) {
    // Bedrock and the IAM simulator are API calls made by the live Lambda, not CloudFormation resources.
    services["Amazon Bedrock"] = new Set(["warfix-dev-live: InvokeModel permission on one model (Nova 2 Lite inference profile)"]);
    services["AWS IAM"] = new Set([...(services["AWS IAM"] ?? []), "warfix-dev-live: read-only policy simulation calls"]);
  }
  return Object.entries(services)
    .map(([service, set]) => ({ service, resources: [...set].sort() }))
    .sort((a, b) => a.service.localeCompare(b.service));
}

function readJson(rel) {
  // Windows PowerShell writes a UTF-8 BOM; JSON.parse rejects it.
  return JSON.parse(fs.readFileSync(path.join(root, rel), "utf8").replace(/^\uFEFF/, ""));
}
function write(rel, obj) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
}

export function build() {
  const beforeMd = fs.readFileSync(path.join(root, "reports/wa-review-before.md"), "utf8");
  const afterFullMd = fs.readFileSync(path.join(root, "reports/wa-review-after-full.md"), "utf8");
  const curated = readJson("data-src/findings.curated.json");

  const ledger = parseLedger(beforeMd);
  const questions = parseQuestions(beforeMd);
  const afterLedger = parseLedger(afterFullMd); // full second run of the skill on the current state

  const otherMd = fs.readFileSync(path.join(root, "reports/wa-review-other-pillars.md"), "utf8");
  const otherLedger = parseLedger(otherMd); // first review of the other five pillars
  const otherQuestions = parseQuestions(otherMd);

  const ids = new Set(ledger.map((r) => r.id));
  const afterById = new Map(afterLedger.map((r) => [r.id, r]));
  if (afterLedger.length !== ledger.length) throw new Error(`After ledger has ${afterLedger.length} rows, expected ${ledger.length}`);
  for (const id of ids) if (!afterById.has(id)) throw new Error(`After ledger is missing ${id}`);

  const securityBps = ledger.map((r) => ({
    ...r,
    pillar: "Security",
    reviewedBefore: true,
    statusAfter: afterById.get(r.id).status,
    riskAfter: afterById.get(r.id).risk,
    evidenceAfter: afterById.get(r.id).evidence,
    recommendationAfter: afterById.get(r.id).recommendation,
  }));
  const otherBps = otherLedger.map((r) => ({ ...r, pillar: pillarOf(r.question), reviewedBefore: false, statusAfter: r.status, riskAfter: r.risk, evidenceAfter: r.evidence, recommendationAfter: r.recommendation }));
  const bps = [...securityBps, ...otherBps];
  const allIds = new Set(bps.map((r) => r.id));
  if (allIds.size !== bps.length) throw new Error("Duplicate BP ids across reviews");
  for (const f of curated.findings) for (const bp of f.bps) if (!allIds.has(bp)) throw new Error(`Finding ${f.id} references unknown BP ${bp}`);

  const before = countStatuses(ledger);
  const after = countStatuses(securityBps.map((r) => ({ status: r.statusAfter })));
  const byPillar = Object.fromEntries(PILLARS.map((p) => [p.name, countStatuses(bps.filter((b) => b.pillar === p.name).map((b) => ({ status: b.statusAfter })))]));
  const allQuestions = [...questions.map((q) => ({ ...q, pillar: "Security" })), ...otherQuestions.map((q) => ({ ...q, pillar: pillarOf(q.id) }))];
  const scoresBefore = parsePillarScores(beforeMd);
  const scoresAfter = { ...parsePillarScores(afterFullMd), ...parsePillarScores(otherMd) };

  const sb = readJson("reports/scorecard-before.json");
  const sa = readJson("reports/scorecard-after.json");

  const deployedFile = readJson("data-src/deployed-stacks.json");
  const deployed = deriveArchitecture(deployedFile.stacks, path.join(root, "cdk.out"));

  const review = {
    generatedFrom: ["reports/wa-review-before.md", "reports/wa-review-after-full.md", "reports/wa-review-other-pillars.md"],
    skill: "aws-well-architected-review (Agent Toolkit for AWS)",
    note: "The review was run by the coding agent with the official skill. This dashboard only presents its saved output.",
    pillars: PILLARS.map((p) => {
      const rows = bps.filter((b) => b.pillar === p.name);
      const qs = allQuestions.filter((q) => q.pillar === p.name);
      return {
        ...p,
        reviewed: rows.length > 0,
        bpCount: rows.length || null,
        questionCount: qs.length || null,
        score: scoresAfter[p.name.toLowerCase()] ?? null,
        scoreBefore: scoresBefore[p.name.toLowerCase()] ?? null,
      };
    }),
    questions: allQuestions,
    statusCounts: { before, after, byPillar },
    severity: { before: severityCounts(curated.findings, "before"), after: severityCounts(curated.findings, "after") },
    maturity: { before: "3/5", after: "4/5 (full second run)" },
    history: curated.history,
  };

  const findings = { findings: curated.findings, remediations: curated.remediations };
  const scorecards = {
    before: { ...sb, source: "reports/scorecard-before.json" },
    after: { ...sa, source: "reports/scorecard-after.json" },
  };
  const architecture = {
    deployed,
    deployedStacks: deployedFile.stacks,
    verifiedAt: deployedFile.verifiedAt,
    planned: curated.planned,
  };

  write("site/data/review.json", review);
  write("site/data/bps.json", bps);
  write("site/data/findings.json", findings);
  write("site/data/scorecards.json", scorecards);
  write("site/data/architecture.json", architecture);
  // The explain Lambda reads findings from its own bundle so users cannot supply prompt text.
  write("lambda/live/findings.json", { findings: curated.findings.map(({ id, severity, pillar, bps: b, title, description, impact, recommendation, resource, status, resolution }) => ({ id, severity, pillar, bps: b, title, description, impact, recommendation, resource, status, resolution })) });

  // Copy report artifacts so the dashboard can link to them.
  const artifacts = ["reports/wa-review-before.md", "reports/wa-review-after.md", "reports/wa-review-after-full.md", "reports/wa-review-other-pillars.md", "reports/scorecard-before.json", "reports/scorecard-after.json", "docs/evidence/cdk-diff-after.txt", "docs/evidence/cdk-diff-before.txt", "docs/WRITEUP.md"];
  for (const a of artifacts) {
    const src = path.join(root, a);
    if (!fs.existsSync(src)) continue;
    const dest = path.join(root, "site/artifacts", path.basename(a));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
  return { bps: bps.length, before, after, findings: curated.findings.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const r = build();
  console.log(`Built data: ${r.bps} BPs, ${r.findings} findings`);
  console.log("Status before:", JSON.stringify(r.before));
  console.log("Status after: ", JSON.stringify(r.after));
}
