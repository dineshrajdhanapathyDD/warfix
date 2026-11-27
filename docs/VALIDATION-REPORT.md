# Before and after validation report

Date: 2026-11-27. Account 466742534146, us-east-1. Every number below comes from a saved file or a command run for this report.

## 1. The finding

H1 (High): the deploy role `warfix-dev-deploy-role` had `IAMFullAccess`, `AWSLambda_FullAccess`, `AmazonDynamoDBFullAccess` and `AmazonAPIGatewayAdministrator` (`lib/warfix-stack.ts:69-79`). Best practices: SEC03-BP01, SEC03-BP02, SEC08-BP04, SEC11-BP07. Source: `reports/wa-review-before.md`, produced by the official `aws-well-architected-review` skill (Security pillar, 52 of 52 best practices, framework fetched live from `toc-contents.json` on 2026-11-27).

## 2. The change

One CDK change, `cdk diff` shown before deploy (`cdk-diff-after.txt`), human-approved:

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
| Implemented best practices (of 52) | 5 | 9 |
| Partially Implemented | 20 | 16 |
| Security maturity | 3/5 | 4/5 (agent re-score of the changed best practices) |

The after column is a targeted re-assessment of 5 best practices (`reports/wa-review-after.md`), not a second full run.

## 6. Automated tests

| Suite | Command | Result |
|---|---|---|
| Data, Lambda logic, UI logic, CDK IAM assertions | `npm test` | 31 passed, 0 failed |
| Deployed live API | `node scripts/api-integration.mjs <url>` | 8 of 8 passed |
| All 8 dashboard views | browser script against the local preview | all rendered, no runtime or console errors |
| Deployed dashboard | browser at the CloudFront origin: header health, Run Security Test, Findings, Explain with AI | "API healthy", 8/8 → 0/8 shown, explanation returned, no console errors, CORS working. The other six views were not re-checked on the deployed site. |

A bug found by the deployed test and fixed: "Run Security Test" triggered two renders and the first result was written into a discarded element. Fixed in `site/js/app.js` and `site/js/views/replay.js`.

## 7. Not validated

- The other five Well-Architected pillars were not reviewed.
- No full second run of the skill on the after state.
- No automated browser test file is committed; the browser checks were run by script and are not repeatable from the repo.
- The AI explanation is a model output. It was checked for faithfulness by reading it once per finding tested (H1, M1), not systematically.
