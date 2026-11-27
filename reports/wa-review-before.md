# Well-Architected Review: warfix-dev (Security pillar, pillar-scoped)

> **Classification: CONFIDENTIAL** — contains infrastructure detail and unremediated security gaps. Do not post to broadly visible channels.

Review run with the `aws-well-architected-review` skill from Agent Toolkit for AWS, date 2026-11-27, region us-east-1, account <account-id>. State reviewed: stack `warfix-dev` deployed with `-c mode=before`.

## Coverage audit
- BPs evaluated: 52 / 52 (Security pillar, pillar-scoped)
- Framework version source: live documentation via ACQUIRE_CORPUS
- Corpus provenance: https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json, retrieved 2026-11-27 UTC · Retrieval method: `https_toc_index` (the `aws___read_documentation` tool was not loaded in this session; the page SEC03-BP01 was also fetched over HTTPS)
- Pillars in framework: 6 under "Cloud Workloads" (plus the new "Cloud Foundations" section, out of scope) · Security: 11 questions, 52 best practices
- Note: the Nov 16, 2026 framework update removed the "Appendix" node. Pillars were discovered structurally as the direct children of "Cloud Workloads".
- Status distribution: 5 Implemented, 20 Partially Implemented, 4 Not Implemented, 7 Not Applicable, 16 Cannot Determine

## Executive summary
Workload: notes API (API Gateway REST → Lambda → DynamoDB) plus an IAM deploy role standing in for a CI/CD pipeline. Criticality: Standard (hackathon MVP).
Security maturity: **3 / 5**. Findings: 0 Critical, 1 High, 4 Medium, 6 Low.
Strengths: serverless managed services, least-privilege Lambda runtime role, encrypted DynamoDB with point-in-time recovery, throttling on the API stage, temporary credentials for the deploy role.
Top finding: the deploy role carries `IAMFullAccess` plus three other FullAccess/Administrator policies. The scorecard verified live that this role can create an IAM user and attach `AdministratorAccess`.

## Architecture overview
```plantuml
@startuml
actor Client
rectangle "AWS account <account-id> / us-east-1" {
  [API Gateway REST\nwarfix-dev-notes-api\n(no authorizer, no WAF)] as APIGW
  [Lambda warfix-dev-notes-fn] as FN
  database "DynamoDB\nwarfix-dev-notes" as DDB
  [IAM role\nwarfix-dev-deploy-role\n(IAMFullAccess + 3 FullAccess)] as DEPLOY
}
actor "CI/CD stand-in\n(IAM user DD-IAM-ADMIN)" as CI
Client --> APIGW : HTTPS (public)
APIGW --> FN : invoke
FN --> DDB : PutItem, Query (SigV4)
CI --> DEPLOY : sts:AssumeRole
DEPLOY ..> FN : update code
DEPLOY ..> DDB
DEPLOY ..> APIGW
@enduml
```

## Pillar scorecard
| Pillar | Score (1-5) | Note |
|---|---|---|
| Security | 3 | Good managed-service baseline; deploy identity is over-privileged; no detection or edge protection |

## Per-question assessment
| Question | Status | Risk |
|---|---|---|
| SEC01 Securely operate your workload | Partially Implemented | Low |
| SEC02 Identity management | Partially Implemented | Medium |
| SEC03 Permissions management | Partially Implemented | **High** |
| SEC04 Detection | Partially Implemented | Medium |
| SEC05 Protecting networks | Partially Implemented | Medium |
| SEC06 Protecting compute | Partially Implemented | Low |
| SEC07 Data classification | Partially Implemented | Low |
| SEC08 Protecting data at rest | Partially Implemented | Low |
| SEC09 Protecting data in transit | Partially Implemented | Medium |
| SEC10 Incident response | Cannot Determine | n/a |
| SEC11 Application security | Partially Implemented | **High** |

## Critical and High risk findings

### H1. Deploy role can mint any IAM principal (SEC03-BP01, SEC11-BP07, SEC03-BP02, SEC08-BP04)
- **Evidence:** `lib/warfix-stack.ts:69-79` attaches `IAMFullAccess`, `AWSLambda_FullAccess`, `AmazonDynamoDBFullAccess`, `AmazonAPIGatewayAdministrator` to `warfix-dev-deploy-role` [Observed in code/IaC]. `scripts/scorecard.ps1` assumed the role and it created IAM user `warfix-attacker-admin` and attached `AdministratorAccess` (scorecard 2/3, report `reports/scorecard-before.json`) [Verified live]. The user was deleted afterwards.
- **Risk:** any build step, dependency, or commit that runs under this role can create an admin principal. This is a privilege-escalation path to full account takeover.
- **Likelihood × impact:** Medium × High → High.
- **Recommendation:** replace the managed FullAccess policies with a policy scoped to the function, table and API ARNs this job touches (`lambda:UpdateFunctionCode` on the one function, `iam:PassRole` only for the function role with `iam:PassedToService`), and add a permissions boundary that denies IAM write actions (`iam:Create*`, `iam:Attach*`, `iam:Put*`, `iam:Update*`, `iam:Delete*`). Prove it by re-running the same scorecard.

