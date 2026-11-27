# Well-Architected Review: warfix (five remaining pillars), first review

> **Classification: CONFIDENTIAL.** Infrastructure detail and unremediated gaps. Do not post to broadly visible channels.

Review run with the `aws-well-architected-review` skill (Agent Toolkit for AWS) on 2026-11-27 for the pillars not covered by the Security review: Operational Excellence, Reliability, Performance Efficiency, Cost Optimization and Sustainability. State reviewed: stacks `warfix-dev` (mode `after`), `warfix-dev-site` and `warfix-dev-live` as deployed, plus the repository at commit `da72d87`.

Evidence tags: **[C]** observed in code or IaC, **[L]** verified live, **[U]** user stated, **[N]** not observed within declared scope (absence of evidence in one repository, not proof the control is missing).

## Coverage audit
- BPs evaluated: 164 / 164 (five pillars, pillar-scoped; Security is in `wa-review-before.md` and `wa-review-after-full.md`)
- Framework version source: live documentation via ACQUIRE_CORPUS
- Corpus provenance: https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json, retrieved 2026-11-27 UTC · Retrieval method: `https_toc_index` (pillars discovered as children of "Cloud Workloads"; the Nov 16 update removed the "Appendix" node)
- Pillars: 5 · Questions: 39 · Best practices: 164 (Operational Excellence 28, Reliability 63, Performance Efficiency 26, Cost Optimization 33, Sustainability 14)
- Negative evidence: an exhaustive search of `lib/`, `bin/`, `lambda/`, `tests/`, `scripts/`, `.github/` and the docs found no CloudWatch alarms or dashboards, no X-Ray tracing, no dead-letter queue, no reserved concurrency, no Lambda `architecture` setting (so x86_64), no AWS Budgets, no Lambda aliases or deployment configuration, no load or chaos tests, no linter or dependency-update automation, and no RTO, RPO, SLO or runbook text.
- Status distribution: 31 Implemented, 65 Partially Implemented, 31 Not Implemented, 18 Not Applicable, 19 Cannot Determine
- The private scratch directory holding the corpus was deleted when the review finished.

## Executive summary
Workload: a small serverless notes API (API Gateway, Lambda, DynamoDB), an IAM deploy role, a static dashboard (S3, CloudFront) and a read-only live check API (API Gateway, Lambda, IAM simulator, Bedrock). Criticality: **Standard** (hackathon MVP). The calibration below accepts single-Region serverless and no multi-Region DR for this level.

Findings: **0 Critical, 0 High, 5 Medium, 6 Low.** Nothing here is a security hole. The picture is a well-chosen serverless design with thin operations:

- **Strengths:** serverless pay-per-use with API throttling and caching on the expensive paths, DynamoDB point-in-time recovery, everything defined in CDK with a `cdk diff` before every deploy, 36 automated tests and a post-deploy scorecard, stateless functions, and documentation kept in the repository.
- **Weakest area: Operations and Reliability signals.** Nobody would be told if the API failed. There are no alarms, tracing or structured logs, and the notes handler has no error handling.
- **One design issue that will bite at scale:** every note uses the same partition key `NOTE`, so all reads and writes go to a single DynamoDB partition key.
- **Two cheap wins:** switch both Lambdas to Graviton (arm64), and add an AWS Budget alert in front of two public APIs and a Bedrock call.

## Architecture overview
Same workload as the Security review; see the PlantUML diagram in `reports/wa-review-after-full.md`. Entry points: notes API (GET and POST `/`), live API (`/health`, `/check`, `/explain`), CloudFront. Data: one DynamoDB table with partition key `pk` (always `NOTE`) and sort key `id`. External dependency: Amazon Bedrock (one model) from `/explain` only.

