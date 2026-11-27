import * as cdk from "aws-cdk-lib";
import { WarfixStack } from "../lib/warfix-stack";
import { SiteStack } from "../lib/site-stack";

const app = new cdk.App();
const mode = app.node.tryGetContext("mode") ?? "before";
if (mode !== "before" && mode !== "after") {
  throw new Error(`context "mode" must be "before" or "after", got "${mode}"`);
}

new WarfixStack(app, "warfix-dev", {
  mode,
  trustedUserArn: app.node.tryGetContext("trustedUserArn") ?? "arn:aws:iam::466742534146:user/DD-IAM-ADMIN",
  env: { account: "466742534146", region: "us-east-1" },
});

new SiteStack(app, "warfix-dev-site", {
  env: { account: "466742534146", region: "us-east-1" },
});

cdk.Tags.of(app).add("Project", "warfix");
cdk.Tags.of(app).add("Environment", "dev");
cdk.Tags.of(app).add("Owner", "dines");
cdk.Tags.of(app).add("ManagedBy", "cdk");
