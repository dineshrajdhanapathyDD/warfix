# Warfix: an AI agent found a way to take over my AWS account. I proved it, fixed it, and proved it again.

*Let the Agent Review You hackathon · AWS Builder Center*

| | |
|---|---|
| **Code** | https://github.com/dineshrajdhanapathyDD/warfix |
| **Live dashboard** | https://d1jmefot0rr56l.cloudfront.net |
| **Demo video (2 minutes)** | `PASTE THE YOUTUBE OR VIMEO LINK HERE` |
| **Skill used** | `aws-well-architected-review` from Agent Toolkit for AWS, run inside Kiro |
| **Result** | Real attack test **2/3 → 3/3** · escalation paths open **8 of 8 → 0 of 8** · legitimate deploy still allowed |

## 1. Problem statement

It is easy to give a pipeline's deploy role one broad managed policy for each service it touches, such as `IAMFullAccess` and `AWSLambda_FullAccess`. The role works, so nobody looks at it again. But anything that runs as that role, such as a build step, a dependency or a commit, can create an IAM user and attach `AdministratorAccess`. That is a path from a pipeline job to full control of the account.

Two things make this easy to miss. A Well-Architected review has traditionally taken days of evidence-gathering, so it tends to happen late. And a finding is usually just a sentence in a report: nobody proves it, so it is hard to fix with confidence, and hard to show afterwards that the fix worked.

**The question I set out to answer:** can an AI agent find this class of problem in my own build, and can I then prove the problem exists, fix it with one change, and prove the fix with the same test?

## 2. What I built

**Warfix** is a small AWS workload with a measured before and after.

