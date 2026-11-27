import * as fs from "node:fs";
import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigateway";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";

export interface WarfixStackProps extends cdk.StackProps {
  /** "before" = broad FullAccess deploy role. "after" = scoped policy + permissions boundary. */
  mode: "before" | "after";
  /** The only principal allowed to assume the deploy role (stands in for the CI/CD system). */
  trustedUserArn: string;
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
