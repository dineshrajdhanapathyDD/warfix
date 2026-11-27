// Runs the live-check Lambda handler locally against the real AWS account (read-only simulator + one Bedrock call).
// Usage: node scripts/local-live-check.cjs [check|explain|health] [findingId]
// Set ACCOUNT_ID in your shell first (for example: $env:ACCOUNT_ID = (aws sts get-caller-identity --query Account --output text)).
if (!process.env.ACCOUNT_ID) {
  console.error("Set the ACCOUNT_ID environment variable first. The account id is not stored in this repository.");
  process.exit(2);
}
process.env.AWS_REGION ||= "us-east-1";
process.env.TARGET_FUNCTION_ARN ||= `arn:aws:lambda:us-east-1:${process.env.ACCOUNT_ID}:function:warfix-dev-notes-fn`;
process.env.NOTES_API_URL ||= "https://0tknschy1k.execute-api.us-east-1.amazonaws.com/dev/";
process.env.ALLOWED_ORIGIN ||= "https://d1jmefot0rr56l.cloudfront.net";
const { handler } = require("../lambda/live/index.js");

(async () => {
  const [, , cmd = "check", arg = "H1"] = process.argv;
  const event =
    cmd === "health"
      ? { httpMethod: "GET", path: "/health" }
      : cmd === "explain"
        ? { httpMethod: "POST", path: "/explain", body: JSON.stringify({ findingId: arg }) }
        : { httpMethod: "POST", path: "/check" };
  const res = await handler(event);
  console.log(res.statusCode);
  console.log(JSON.stringify(JSON.parse(res.body), null, 2));
})();