- **The workload under review:** a serverless notes API (API Gateway, Lambda, DynamoDB) and an IAM role that stands in for a pipeline's deploy role.
- **The proof:** [`scripts/scorecard.ps1`](https://github.com/dineshrajdhanapathyDD/warfix/blob/main/scripts/scorecard.ps1) assumes the deploy role and runs three checks: create an admin IAM user (it must be denied), update the Lambda code like a real deploy (it must work), and call the API (it must be healthy).
- **A dashboard** on S3 and CloudFront with eight pages: the review results across all six pillars, a read-only live check anyone can run, the findings with their evidence, four remediation case studies, and the architecture.

The dashboard presents the saved review reports. It does not run the review. The agent runs the review.

## 3. How I built it

1. **Built a small target.** A notes API and a deploy role in AWS CDK, with a switch (`-c mode=before|after`) between the broad policies and the fixed role.
2. **Wrote the test first.** I wrote the scorecard before running the review, so a finding could be checked against evidence and not just accepted.
3. **Ran the real skill.** I prompted Kiro with: *"Use the Well-Architected Review skill of Agent Toolkit to review this project."* The skill read my code, fetched the current framework from the AWS documentation and checked every best practice, citing files and line numbers.
4. **Chose one finding, proved it, fixed it.** I deployed the weak role, ran the scorecard (the attack worked), made one reviewed CDK change, and ran the same scorecard again.
5. **Ran the skill again.** A second full run on the fixed build confirmed the High finding was gone.
6. **Reviewed the other five pillars** (164 more best practices) and fixed the cheap findings with the same discipline: show the `cdk diff`, deploy, then check the deployed account.
7. **Built the dashboard from the evidence.** A script turns the review reports into the dashboard data and fails if a finding points at a best practice that is not in the review.
8. **Tested everything.** 67 automated tests, 10 checks against the deployed API, and CI that needs no AWS credentials.

## 4. Architecture

![Warfix architecture](https://raw.githubusercontent.com/dineshrajdhanapathyDD/warfix/main/docs/architecture.png)

Coloured icons are deployed and verified in us-east-1. The dashed grey box is only proposed and is **not deployed**. The editable source is [`docs/architecture.drawio`](https://github.com/dineshrajdhanapathyDD/warfix/blob/main/docs/architecture.drawio).

- **`warfix-dev`:** the notes API, DynamoDB table, the deploy role with its permissions boundary, and the alarm and alert topic.
- **`warfix-dev-site`:** a private S3 bucket behind CloudFront with origin access control.
- **`warfix-dev-live`:** a read-only policy check and an AI explainer. The check uses the IAM policy simulator, which only evaluates policies and creates nothing.

## 5. Tech stack

| Layer | What I used |
|---|---|
| Infrastructure | AWS CDK (TypeScript), three stacks |
| Compute and API | AWS Lambda (Node.js 22, arm64), Amazon API Gateway (REST) |
| Data | Amazon DynamoDB (on demand, point-in-time recovery) |
| Frontend | Plain ES modules, no build step, on Amazon S3 and Amazon CloudFront |
| Security services | IAM (scoped policy, permissions boundary), IAM policy simulator |
| AI | Amazon Bedrock (Nova 2 Lite) for finding explanations, labelled as AI-generated and never treated as evidence |
| Monitoring | Amazon CloudWatch alarms, Amazon SNS, AWS Budgets |
| Review | Agent Toolkit for AWS skill `aws-well-architected-review`, run in Kiro |
| Tests and CI | Node test runner, CDK assertions, GitHub Actions |
| Demo video | Amazon Polly (generative voice), Playwright, ffmpeg |

## 6. Findings

The skill reviewed all six pillars: **216 best practices and 24 findings: 1 High (now fixed), 9 Medium and 14 Low**. The one High finding:

> **H1: the deploy role can create any IAM principal.** The role had `IAMFullAccess` plus three other broad managed policies. Anything that runs as this role can create an IAM user and attach `AdministratorAccess`. Best practices: SEC03-BP01, SEC03-BP02, SEC08-BP04, SEC11-BP07. Evidence: `lib/warfix-stack.ts:69-79`.

| Pillar | Score (the agent's judgment) | Main finding |
|---|---|---|
| Security | 3 → 4 | H1 fixed. Open: public API with no authentication (M1), no access logs (M2) |
| Operational Excellence | 2 | No tracing, deployments are manual |
| Reliability | 3 | Notes handler had no error handling (fixed) |
| Performance Efficiency | 3 | Every note uses one DynamoDB partition key |
| Cost Optimization | 3 | Lambdas on x86_64 (fixed) |
| Sustainability | 3 | No efficiency measurement |

## 7. Why I chose this finding

- It was the **only High** finding.
- It is an easy mistake to make in a real pipeline.
- I could **test it**. Most findings read as "add X". This one I could attack, so I could show the problem before the fix and the cure after it. I did not take the review's word for it.

## 8. What I changed (the important code)

One CDK change in [`lib/warfix-stack.ts`](https://github.com/dineshrajdhanapathyDD/warfix/blob/main/lib/warfix-stack.ts), with its `cdk diff` read before deploying.

```ts
// Before: four broad managed policies on the deploy role
"arn:aws:iam::aws:policy/IAMFullAccess",
"arn:aws:iam::aws:policy/AWSLambda_FullAccess",
"arn:aws:iam::aws:policy/AmazonDynamoDBFullAccess",
"arn:aws:iam::aws:policy/AmazonAPIGatewayAdministrator",

// After, part 1: only what a "deploy new code" job needs
deployRole.addToPolicy(new iam.PolicyStatement({
  sid: "UpdateOnlyThisFunction",
  actions: ["lambda:GetFunction", "lambda:UpdateFunctionCode", /* ... */],
  resources: [fn.functionArn],
}));
deployRole.addToPolicy(new iam.PolicyStatement({
  sid: "PassOnlyTheFunctionRole",
  actions: ["iam:PassRole"],
  resources: [fn.role!.roleArn],
  conditions: { StringEquals: { "iam:PassedToService": "lambda.amazonaws.com" } },
}));

// After, part 2: a permissions boundary caps the role even if a broader policy is added later
new iam.PolicyStatement({
  sid: "DenyIdentityChanges",
  effect: iam.Effect.DENY,
  actions: ["iam:CreateUser", "iam:CreateRole", "iam:CreateAccessKey",
            "iam:Attach*", "iam:Put*", "iam:Update*", "iam:Delete*" /* ... */],
  resources: ["*"],
});
```

**Before and after.** The same scorecard ran twice, unchanged.

| | Before | After |
|---|---|---|
| Real attack: create an admin IAM user | **Succeeded.** A real user was created, then deleted | **`AccessDenied`** |
| Legitimate deploy (update the Lambda code) | allowed | allowed |
| API healthy | yes | yes |
| **Scorecard** | **2 / 3** | **3 / 3** |

A read-only check anyone can run on the dashboard sends nine actions through the IAM policy simulator. **With the old policies, 8 of 8 escalation paths were open. With the fixed role, 0 of 8 are, and the legitimate deploy is still allowed.** A second full run of the skill confirmed the High finding was gone.

![The scorecard after the fix](https://raw.githubusercontent.com/dineshrajdhanapathyDD/warfix/main/docs/screenshots/03-after-scorecard-escalation-denied.png)

**Other fixes, each checked on the deployed account:**

- **Graviton:** both Lambdas now run on arm64.
- **Error handling:** the notes handler logs structured errors, returns 503 with `Retry-After` under throttling, and accepts an `Idempotency-Key`. Against the live API, the first call returned 201, the same key again returned 200 `duplicate: true`, and one note was stored.
- **Alarms (partial):** four CloudWatch alarms notify an SNS topic with a confirmed email subscription. I forced one alarm to confirm the notification action executes. Tracing is not enabled.

## 9. Pricing

Prices below are us-east-1 on-demand list prices I read from the AWS Price List API on 2026-11-27. Usage is measured from CloudWatch where I have it. **Monthly totals are my estimates, not a bill.** No free tier is applied, so real cost is lower.

| Service | List price I verified | What drives cost here |
|---|---|---|
| API Gateway (REST) | $3.50 per million requests | Dashboard checks and the notes API |
| Lambda arm64 | $0.20 per million requests, $0.0000133334 per GB-second | About 400 invocations so far on 128 and 256 MB |
| DynamoDB on demand | $0.625 per million writes, $0.125 per million reads | A handful of notes |
| CloudFront | $0.0100 per 10,000 HTTPS requests, $0.085 per GB (first tier, US) | A 204 KB dashboard load, 21 files |
| S3 | $0.023 per GB-month | 0.43 MB of site files |
| CloudWatch alarms | $0.10 per standard alarm per month | 4 alarms: the main fixed cost |
| SNS email | First 1,000 notifications per month free | Alerts only |
| Bedrock Nova 2 Lite | $0.33 per million input tokens, $2.75 per million output | `/explain` only. I assumed about 213 input tokens per call (4 characters per token, an estimate) and the full 400-token output cap, so the Bedrock line is on the high side |
| AWS Budgets | The Price List showed charges only for action-enabled budgets and report delivery. I use neither. I did not verify the price of a plain cost budget | One 5 USD budget |
| Amazon Polly (one time) | $30 per million characters (generative) | About 3,800 characters for the demo voice, about $0.12 |

| Scenario | Estimate per month |
|---|---|
| Quiet judging month: 2,000 dashboard views, 3,000 live API calls, 100 AI explanations | **about $0.62** (alarms $0.40, Bedrock $0.12, the rest $0.10) |
| Busy month: 20,000 views, 80,000 live API calls, 1,000 AI explanations | **about $2.82** |

**Cost controls built in:** API throttles (`/explain` is 1 request per second), a 60-second cache on the policy check, a one-hour cache per finding for the AI explanation, a 400-token output cap, and a 5 USD monthly budget. The budget cannot see spend until the `Project` cost allocation tag is activated in Billing. Teardown is three `cdk destroy` commands.

## 10. What went wrong, and what the checks caught

- My docs said CloudFront enforced TLS 1.2. The second run of the skill sent me to check the live distribution, which reports TLS 1.0, because the default `cloudfront.net` certificate ignores the setting. I corrected the docs and recorded it as finding L7.
- After a deploy, my full policy check returned HTTP 500. The IAM simulator was throttling because my code fired 18 calls at once. I limited concurrency, added retries, and made throttling return 503. That 500 also tripped one of my new alarms, so the alerts were tested by a real failure.
- Playwright's built-in recorder drifted the demo audio by up to about 4 seconds. I replaced it with timestamped screencast frames and measured the result: 0.04 to 0.39 seconds.

## 11. What this does not prove

- Only the IAM fix was proven with a real attack. Seven of the eight escalation checks, and the "before" column of the live check, come from the policy simulator.
- The notes API is public and has no authentication by design for this demo. It is throttled.
- 21 of the 24 findings are not fully fixed. Pillar scores are the agent's judgment.
- Fifteen of the 52 Security best practices are "Cannot Determine" because they live at account level and are not visible in a repository.
- I have not verified that alert emails reach an inbox from here. CloudWatch reported the notification action as executed.

## 12. Try it

Open the live dashboard and press **Run Security Test**. The code, the reports, the architecture source and the tests are in the repository.
