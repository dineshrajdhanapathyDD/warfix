# Well-Architected Review: warfix (Security pillar, pillar-scoped), full second run on the current state

> **Classification: CONFIDENTIAL.** Infrastructure detail and unremediated gaps. Do not post to broadly visible channels.

Second full run of the `aws-well-architected-review` skill (Agent Toolkit for AWS) on 2026-11-27, after the H1 fix and after the dashboard and live API were added. Stacks reviewed: `warfix-dev` (mode `after`), `warfix-dev-site`, `warfix-dev-live`. This run re-evaluates all 52 Security best practices and replaces the targeted re-assessment in `wa-review-after.md`.

## Coverage audit
- BPs evaluated: 52 / 52 (Security pillar, pillar-scoped)
- Framework version source: live documentation via ACQUIRE_CORPUS
- Corpus provenance: https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json, retrieved 2026-11-27T08:27Z · Retrieval method: `https_toc_index`. Pillars discovered as children of "Cloud Workloads" (the Nov 16 update removed the "Appendix" node). The inventory is identical to the first run: 11 questions, 52 best practices, same IDs.
- Negative evidence: an exhaustive search of `lib/` and `bin/` found no CloudWatch alarms, WAF resources, API or S3 access logging, Lambda code signing, DynamoDB TTL, Bedrock guardrails or S3 versioning.
- Status distribution: 8 Implemented, 18 Partially Implemented, 4 Not Implemented, 7 Not Applicable, 15 Cannot Determine
- Scratch directory with the corpus was private and deleted when the review finished.

## Executive summary
Workload: notes API (API Gateway → Lambda → DynamoDB), an IAM deploy role, a static dashboard (S3 + CloudFront) and a read-only live check API (API Gateway → Lambda → IAM policy simulator and Bedrock). Criticality: Standard (hackathon MVP).

Security maturity: **4 / 5** (was 3 / 5). Findings: **0 Critical, 0 High, 4 Medium, 8 Low** (first run: 0 / 1 / 4 / 6).

- **H1 is closed and verified live.** The deploy role has no managed policies, an inline policy scoped to one function, one table and one API, and a permissions boundary. The simulator reports 0 of 8 escalation paths open (was 8 of 8), and the command-line scorecard shows `AccessDenied` on `CreateUser`.
- **The review found things the first run could not.** The new components added two Low findings (L7, L8) and widened M1, M2 and M3.
- **A claim of mine was wrong, and the review caught it.** SECURITY.md and README said CloudFront enforces TLS 1.2 or later. The live distribution reports `MinimumProtocolVersion: TLSv1`, because the default `*.cloudfront.net` certificate ignores the setting in `lib/site-stack.ts:27` (finding L7). Docs are corrected in this change.

## Architecture overview
```plantuml
@startuml
actor Browser
rectangle "us-east-1 / 466742534146" {
  rectangle "warfix-dev-site" { [CloudFront (default cert)] as CF ; database "S3 private, OAC" as S3 }
  rectangle "warfix-dev" {
    [API Gateway notes API\n(no authorizer, no WAF)] as API
    [Lambda notes-fn] as FN
    database "DynamoDB" as DDB
    [IAM deploy role\nscoped policy + boundary] as DEPLOY
  }
  rectangle "warfix-dev-live" {
    [API Gateway live API\nCORS: dashboard origin] as LAPI
    [Lambda live-fn] as LFN
  }
  [Bedrock Nova 2 Lite] as BR
}
Browser --> CF : HTTPS
CF --> S3 : OAC
Browser --> API
API --> FN --> DDB
Browser --> LAPI
LAPI --> LFN
LFN --> DEPLOY : iam:Simulate* (read-only)
LFN --> BR : InvokeModel (one model)
LFN --> API : GET /health
@enduml
```

## Pillar scorecard
| Pillar | Score (1-5) | Note |
|---|---|---|
| Security | 4 | No High findings. Four Medium remain: public APIs without authentication or WAF, no logs or alarms, no automated security scans, IAM-user trust |

