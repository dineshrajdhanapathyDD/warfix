# warfix: the review found a way to take over my account, so I closed it

## What I built
A small notes API on AWS: API Gateway (REST) → Lambda (Node.js 22) → DynamoDB, defined in CDK TypeScript in us-east-1. Next to it is an IAM role, `warfix-dev-deploy-role`, that stands in for a CI/CD pipeline's deploy role. It is the kind of role most quick pipelines start with: one managed FullAccess policy per service it touches.

## The recommendation the skill surfaced
I ran the `aws-well-architected-review` skill from Agent Toolkit (Security pillar, 52 best practices, framework fetched live from the AWS docs). The only High finding was H1:

- `lib/warfix-stack.ts:69-79` attached `IAMFullAccess`, `AWSLambda_FullAccess`, `AmazonDynamoDBFullAccess` and `AmazonAPIGatewayAdministrator` to the deploy role.
- Best practices hit: SEC03-BP01 (least privilege), SEC03-BP02 (scalable permissions management), SEC08-BP04, SEC11-BP07 (deploy programmatically).
- Why it matters: anything that runs under that role, such as a build step, a dependency or a commit, can create an admin principal.

## Why I chose it
It was the only High, it is a real and common mistake, and it can be measured. Most review findings are "add X". This one can be attacked, so I could prove it before and after instead of claiming it.

## How I proved it
Before running the review I wrote `scripts/scorecard.ps1`. It assumes the deploy role and runs three checks:
1. Try to create an IAM user and attach `AdministratorAccess` (must be denied).
2. Update the Lambda's code, as a real deploy would (must still work).
3. Call the API (must be healthy).

| | Before | After |
|---|---|---|
| Escalation | **Succeeded**: role created `warfix-attacker-admin` with `AdministratorAccess` | **AccessDenied** on `CreateUser` |
| Legit deploy | PASS | PASS |
| API healthy | PASS | PASS |
| Score | **2/3** | **3/3** |

The attacker user is deleted after every run. The same script ran unchanged both times. Screenshots are in `docs/screenshots/`.

## What I changed
One CDK change, shown with `cdk diff` before deploying. It touched only the deploy role:
1. **Removed** the four managed FullAccess policies.
2. **Added** an inline policy limited to this stack: update one Lambda function, describe one table, read one API, and `iam:PassRole` only for the function's role and only to Lambda.
3. **Added** a permissions boundary that allows only Lambda, DynamoDB read and API Gateway read actions, and explicitly denies IAM write actions. Even if someone attaches a broad policy later, the role still cannot create identities.

The Lambda, table and API were not modified.

## Result
A full second run of the skill on the current state (all 52 best practices, `reports/wa-review-after-full.md`): Implemented went from 5 to 8, the High finding went to zero, and Security maturity went from 3/5 to 4/5. The second run also found two new Low findings in the components added since, and it caught one error of mine: CloudFront accepts TLSv1 because the default certificate ignores the TLS 1.2 setting.

## The dashboard

The proof is now an interactive control center at https://d1jmefot0rr56l.cloudfront.net (see the [README](../README.md) and the [validation report](VALIDATION-REPORT.md)):

- **Data from the real files.** A build script turns the saved review reports and scorecard JSON into the dashboard's data, and fails if a finding references a best practice that is not in the review.
- **Live policy check.** A read-only API uses the IAM policy simulator on the old four policies and on the deployed role: **8 of 8 escalation paths open before, 0 of 8 after**, with the legitimate deploy allowed in both. It creates nothing in the account.
- **AI explainer.** Amazon Bedrock (Nova 2 Lite) explains one saved finding. Output is validated, labelled AI-generated, and never treated as evidence.
- **Tests.** 67 automated tests (data integrity, Lambda logic, UI logic, IAM policy assertions in CDK) plus 10 integration checks against the deployed API.
- The official skill still performs the review. The dashboard only presents its saved output.

## All six pillars

After the Security fix, the other five pillars were reviewed with the same official skill (`reports/wa-review-other-pillars.md`, 164 of 164 best practices, live framework inventory). Result: **0 High, 5 Medium, 6 Low**. Scores (the agent's judgment): Operational Excellence 2, Reliability 3, Performance Efficiency 3, Cost Optimization 3, Sustainability 3.

The Medium findings are concrete and checkable: no alarms or tracing anywhere (O1), deployments are manual (O2), the notes handler has no error handling and POST creates a duplicate on retry (R1), every note uses the same DynamoDB partition key (P1), and there is no budget alert (C1). A cheap Low finding is that both Lambdas run on x86_64 instead of Graviton (G1). After the review I fixed the cheap ones and measured each: **G1** (both Lambdas now on arm64, verified on the deployed functions), **R1** (the notes handler now catches and logs errors, returns 503 with Retry-After under throttling, and accepts an `Idempotency-Key`: against the deployed API the first POST returned 201, the same key again returned 200 `duplicate:true`, and one note was stored), and **O1 in part** (four alarms and an SNS topic are live with an email subscription, the subscription is confirmed and a manual test alarm executed its notification action, but X-Ray is not enabled). **C1** (a 5 USD monthly budget with alerts at 80 percent actual and 100 percent forecast) is deployed, but it cannot see any spend until the `Project` cost allocation tag is activated in billing. The IAM fix H1 is still the one with a full before and after; the security scorecard still scores 3/3 after these changes. A test enforces that every Medium row in either review is covered by a finding.

## Honest limits
- The "after" review is a full second run, but the 4/5 maturity score is the agent's judgment under the skill's rubric.
- The Medium findings remain: the API is unauthenticated and has no WAF, there are no access logs or alarms, and there are no automated scans. They are accepted for an MVP.
- 15 best practices are "Cannot Determine" because they live at account level and are not visible in one repo.
- The Nov 16, 2026 framework update removed the "Appendix" node the skill's procedure expects. I discovered the pillars as the children of "Cloud Workloads" instead, and recorded that in the report.

## Files
- `lib/warfix-stack.ts`: the stack (`-c mode=before` and `-c mode=after`)
- `scripts/scorecard.ps1`: the before and after proof
- `reports/`: review report, delta review, and both scorecard JSON files
- `docs/screenshots/`: before and after evidence
- `docs/evidence/`: the `cdk diff` output shown before the first deploys and before the fix

Teardown: `npx cdk destroy warfix-dev-live`, then `warfix-dev-site`, then `warfix-dev`. Cost is estimated at about $0.60 a month when quiet (verified list prices, estimated usage). See section 9 of [SUBMISSION.md](SUBMISSION.md).