## Pillar scorecard
| Pillar | Score (1-5) | BPs | Implemented | Partially | Not Implemented | Note |
|---|---|---|---|---|---|---|
| Operational Excellence | 2 | 28 | 2 | 14 | 8 | Good tests, IaC and docs; no alarms, tracing, structured logs or automated deployment |
| Reliability | 3 | 63 | 15 | 21 | 13 | Managed services scale and heal; no error handling in the notes handler, no alarms, no load tests |
| Performance Efficiency | 3 | 26 | 5 | 8 | 6 | Right services; one partition key for all data, no performance monitoring |
| Cost Optimization | 3 | 33 | 5 | 16 | 2 | Pay-per-use with throttles and caches; no budget alert, no Graviton, memory unmeasured |
| Sustainability | 3 | 14 | 4 | 6 | 2 | Serverless and teardown by design; x86_64 and no efficiency metrics |

Security was scored separately: 4/5 in `reports/wa-review-after-full.md`.

## Per-question assessment
| Question | Status | Risk |
|---|---|---|
| COST01 Practice cloud financial management | Partially Implemented | Medium |
| COST02 Monitor cost and usage | Partially Implemented | Low |
| COST03 Manage the lifecycle of resources | Partially Implemented | Low |
| COST04 Plan for data transfer | Implemented | n/a |
| COST05 Evaluate cost when selecting services | Partially Implemented | Low |
| COST06 Select the correct resource type, size, and number | Partially Implemented | Low |
| COST07 Select the best pricing model | Partially Implemented | Low |
| COST08 Manage demand and supply resources | Partially Implemented | Low |
| COST09 Optimize over time | Partially Implemented | Low |
| COST10 Automate operations | Partially Implemented | Low |
| OPS01 Observe from multiple perspectives | Partially Implemented | Medium |
| OPS02 Derive essential insights | Partially Implemented | Low |
| OPS03 Adopt change flow processes with quality gates | Partially Implemented | Medium |
| OPS04 Mitigate deployment risks | Partially Implemented | Low |
| OPS05 Establish workload supportability for production | Partially Implemented | Low |
| OPS06 Create an effective event response | Partially Implemented | Medium |
| OPS07 Learn and evolve from events | Partially Implemented | Low |
| PERF01 Validate workload performance requirements | Partially Implemented | Low |
| PERF02 Compute and hardware | Partially Implemented | Low |
| PERF03 Data management | Partially Implemented | Medium |
| PERF04 Networking and content delivery | Partially Implemented | Low |
| PERF05 Monitor, test, and improve workload performance | Partially Implemented | Low |
| REL01 Manage service quotas and constraints | Partially Implemented | Low |
| REL02 Plan your network topology | Implemented | n/a |
| REL03 Design your workload service architecture | Partially Implemented | Low |
| REL04 Design interactions in a distributed system to prevent failures | Partially Implemented | Medium |
| REL05 Design interactions in a distributed system to mitigate or withstand failures | Partially Implemented | Medium |
| REL06 Monitor workload resources | Partially Implemented | Medium |
| REL07 Design your workload to adapt to changes in demand | Partially Implemented | Low |
| REL08 Implement change | Partially Implemented | Low |
| REL09 Back up data | Partially Implemented | n/a |
| REL10 Use fault isolation to protect your workload | Partially Implemented | Low |
| REL11 Design your workload to withstand component failures | Partially Implemented | Medium |
| REL12 Test reliability | Partially Implemented | Low |
| REL13 Plan for Disaster Recovery (DR) | Partially Implemented | Low |
| SUS01 Measure and monitor sustainability | Partially Implemented | Low |
| SUS02 Optimize resource provisioning | Implemented | n/a |
| SUS03 Enhance workload efficiency | Partially Implemented | Low |
| SUS04 Optimize data and processing | Partially Implemented | Low |

## Critical and High risk findings
None.