## Per-question assessment
| Question | Status | Risk |
|---|---|---|
| SEC01 Securely operate your workload | Partially Implemented | Low |
| SEC02 Identity management | Partially Implemented | Medium |
| SEC03 Permissions management | Implemented | n/a |
| SEC04 Detection | Partially Implemented | Medium |
| SEC05 Protecting networks | Partially Implemented | Medium |
| SEC06 Protecting compute | Partially Implemented | Low |
| SEC07 Data classification | Partially Implemented | Low |
| SEC08 Protecting data at rest | Implemented | n/a |
| SEC09 Protecting data in transit | Partially Implemented | Medium |
| SEC10 Incident response | Cannot Determine | n/a |
| SEC11 Application security | Partially Implemented | Medium |

## Critical and High risk findings
None. H1 from the first run is closed. Evidence: `reports/scorecard-after.json` (3/3, `AccessDenied` on `CreateUser`) [Verified live], `lib/warfix-stack.ts:81-146` (scoped policy and boundary) [Observed in code/IaC], and `POST /check` on the deployed live API (0 of 8 escalation paths open) [Verified live].

## Medium findings (condensed)
- **M1. Public APIs without authentication or WAF** (SEC09-BP03, SEC05-BP03, SEC05-BP02, SEC02-BP01). Both the notes API (`lib/warfix-stack.ts:48-59`) and the live API (`lib/live-stack.ts:90-105`) have no authorizer and no web ACL; CloudFront has none either. Mitigations in place: throttling on both, CORS limited to the dashboard origin on the live API, the live API is read-only, and `/explain` accepts only bundled finding ids. Accepted for an MVP. Fix: Cognito or IAM authorizer plus AWS WAF.
- **M2. No logs or alarms where an attack would show** (SEC04-BP01, SEC04-BP02). No access logging on either API, none on S3 or CloudFront, and no CloudWatch alarm in any stack. Lambda logs are kept for one week.
- **M3. No automated security scanning** (SEC11-BP03, SEC11-BP08, SEC06-BP01). CI runs synth and 31 tests, including IAM policy assertions, but not `npm audit`, an IaC scanner such as cdk-nag, or a scheduled run of the escalation probe.
- **M4. Deploy role trusts an IAM user** (SEC02-BP04). `bin/app.ts:12`. Fix: GitHub Actions OIDC.

## Low findings
| ID | Finding | BPs | Evidence |
|---|---|---|---|
| L1 | No TTL on notes | SEC07-BP04 | `lib/warfix-stack.ts:23-31` |
| L2 | AWS-owned or S3-managed keys, no customer managed key | SEC08-BP01 | `lib/warfix-stack.ts:23-31`, `lib/site-stack.ts:17` |
| L3 | No Lambda code signing (both functions) | SEC06-BP04 | `lib/warfix-stack.ts:32-46`, `lib/live-stack.ts:35-54` |
| L4 | No AWS Backup plan; site bucket not versioned | SEC08-BP03 | `lib/warfix-stack.ts:28` |
| L5 | Input validation in handlers, not at API Gateway | SEC11-BP02 | `lambda/handler.js:20-27`, `lambda/live/index.js:130-146` |
| L6 | Account shared with other projects | SEC01-BP01 | `bin/app.ts:12` [User stated] |
| **L7** (new) | CloudFront enforces TLSv1 minimum: the default certificate ignores the `TLS_V1_2_2021` setting. Fix needs a custom domain and ACM certificate | SEC09-BP02 | `lib/site-stack.ts:27`; live distribution `MinimumProtocolVersion: TLSv1` [Verified live] |
| **L8** (new) | No Bedrock Guardrail. Mitigated: the model only sees fixed finding text, output is a flat JSON object validated locally, command-shaped text is rejected, and the UI renders it as text | SEC11-BP02 | `lambda/live/lib.js`, `lambda/live/index.js:141-176` |

Noted but not counted as a finding: `iam:SimulateCustomPolicy` on `*` in the live Lambda role (`lib/live-stack.ts:65-68`). AWS does not support resource-level scoping for that action, and the statement allows only that action.

