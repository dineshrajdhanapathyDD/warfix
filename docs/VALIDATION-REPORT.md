# Before and after validation report

Date: 2026-11-27. Region us-east-1. Every number below comes from a saved file or a command run for this report.

## 1. The finding

H1 (High): the deploy role `warfix-dev-deploy-role` had `IAMFullAccess`, `AWSLambda_FullAccess`, `AmazonDynamoDBFullAccess` and `AmazonAPIGatewayAdministrator` (`lib/warfix-stack.ts:69-79`). Best practices: SEC03-BP01, SEC03-BP02, SEC08-BP04, SEC11-BP07. Source: `reports/wa-review-before.md`, produced by the official `aws-well-architected-review` skill (Security pillar, 52 of 52 best practices, framework fetched live from `toc-contents.json` on 2026-11-27).

## 2. The change

One CDK change, `cdk diff` shown before deploy (`docs/evidence/cdk-diff-after.txt`), human-approved:

- Removed the four managed policies.
- Added an inline policy scoped to the one function, table and API; `iam:PassRole` only for the function role and only to Lambda.
- Added permissions boundary `warfix-dev-deploy-boundary`, which denies IAM write actions.

The function, table and API were not modified.

## 3. Real attack, command-line scorecard (`scripts/scorecard.ps1`)

| Check | Before (`reports/scorecard-before.json`) | After (`reports/scorecard-after.json`) |
|---|---|---|
| Escalation blocked (create admin user) | FAIL: role created `warfix-attacker-admin` and attached `AdministratorAccess` | PASS: `AccessDenied` on `CreateUser` |
| Legit deploy works (update Lambda code) | PASS | PASS |
| API healthy | PASS (HTTP 200) | PASS (HTTP 200) |
| Score | 2/3 | 3/3 |

The same script ran both times. The attacker user was deleted after each run and does not exist.

## 4. Escalation matrix, IAM policy simulator

Run by the deployed live API (`POST /check`), 8 escalation actions and 1 legitimate action. "Before" = the four old AWS managed policies; "after" = the deployed role including its boundary. Also run from the dashboard in a browser at the CloudFront origin.

| Action | Before | After |
|---|---|---|
| iam:CreateUser | allowed | denied (explicit) |
| iam:CreateRole | allowed | denied (explicit) |
| iam:CreateAccessKey | allowed | denied (explicit) |
| iam:AttachRolePolicy on itself | allowed | denied (explicit) |
| iam:PutRolePolicy on itself | allowed | denied (explicit) |
| iam:UpdateAssumeRolePolicy on itself | allowed | denied (explicit) |
| iam:DeleteRolePermissionsBoundary on itself | allowed | denied (explicit) |
| iam:PassRole to a different role | allowed | denied (implicit) |
| lambda:UpdateFunctionCode on the function (legitimate) | allowed | allowed |
| **Escalation paths open** | **8 of 8** | **0 of 8** |

Only `iam:CreateUser` plus the attach step was ever attacked for real. The other seven are simulator results.

## 5. Well-Architected result

| | Before | After |
|---|---|---|
| High findings | 1 | 0 |
| Medium findings | 4 | 4 |
| Low findings | 6 | 8 (two new, in components added since) |
| Implemented best practices (of 52) | 5 | 8 |
| Partially Implemented | 20 | 18 |
| Not Implemented / Not Applicable | 4 / 7 | 4 / 7 |
| Cannot Determine | 16 | 15 |
| Security maturity | 3/5 | 4/5 |

The after column is a **full second run** of the official skill on the current state (`reports/wa-review-after-full.md`, 52 of 52). The corpus was re-acquired live and is identical to the first run. The report's own tally is checked by a test that parses its ledger.

The second run also corrected an error of mine. `docs/SECURITY.md` and the README had said CloudFront enforces TLS 1.2 or later. The live distribution reports `MinimumProtocolVersion: TLSv1`, because the default `cloudfront.net` certificate ignores that setting. It is now finding L7, and the docs are fixed.

## 5b. The other five pillars (first review)

`reports/wa-review-other-pillars.md`: 164 of 164 best practices, 39 questions, inventory re-acquired live and checked against the ledger (no missing, extra or duplicate IDs). Status counts: 31 Implemented, 65 Partially Implemented, 31 Not Implemented, 18 Not Applicable, 19 Cannot Determine. Findings: 0 High, 5 Medium, 6 Low. Every Medium row is covered by a finding, enforced by a test.

