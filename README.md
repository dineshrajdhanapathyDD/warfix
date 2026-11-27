# warfix

A small serverless notes API on AWS, built for the **Let the Agent Review You** hackathon. An agent reviewed it with the Well-Architected Review skill from Agent Toolkit for AWS. The review flagged an over-privileged deploy role, and this repo shows the attack working before the fix and blocked after it.

| | Before | After |
|---|---|---|
| Deploy role creates an admin IAM user | Succeeded | AccessDenied |
| Legit deploy (update Lambda code) | PASS | PASS |
| API healthy | PASS | PASS |
| **Scorecard** | **2/3** | **3/3** |

**Live proof page:** https://d1jmefot0rr56l.cloudfront.net (static page on S3 behind CloudFront)

Full story: [WRITEUP.md](WRITEUP.md). Video script: [VIDEO-SCRIPT.md](VIDEO-SCRIPT.md).

## What is in the stack

- API Gateway REST API → Lambda (Node.js 22) → DynamoDB (on-demand, point-in-time recovery).
- `warfix-dev-deploy-role`, an IAM role standing in for a CI/CD pipeline's deploy role.
- One CDK stack with two modes, set with `-c mode=...`:
  - `before`: the deploy role has `IAMFullAccess`, `AWSLambda_FullAccess`, `AmazonDynamoDBFullAccess` and `AmazonAPIGatewayAdministrator`. This is the state the review flagged.
  - `after`: the four managed policies are replaced by an inline policy scoped to this stack's function, table and API, plus a permissions boundary that denies IAM write actions.

## The review

The Security pillar was reviewed with the `aws-well-architected-review` skill: 52 best practices, with the framework fetched live from the AWS docs.

- [reports/wa-review-before.md](reports/wa-review-before.md): the full review, including the 52-row ledger. One High finding (H1).
- [reports/wa-review-after.md](reports/wa-review-after.md): a targeted re-assessment of the best practices the fix touched. This is not a second full run.

## Prerequisites

- Node.js 20 or later and npm
- AWS CLI v2 with credentials for the target account
- AWS CDK bootstrapped in the target account and region (`npx cdk bootstrap`)
- PowerShell (the scorecard script is `.ps1`)

The stack is pinned to account `466742534146` and region `us-east-1` in `bin/app.ts`. Change both there before deploying to another account. The deploy role trusts the IAM user in `trustedUserArn` (also in `bin/app.ts`, or pass `-c trustedUserArn=<arn>`).

## Run it

```powershell
npm install

# 1. Deploy the flagged state and record the baseline
npx cdk diff   warfix-dev -c mode=before
npx cdk deploy warfix-dev -c mode=before
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label before   # expect 2/3

# 2. Apply the fix and measure again with the same script
npx cdk diff   warfix-dev -c mode=after
npx cdk deploy warfix-dev -c mode=after
powershell -ExecutionPolicy Bypass -File scripts/scorecard.ps1 -Label after    # expect 3/3

# 3. Optional: the static proof page (S3 + CloudFront, separate stack)
npx cdk diff   warfix-dev-site
npx cdk deploy warfix-dev-site
```

The default `mode` in `cdk.json` is `after`, so an unqualified `cdk deploy` never restores the over-privileged role. Always name the stack, because the app now has two.

The scorecard writes `reports/scorecard-<label>.json`. It assumes the deploy role and tries to create an IAM user `warfix-attacker-admin` with `AdministratorAccess`. In the `before` state that succeeds, so run it only in a test account. The script deletes the user after every run.

## Layout

```
bin/app.ts               CDK app, tags, account and region
lib/warfix-stack.ts      the main stack (before and after modes)
lib/site-stack.ts        S3 + CloudFront proof page stack
site/                    the static page and its images
lambda/handler.js        notes handler (GET lists, POST creates)
scripts/scorecard.ps1    the before and after proof
reports/                 review reports and scorecard results
screenshots/             before and after evidence
cdk-diff-*.txt           diffs shown before each deploy
```

## API

- `GET /` returns `{ "version": "v1", "notes": [...] }`.
- `POST /` with `{ "text": "..." }` (1 to 500 characters) creates a note.

The API has no authentication and no WAF. This is a deliberate MVP choice and is listed as a Medium finding in the review.

## Cost and teardown

Everything is serverless and pay-per-use. Expected cost is under $1 per month when idle.

```powershell
npx cdk destroy warfix-dev-site
npx cdk destroy warfix-dev
```

This removes both stacks, including the table and its data and the site bucket contents.

## Known limits

- The `after` review is a targeted re-assessment, not a full second run.
- Medium findings remain: unauthenticated API with no WAF, no API access logs or alarms, no automated security scans.
- 16 of 52 best practices are "Cannot Determine" because they live at account level.

## License

[MIT](LICENSE)