## Full BP Ledger (Security, 52)
| BP ID | Status | Risk | Evidence | Recommendation |
|---|---|---|---|---|
| SEC01-BP01 | Partially Implemented | Low | Several projects share the account [User stated] | Use a separate dev account |
| SEC01-BP02 | Cannot Determine | | Not observed within declared scope | Document control objectives |
| SEC01-BP03 | Cannot Determine | | Not observed within declared scope | Subscribe to AWS security bulletins |
| SEC01-BP04 | Implemented | | Lambda, API Gateway, DynamoDB, S3, CloudFront are managed (`lib/*.ts`) [Observed in code/IaC] | None |
| SEC01-BP05 | Partially Implemented | Low | IaC, tags, IAM policy assertions (`tests/stacks.test.ts`), CI (`.github/workflows/ci.yml`); no policy-as-code scanner | Add cdk-nag |
| SEC01-BP06 | Partially Implemented | Low | One-paragraph threat model and gap table in `SECURITY.md`; not a structured model | Write a short STRIDE pass |
| SEC01-BP07 | Cannot Determine | | Not observed within declared scope | Review new security features quarterly |
| SEC02-BP01 | Partially Implemented | Medium | Distinct roles for notes function, live function and deploy role; callers of both APIs are anonymous | Authenticate API callers |
| SEC02-BP02 | Implemented | | Deploy role via STS with 1h session (`lib/warfix-stack.ts:61-67`); Lambda roles; the browser holds no credentials | None |
| SEC02-BP03 | Not Applicable | | No secrets in code, config or browser | None |
| SEC02-BP04 | Partially Implemented | Low | Trust is an IAM user ARN (`bin/app.ts:12`) | Use GitHub OIDC |
| SEC02-BP05 | Cannot Determine | | Credential age not visible in code | Check the credential report |
| SEC03-BP01 | Implemented | | Notes role: PutItem, Query. Deploy role: scoped inline policy, no managed policies [Verified live]. Live role scoped to specific ARNs (`lib/live-stack.ts:55-90`) except `iam:SimulateCustomPolicy` (AWS limitation) | None |
| SEC03-BP02 | Implemented | | Permissions boundary `warfix-dev-deploy-boundary` (`lib/warfix-stack.ts:119-146`) [Verified live: 7 of 8 actions explicitly denied by it] | None |
| SEC03-BP03 | Cannot Determine | | No Access Analyzer in code | Enable IAM Access Analyzer |
| SEC03-BP04 | Not Applicable | | No resource sharing | None |
| SEC03-BP05 | Not Applicable | | No third-party access | None |
| SEC04-BP01 | Partially Implemented | Medium | Lambda logs 7 days on both functions; no access logs on either API, S3 or CloudFront (exhaustive search) | Enable access logging |
| SEC04-BP02 | Not Implemented | Medium | No alarm resource in any stack (exhaustive search) | Alarm on 4xx, 5xx and Lambda errors |
| SEC05-BP01 | Not Applicable | | Serverless, no VPC | None |
| SEC05-BP02 | Partially Implemented | Medium | Throttling on both APIs (`lib/warfix-stack.ts:55-56`, `lib/live-stack.ts:93-98`); CORS on live API; S3 private behind OAC | Add authorizers or resource policies |
| SEC05-BP03 | Not Implemented | Medium | No WAFv2 resource in `lib/` | Add AWS WAF on CloudFront and the APIs |
| SEC05-BP04 | Cannot Determine | | Not observed within declared scope | Manage WAF rules as code |
| SEC06-BP01 | Partially Implemented | Low | Managed Node.js 22 runtime; no dependency scan in CI | Add `npm audit` |
| SEC06-BP02 | Not Applicable | | Lambda managed runtime | None |
| SEC06-BP03 | Implemented | | No SSH or interactive compute | None |
| SEC06-BP04 | Not Implemented | Low | No code signing config (exhaustive search) | Add Lambda code signing |
| SEC06-BP05 | Partially Implemented | Low | AWS patches the runtime; no deprecation check | Track runtime end-of-life |
| SEC07-BP01 | Cannot Determine | | Data are free-text notes; no scheme | Define a classification |
| SEC07-BP02 | Partially Implemented | Low | Encrypted at rest and in transit; Bedrock input limited to fixed finding text (`lambda/live/lib.js`) | Tag data sensitivity |
| SEC07-BP03 | Not Applicable | | No sensitive-data discovery needed at this size | None |
| SEC07-BP04 | Not Implemented | Low | No TTL attribute (exhaustive search) | Add TTL |
| SEC08-BP01 | Partially Implemented | Low | AWS-owned and S3-managed keys | Consider a customer managed key |
| SEC08-BP02 | Implemented | | DynamoDB default encryption; S3 `S3_MANAGED` (`lib/site-stack.ts:17`) | None |
| SEC08-BP03 | Partially Implemented | Low | PITR on (`lib/warfix-stack.ts:28`); no Backup plan; S3 not versioned | Add AWS Backup |
| SEC08-BP04 | Implemented | | S3 Block Public Access and OAC (`lib/site-stack.ts:16,29`) [Verified live: direct S3 access returns 403]; Lambda roles scoped; deploy role scoped | None |
| SEC09-BP01 | Not Applicable | | Default execute-api and cloudfront.net certificates, AWS-managed | None |
| SEC09-BP02 | Partially Implemented | Low | HTTPS only everywhere (`lib/site-stack.ts:18,30`); CloudFront minimum protocol TLSv1 [Verified live] | Custom domain with ACM certificate and TLS 1.2 policy |
| SEC09-BP03 | Partially Implemented | Medium | Service-to-service calls use SigV4; clients of both APIs are unauthenticated | Add authorizers |
| SEC10-BP01 | Cannot Determine | | Not observed within declared scope | Define contacts |
| SEC10-BP02 | Cannot Determine | | Not observed within declared scope | Write an incident plan |
| SEC10-BP03 | Cannot Determine | | Not observed within declared scope | Write playbooks |
| SEC10-BP04 | Cannot Determine | | Not observed within declared scope | Run a game day |
| SEC10-BP05 | Cannot Determine | | Not observed within declared scope | Hold post-incident reviews |
| SEC11-BP01 | Cannot Determine | | Not observed within declared scope | Name a security owner |
| SEC11-BP02 | Partially Implemented | Low | Input validation in both handlers; model output validated; no API Gateway request validators; no Bedrock Guardrail | Add request validators |
| SEC11-BP03 | Partially Implemented | Medium | 31 tests, 8 integration checks, CI with synth and tests; no SAST, dependency or IaC scanning | Add scans |
| SEC11-BP04 | Partially Implemented | Low | Escalation probe and simulator matrix; no external penetration test | Broaden tests |
| SEC11-BP05 | Cannot Determine | | Repository review settings not visible | Require pull-request reviews |
| SEC11-BP06 | Cannot Determine | | No package repository configuration | Consider CodeArtifact |
| SEC11-BP07 | Implemented | | CDK deploy with `cdk diff` before every deploy; deploy identity cannot create principals [Verified live] | None |
| SEC11-BP08 | Partially Implemented | Medium | `POST /check` probes the pipeline role on demand; not scheduled and not in CI | Schedule the probe |

