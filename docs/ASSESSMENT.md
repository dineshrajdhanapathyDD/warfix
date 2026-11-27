# Warfix 2.0: Phase 1 technical assessment and plan

> **Superseded in part (2026-11-27):** this is the Phase 1 snapshot. Since then a full second Security review and a first review of the other five pillars were run, so all six pillars are now reviewed. See eports/ and docs/VALIDATION-REPORT.md.

Date: 2026-11-27. Source of truth: this repository and the deployed stacks in account <account-id>, us-east-1.

## 1. What exists today (verified)

| Area | Fact | Evidence |
|---|---|---|
| Frontend | One static HTML page, no framework, no build step. 4 screenshots. | `site/index.html`, `site/img/` |
| Hosting | Private S3 bucket behind CloudFront with origin access control. Security headers policy. | `lib/site-stack.ts`, stack `warfix-dev-site` |
| Backend | One Lambda (Node.js 22, inline code). `GET /` lists notes, `POST /` creates a note. | `lambda/handler.js` |
| API | API Gateway REST, stage `dev`, throttle 20 rps, burst 40, no authorizer, no WAF. | `lib/warfix-stack.ts:48-59` |
| Data | DynamoDB `warfix-dev-notes`, on-demand, point-in-time recovery, default encryption. | `lib/warfix-stack.ts:23-31` |
| IAM | Lambda role scoped to PutItem and Query. Deploy role `warfix-dev-deploy-role` trusted by one IAM user. Mode `after`: scoped inline policy plus permissions boundary. | `lib/warfix-stack.ts:61-148` |
| IaC | AWS CDK TypeScript, two stacks, `-c mode=before\|after`. Default mode is `after`. | `bin/app.ts`, `cdk.json` |
| Validation | PowerShell scorecard, 3 checks, writes JSON evidence. Before 2/3, after 3/3. | `scripts/scorecard.ps1`, `reports/scorecard-*.json` |
| Review artifacts | Security pillar review, 52 of 52 best practices, plus a targeted delta for 5 best practices. | `reports/wa-review-before.md`, `reports/wa-review-after.md` |
| CI/CD | None. No GitHub Actions workflow. | no `.github/` |

The two "before" and "after" claims are backed by saved evidence: `reports/scorecard-before.json` (2/3, role created `warfix-attacker-admin`) and `reports/scorecard-after.json` (3/3, `AccessDenied` on `CreateUser`).

## 2. What does NOT exist (must not be shown as deployed)

Cognito, any authentication, SQS, a dead-letter queue, EventBridge, Bedrock, X-Ray, CloudWatch alarms, API access logs, a reports bucket, any GitHub Actions workflow, any API other than the notes API.

## 3. Review data available (must not be invented)

- Security pillar: 52 best practices evaluated. Findings: 0 Critical, 1 High, 4 Medium, 6 Low (before). The after state has 0 High.
- Other five pillars (Operational Excellence, Reliability, Performance Efficiency, Cost Optimization, Sustainability): **not reviewed**. The dashboard must show "not yet reviewed" for them.
- Review history: one full Security review (before) and one targeted delta (after). A full second run on the after state has not been done.
- The official skill `aws-well-architected-review` was loaded from `~/.kiro/skills/aws-well-architected-review` and run in this session. The frontend does not run it and must say so.

## 4. Risks in the requested scope

1. **Time.** The submission window closes Nov 30, 1:00 pm PT. The full specification is several days of work.
2. **Hackathon brief.** It asks for one well-executed fix. A platform with many services dilutes the story and adds ways to break the working demo.
3. **Live Replay.** A public button must not run real attacks. A real run creates an admin IAM user in the account. Live checks must use the IAM policy simulator. Real attack evidence stays as recorded CLI output.
4. **Weak-role copy.** A side-by-side live comparison needs the over-privileged role deployed next to the fixed one.
5. **Auth.** Earlier you chose MVP scope with no auth. Cognito adds a user pool, a JWT authorizer, a sign-in flow and token handling, none of which exists today.
6. **Bedrock.** Adds per-call cost and a new IAM permission. It must receive finding text only.

## 5. Proposed plan

| Phase | Scope | AWS change |
|---|---|---|
| 2 | Redesign `site/` into a sidebar dashboard (vanilla ES modules, no build step). Data comes from JSON files generated from the real reports. Sections: Dashboard, Live Replay, WAR Audit, Findings, Remediation, Architecture, Reports, Settings. | Site re-deploy only |
| 3 | `scripts/build-data.mjs` converts the review reports and scorecard JSON into `site/data/*.json`. Findings filters and detail view. Remediation case study for H1. | None |
| 4 | Live check API: one Lambda calling `iam:SimulatePrincipalPolicy` for the weak and fixed roles, plus one throttled API route. Optional CloudWatch alarm for 5xx. | New stack, small cost |
| 5 | Tests: `node:test` for data builder and UI modules, CDK assertion tests for the IAM policy and boundary, an API integration test, a Playwright flow for the main path. | None |
| 6 | Full second run of the official skill on the after state, saved as `reports/wa-review-after-full.md`. Optionally per-pillar runs for the other five pillars. | None |
| 7 | README, architecture diagram (actual vs proposed shown separately), SECURITY.md, before and after validation report, video script update. | None |

## 6. Decisions needed before Phase 2

1. **Authentication:** none (public read-only dashboard, status shown as "not implemented"), or Cognito?
2. **Live Replay:** simulator-only live checks plus recorded real evidence (recommended), or add real authenticated test runs?
3. **Bedrock assistants:** skip (recommended for the deadline), or one "Explain this finding" feature using Nova Lite?
4. **Frontend:** vanilla ES modules (recommended, matches the existing site and deploy path), or React with Vite?
5. **Weak-role copy** deployed for live comparison until teardown: accepted or not?
6. **Other pillars:** show "not yet reviewed" (recommended), or run per-pillar reviews of the other five?
