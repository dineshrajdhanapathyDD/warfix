# Architecture

Deployed and proposed are shown separately. The dashboard's Architecture page derives its deployed list from the CloudFormation templates of the stacks, which were verified as deployed (`data-src/deployed-stacks.json`, checked with `aws cloudformation list-stacks`).

![Warfix architecture](architecture.png)

The diagram is drawn in draw.io. Open [`architecture.drawio`](architecture.drawio) at https://app.diagrams.net to edit it. Coloured icons are deployed and verified in us-east-1. The dashed grey box holds ideas only.

## Deployed (us-east-1)

| Stack | Service | Resources |
|---|---|---|
| `warfix-dev` | API Gateway | `warfix-dev-notes-api`, stage `dev`, throttle 20 rps burst 40, **no authorizer** (finding M1) |
| `warfix-dev` | Lambda | `warfix-dev-notes-fn`, Node.js 22 on arm64, structured JSON logs, idempotent POST |
| `warfix-dev` | DynamoDB | `warfix-dev-notes`, on demand, point-in-time recovery |
| `warfix-dev` | IAM | function role (PutItem, Query); `warfix-dev-deploy-role` with a scoped inline policy and the permissions boundary `warfix-dev-deploy-boundary` |
| `warfix-dev` | CloudWatch, SNS | two alarms (Lambda errors, API 5xx) notifying the SNS topic `warfix-dev-alerts`, which has one confirmed email subscription |
| `warfix-dev` | AWS Budgets | `warfix-dev-monthly`, 5 USD, alerts at 80 percent actual and 100 percent forecast. It cannot see spend until the `Project` cost allocation tag is activated in billing |
| `warfix-dev-site` | S3, CloudFront | private bucket with origin access control, HTTPS redirect, managed security headers. Minimum TLS is 1.0 because of the default certificate (finding L7) |
| `warfix-dev-live` | API Gateway, Lambda | `warfix-dev-live-api` (throttled, CORS limited to the dashboard origin) and `warfix-dev-live-fn` on arm64, 7-day log retention |
| `warfix-dev-live` | CloudWatch | two alarms (errors, 5xx) notifying the same SNS topic |
| `warfix-dev-live` | Bedrock | `InvokeModel` on `us.amazon.nova-2-lite-v1:0` only |
| `warfix-dev-live` | IAM | least-privilege role. `iam:SimulateCustomPolicy` uses `*` because AWS does not support resource scoping for it |

## Request flows

1. **Dashboard:** browser → CloudFront → S3. The JSON data files are static and generated from the review reports.
2. **Live check:** browser → live API `/check` → Lambda. The Lambda reads the four old AWS managed policies and runs `SimulateCustomPolicy` for the "before" column. It runs `SimulatePrincipalPolicy` on the deployed role, including its permissions boundary, for the "after" column. At most two actions run at once and a throttle returns 503. Results are cached for 60 seconds.
3. **AI explainer:** browser → `/explain` with a finding id → Lambda looks up the bundled finding → Bedrock Converse → the output is validated as a flat JSON object → cached for an hour. Callers cannot supply prompt text.
4. **Health:** `/health` pings the notes API and reports status and latency.
5. **Alerts:** alarms on all four Lambda and API metrics publish to one SNS topic, which emails the confirmed address.
6. **Delivery:** the agent review writes `reports/`, `scripts/build-data.mjs` turns them into `site/data/`, and each stack is deployed by name after a human has read its `cdk diff`. CI runs `cdk synth` and the tests with no AWS credentials.

## Proposed, not deployed

None of these exist in the account.

| Service | Why |
|---|---|
| Amazon Cognito | Authentication if the app gets real users (finding M1) |
| AWS WAF | Edge protection for the public APIs (finding M1) |
| SQS and a dead-letter queue | Only if a workload needs asynchronous processing. None does today |
| EventBridge | Alert on denied IAM calls by the deploy role (finding M2) |
| AWS X-Ray | Tracing (finding O1) |
| GitHub Actions OIDC | Replace the IAM-user trust on the deploy role (finding M4) |

## Design decisions

- **No weak-role copy.** The "before" state is simulated from the four AWS managed policies, so no over-privileged role exists in the account for the live demo.
- **Vanilla ES modules, no build step.** This matches the static deploy path and keeps the dashboard testable with `node:test`.
- **Separate stacks.** The live API can be destroyed without touching the notes API or the site.
- **One alerts topic.** The topic lives in `warfix-dev`, and `warfix-dev-live` references it by ARN, so `warfix-dev` must be deployed first.