## Cross-pillar trade-offs
- **AWS WAF (Security) vs. Cost:** a web ACL has a fixed monthly charge plus per-rule and per-request fees, large relative to an idle MVP.
- **Custom domain for TLS 1.2 (Security) vs. Operational Excellence:** needs a domain, DNS and certificate renewal handling.
- **API authorizers (Security) vs. Performance and usability:** one extra check per request and a sign-in step for judges and visitors.
- **Bedrock explainer (Operational value) vs. Cost and Security:** it adds a model dependency. Throttling, a one-hour cache per finding, scoped IAM and local output validation keep cost and risk low.

## Eisenhower-prioritized remediation
| Quadrant | Action | Effort | SMART goal |
|---|---|---|---|
| Do First | None (no High findings) | | |
| Plan | M1 authorizer and WAF; M2 access logs and alarms; M4 GitHub OIDC | 1 to 2 days | Before any real users |
| Delegate | M3 `npm audit` and cdk-nag in CI; L7 custom domain; L3 code signing | 1 day | Before next release |
| Defer | SEC10 incident plans; L6 account split; L1, L2, L4 | Later | Next quarter |

## Comparison with the first run
| | First run | This run |
|---|---|---|
| Implemented | 5 | 8 |
| Partially Implemented | 20 | 18 |
| Not Implemented | 4 | 4 |
| Not Applicable | 7 | 7 |
| Cannot Determine | 16 | 15 |
| High findings | 1 | 0 |
| Medium findings | 4 | 4 |
| Low findings | 6 | 8 |
| Maturity | 3/5 | 4/5 |

## Limits of this review
Static review of one repository plus live probes: the command-line scorecard, the simulator matrix, one CloudFront configuration read, and one direct S3 request. Account-level controls (CloudTrail, GuardDuty, Security Hub, root user setup) are Cannot Determine. The other five pillars were not reviewed. The rating of 4/5 is the agent's judgment under the skill's rubric.
