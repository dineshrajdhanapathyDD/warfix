import test from "node:test";
import assert from "node:assert/strict";
import * as cdk from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { WarfixStack } from "../lib/warfix-stack";
import { LiveStack } from "../lib/live-stack";

const env = { account: "123456789012", region: "us-east-1" };
const USER = "arn:aws:iam::123456789012:user/tester";

function warfix(mode: "before" | "after") {
  const app = new cdk.App();
  return Template.fromStack(new WarfixStack(app, `w-${mode}`, { mode, trustedUserArn: USER, env }));
}
function deployRole(t: Template): any {
  const roles = t.findResources("AWS::IAM::Role", { Properties: { RoleName: "warfix-dev-deploy-role" } });
  assert.equal(Object.keys(roles).length, 1);
  return Object.values(roles)[0];
}
function statements(t: Template): any[] {
  return Object.values(t.findResources("AWS::IAM::Policy")).flatMap((p: any) => p.Properties.PolicyDocument.Statement);
}
const asArray = (v: any) => (Array.isArray(v) ? v : [v]);

test("before mode (control): deploy role has IAMFullAccess", () => {
  const arns = JSON.stringify(deployRole(warfix("before")).Properties.ManagedPolicyArns);
  assert.match(arns, /IAMFullAccess/);
});

test("after mode: no managed policies and a permissions boundary", () => {
  const t = warfix("after");
  const role = deployRole(t);
  assert.equal(role.Properties.ManagedPolicyArns, undefined);
  assert.ok(role.Properties.PermissionsBoundary, "permissions boundary must be set");
});

test("after mode: no IAM write action is allowed anywhere for the deploy role", () => {
  const t = warfix("after");
  const roleId = Object.keys(t.findResources("AWS::IAM::Role", { Properties: { RoleName: "warfix-dev-deploy-role" } }))[0];
  const policies = Object.values(t.findResources("AWS::IAM::Policy")).filter((p: any) => JSON.stringify(p.Properties.Roles).includes(roleId));
  assert.ok(policies.length >= 1);
  for (const p of policies as any[]) {
    for (const s of p.Properties.PolicyDocument.Statement) {
      assert.equal(s.Effect, "Allow");
      for (const action of asArray(s.Action)) {
        assert.ok(!/^\*$|^iam:\*$/.test(action), `wildcard action ${action}`);
        if (action.startsWith("iam:")) assert.equal(action, "iam:PassRole", `unexpected IAM action ${action}`);
      }
    }
  }
});

test("after mode: boundary denies identity changes", () => {
  const t = warfix("after");
  const boundaries = Object.values(t.findResources("AWS::IAM::ManagedPolicy", { Properties: { ManagedPolicyName: "warfix-dev-deploy-boundary" } })) as any[];
  assert.equal(boundaries.length, 1);
  const deny = boundaries[0].Properties.PolicyDocument.Statement.find((s: any) => s.Effect === "Deny");
  const actions = asArray(deny.Action);
  for (const a of ["iam:CreateUser", "iam:CreateRole", "iam:CreateAccessKey", "iam:Attach*", "iam:Put*", "iam:Delete*"]) assert.ok(actions.includes(a), `${a} must be denied`);
});

test("after mode: PassRole is limited to Lambda", () => {
  const pass = statements(warfix("after")).find((s) => asArray(s.Action).includes("iam:PassRole") && s.Condition);
  assert.ok(pass);
  assert.equal(pass.Condition.StringEquals["iam:PassedToService"], "lambda.amazonaws.com");
});

function live() {
  const app = new cdk.App();
  return Template.fromStack(
    new LiveStack(app, "live", { env, siteOrigin: "https://example.cloudfront.net", notesApiUrl: "https://example.com/dev/", modelId: "us.amazon.nova-2-lite-v1:0" })
  );
}

test("live stack: only SimulateCustomPolicy uses a wildcard resource, and no wildcard actions", () => {
  const t = live();
  for (const s of statements(t)) {
    const actions = asArray(s.Action);
    for (const a of actions) assert.ok(!a.includes("*"), `wildcard action ${a}`);
    const wildcardResource = asArray(s.Resource).some((r: any) => r === "*");
    if (wildcardResource) assert.deepEqual(actions, ["iam:SimulateCustomPolicy"]);
  }
});

test("live stack: Bedrock is scoped to one model", () => {
  const t = live();
  const bedrock = statements(t).find((s) => asArray(s.Action).includes("bedrock:InvokeModel"));
  assert.ok(bedrock);
  assert.equal(asArray(bedrock.Resource).length, 2);
  assert.ok(!JSON.stringify(bedrock.Resource).includes('"*"'));
});

test("live stack: no write IAM actions", () => {
  const actions = statements(live()).flatMap((s) => asArray(s.Action));
  const writes = actions.filter((a: string) => /^iam:(Create|Attach|Put|Update|Delete|Add|Set|Pass)/.test(a));
  assert.deepEqual(writes, []);
});

