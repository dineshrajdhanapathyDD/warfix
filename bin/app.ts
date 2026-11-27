import * as cdk from "aws-cdk-lib";
import { WarfixStack } from "../lib/warfix-stack";
import { SiteStack } from "../lib/site-stack";
import { LiveStack } from "../lib/live-stack";

const app = new cdk.App();
const mode = app.node.tryGetContext("mode") ?? "before";
if (mode !== "before" && mode !== "after") {
  throw new Error(`context "mode" must be "before" or "after", got "${mode}"`);
}

// The account comes from your AWS credentials (CDK sets CDK_DEFAULT_ACCOUNT). No account id is stored in this repository.
// Without credentials (for example CI synth) the stacks are environment-agnostic and use a placeholder for the trust ARN.
const account = process.env.CDK_DEFAULT_ACCOUNT;
const env = { account, region: "us-east-1" };

// The IAM user allowed to assume the deploy role. Override with: -c trustedUserArn=arn:aws:iam::<account-id>:user/<name>
const trustedUserName = app.node.tryGetContext("trustedUserName") ?? "DD-IAM-ADMIN";
const trustedUserArn = app.node.tryGetContext("trustedUserArn") ?? `arn:aws:iam::${account ?? "123456789012"}:user/${trustedUserName}`;

// Optional: -c alertEmail=you@example.com (or the WARFIX_ALERT_EMAIL environment variable) turns on alarm emails and the
// monthly budget alert. Add -c budgetUsd=5 to change the budget. The address is never stored in this repository.
// Warning: deploying warfix-dev WITHOUT it removes the subscription and the budget, so keep the variable set.
const alertEmail: string | undefined = app.node.tryGetContext("alertEmail") ?? process.env.WARFIX_ALERT_EMAIL;
const budgetUsd = app.node.tryGetContext("budgetUsd") ? Number(app.node.tryGetContext("budgetUsd")) : undefined;

new WarfixStack(app, "warfix-dev", { mode, trustedUserArn, env, alertEmail, budgetUsd });

new SiteStack(app, "warfix-dev-site", { env });

new LiveStack(app, "warfix-dev-live", {
  env,
  siteOrigin: app.node.tryGetContext("siteOrigin") ?? "https://d1jmefot0rr56l.cloudfront.net",
  notesApiUrl: app.node.tryGetContext("notesApiUrl") ?? "https://0tknschy1k.execute-api.us-east-1.amazonaws.com/dev/",
  modelId: app.node.tryGetContext("modelId") ?? "us.amazon.nova-2-lite-v1:0",
});

cdk.Tags.of(app).add("Project", "warfix");
cdk.Tags.of(app).add("Environment", "dev");
cdk.Tags.of(app).add("Owner", "dines");
cdk.Tags.of(app).add("ManagedBy", "cdk");