## Medium findings
- **O1. Operations are blind** (OPS01-BP01, OPS01-BP04, OPS06-BP01, REL06-BP01, REL06-BP03, REL11-BP01, REL11-BP06, PERF05-BP01). No CloudWatch alarm, dashboard, notification or tracing exists in any stack, and `lambda/handler.js` writes no log lines at all. A failing API or a Bedrock outage would go unnoticed. Fix: alarms on 5xx and Lambda errors with an SNS email, structured logs, and X-Ray (`tracing: ACTIVE`).
- **O2. No automated deployment** (OPS03-BP01, OPS03-BP04, REL08-BP05). `.github/workflows/ci.yml` runs synth and tests; deploys are manual `cdk deploy` from a workstation. Fix: a deploy job with OIDC to a role that uses the scoped-role pattern from this project.
- **R1. Notes handler has no error handling and POST is not idempotent** (REL04-BP04, REL05-BP03, REL05-BP05). `lambda/handler.js:29` and `:33-40` call DynamoDB with no `try/catch`, so a throttle or timeout becomes an API Gateway 502 with no log. Each POST creates a new random id (`:27`), so a client retry creates a duplicate note. Fix: catch and log, return 5xx JSON, accept a client idempotency key and use a conditional put.
- **P1. One partition key for all data** (PERF03-BP04, PERF03-BP02). Every note is written with `pk: "NOTE"` (`lambda/handler.js:27`) and listed with `pk = :p` (`:35-36`), so all traffic targets one key. A single partition key is limited to about 1,000 writes and 3,000 reads per second, and `Limit: 50` has no pagination. Fine for a demo; it caps scale. Fix: shard or use a natural key such as an owner id.
- **C1. No budget or spend alert** (COST01-BP01, COST02-BP03). Two public APIs and a Bedrock call sit behind throttles, but nothing reports spend. Fix: an AWS Budget with an email alert.

## Low findings
| ID | Finding | BPs | Evidence |
|---|---|---|---|
| O3 | No safe deployment strategy: no Lambda aliases, versions or CodeDeploy, rollback is a redeploy | OPS04-BP01, OPS04-BP02, REL08-BP04 | no alias or deployment config in `lib/` [C] |
| O4 | No linter, formatter or dependency-update automation | OPS03-BP03, OPS03-BP05 | `package.json`, `.github/` [C] |
| R2 | No load, scalability or resilience tests | REL07-BP04, REL12-BP03, REL12-BP04, REL08-BP03, PERF05-BP02 | `tests/`, `scripts/` [C] |
| R3 | No emergency lever (kill switch or feature flag) | REL05-BP07 | none in code [C] |
| G1 | Both Lambdas run on x86_64 and memory sizes (128 and 256 MB) were set without measurement. Graviton (arm64) is cheaper per request and more efficient | SUS03-BP04, COST06-BP02, PERF02-BP03, SUS03-BP01 | `lib/warfix-stack.ts:32-46`, `lib/live-stack.ts:35-54`: no `architecture` [C] |
| S1 | No resource-efficiency or sustainability measurement | SUS01-BP01, SUS01-BP02 | none in repo [C] |

