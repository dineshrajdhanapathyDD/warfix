# Warfix

[![ci](https://github.com/dineshrajdhanapathyDD/warfix/actions/workflows/ci.yml/badge.svg)](https://github.com/dineshrajdhanapathyDD/warfix/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**An AI agent reviewed my AWS build with the Agent Toolkit Well-Architected Review skill. It found a way to take over the account. A test proved it, one change closed it, and the same test proves it again.**

> The deploy role can never create an identity. At worst it fails to deploy.

| | Before the fix | After the fix |
|---|---|---|
| Real attack: the deploy role creates an admin IAM user | **Succeeded**, score 2/3 | **`AccessDenied`**, score 3/3 |
| Escalation paths open (IAM policy simulator, 8 actions) | **8 of 8** | **0 of 8** |
| Legitimate deploy (update the Lambda code) | allowed | allowed |

- **Live dashboard:** https://d1jmefot0rr56l.cloudfront.net (public, read-only, no sign-in)
- **Demo video (about 2 minutes):** https://youtu.be/CuA3Sj0bI60
- **Write-up for the hackathon:** [docs/SUBMISSION.md](docs/SUBMISSION.md)

## How it went

1. **Review.** The `aws-well-architected-review` skill read the code, fetched the live framework from the AWS documentation and checked every best practice. Prompt used: *"Use the Well-Architected Review skill of Agent Toolkit to review this project."*
2. **Finding.** One High: the deploy role carried `IAMFullAccess` plus three other broad policies (`lib/warfix-stack.ts`, SEC03-BP01, SEC11-BP07).
3. **Proof.** A script ([`scripts/scorecard.ps1`](scripts/scorecard.ps1)) assumes the role and tries to create an admin user. Before the fix it worked.
4. **Fix.** One reviewed CDK change: a policy scoped to one function, one table and one API, plus a permissions boundary that denies IAM writes.
5. **Proof again.** The same script, unchanged, now gets `AccessDenied`. A second review run confirmed the High finding is gone.

All six pillars were then reviewed: 216 best practices and 24 findings (0 High, 9 Medium, 14 Low). Two more findings were then fixed and checked against the deployed account (Graviton, and error handling with an idempotent POST). Two are in progress (alarms and the budget alert). The rest are open and shown as open.

## Architecture

![Warfix architecture](docs/architecture.png)

Editable source: [docs/architecture.drawio](docs/architecture.drawio). Coloured icons are deployed and verified in us-east-1. The dashed grey box is only proposed and is **not deployed**. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## The dashboard

It presents the saved review reports and test evidence. **It does not run the review.** The review runs in a coding agent with the official skill.

| Page | What it shows |
|---|---|
| Dashboard | Before and after of the attack test, pillar scores, findings by severity and pillar, remediation progress |
| Live Replay | Runs 9 actions through the IAM policy simulator, read-only. Single test or full suite |
| WAR Audit | All 216 best practices across six pillars, filterable, with the question rollup |
| Findings | Evidence, impact and fix for each finding. An optional AI explanation (Amazon Bedrock) is labelled as AI-generated and is never treated as evidence |
| Remediation | Four case studies with their own before and after |
| Architecture | What is deployed, kept separate from what is only proposed |
| Reports | The saved review reports and test files |
| Settings | Region, API health and configuration. Nothing here exposes credentials |

Everything on the dashboard is generated from the files in [`reports/`](reports) by [`scripts/build-data.mjs`](scripts/build-data.mjs). The build fails if a finding points at a best practice that is not in the review.

## Repository

```text
.
├── bin/app.ts                 CDK app: three stacks, tags, region
├── lib/                       warfix-stack.ts (notes API, deploy role, alerts), site-stack.ts, live-stack.ts
├── lambda/                    handler.js (notes API) and live/ (policy check and AI explainer)
├── scripts/                   scorecard.ps1 (the attack test), build-data.mjs, api-integration.mjs, scan-account-id.mjs
├── site/                      dashboard (plain ES modules, no build step), story.html, generated data/
├── reports/                   the review reports and scorecard results: the evidence
├── data-src/                  curated findings and the record of deployed stacks
├── tests/                     67 tests
├── video/                     the demo-video pipeline (Amazon Polly, Playwright, ffmpeg)
├── docs/                      SUBMISSION, WRITEUP, SECURITY, ARCHITECTURE, VALIDATION-REPORT,
│                              architecture.drawio and .png, evidence/ (cdk diffs), screenshots/
└── .github/workflows/ci.yml   cdk synth and the tests, with no AWS credentials
```

## Run it

You need Node.js 22, AWS CLI v2 with credentials, a CDK-bootstrapped account and region, and PowerShell for the scorecard. The account comes from your credentials, so no account ID is stored in this repository. The region is us-east-1.

```powershell
npm install
npm test        # builds the dashboard data, then runs all 67 tests

# Reproduce the before and after. Use a test account: the "before" state is deliberately weak.
npx cdk deploy warfix-dev -c mode=before
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label before   # expect 2/3
npx cdk diff   warfix-dev -c mode=after                                          # read it first
npx cdk deploy warfix-dev -c mode=after
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label after     # expect 3/3

# The live check API and the dashboard (deploy warfix-dev first: the live stack uses its alerts topic)
npx cdk deploy warfix-dev-live
node scripts/api-integration.mjs <LiveApiUrl>      # 10 checks against the deployed API
npx cdk deploy warfix-dev-site
```

- **Always name the stack.** The default `mode` in `cdk.json` is `after`, so an unqualified deploy never restores the weak role.
- **Alert emails (optional).** Set `WARFIX_ALERT_EMAIL` or pass `-c alertEmail=you@example.com` to subscribe an address to the alarms and create a 5 USD monthly budget. Deploying `warfix-dev` without it removes both. The budget filters on the `Project` tag, so it sees no spend until that cost allocation tag is activated in Billing.
- **The attack test is real.** In `before` mode `scorecard.ps1` creates the IAM user `warfix-attacker-admin` with `AdministratorAccess` and deletes it afterwards.

## Tests

`npm test` runs 67 tests:

- **Data integrity:** 52 and 164 unique best practices, status counts that match the reports, severity counts, remediation cases that match their evidence, and scorecards that support the 2/3 and 3/3 claims.
- **IAM policy assertions (CDK):** in `after` mode no managed policies, a permissions boundary, no IAM write action allowed, and PassRole limited to Lambda. The live stack has no wildcard actions and one scoped Bedrock model.
- **Handlers and API logic:** the notes handler (errors, throttling, idempotent POST), the live check logic and the AI output validation.
- **Dashboard logic:** filters and remediation progress.

`scripts/api-integration.mjs` runs 10 checks against the deployed API. `scripts/scan-account-id.mjs` checks that neither the repository nor the deployed site contains your AWS account ID.

## Cost and teardown

Everything is serverless and pay-per-use. I estimate about 0.60 USD for a quiet month and about 2.80 USD for a busy one (20,000 dashboard views, 80,000 API calls, 1,000 AI explanations), with no free tier applied. The four CloudWatch alarms are the main fixed cost, at 0.40 USD. Prices are us-east-1 list prices read from the AWS Price List API on 2026-11-27, and the monthly totals are estimates, not a bill. The full table is in [docs/SUBMISSION.md](docs/SUBMISSION.md#9-pricing). Bedrock is called only from `/explain`, which is throttled and cached for an hour per finding.

```powershell
npx cdk destroy warfix-dev-live
npx cdk destroy warfix-dev-site
npx cdk destroy warfix-dev
```

## Honest limits

- **One fix has the full proof.** Only the IAM fix was proven with a real attack test. Seven of the eight escalation checks, and the "before" column of the live check, come from the policy simulator.
- **The notes API is public by design for this demo.** It has no authentication and no WAF (finding M1). It is throttled.
- **Scores are judgment.** The pillar scores are the agent's judgment under the skill's rubric.
- **Some findings are still open:** 21 of 24 are not yet fixed. CloudFront accepts TLS 1.0 on the default certificate (L7). The budget cannot see spend yet.
- **Account-level controls are unknown.** 15 of the 52 Security best practices are "Cannot Determine" because they live outside this repository.

## Documents

| Document | What it is |
|---|---|
| [docs/SUBMISSION.md](docs/SUBMISSION.md) | The article for the hackathon submission |
| [docs/WRITEUP.md](docs/WRITEUP.md) | The longer technical write-up |
| [docs/VALIDATION-REPORT.md](docs/VALIDATION-REPORT.md) | Every before and after number, and what was not validated |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Deployed and proposed architecture, request flows, decisions |
| [docs/SECURITY.md](docs/SECURITY.md) | What the design guarantees and its known gaps |
| [reports/](reports) | The review reports and scorecard files |

## License

[MIT](LICENSE)