test("live stack: API is throttled and /explain is throttled hardest", () => {
  const t = live();
  const stage: any = Object.values(t.findResources("AWS::ApiGateway::Stage"))[0];
  const settings = stage.Properties.MethodSettings as any[];
  const explain = settings.find((m) => String(m.ResourcePath).includes("explain"));
  assert.ok(explain, "explain throttle missing");
  assert.equal(explain.ThrottlingRateLimit, 1);
  assert.ok(settings.some((m) => m.ResourcePath === "/*" && m.ThrottlingRateLimit === 5));
});

test("live stack: CORS is limited to the dashboard origin and no account CloudWatch role is created", () => {
  const t = live();
  t.resourceCountIs("AWS::ApiGateway::Account", 0);
  assert.ok(JSON.stringify(t.toJSON()).includes("https://example.cloudfront.net"));
});

// ---- follow-up fixes: Graviton, alarms, budget ----
function warfixWith(extra: { alertEmail?: string; budgetUsd?: number } = {}) {
  const app = new cdk.App();
  return Template.fromStack(new WarfixStack(app, "w-extra", { mode: "after", trustedUserArn: USER, env, ...extra }));
}

test("both Lambda functions run on Graviton (arm64)", () => {
  warfix("after").hasResourceProperties("AWS::Lambda::Function", { FunctionName: "warfix-dev-notes-fn", Architectures: ["arm64"] });
  live().hasResourceProperties("AWS::Lambda::Function", { FunctionName: "warfix-dev-live-fn", Architectures: ["arm64"] });
});

test("notes stack has error alarms that notify the alerts topic", () => {
  const t = warfix("after");
  t.resourceCountIs("AWS::CloudWatch::Alarm", 2);
  t.hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: "warfix-dev-notes-fn-errors", MetricName: "Errors", Threshold: 1, TreatMissingData: "notBreaching" });
  t.hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: "warfix-dev-notes-api-5xx", MetricName: "5XXError" });
  for (const a of Object.values(t.findResources("AWS::CloudWatch::Alarm")) as any[]) assert.equal(a.Properties.AlarmActions.length, 1);
});

test("live stack has error alarms that notify the shared topic by arn", () => {
  const t = live();
  t.resourceCountIs("AWS::CloudWatch::Alarm", 2);
  t.hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: "warfix-dev-live-fn-errors" });
  t.hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: "warfix-dev-live-api-5xx" });
  assert.match(JSON.stringify(Object.values(t.findResources("AWS::CloudWatch::Alarm"))), /warfix-dev-alerts/);
});

test("alerts topic only lets CloudWatch publish for warfix-dev alarms in this account", () => {
  const t = warfix("after");
  const policies = Object.values(t.findResources("AWS::SNS::TopicPolicy")) as any[];
  const stmts = policies.flatMap((p) => p.Properties.PolicyDocument.Statement);
  const scoped = stmts.find((s) => s.Sid === "AllowCloudWatchAlarmsFromThisAccount");
  assert.ok(scoped);
  assert.equal(scoped.Principal.Service, "cloudwatch.amazonaws.com");
  assert.equal(scoped.Condition.StringEquals["aws:SourceAccount"], env.account);
  assert.match(JSON.stringify(scoped.Condition.ArnLike), /alarm:warfix-dev-\*/);
  assert.ok(!stmts.some((s) => s.Effect === "Allow" && JSON.stringify(s.Principal) === JSON.stringify({ AWS: "*" })), "no wildcard allow principal");
});

test("without an email there is no subscription and no budget", () => {
  const t = warfixWith();
  t.resourceCountIs("AWS::SNS::Subscription", 0);
  t.resourceCountIs("AWS::Budgets::Budget", 0);
});

test("with an email there is one subscription and one budget with 80% actual and 100% forecast alerts", () => {
  const t = warfixWith({ alertEmail: "alerts@example.com", budgetUsd: 7 });
  t.hasResourceProperties("AWS::SNS::Subscription", { Protocol: "email", Endpoint: "alerts@example.com" });
  t.resourceCountIs("AWS::Budgets::Budget", 1);
  const budget: any = Object.values(t.findResources("AWS::Budgets::Budget"))[0];
  assert.equal(budget.Properties.Budget.BudgetLimit.Amount, 7);
  const kinds = budget.Properties.NotificationsWithSubscribers.map((n: any) => `${n.Notification.NotificationType}:${n.Notification.Threshold}`);
  assert.deepEqual(kinds.sort(), ["ACTUAL:80", "FORECASTED:100"]);
});

test("the new alerting resources do not change the deploy role's permissions", () => {
  const roleDocs = (t: Template) => JSON.stringify(Object.values(t.findResources("AWS::IAM::Role", { Properties: { RoleName: "warfix-dev-deploy-role" } })));
  assert.equal(roleDocs(warfixWith({ alertEmail: "a@example.com" })), roleDocs(warfix("after")));
});