## Full BP Ledger (five pillars, 164)
| BP ID | Status | Risk | Evidence | Recommendation |
|---|---|---|---|---|
| COST01-BP01 | Not Implemented | Medium | No AWS Budgets resource in `lib/` [C] | Add a budget with an email alert |
| COST01-BP02 | Cannot Determine | | Not observed within declared scope [N] | Set a monthly cost target |
| COST01-BP03 | Partially Implemented | Low | Stacks tagged with Project and Environment; teardown steps in README [C] | Record an end date |
| COST01-BP04 | Cannot Determine | | Not observed within declared scope [N] | Follow service announcements |
| COST02-BP01 | Partially Implemented | Low | Tags Project, Environment, Owner, ManagedBy applied app-wide (`bin/app.ts`) [C]; cost-allocation activation not visible | Activate the tags in billing |
| COST02-BP02 | Not Applicable | | One workload, no chargeback | None |
| COST02-BP03 | Not Implemented | Low | No budget or anomaly detection in IaC [C] | Add a cost anomaly monitor |
| COST03-BP01 | Partially Implemented | Low | Resources tracked through CloudFormation stacks and tags [C] | Review inventory after the demo |
| COST03-BP02 | Partially Implemented | Low | `cdk destroy` path, `removalPolicy: DESTROY` on experimental resources [C] | Schedule teardown |
| COST03-BP03 | Partially Implemented | Low | Log retention 7 days on both functions [C]; no TTL on the table | Add a DynamoDB TTL |
| COST04-BP01 | Not Applicable | | Small payloads, no cross-Region or heavy egress design | None |
| COST04-BP02 | Not Applicable | | Same | None |
| COST04-BP03 | Implemented | | CloudFront price class 100 and compression (`lib/site-stack.ts:25,34`) [C] | None |
| COST05-BP01 | Partially Implemented | Low | Serverless chosen for idle cost; README states an estimate [C] | Write down cost requirements |
| COST05-BP02 | Partially Implemented | Low | Components listed in `docs/ARCHITECTURE.md` [C]; no per-component costs | Estimate per component |
| COST05-BP03 | Cannot Determine | | No total-cost-of-ownership analysis [N] | Compare against a container option |
| COST05-BP04 | Not Applicable | | No licensed software | None |
| COST05-BP05 | Implemented | | Cheap model for Bedrock; hourly cache and throttles cap AI spend (`lambda/live/index.js`, `lib/live-stack.ts:93-98`) [C] | None |
| COST05-BP06 | Cannot Determine | | Not observed within declared scope [N] | Review cost monthly |
| COST06-BP01 | Partially Implemented | Low | README gives an estimate; no model [C] | Model per-request cost |
| COST06-BP02 | Partially Implemented | Low | Memory 128 and 256 MB set without measurement (`lib/warfix-stack.ts:39`, `lib/live-stack.ts:39`) [C] | Measure and right-size |
| COST06-BP03 | Not Applicable | | Lambda bills per use | None |
| COST06-BP04 | Implemented | | Multi-tenant managed services (Lambda, API Gateway, DynamoDB) [C] | None |
| COST07-BP01 | Partially Implemented | Low | On-demand billing fits an idle workload; no analysis [C] | Revisit if traffic grows |
| COST07-BP02 | Partially Implemented | Low | us-east-1 in use; choice not documented [C] | Document the choice |
| COST07-BP03 | Not Applicable | | No third-party agreements | None |
| COST08-BP01 | Partially Implemented | Low | Throttle values chosen without demand data [C] | Measure demand |
| COST08-BP02 | Implemented | | Throttling on both APIs, `/explain` 1 rps, caches (`lib/warfix-stack.ts:55-56`, `lib/live-stack.ts:93-98`) [C] | None |
| COST08-BP03 | Implemented | | Serverless resources scale with demand [C] | None |
| COST09-BP01 | Partially Implemented | Low | This review is a repeatable process via the skill [U] | Schedule it |
| COST09-BP02 | Partially Implemented | Low | Reviews run once so far [U] | Re-run quarterly |
| COST10-BP01 | Partially Implemented | Low | CDK and scripts automate deploy and teardown [C] | Automate scheduled checks |
| COST10-BP02 | Partially Implemented | Low | AI used for reviews and the finding explainer (`lambda/live/index.js`) [C] | Extend to cost reports |
| OPS01-BP01 | Partially Implemented | Medium | Default Lambda logs only; `lambda/handler.js` logs nothing; no structured logs or custom metrics [C] | Add structured logs and EMF metrics |
| OPS01-BP02 | Not Implemented | Low | No RUM or synthetic canary in `lib/` [C] | Add a CloudWatch Synthetics canary |
| OPS01-BP03 | Partially Implemented | Low | `/health` measures notes API status and latency (`lambda/live/index.js:123-133`) [C]; not emitted as a metric | Publish it as a metric |
| OPS01-BP04 | Not Implemented | Low | No tracing configuration in `lib/` [C] | Enable X-Ray active tracing |
| OPS02-BP01 | Partially Implemented | Low | Review KPIs (maturity, findings) on the dashboard; no workload KPIs [C] | Define latency and error KPIs |
| OPS02-BP02 | Partially Implemented | Low | Dashboard shows security posture; no operations dashboard [C] | Add a CloudWatch dashboard |
| OPS02-BP03 | Not Implemented | Low | No metric analysis in place [C] | Review metrics weekly |
| OPS02-BP04 | Cannot Determine | | Log review practice not visible [N] | Add saved Logs Insights queries |
| OPS02-BP05 | Not Implemented | Low | No traces exist to analyze [C] | See OPS01-BP04 |
| OPS02-BP06 | Partially Implemented | Low | Bedrock explainer for findings; not for observability data [C] | Extend to log summaries |
| OPS03-BP01 | Partially Implemented | Medium | CDK in git; CI runs synth and tests (`.github/workflows/ci.yml`); deploys manual [C] | Add a deploy job |
| OPS03-BP02 | Implemented | | 36 tests, 9 API integration checks, `cdk diff` before deploy, post-deploy scorecard [C][L] | None |
| OPS03-BP03 | Partially Implemented | Low | Tests and strict TypeScript (`tsconfig.json`); no linter or formatter [C] | Add ESLint and Prettier |
| OPS03-BP04 | Not Implemented | Medium | Deploys are manual `cdk deploy` from a workstation (README) [C] | Deploy from CI with OIDC |
| OPS03-BP05 | Partially Implemented | Low | AWS patches managed runtimes; no dependency update automation [C] | Add Dependabot |
| OPS04-BP01 | Not Implemented | Low | No aliases, versions or CodeDeploy in `lib/` [C] | Use Lambda aliases with gradual shift |
| OPS04-BP02 | Partially Implemented | Low | Tests before and scorecard after a deploy; rollback is a redeploy [C][L] | Add automatic rollback on alarm |
| OPS04-BP03 | Partially Implemented | Low | Bedrock model id is configurable and tested once (`bin/app.ts`) [C] | Test model changes in a stage |
| OPS05-BP01 | Partially Implemented | Low | README gives deploy and teardown commands; not tested as runbooks [C] | Turn them into runbooks |
| OPS05-BP02 | Cannot Determine | | No incident playbooks [N] | Write playbooks |
| OPS05-BP03 | Not Applicable | | Not a production workload | None |
| OPS05-BP04 | Partially Implemented | Low | `docs/VALIDATION-REPORT.md` records what was checked [C] | Add a readiness checklist |
| OPS06-BP01 | Not Implemented | Medium | No alarm resource in any stack [C] | Alarm on 5xx, errors, throttles |
| OPS06-BP02 | Not Implemented | Low | No automated response in `lib/` [C] | Add an EventBridge rule for denied IAM calls |
| OPS06-BP03 | Cannot Determine | | Not observed within declared scope [N] | Define an owner and path |
| OPS07-BP01 | Partially Implemented | Low | Validation report records a bug found and fixed [C]; no incident process | Adopt a template |
| OPS07-BP02 | Partially Implemented | Low | Findings tracked with remediation status on the dashboard [C] | Prioritize the Medium findings |
| OPS07-BP03 | Implemented | | README, SECURITY, ARCHITECTURE, WRITEUP and VALIDATION docs in the repository [C] | None |
| PERF01-BP01 | Cannot Determine | | No performance requirements documented [N] | Write target latencies |
| PERF01-BP02 | Partially Implemented | Low | Trade-offs between cost and speed documented for caching and throttles (`SECURITY.md`) [C] | Extend to the notes API |
| PERF01-BP03 | Not Implemented | Low | No latency or throughput KPI in code or docs [C] | Define KPIs |
| PERF01-BP04 | Not Implemented | Low | No degradation alarms [C] | Add latency alarms |
| PERF02-BP01 | Implemented | | Lambda suits a small spiky workload [C] | None |
| PERF02-BP02 | Partially Implemented | Low | Default Lambda metrics only; none reviewed [C] | Add a dashboard |
| PERF02-BP03 | Partially Implemented | Low | 128 and 256 MB unmeasured, x86_64 (`lib/warfix-stack.ts:39`) [C] | Power-tune and use arm64 |
| PERF02-BP04 | Implemented | | Lambda scales automatically, bounded by throttles [C] | None |
| PERF02-BP05 | Not Applicable | | No accelerator need | None |
| PERF03-BP01 | Implemented | | DynamoDB fits key-value notes [C] | None |
| PERF03-BP02 | Partially Implemented | Low | On-demand and point-in-time recovery configured (`lib/warfix-stack.ts:27-29`) [C]; key design weak | Revisit the key schema |
| PERF03-BP03 | Not Implemented | Low | No table metrics or alarms [C] | Alarm on throttled requests |
| PERF03-BP04 | Partially Implemented | Medium | Constant partition key `NOTE` (`lambda/handler.js:27,35-36`); `Limit: 50`, no pagination [C] | Shard or use a natural key, paginate |
| PERF03-BP05 | Partially Implemented | Low | Static site cached by CloudFront; `/check` and `/explain` cached in the Lambda; notes reads uncached [C] | Cache notes reads if needed |
| PERF04-BP01 | Partially Implemented | Low | CloudFront for static content; APIs regional [C] | Measure latency by location |
| PERF04-BP02 | Implemented | | CloudFront compression and managed headers (`lib/site-stack.ts:33-34`) [C] | None |
| PERF04-BP03 | Not Applicable | | No private connectivity need | None |
| PERF04-BP04 | Not Applicable | | Managed endpoints, no load balancer | None |
| PERF04-BP05 | Partially Implemented | Low | HTTPS with CloudFront defaults [C] | Confirm HTTP/3 option |
| PERF04-BP06 | Cannot Determine | | User location unknown [N] | Choose Regions by user base |
| PERF04-BP07 | Cannot Determine | | Not observed within declared scope [N] | Review network metrics |
| PERF05-BP01 | Not Implemented | Low | No monitoring of critical paths [C] | See O1 |
| PERF05-BP02 | Not Implemented | Low | No load or performance test in `tests/` or `scripts/` [C] | Add a simple load test |
| PERF05-BP03 | Not Implemented | Low | No automated remediation [C] | Alarm-driven actions |
| PERF05-BP04 | Implemented | | Node.js 22 runtime, current CDK and SDK versions (`package.json`) [C] | None |
| PERF05-BP05 | Cannot Determine | | Not observed within declared scope [N] | Review metrics on a schedule |
| REL01-BP01 | Partially Implemented | Low | Throttles chosen with API and Bedrock limits in mind; no quota inventory [C] | List the quotas |
| REL01-BP02 | Not Applicable | | Single account and Region | None |
| REL01-BP03 | Implemented | | 60 s cache for `/check` and hourly cache for `/explain` keep within simulator and model limits (`lambda/live/index.js`) [C] | None |
| REL01-BP04 | Not Implemented | Low | No quota monitoring in `lib/` [C] | Alarm on quota use |
| REL01-BP05 | Not Applicable | | No quota-bound scaling | None |
| REL01-BP06 | Not Applicable | | No failover site | None |
| REL02-BP01 | Implemented | | CloudFront and API Gateway are highly available public endpoints [C] | None |
| REL02-BP02 | Not Applicable | | No private networking | None |
| REL03-BP01 | Implemented | | Three stacks separate notes, site and live check (`bin/app.ts`) [C] | None |
| REL03-BP02 | Implemented | | Notes and live-check are separate functions with focused purposes [C] | None |
| REL03-BP03 | Not Implemented | Low | No API models, request validators or OpenAPI document in `lib/` [C] | Publish a contract |
| REL04-BP01 | Implemented | | Dependencies documented in `docs/ARCHITECTURE.md` [C] | None |
| REL04-BP02 | Partially Implemented | Low | Synchronous API to function to table; no queue [C] | Acceptable at this scale |
| REL04-BP03 | Not Applicable | | No constant-work pattern needed | None |
| REL04-BP04 | Not Implemented | Medium | POST generates a new `randomUUID()` per call (`lambda/handler.js:27`), so retries duplicate notes [C] | Idempotency key and conditional put |
| REL05-BP01 | Partially Implemented | Low | Dashboard keeps working when `/explain` fails; notes API has no fallback (`site/js/views/findings.js`) [C] | Add a fallback message |
| REL05-BP02 | Implemented | | Throttling on both APIs (`lib/warfix-stack.ts:55-56`, `lib/live-stack.ts:93-98`) [C] | None |
| REL05-BP03 | Partially Implemented | Medium | SDK default retries only; handler has no error handling (`lambda/handler.js:29-40`) [C] | Catch, log and bound retries |
| REL05-BP04 | Partially Implemented | Low | Short timeouts of 10 s and 25 s; no queues [C] | Add a DLQ if async work appears |
| REL05-BP05 | Partially Implemented | Low | `/health` uses a 4 s abort (`lambda/live/index.js:127`); other calls use SDK defaults [C] | Set client timeouts |
| REL05-BP06 | Implemented | | Stateless functions; state in DynamoDB; in-memory caches are optimizations [C] | None |
| REL05-BP07 | Not Implemented | Low | No kill switch or feature flag in code [C] | Add a read-only mode flag |
| REL06-BP01 | Partially Implemented | Medium | AWS emits default metrics; no dashboards or alarms [C] | See O1 |
| REL06-BP02 | Not Implemented | Low | No metric filters or EMF [C] | Add EMF |
| REL06-BP03 | Not Implemented | Medium | No alarms or notifications [C] | Alarm and notify |
| REL06-BP04 | Not Implemented | Low | No automated alarm responses [C] | Add EventBridge actions |
| REL06-BP05 | Partially Implemented | Low | Logs kept 7 days; no analysis routine [C] | Add saved queries |
| REL06-BP06 | Cannot Determine | | Not observed within declared scope [N] | Review monitoring scope |
| REL06-BP07 | Not Implemented | Low | No tracing [C] | Enable X-Ray |
| REL07-BP01 | Implemented | | Serverless auto-scaling [C] | None |
| REL07-BP02 | Implemented | | Managed services replace impaired capacity [C] | None |
| REL07-BP03 | Implemented | | On-demand scaling, bounded by throttles [C] | None |
| REL07-BP04 | Not Implemented | Low | No load test in `tests/` or `scripts/` [C] | Add one |
| REL08-BP01 | Partially Implemented | Low | README deployment steps; untested as a runbook [C] | Test them |
| REL08-BP02 | Implemented | | Post-deploy scorecard and API checks (`scripts/scorecard.ps1`, `scripts/api-integration.mjs`) [C][L] | None |
| REL08-BP03 | Not Implemented | Low | No resilience tests in deployment [C] | Add fault injection later |
| REL08-BP04 | Partially Implemented | Low | Stacks replace resources; no Lambda versions or aliases [C] | Use versions and aliases |
| REL08-BP05 | Partially Implemented | Low | Deployment is automated with CDK but started by hand [C] | Trigger from CI |
| REL09-BP01 | Implemented | | DynamoDB point-in-time recovery (`lib/warfix-stack.ts:29`); site rebuilt from the repo [C] | None |
| REL09-BP02 | Implemented | | Point-in-time backups follow table encryption [C] | None |
| REL09-BP03 | Implemented | | Continuous automatic backup [C] | None |
| REL09-BP04 | Cannot Determine | | No restore test recorded [N] | Test a restore |
| REL09-BP05 | Cannot Determine | | Not observed within declared scope [N] | Consider Backup vault lock |
| REL10-BP01 | Partially Implemented | Low | Managed services span AZs; single Region [C] | Acceptable for Standard |
| REL10-BP02 | Not Applicable | | No single-location components | None |
| REL10-BP03 | Partially Implemented | Low | Separate stacks and functions limit blast radius; one account [C] | Separate accounts |
| REL11-BP01 | Partially Implemented | Medium | `/health` exists, nothing watches it [C] | Alarm on it |
| REL11-BP02 | Partially Implemented | Low | Managed failover within the Region; none across Regions [C] | Acceptable for Standard |
| REL11-BP03 | Implemented | | Managed services heal themselves [C] | None |
| REL11-BP04 | Partially Implemented | Low | Runtime uses data-plane calls; the live check calls IAM simulation APIs [C] | Acceptable |
| REL11-BP05 | Partially Implemented | Low | No pre-provisioned capacity; behavior during failure untested [C] | Test it |
| REL11-BP06 | Not Implemented | Medium | No notification path (SNS or alarms) [C] | Add an SNS topic |
| REL11-BP07 | Partially Implemented | Low | No availability target; managed-service SLAs apply [C] | Set a target |
| REL12-BP01 | Cannot Determine | | No playbooks [N] | Write playbooks |
| REL12-BP02 | Partially Implemented | Low | Bug analysis in `docs/VALIDATION-REPORT.md` [C] | Use a template |
| REL12-BP03 | Not Implemented | Low | No scalability test [C] | Add a load test |
| REL12-BP04 | Not Implemented | Low | No chaos or fault injection in `lib/` [C] | Not needed yet |
| REL12-BP05 | Cannot Determine | | Not observed within declared scope [N] | Run a game day later |
| REL13-BP01 | Cannot Determine | | No RTO or RPO in docs [N] | Document them |
| REL13-BP02 | Partially Implemented | Low | Backup and restore via PITR and CDK redeploy [C] | Document the strategy |
| REL13-BP03 | Cannot Determine | | No DR test [N] | Test a rebuild |
| REL13-BP04 | Not Applicable | | No DR site | None |
| REL13-BP05 | Partially Implemented | Low | CDK recreates infrastructure; data restore is manual [C] | Script the restore |
| SUS01-BP01 | Partially Implemented | Low | Serverless is inherently efficient; no usage-efficiency metrics [C] | Track invocations per request |
| SUS01-BP02 | Not Implemented | Low | No resource or carbon dashboard [C] | Use the Customer Carbon Footprint Tool |
| SUS01-BP03 | Cannot Determine | | Region not chosen for sustainability [N] | Document Region choice |
| SUS02-BP01 | Implemented | | Serverless elasticity [C] | None |
| SUS02-BP02 | Implemented | | Environments created and destroyed with CDK [C] | None |
| SUS02-BP03 | Implemented | | On-demand billing and throttles match need; idle cost near zero [C] | None |
| SUS02-BP04 | Not Applicable | | No steady-state baseload | None |
| SUS03-BP01 | Partially Implemented | Low | Memory sizes unmeasured [C] | Right-size |
| SUS03-BP02 | Partially Implemented | Low | Throttling and caching flatten peaks on the live API [C] | None |
| SUS03-BP03 | Partially Implemented | Low | Serverless, but not the most efficient architecture (x86_64) [C] | Move to arm64 |
| SUS03-BP04 | Not Implemented | Low | No `architecture` set, so x86_64 (`lib/warfix-stack.ts:32-46`, `lib/live-stack.ts:35-54`) [C] | Set `ARM_64` |
| SUS04-BP01 | Partially Implemented | Low | Logs kept 7 days; no TTL on notes [C] | Add TTL |
| SUS04-BP02 | Partially Implemented | Low | CloudFront compression on; PNG screenshots not optimized [C] | Compress images |
| SUS04-BP03 | Implemented | | Static content at the edge, no unnecessary distribution [C] | None |

