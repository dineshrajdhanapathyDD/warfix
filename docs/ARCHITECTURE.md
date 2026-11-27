# Architecture

Deployed and proposed are shown separately. The dashboard's Architecture page derives the deployed list from the CloudFormation templates of stacks verified as deployed (`data-src/deployed-stacks.json`, checked 2026-11-27 with `aws cloudformation list-stacks`).

## Deployed (us-east-1)

```mermaid
flowchart LR
  B[Browser]
  subgraph site[warfix-dev-site]
    CF[CloudFront] --> S3[(S3 private bucket, OAC)]
  end
  subgraph app[warfix-dev]
    AG[API Gateway notes API] --> LF[Lambda notes-fn] --> DD[(DynamoDB notes)]
    DR[IAM deploy role + permissions boundary]
    LR[IAM function role]
  end
  subgraph live[warfix-dev-live]
    LA[API Gateway live API] --> LL[Lambda live-fn]
  end
  B --> CF
  B --> AG
  B -->|CORS: dashboard origin only| LA
  LL -->|iam:Simulate* read-only| DR
  LL -->|InvokeModel, one model| BR[Bedrock Nova 2 Lite]
  LL -->|GET| AG
  LF -.uses.-> LR
```

| Stack | Service | Resources |
|---|---|---|
| warfix-dev | API Gateway | `warfix-dev-notes-api`, stage `dev`, throttle 20 rps burst 40, no authorizer |
| warfix-dev | Lambda | `warfix-dev-notes-fn` (Node.js 22) |
| warfix-dev | DynamoDB | `warfix-dev-notes` on demand, point-in-time recovery |
| warfix-dev | IAM | function role (PutItem, Query); `warfix-dev-deploy-role` with scoped policy and boundary `warfix-dev-deploy-boundary` |
| warfix-dev-site | S3, CloudFront | private bucket, OAC, HTTPS redirect, managed security headers; minimum TLS is TLSv1 because of the default certificate (finding L7) |
| warfix-dev-live | API Gateway, Lambda, CloudWatch Logs | `warfix-dev-live-api`, `warfix-dev-live-fn`, 7-day log retention |
| warfix-dev-live | Bedrock | `InvokeModel` on `us.amazon.nova-2-lite-v1:0` only |

## Request flows

1. **Dashboard:** browser → CloudFront → S3. JSON data files are static, generated from the review reports.
2. **Live check:** browser → live API `/check` → Lambda. The Lambda reads the four old AWS managed policies, runs `SimulateCustomPolicy` for the "before" column, and `SimulatePrincipalPolicy` on the deployed deploy role for the "after" column (this includes its permissions boundary). Results are cached for 60 seconds.
3. **AI explainer:** browser → `/explain` with a finding id → Lambda looks up the bundled finding → Bedrock Converse → validate flat JSON → cache for an hour.
4. **Health:** `/health` pings the notes API and reports status and latency.

## Proposed, not deployed

| Service | Why |
|---|---|
| Amazon Cognito | Authentication if the app gets real users (finding M1) |
| SQS and dead-letter queue | Only if a workload needs asynchronous processing; none does today |
| EventBridge | Alert on denied IAM calls by the deploy role (finding M2) |
| AWS X-Ray | Tracing; not needed at this size |
| GitHub Actions OIDC | Replace the IAM-user trust on the deploy role (finding M4) |
| API access logs, X-Ray tracing, an email subscription for the alarms, and the AWS Budget | Detection and spend guard (findings M2, O1, C1). The four alarms and the SNS topic are deployed |

## Design decisions

- **No weak-role copy.** The "before" state is simulated from the four AWS managed policies, so no over-privileged role exists in the account for the live demo.
- **Vanilla ES modules, no build step.** Matches the existing static deploy path and keeps the dashboard testable with `node:test`.
- **Separate stacks.** The live API can be destroyed without touching the notes API or the site.