| Pillar | Score | Main finding |
|---|---|---|
| Operational Excellence | 2 | O1 no alarms, tracing or structured logs; O2 no automated deployment |
| Reliability | 3 | R1 notes handler has no error handling and POST is not idempotent |
| Performance Efficiency | 3 | P1 every note uses one partition key (`NOTE`) |
| Cost Optimization | 3 | C1 no budget alert; G1 Lambdas run on x86_64 with unmeasured memory |
| Sustainability | 3 | S1 no efficiency measurement |

These were findings at review time. The follow-up fixes are in section 5c. The scores are the agent's judgment.

## 5c. Follow-up fixes (after the five-pillar review)

Each was shown as a `cdk diff` before deploy (the notes stack diff added a topic, its policy, two alarms and a function update, with no change to the deploy role), then verified against the deployed account (`scripts/verify-fixes.ps1`).

| Finding | Fix | Evidence on the deployed account |
|---|---|---|
| G1 | `architecture: ARM_64` on both Lambdas | `get-function-configuration` reports `arm64` for both functions |
| R1 | Error handling, structured logs, 503 with Retry-After, `Idempotency-Key` with a conditional put | First POST 201, same key again 200 `duplicate:true`, one note stored, malformed key 400 |
| O1 (partial) | SNS topic and four alarms (errors and 5xx on both APIs), plus an email subscription | Four alarms in state OK, each with one notification action. The email subscription is confirmed, and a manual test of one alarm was reported by CloudWatch as a successfully executed action (the alarm then reset to OK on its own). Inbox delivery was not verified from here. No X-Ray |
| C1 | 5 USD monthly budget with 80 percent actual and 100 percent forecast alerts, created when an alert email is supplied | Deployed and read back (name, limit, both alerts). It cannot see spend yet: the `Project` cost allocation tag is Inactive in billing |

Regression check: the security scorecard scored 3/3 again after these changes, so the deploy role can still update the redeployed function and still cannot create an admin. The first cleanup of my own test notes failed silently (PowerShell stripped the quotes from inline JSON); I found it from the script's own output, deleted the leftover notes, fixed the script to pass the key as a file, and confirmed 0 left.

## 6. Automated tests

| Suite | Command | Result |
|---|---|---|
| Data, Lambda logic, handler, UI logic, CDK assertions | `npm test` | 67 passed, 0 failed |
| Deployed live API | `node scripts/api-integration.mjs <url>` | 10 of 10 passed |
| All 8 dashboard views | browser script against the local preview and against the deployed site | all rendered on both, no runtime or console errors |
| Deployed dashboard | browser at the CloudFront origin: header health, Run Security Test, Findings, Explain with AI | "API healthy", 8/8 → 0/8 shown, explanation returned, no console errors, CORS working |

A second bug found by the deployed test, and a real alarm. After the follow-up deploys, `POST /check` (the full suite) returned HTTP 500 and the integration test failed 9 of 10, twice in a row. The Lambda log showed `Throttling: Rate exceeded` from the IAM policy simulator: the suite fired 18 simulator calls at once and the code turned the throttle into a bare 500. It had passed earlier by luck. Fix: at most 2 actions in flight, the two calls per action in sequence, adaptive retries (8 attempts), and a throttle now returns 503 with Retry-After instead of 500. Verified before deploying (three local runs, each 200 in 9 to 10 seconds, 8 of 8 open before and 0 of 8 after), then on the deployed API (four calls, all 200) and the integration suite twice (10 of 10 each time). The 500 also tripped the `warfix-dev-live-api-5xx` alarm for real (OK to ALARM at 17:37 IST, notification action executed, back to OK at 17:56), which is the first end-to-end proof that the alerts work. Inbox delivery is not verified from here.

A bug found by the deployed test and fixed: "Run Security Test" triggered two renders and the first result was written into a discarded element. Fixed in `site/js/app.js` and `site/js/views/replay.js`.

## 7. Not validated

- The other five pillars were reviewed once, so there is no before and after for them. Their fixes (alarms, error handling, partition key, budget, arm64) are not implemented.
- The 4/5 maturity score is the agent's judgment under the skill's rubric.
- No automated browser test file is committed; the browser checks were run by script and are not repeatable from the repo.
- The AI explanation is a model output. It was checked for faithfulness by reading it once per finding tested (H1, M1), not systematically.
