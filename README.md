# Warfix

**An AWS security and Well-Architected review control center, built around one real finding.**

> The deploy role can never create an identity. At worst it fails to deploy.

An agent reviewed this AWS build with the Well-Architected Review skill from Agent Toolkit for AWS. The review flagged an over-privileged deploy role. One change fixed it, and the same tests prove the difference.

| | Before | After |
|---|---|---|
| Real attack (create an admin IAM user), command-line scorecard | Succeeded, score 2/3 | `AccessDenied`, score 3/3 |
| Escalation paths open (IAM policy simulator, 8 actions) | 8 of 8 | 0 of 8 |
| Legitimate deploy (update Lambda code) | allowed | allowed |

**Live dashboard:** https://d1jmefot0rr56l.cloudfront.net
Story page: https://d1jmefot0rr56l.cloudfront.net/story.html

Docs: [WRITEUP.md](WRITEUP.md) · [SECURITY.md](SECURITY.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/VALIDATION-REPORT.md](docs/VALIDATION-REPORT.md) · [docs/ASSESSMENT.md](docs/ASSESSMENT.md)

## What the official skill does and what this app does

The review is run by the coding agent with the official `aws-well-architected-review` skill (Agent Toolkit for AWS). **This app does not run the skill.** It presents the saved review output (`reports/`), the remediation, and test evidence. To produce a review, prompt your agent: "Use the Well-Architected Review skill of Agent Toolkit to review this project."

## Dashboard

Sidebar sections: Dashboard, Live Replay, WAR Audit, Findings, Remediation, Architecture, Reports, Settings.

- **Data is generated from the real files** (`scripts/build-data.mjs` reads `reports/*.md` and the scorecard JSON into `site/data/`). The build fails if a finding points at a best practice that is not in the review.
- **All six pillars are reviewed** by the official skill: Security twice (52 best practices, before and after the fix) and the other five once (164 best practices). That is 216 best practices and 24 findings as reviewed: 0 High, 9 Medium, 14 Low. Since then three have been fixed and verified (H1, G1, R1) and one is in progress (O1), so 21 recommendations remain pending. Scores: Security 3→4, Operational Excellence 2, Reliability 3, Performance Efficiency 3, Cost Optimization 3, Sustainability 3 (the agent's judgment under the skill's rubric). The reports are in `reports/`.
- **Live Replay** calls a read-only API that uses the IAM policy simulator on the old four policies and on the deployed role. It creates and changes nothing. The real attack results are shown from the recorded command-line runs.
- **AI explainer** (Amazon Bedrock, Nova 2 Lite) explains one saved finding. It accepts only finding ids, output is validated, and it is always labelled AI-generated and not evidence.

## What is deployed (us-east-1)

| Stack | Contents |
|---|---|
| `warfix-dev` | Notes API (API Gateway, Lambda on arm64, DynamoDB), the deploy role, an SNS alerts topic and two alarms. `-c mode=before\|after`; default `after` |
| `warfix-dev-site` | Private S3 bucket behind CloudFront (origin access control) serving `site/` |
| `warfix-dev-live` | Live check API: one Lambda, three routes (`/health`, `/check`, `/explain`), least-privilege role, throttled, arm64, two alarms |

Not deployed, and shown as such: Cognito, SQS and dead-letter queue, EventBridge, X-Ray, GitHub Actions OIDC, and X-Ray. The four alarms, the SNS topic and a 5 USD monthly AWS Budget are deployed, and the email subscription is confirmed. One thing is still missing: the budget cannot see spend until the `Project` cost allocation tag is activated in billing. Pass your address with `-c alertEmail=...` or the `WARFIX_ALERT_EMAIL` environment variable (it is never stored in the repository, and deploying `warfix-dev` without it removes the subscription and the budget). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prerequisites

Node.js 22, AWS CLI v2 with credentials, CDK bootstrapped in the target account and region, PowerShell for the scorecard script. Account and region are set in `bin/app.ts`.

## Run it

```powershell
npm install
npm test            # builds data, then runs all tests (no AWS needed except cdk.out from `npx cdk synth`)

# Reproduce the before and after (use a test account: the before state is deliberately weak)
npx cdk deploy warfix-dev -c mode=before
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label before   # expect 2/3
npx cdk diff   warfix-dev -c mode=after
npx cdk deploy warfix-dev -c mode=after
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label after    # expect 3/3

# Dashboard and live API
npx cdk deploy warfix-dev-live
node scripts/api-integration.mjs <LiveApiUrl>      # 10 integration checks against the deployed API
npx cdk deploy warfix-dev-site
```

Always name the stack. The default `mode` in `cdk.json` is `after`, so an unqualified deploy never restores the weak role. Show `cdk diff` before every deploy.

The scorecard assumes the deploy role and tries to create IAM user `warfix-attacker-admin` with `AdministratorAccess`. In `before` mode that succeeds, so run it only in a test account. The script deletes the user after every run.

## Tests

`npm test` runs 67 tests:
- **Data integrity:** 52 unique best practices, status counts match the report, finding severity counts match, scorecard files support the 2/3 and 3/3 claims, planned services are never listed as deployed.
- **Lambda logic:** action matrix, summary, command filter, JSON extraction, output validation, account-id masking, the concurrency limiter and AWS throttle detection.
- **Notes handler:** 10 tests for error handling, throttling (503), the 4096-character inline limit and the idempotent POST.
- **UI logic:** finding and best-practice filters, remediation progress.
- **IAM policy assertions (CDK):** in `after` mode there are no managed policies, a permissions boundary is set, no IAM write action is allowed, PassRole is limited to Lambda; the live stack has no wildcard actions and one scoped Bedrock model.

Also: `scripts/scan-account-id.mjs <account-id> [site-url]` (checks that the repo and the deployed site do not contain your AWS account id; the id is passed on the command line, never stored), `scripts/api-integration.mjs` (deployed API) and CI in `.github/workflows/ci.yml` (synth plus tests, no AWS credentials).

## Layout

```
bin/app.ts                  CDK app, tags, account and region
lib/warfix-stack.ts         notes API + deploy role (before and after modes)
lib/site-stack.ts           S3 + CloudFront
lib/live-stack.ts           live check API
lambda/handler.js           notes handler
lambda/live/                live check Lambda (index.js, lib.js)
scripts/scorecard.ps1       command-line before and after proof
scripts/build-data.mjs      builds site/data from the review reports
scripts/api-integration.mjs integration test for the live API
site/                       dashboard (vanilla ES modules, no build step) and story.html
reports/                    review reports and scorecard results
tests/                      automated tests
docs/                       assessment, architecture, validation report
```

## Cost and teardown

Everything is serverless and pay-per-use. Expected cost is under $1 a month at demo traffic. Bedrock is called only from `/explain`, which is throttled and cached for an hour per finding.

```powershell
npx cdk destroy warfix-dev-live
npx cdk destroy warfix-dev-site
npx cdk destroy warfix-dev
```

## Known limits

- The "after" review is a full second run of the skill (52 of 52, `reports/wa-review-after-full.md`). It found two new Low findings, including that CloudFront accepts TLSv1: the default certificate ignores the TLS 1.2 policy in the CDK code.
- Medium findings remain: unauthenticated notes API with no WAF, no access logs or alarms, no automated scans in CI beyond the tests, deploy role trusts an IAM user. They are accepted for an MVP.
- 15 of 52 best practices are "Cannot Determine" because they live at account level.
- The live check's "before" column is simulated from the four old AWS managed policies. Only `iam:CreateUser` was attacked for real.

## License

[MIT](LICENSE)
