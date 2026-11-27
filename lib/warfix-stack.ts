import * as fs from "node:fs";
import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigateway";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import { Construct } from "constructs";

export interface WarfixStackProps extends cdk.StackProps {
  /** "before" = broad FullAccess deploy role. "after" = scoped policy + permissions boundary. */
  mode: "before" | "after";
  /** The only principal allowed to assume the deploy role (stands in for the CI/CD system). */
  trustedUserArn: string;
  /** Email for alarm notifications and the monthly budget alert. Without it the topic and alarms exist but nobody is subscribed, and no budget is created. */
  alertEmail?: string;
  /** Monthly budget in USD for resources tagged Project=warfix (default 5). Needs the Project cost allocation tag to be active in billing. */
  budgetUsd?: number;
}

export class WarfixStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: WarfixStackProps) {
    super(scope, id, props);

    // ---- The app: notes API (API Gateway -> Lambda -> DynamoDB) ----
    const table = new dynamodb.Table(this, "NotesTable", {
      tableName: "warfix-dev-notes",
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "id", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.DESTROY, // experimental stack, teardown with cdk destroy
    });

    const fn = new lambda.Function(this, "NotesFn", {
      functionName: "warfix-dev-notes-fn",
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "index.handler",
      architecture: lambda.Architecture.ARM_64, // Graviton: cheaper per request and more energy efficient
      code: lambda.Code.fromInline(fs.readFileSync(path.join(__dirname, "..", "lambda", "handler.js"), "utf8")),
      environment: { TABLE_NAME: table.tableName, APP_VERSION: "v1" },
      timeout: cdk.Duration.seconds(10),
      memorySize: 128,
      logGroup: new logs.LogGroup(this, "NotesFnLogs", {
        logGroupName: "/aws/lambda/warfix-dev-notes-fn",
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });
    table.grant(fn, "dynamodb:PutItem", "dynamodb:Query");

    const api = new apigw.LambdaRestApi(this, "NotesApi", {
      restApiName: "warfix-dev-notes-api",
      handler: fn,
      // Do not touch the account-wide API Gateway CloudWatch role (shared with other apps).
      cloudWatchRole: false,
      deployOptions: {
        stageName: "dev",
        throttlingRateLimit: 20,
        throttlingBurstLimit: 40,
      },
    });

    // ---- Alerts: one topic, alarms on errors, optional email subscription and budget ----
    const alerts = new sns.Topic(this, "AlertsTopic", { topicName: "warfix-dev-alerts", enforceSSL: true });
    alerts.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "AllowCloudWatchAlarmsFromThisAccount",
        principals: [new iam.ServicePrincipal("cloudwatch.amazonaws.com")],
        actions: ["sns:Publish"],
        resources: [alerts.topicArn],
        conditions: {
          StringEquals: { "aws:SourceAccount": this.account },
          ArnLike: { "aws:SourceArn": `arn:${this.partition}:cloudwatch:${this.region}:${this.account}:alarm:warfix-dev-*` },
        },
      })
    );
    if (props.alertEmail) alerts.addSubscription(new subs.EmailSubscription(props.alertEmail));

    const alarm = (logicalId: string, name: string, metric: cloudwatch.IMetric, description: string) => {
      const a = new cloudwatch.Alarm(this, logicalId, {
        alarmName: name,
        alarmDescription: description,
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      a.addAlarmAction(new cwActions.SnsAction(alerts));
      return a;
    };
    alarm("NotesFnErrorsAlarm", "warfix-dev-notes-fn-errors", fn.metricErrors({ period: cdk.Duration.minutes(5) }), "The notes Lambda raised an unhandled error.");
    alarm("NotesApi5xxAlarm", "warfix-dev-notes-api-5xx", api.metricServerError({ period: cdk.Duration.minutes(5) }), "The notes API returned a 5xx response.");

    if (props.alertEmail) {
      const subscribers = [{ subscriptionType: "EMAIL", address: props.alertEmail }];
      new budgets.CfnBudget(this, "MonthlyBudget", {
        budget: {
          budgetName: "warfix-dev-monthly",
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount: props.budgetUsd ?? 5, unit: "USD" },
          // Only counts resources tagged Project=warfix once that tag is activated as a cost allocation tag.
          costFilters: { TagKeyValue: ["user:Project$warfix"] },
        },
        notificationsWithSubscribers: [
          { notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: 80, thresholdType: "PERCENTAGE" }, subscribers },
          { notification: { notificationType: "FORECASTED", comparisonOperator: "GREATER_THAN", threshold: 100, thresholdType: "PERCENTAGE" }, subscribers },
        ],
      });
    }

    // ---- The deploy role (stand-in for the CI/CD pipeline role) ----
    const deployRole = new iam.Role(this, "DeployRole", {
      roleName: "warfix-dev-deploy-role",
      assumedBy: new iam.ArnPrincipal(props.trustedUserArn),
      description: `warfix deploy role (${props.mode})`,
      maxSessionDuration: cdk.Duration.hours(1),
    });

    if (props.mode === "before") {
      // The flagged state: one broad managed policy per service the pipeline touches,
      // including IAMFullAccess, which lets a pipeline run mint any principal.
      for (const arn of [
        "arn:aws:iam::aws:policy/IAMFullAccess",
        "arn:aws:iam::aws:policy/AWSLambda_FullAccess",
        "arn:aws:iam::aws:policy/AmazonDynamoDBFullAccess",
        "arn:aws:iam::aws:policy/AmazonAPIGatewayAdministrator",
      ]) {
        deployRole.addManagedPolicy(iam.ManagedPolicy.fromManagedPolicyArn(this, arn.split("/").pop()!, arn));
      }
    } else {
      // The fix, part 1: scoped permissions for exactly what a "deploy new code" job needs.
      deployRole.addToPolicy(
        new iam.PolicyStatement({
          sid: "UpdateOnlyThisFunction",
          actions: [
            "lambda:GetFunction",
            "lambda:GetFunctionConfiguration",
            "lambda:UpdateFunctionCode",
            "lambda:UpdateFunctionConfiguration",
            "lambda:PublishVersion",
          ],
          resources: [fn.functionArn],
        })
      );
      deployRole.addToPolicy(
        new iam.PolicyStatement({
          sid: "ReadThisTable",
          actions: ["dynamodb:DescribeTable"],
          resources: [table.tableArn],
        })
      );
      deployRole.addToPolicy(
        new iam.PolicyStatement({
          sid: "ReadThisApi",
          actions: ["apigateway:GET"],
          resources: [`arn:${this.partition}:apigateway:${this.region}::/restapis/${api.restApiId}*`],
        })
      );
      deployRole.addToPolicy(
        new iam.PolicyStatement({
          sid: "PassOnlyTheFunctionRole",
          actions: ["iam:PassRole"],
          resources: [fn.role!.roleArn],
          conditions: { StringEquals: { "iam:PassedToService": "lambda.amazonaws.com" } },
        })
      );

      // The fix, part 2: a permissions boundary caps the role even if someone later
      // attaches a broader policy. No IAM write actions can ever pass through it.
      const boundary = new iam.ManagedPolicy(this, "DeployBoundary", {
        managedPolicyName: "warfix-dev-deploy-boundary",
        statements: [
          new iam.PolicyStatement({
            sid: "AllowAppServicesOnly",
            actions: ["lambda:*", "dynamodb:DescribeTable", "apigateway:GET", "iam:PassRole"],
            resources: ["*"],
          }),
          new iam.PolicyStatement({
            sid: "DenyIdentityChanges",
            effect: iam.Effect.DENY,
            actions: [
              "iam:CreateUser",
              "iam:CreateRole",
              "iam:CreateAccessKey",
              "iam:CreateLoginProfile",
              "iam:Attach*",
              "iam:Put*",
              "iam:Update*",
              "iam:Delete*",
              "iam:AddUserToGroup",
              "iam:SetDefaultPolicyVersion",
            ],
            resources: ["*"],
          }),
        ],
      });
      iam.PermissionsBoundary.of(deployRole).apply(boundary);
    }

    new cdk.CfnOutput(this, "ApiUrl", { value: api.url });
    new cdk.CfnOutput(this, "DeployRoleArn", { value: deployRole.roleArn });
    new cdk.CfnOutput(this, "FunctionName", { value: fn.functionName });
    new cdk.CfnOutput(this, "Mode", { value: props.mode });
  }
}
