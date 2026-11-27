# My AI agent found a way to take over my AWS account. I proved it, fixed it, and proved it again.

*Let the Agent Review You hackathon · AWS Builder Center*

I asked a coding agent to review a project I had built on AWS, using the Well-Architected Review skill from Agent Toolkit. It found one High risk finding: my deploy role could create an admin user. I ran a test that confirmed it, made one change, and the same test now fails the attack. This is the story, with the numbers.

- **Code:** https://github.com/dineshrajdhanapathyDD/warfix
- **Live dashboard:** https://d1jmefot0rr56l.cloudfront.net
- **Demo video (2 minutes):** `PASTE THE YOUTUBE OR VIMEO LINK HERE`

## What I built

Warfix is a small serverless notes API (API Gateway, Lambda, DynamoDB) deployed with the AWS CDK. Next to it sits an IAM role that stands in for a CI/CD pipeline's deploy role. It is the kind of role many quick pipelines start with: one broad managed policy per service it touches.

On top of that I built a dashboard on S3 and CloudFront. It presents the review results, runs a read-only check of the role, and shows every before and after number. It does not run the review itself. The agent runs the review.

![Warfix architecture](https://raw.githubusercontent.com/dineshrajdhanapathyDD/warfix/main/docs/architecture.png)

## The recommendation the skill surfaced

I prompted my agent (Kiro) with: *"Use the Well-Architected Review skill of Agent Toolkit to review this project."* The skill read my code, fetched the current framework from the AWS documentation, and checked every Security best practice (52 of them). Its one High finding was in the deploy role:

> The role had `IAMFullAccess` plus three other broad managed policies. Anything that runs as this role can create an IAM user and attach `AdministratorAccess`. (SEC03-BP01, SEC03-BP02, SEC08-BP04, SEC11-BP07, `lib/warfix-stack.ts:69-79`)

## Why I chose it

It was the only High finding, it is an easy mistake to make in a real pipeline, and I could test it. Most review findings read as "add X". This one I could attack, so I could prove the problem before the fix and the cure after it. I did not take the review's word for it.

## What I changed

I wrote a script, [`scorecard.ps1`](https://github.com/dineshrajdhanapathyDD/warfix/blob/main/scripts/scorecard.ps1), that assumes the deploy role and runs three checks: try to create an admin IAM user, update the Lambda code like a real deploy, and call the API. I ran it before the fix. Then I made one CDK change and read its `cdk diff` before deploying:

```ts
// Before: four broad managed policies
"arn:aws:iam::aws:policy/IAMFullAccess", "AWSLambda_FullAccess",
"AmazonDynamoDBFullAccess", "AmazonAPIGatewayAdministrator"

// After: scoped to exactly what a "deploy new code" job needs
new iam.PolicyStatement({ sid: "UpdateOnlyThisFunction",
  actions: ["lambda:GetFunction", "lambda:UpdateFunctionCode", /* ... */],
  resources: [fn.functionArn] });
new iam.PolicyStatement({ sid: "PassOnlyTheFunctionRole", actions: ["iam:PassRole"],
  resources: [fn.role!.roleArn],
  conditions: { StringEquals: { "iam:PassedToService": "lambda.amazonaws.com" } } });

// plus a permissions boundary that denies iam:CreateUser, CreateRole,
// CreateAccessKey, Attach*, Put*, Update*, Delete* even if a broader policy is added later
```

## Before and after

I ran the same script twice, unchanged.

| | Before | After |
|---|---|---|
| Real attack: create an admin IAM user | **Succeeded.** A real user was created, then deleted | **`AccessDenied`** |
| Legitimate deploy (update the Lambda code) | allowed | allowed |
| API healthy | yes | yes |
| Scorecard | **2 / 3** | **3 / 3** |

I also built a read-only check that anyone can run on the dashboard. It sends nine actions through the IAM policy simulator, which only evaluates policies and creates nothing. **With the old policies, 8 of 8 escalation paths were open. With the fixed role, 0 of 8 are, and the legitimate deploy is still allowed.** A second full run of the skill confirmed the High finding was gone, and the Security score went from 3 to 4 out of 5 (that score is the agent's judgment).

![The scorecard after the fix](https://raw.githubusercontent.com/dineshrajdhanapathyDD/warfix/main/docs/screenshots/03-after-scorecard-escalation-denied.png)

## Beyond the one fix

After the Security fix I ran the skill on the other five pillars: 164 more best practices. Across all six pillars it found 24 findings (0 High, 9 Medium, 14 Low). I fixed and checked two more on the deployed account, and made partial progress on a third:

- **Graviton:** both Lambdas now run on arm64.
- **Error handling:** the notes handler logs structured errors, returns 503 with `Retry-After` under throttling, and accepts an `Idempotency-Key`, so a retried POST no longer creates a duplicate. I checked it against the live API: the first call returned 201, the same key again returned 200 `duplicate: true`, and one note was stored.
- **Alarms (partial):** four CloudWatch alarms notify an SNS topic with a confirmed email subscription. I forced one alarm to confirm the notification action executes. Tracing is not enabled, and a monthly budget is deployed but cannot see spend until a billing tag is activated.

## What went wrong, and what the checks caught

- My docs said CloudFront enforced TLS 1.2. The second run of the skill sent me to check the live distribution, and it reports TLS 1.0, because the default `cloudfront.net` certificate ignores the setting. I corrected the docs and recorded it as finding L7.
- After a deploy, my full policy check returned HTTP 500. The IAM simulator was throttling because my code fired 18 calls at once. I limited concurrency, added retries, and made throttling return 503. That 500 also tripped one of my new alarms, so the alerts were tested by a real failure.

## What this does not prove

- Only the IAM fix was proven with a real attack. Seven of the eight escalation checks, and the "before" column of the live check, come from the policy simulator.
- The notes API is public and has no authentication by design for this demo. It is throttled.
- 21 of the 24 findings are not fully fixed. Pillar scores are the agent's judgment.
- Fifteen of the 52 Security best practices are "Cannot Determine" because they live at account level and are not visible in a repository.

## Try it

Open the live dashboard, press **Run Security Test**, and watch the policy check run. The code, the reports, the architecture source and the tests are in the repository.
