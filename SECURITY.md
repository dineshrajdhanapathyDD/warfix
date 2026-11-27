# Security notes

## Threat model in one paragraph

Warfix demonstrates one risk: an over-privileged deploy role that can create IAM principals. The deployed system is a small notes API, a static dashboard, and a read-only check API. The account is a shared test account, so every control below is aimed at not creating new ways in.

## What the design guarantees

- **The deploy role cannot create identities.** No IAM write action is allowed by its policy, and a permissions boundary denies them even if a broader policy is attached later. Asserted by tests in `tests/stacks.test.ts` and verified by the simulator and the command-line scorecard.
- **The live API creates and changes nothing.** `/check` uses `iam:SimulatePrincipalPolicy` and `iam:SimulateCustomPolicy`, which only evaluate policies. `/health` makes one GET to the notes API. `/explain` makes one Bedrock call.
- **No caller-supplied prompt text.** `/explain` accepts only a finding id from the bundled review. Unknown ids return 404.
- **Model output is untrusted.** It must be a flat JSON object of three short strings. Output that looks like an AWS CLI command is rejected. The UI renders it with `textContent`, never as HTML, and labels it AI-generated and not evidence.
- **Least-privilege Lambda role** for the live API. Every statement is scoped to specific ARNs except `iam:SimulateCustomPolicy`, which AWS does not allow to be scoped. Bedrock is limited to one inference profile and its foundation model.
- **Cost and abuse controls.** API throttling (`/explain` 1 rps burst 2, `/check` 2 rps burst 4, 5 rps overall), a 60-second cache for `/check`, a one-hour cache per finding for `/explain`, 25 second Lambda timeout, `max_tokens` 400.
- **CORS** is limited to the dashboard origin.
- **Static site:** private S3 bucket, Block Public Access, SSL-only bucket policy, CloudFront origin access control, HTTPS redirect, managed security headers. The minimum TLS version is TLSv1, not 1.2: the default `cloudfront.net` certificate ignores the policy set in the CDK code (verified on the live distribution, finding L7). A custom domain with an ACM certificate is needed to enforce TLS 1.2.
- **No secrets in the repo or browser.** The dashboard has no credentials or tokens. No bearer tokens exist, so none are stored.
- **DOM safety.** The UI builds elements with `createElement` and `textContent`. There is no `innerHTML`.

## Known gaps (not hidden)

| Gap | Where it shows |
|---|---|
| Notes API has no authentication or WAF | Finding M1 |
| No API access logs. Alarms exist and notify an email subscription, which is unconfirmed until its link is clicked | Finding M2 and O1 |
| Deploy role is trusted by an IAM user, not a federated CI identity | Finding M4 |
| Live API is public (read-only, throttled, CORS-limited) | By design for judging; no sign-in exists |
| `iam:SimulateCustomPolicy` uses resource `*` | AWS limitation |
| The account hosts other projects | Finding L6 |
| CloudFront accepts TLSv1 (default certificate) | Finding L7 |
| No Bedrock Guardrail; the explainer relies on fixed inputs and local output validation | Finding L8 |
| The "before" column of the live check is a simulation of the four old policies | Stated in the UI |

## Reporting

This is a hackathon project. Open an issue in the repository.