## Medium findings (condensed)
- **M1. Public, unauthenticated API with no WAF** (SEC09-BP03, SEC05-BP03, SEC05-BP02, SEC02-BP01): `lib/warfix-stack.ts:48-59` has no authorizer and no web ACL. Throttling is set (lines 55-56). Accepted for an MVP; add a Cognito or IAM authorizer and AWS WAF before real users.
- **M2. No detection signals** (SEC04-BP01, SEC04-BP02): API stage has no access logging (line 52 disables the CloudWatch role on purpose) and the stack defines no CloudWatch alarms.
- **M3. No automated security checks in the lifecycle** (SEC11-BP03, SEC11-BP08, SEC06-BP01): no cdk-nag, dependency audit, or scheduled pipeline-permission check. `scripts/scorecard.ps1` is manual.
- **M4. Standing deploy identity is an IAM user** (SEC02-BP04): `bin/app.ts:12` trusts an IAM user ARN rather than a federated role.

## Low findings
| Finding | BPs | Evidence |
|---|---|---|
| No TTL on notes | SEC07-BP04 | `lib/warfix-stack.ts:23-31` |
| AWS-owned key for DynamoDB, no CMK | SEC08-BP01 | `lib/warfix-stack.ts:23-31` |
| No Lambda code signing | SEC06-BP04 | `lib/warfix-stack.ts:32-46` |
| No AWS Backup plan (PITR only) | SEC08-BP03 | `lib/warfix-stack.ts:28` |
| Input validation only in handler, not at API Gateway | SEC11-BP02 | `lambda/handler.js:20-27` |
| Single shared account | SEC01-BP01 | `bin/app.ts:12` [User stated] |