## Cross-pillar trade-offs
- **Alarms and tracing (Operations, Reliability) vs. Cost:** CloudWatch alarms and X-Ray add small per-use charges, which are far smaller than the cost of not noticing an outage.
- **Graviton (Cost, Sustainability, Performance):** arm64 is cheaper per request. The code is pure JavaScript, so the change is low risk, but it must be tested.
- **Sharding the partition key (Performance) vs. query simplicity:** a single key is easy to list; a sharded key needs a fan-out read.
- **A deploy pipeline (Operations) vs. Security:** automation needs a CI role. Reuse the scoped-role and boundary pattern from this project so the pipeline cannot create identities.
- **Idempotency (Reliability) vs. simplicity:** a client key and conditional write add a little code for safe retries.

## Eisenhower-prioritized remediation
| Quadrant | Action | Effort | SMART goal |
|---|---|---|---|
| Do First | C1 AWS Budget alert; G1 set `architecture: ARM_64` on both Lambdas | 1 hour | Before judging closes |
| Plan | O1 alarms, SNS and X-Ray; R1 error handling and idempotency; P1 partition key; O2 CD pipeline | 1 to 2 days | Before real users |
| Delegate | O4 lint and Dependabot; R2 load test; O3 aliases | 1 day | Before next release |
| Defer | R3 kill switch; S1 efficiency metrics; DR objectives and restore tests | Later | Next quarter |

## Limits of this review
Static review of one repository plus the deployed stacks. Operational practices (playbooks, game days, budgets in the console, cost-allocation tag activation) are Cannot Determine where the repository does not show them. Per-pillar scores are the agent's judgment under the skill's rubric. This is the first review of these five pillars, so there is no before and after.
