# Well-Architected Review (delta): warfix-dev, Security pillar, after the H1 fix

> **Classification: CONFIDENTIAL**

This is a targeted re-assessment of the best practices touched by the H1 fix, using the same frozen 52-BP Security manifest and the same method as `wa-review-before.md`. It is not a second full 52-row run. The other 48 rows are unchanged.

State reviewed: stack `warfix-dev` deployed with `-c mode=after` on 2026-11-27.

| BP ID | Before | After | Evidence after |
|---|---|---|---|
| SEC03-BP01 Grant least privilege access in workload components | Partially Implemented, **High** | Implemented | `lib/warfix-stack.ts:81-117`: inline policy scoped to one function, one table, one API; `iam:PassRole` limited to the function role with `iam:PassedToService` [Observed in code/IaC]. Live IAM: no managed policies attached to `warfix-dev-deploy-role` [Verified live] |
| SEC03-BP02 Scalable, centralized permissions management | Partially Implemented, Medium | Implemented | Permissions boundary `warfix-dev-deploy-boundary` applied to the role (`:119-146`) [Verified live] |
| SEC08-BP04 Enforce access control | Partially Implemented, Medium | Implemented | `AmazonDynamoDBFullAccess` removed; role has `dynamodb:DescribeTable` on the table only |
| SEC11-BP07 Deploy software programmatically | Partially Implemented, **High** | Implemented | Same CDK deploy path; the deploy identity can no longer create principals. `scripts/scorecard.ps1` got `AccessDenied` on `iam:CreateUser` [Verified live] |
| SEC11-BP08 Regularly assess security properties of the pipelines | Partially Implemented, Medium | Partially Implemented, Medium | The probe still runs manually, not on a schedule |

## Updated totals (Security, 52 BPs)
- Status distribution: 9 Implemented (was 5), 16 Partially Implemented (was 20), 4 Not Implemented, 7 Not Applicable, 16 Cannot Determine.
- Findings: **0 Critical, 0 High** (was 1 High), 4 Medium, 6 Low.
- Security maturity: 4 / 5 (was 3 / 5). The remaining Mediums are M1 (unauthenticated API, no WAF), M2 (no access logs or alarms), M3 (no automated scans) and M4 (IAM user trust).

## Measured before and after (same script, unchanged)
| Check | Before | After |
|---|---|---|
| Escalation blocked (create admin user) | FAIL: role created `warfix-attacker-admin` and attached `AdministratorAccess` | PASS: `AccessDenied` on `CreateUser` |
| Legit deploy works (update Lambda code) | PASS | PASS |
| API healthy | PASS (HTTP 200) | PASS (HTTP 200) |
| **Score** | **2/3** | **3/3** |