## Full BP Ledger (Security, 52)
| BP ID | Status | Risk | Evidence | Recommendation |
|---|---|---|---|---|
| SEC01-BP01 | Partially Implemented | Low | One account hosts several projects [User stated] | Use a separate dev account |
| SEC01-BP02 | Cannot Determine | | Not observed within declared scope | Document control objectives |
| SEC01-BP03 | Cannot Determine | | Not observed within declared scope | Subscribe to AWS security bulletins |
| SEC01-BP04 | Implemented | | Lambda, API Gateway, DynamoDB managed (`lib/warfix-stack.ts:23-59`) [Observed in code/IaC] | None |
| SEC01-BP05 | Partially Implemented | Low | CDK IaC and tags (`bin/app.ts:16-19`); no policy-as-code check | Add cdk-nag |
| SEC01-BP06 | Cannot Determine | | No threat model in repo | Write a short threat model |
| SEC01-BP07 | Cannot Determine | | Not observed within declared scope | Review new security features quarterly |
| SEC02-BP01 | Partially Implemented | Medium | Distinct roles for Lambda and deploy; API callers anonymous (`lib/warfix-stack.ts:48-59`) | Authenticate API callers |
| SEC02-BP02 | Implemented | | Deploy role via STS, 1h session (`lib/warfix-stack.ts:61-67`) | None |
| SEC02-BP03 | Not Applicable | | No secrets in code or config | None |
| SEC02-BP04 | Partially Implemented | Low | Trust is an IAM user ARN (`bin/app.ts:12`) | Use a federated role |
| SEC02-BP05 | Cannot Determine | | Credential age not visible in code | Check credential report |
| SEC03-BP01 | Partially Implemented | **High** | Lambda role scoped (`:46`); deploy role FullAccess (`:69-79`) [Verified live] | Scope policy, see H1 |
| SEC03-BP02 | Partially Implemented | Medium | No permissions boundary or guardrail on deploy role | Add boundary |
| SEC03-BP03 | Cannot Determine | | No Access Analyzer in code | Enable IAM Access Analyzer |
| SEC03-BP04 | Not Applicable | | No resource sharing | None |
| SEC03-BP05 | Not Applicable | | No third-party access | None |
| SEC04-BP01 | Partially Implemented | Medium | Lambda logs 7 days (`:41-45`); no API access logs (`:52`) | Enable API access logging |
| SEC04-BP02 | Not Implemented | Medium | No alarm resources in `lib/` | Alarm on 4xx/5xx and Lambda errors |
| SEC05-BP01 | Not Applicable | | Serverless, no VPC | None |
| SEC05-BP02 | Partially Implemented | Medium | Stage throttling (`:55-56`); no resource policy | Add resource policy or auth |
| SEC05-BP03 | Not Implemented | Medium | No WAFv2 resource in `lib/` | Add AWS WAF |
| SEC05-BP04 | Cannot Determine | | Not observed within declared scope | Manage WAF rules as code |
| SEC06-BP01 | Partially Implemented | Low | Managed runtime Node 22 (`:34`); no dependency scan | Add `npm audit` |
| SEC06-BP02 | Not Applicable | | Lambda managed runtime | None |
| SEC06-BP03 | Implemented | | No SSH or interactive compute | None |
| SEC06-BP04 | Not Implemented | Low | No code signing config (`:32-46`) | Add Lambda code signing |
| SEC06-BP05 | Partially Implemented | Low | AWS patches runtime; no deprecation check | Track runtime EOL |
| SEC07-BP01 | Cannot Determine | | Data are free-text notes, no scheme | Define classification |
| SEC07-BP02 | Partially Implemented | Low | Encrypted, PITR (`:28`) | Tag data sensitivity |
| SEC07-BP03 | Not Applicable | | No sensitive-data discovery needed at this size | None |
| SEC07-BP04 | Not Implemented | Low | No TTL attribute (`:23-31`) | Add TTL |
| SEC08-BP01 | Partially Implemented | Low | AWS-owned key (`:23-31`) | Consider CMK |
| SEC08-BP02 | Implemented | | DynamoDB encrypts at rest by default | None |
| SEC08-BP03 | Partially Implemented | Low | PITR on (`:28`); no Backup plan | Add AWS Backup |
| SEC08-BP04 | Partially Implemented | Medium | Lambda scoped; deploy role has `AmazonDynamoDBFullAccess` (`:74`) | See H1 |
| SEC09-BP01 | Not Applicable | | Default execute-api endpoint, AWS-managed cert | None |
| SEC09-BP02 | Implemented | | execute-api endpoint is HTTPS-only | None |
| SEC09-BP03 | Partially Implemented | Medium | Lambda→DynamoDB SigV4; client→API unauthenticated (`:48-59`) | Add authorizer |
| SEC10-BP01 | Cannot Determine | | Not observed within declared scope | Define contacts |
| SEC10-BP02 | Cannot Determine | | Not observed within declared scope | Write incident plan |
| SEC10-BP03 | Cannot Determine | | Not observed within declared scope | Write playbooks |
| SEC10-BP04 | Cannot Determine | | Not observed within declared scope | Run a game day |
| SEC10-BP05 | Cannot Determine | | Not observed within declared scope | Hold post-incident reviews |
| SEC11-BP01 | Cannot Determine | | Not observed within declared scope | Name a security owner |
| SEC11-BP02 | Partially Implemented | Low | Input checks in `lambda/handler.js:20-27` | Add request validator |
| SEC11-BP03 | Partially Implemented | Medium | `scripts/scorecard.ps1` tests behavior; no SAST or dependency scan | Add scans |
| SEC11-BP04 | Partially Implemented | Low | Scorecard performs an escalation test | Broaden tests |
| SEC11-BP05 | Cannot Determine | | No VCS history in scope | Require reviews |
| SEC11-BP06 | Cannot Determine | | No package repository config | Consider CodeArtifact |
| SEC11-BP07 | Partially Implemented | **High** | Programmatic CDK deploy; deploy role can mint principals (`:69-79`) [Verified live] | See H1 |
| SEC11-BP08 | Partially Implemented | Medium | Pipeline permissions probed manually only | Schedule the probe |

## Cross-pillar trade-offs
- **Scoping the deploy policy (Security) vs. Operational Excellence:** each new resource type the job manages needs a policy update. A boundary that allows only lambda, dynamodb and apigateway actions keeps this predictable.
- **AWS WAF (Security) vs. Cost:** a web ACL adds a fixed monthly charge plus per-rule and per-request fees, which is large relative to an idle MVP.
- **Authorizer (Security) vs. Performance:** adds one call per request, small at this scale.

## Eisenhower-prioritized remediation
| Quadrant | Action | Owner | Effort | SMART goal |
|---|---|---|---|---|
| Do First | H1: scoped deploy policy + permissions boundary | dines | ~1 hour | By 2026-11-28 the scorecard shows the escalation attempt denied and the deploy still succeeds |
| Plan | M1 authorizer + WAF, M2 API access logs + alarms | dines | 1 day | Before any real users |
| Delegate | M3 cdk-nag and `npm audit` in CI | dines | 2 hours | Before next release |
| Defer | SEC10 incident plans, SEC01 account split | dines | Later | Next quarter |

## Next steps
Start with H1: it is the only High, it is verified live, and it is measurable with a before and after scorecard.

## Limits of this review
Static review of one repo plus one live probe. Account-level controls (CloudTrail, GuardDuty, Security Hub, root user setup) are Cannot Determine.
