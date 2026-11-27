import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigateway";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as sns from "aws-cdk-lib/aws-sns";
import { Construct } from "constructs";

export interface LiveStackProps extends cdk.StackProps {
  /** Origin of the dashboard (CORS). */
  siteOrigin: string;
  /** Notes API URL, pinged by /health. */
  notesApiUrl: string;
  /** Bedrock inference profile id for the finding explainer. */
  modelId: string;
}

const BEFORE_POLICY_ARNS = [
  "arn:aws:iam::aws:policy/IAMFullAccess",
  "arn:aws:iam::aws:policy/AWSLambda_FullAccess",
  "arn:aws:iam::aws:policy/AmazonDynamoDBFullAccess",
  "arn:aws:iam::aws:policy/AmazonAPIGatewayAdministrator",
];

/** Live check API for the dashboard. Read-only IAM simulation plus one Bedrock explainer. Creates nothing in the account. */
export class LiveStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: LiveStackProps) {
    super(scope, id, props);

    const deployRoleArn = `arn:aws:iam::${this.account}:role/warfix-dev-deploy-role`;
    const targetFunctionArn = `arn:aws:lambda:${this.region}:${this.account}:function:warfix-dev-notes-fn`;
    const modelBase = props.modelId.replace(/^(us|eu|apac|global)\./, "");

    const fn = new lambda.Function(this, "LiveFn", {
      functionName: "warfix-dev-live-fn",
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "index.handler",
      architecture: lambda.Architecture.ARM_64, // Graviton: cheaper per request and more energy efficient
      code: lambda.Code.fromAsset(path.join(__dirname, "..", "lambda", "live"), { exclude: ["*.test.*"] }),
      memorySize: 256,
      timeout: cdk.Duration.seconds(25),
      environment: {
        ACCOUNT_ID: this.account,
        TARGET_FUNCTION_ARN: targetFunctionArn,
        NOTES_API_URL: props.notesApiUrl,
        MODEL_ID: props.modelId,
        ALLOWED_ORIGIN: props.siteOrigin,
      },
      logGroup: new logs.LogGroup(this, "LiveFnLogs", {
        logGroupName: "/aws/lambda/warfix-dev-live-fn",
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });

    // Least privilege. Every statement is scoped except SimulateCustomPolicy, which does not support resource-level permissions.
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "SimulateDeployRoleOnly",
        actions: ["iam:SimulatePrincipalPolicy"],
        resources: [deployRoleArn],
      })
    );
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "SimulateCustomPolicyNoResourceScope",
        actions: ["iam:SimulateCustomPolicy"],
        resources: ["*"],
      })
    );
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "ReadTheFourOldPolicies",
        actions: ["iam:GetPolicy", "iam:GetPolicyVersion"],
        resources: BEFORE_POLICY_ARNS,
      })
    );
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "InvokeOneModel",
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${props.modelId}`,
          `arn:aws:bedrock:*::foundation-model/${modelBase}`,
        ],
      })
    );

    const api = new apigw.RestApi(this, "LiveApi", {
      restApiName: "warfix-dev-live-api",
      cloudWatchRole: false, // do not touch the account-wide API Gateway CloudWatch role
      deployOptions: {
        stageName: "dev",
        throttlingRateLimit: 5,
        throttlingBurstLimit: 10,
        methodOptions: {
          "/explain/POST": { throttlingRateLimit: 1, throttlingBurstLimit: 2 }, // Bedrock cost control
          "/check/POST": { throttlingRateLimit: 2, throttlingBurstLimit: 4 },
        },
      },
      defaultCorsPreflightOptions: {
        allowOrigins: [props.siteOrigin],
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowHeaders: ["content-type"],
      },
    });
    const integration = new apigw.LambdaIntegration(fn);
    api.root.addResource("health").addMethod("GET", integration);
    api.root.addResource("check").addMethod("POST", integration);
    api.root.addResource("explain").addMethod("POST", integration);

    // Alarms reuse the alerts topic created in the warfix-dev stack (deploy that stack first). The topic policy there
    // lets CloudWatch publish for alarms named warfix-dev-* in this account.
    const alerts = sns.Topic.fromTopicArn(this, "AlertsTopic", `arn:${this.partition}:sns:${this.region}:${this.account}:warfix-dev-alerts`);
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
    alarm("LiveFnErrorsAlarm", "warfix-dev-live-fn-errors", fn.metricErrors({ period: cdk.Duration.minutes(5) }), "The live check Lambda raised an unhandled error.");
    alarm("LiveApi5xxAlarm", "warfix-dev-live-api-5xx", api.metricServerError({ period: cdk.Duration.minutes(5) }), "The live check API returned a 5xx response.");

    new cdk.CfnOutput(this, "LiveApiUrl", { value: api.url });
  }
}
