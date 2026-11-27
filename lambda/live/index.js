"use strict";
// Live check API for the Warfix dashboard.
//   GET  /health   notes API reachability + config
//   POST /check    IAM policy simulation: old policy set vs the deployed (fixed) role. Creates nothing.
//   POST /explain  Bedrock explanation of one finding from the bundled review. Not evidence.
const {
  IAMClient,
  GetPolicyCommand,
  GetPolicyVersionCommand,
  SimulateCustomPolicyCommand,
  SimulatePrincipalPolicyCommand,
} = require("@aws-sdk/client-iam");
const { BedrockRuntimeClient, ConverseCommand } = require("@aws-sdk/client-bedrock-runtime");
const lib = require("./lib");
const bundled = require("./findings.json");

const ACCOUNT = process.env.ACCOUNT_ID;
const FUNCTION_ARN = process.env.TARGET_FUNCTION_ARN;
const NOTES_API_URL = process.env.NOTES_API_URL;
const MODEL_ID = process.env.MODEL_ID || "us.amazon.nova-2-lite-v1:0";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "";
const BEFORE_POLICIES = [
  "arn:aws:iam::aws:policy/IAMFullAccess",
  "arn:aws:iam::aws:policy/AWSLambda_FullAccess",
  "arn:aws:iam::aws:policy/AmazonDynamoDBFullAccess",
  "arn:aws:iam::aws:policy/AmazonAPIGatewayAdministrator",
];

// The IAM policy simulator has a low request rate. Retry throttled calls with adaptive backoff, and keep concurrency low (below).
const iam = new IAMClient({ maxAttempts: 8, retryMode: "adaptive" });
const bedrock = new BedrockRuntimeClient({});

let beforeDocs = null; // cached for the life of the container
let checkCache = null; // { at, body }
const CHECK_TTL_MS = 60_000;
const explainCache = new Map(); // findingId -> { at, payload }
const EXPLAIN_TTL_MS = 60 * 60_000;

const respond = (statusCode, body, extraHeaders) => ({
  statusCode,
  headers: {
    "content-type": "application/json",
    "access-control-allow-origin": ALLOWED_ORIGIN,
    "cache-control": "no-store",
    ...extraHeaders,
  },
  body: lib.maskAccount(JSON.stringify(body), ACCOUNT), // the account id never leaves the API
});

async function loadBeforeDocs() {
  if (beforeDocs) return beforeDocs;
  const docs = [];
  for (const arn of BEFORE_POLICIES) {
    const p = await iam.send(new GetPolicyCommand({ PolicyArn: arn }));
    const v = await iam.send(new GetPolicyVersionCommand({ PolicyArn: arn, VersionId: p.Policy.DefaultVersionId }));
    docs.push(decodeURIComponent(v.PolicyVersion.Document));
  }
  beforeDocs = docs;
  return docs;
}

async function simulateBefore(a, docs) {
  const r = await iam.send(
    new SimulateCustomPolicyCommand({
      PolicyInputList: docs,
      ActionNames: [a.action],
      ResourceArns: [a.resource],
      ContextEntries: a.context,
    })
  );
  return r.EvaluationResults[0].EvalDecision;
}

async function simulateAfter(a) {
  const r = await iam.send(
    new SimulatePrincipalPolicyCommand({
      PolicySourceArn: `arn:aws:iam::${ACCOUNT}:role/${lib.ROLE_NAME}`,
      ActionNames: [a.action],
      ResourceArns: [a.resource],
      ContextEntries: a.context,
    })
  );
  return r.EvaluationResults[0].EvalDecision;
}

async function runCheck(actionId) {
  const all = lib.buildActions(ACCOUNT, FUNCTION_ARN);
  let actions = all;
  if (actionId) {
    actions = all.filter((a) => a.id === actionId);
    if (actions.length === 0) return null; // unknown id
  } else if (checkCache && Date.now() - checkCache.at < CHECK_TTL_MS) {
    return { ...checkCache.body, cached: true };
  }
  const docs = await loadBeforeDocs();
  // At most 2 actions in flight, and each action's two simulator calls run one after the other, so the simulator is never flooded.
  const rows = await lib.mapLimit(
    actions,
    2,
    async (a) => {
      const b = await simulateBefore(a, docs);
      const f = await simulateAfter(a);
      return {
        id: a.id,
        label: a.label,
        action: a.action,
        resource: a.resource,
        kind: a.kind,
        expected: a.expected,
        before: lib.normalizeDecision(b),
        after: lib.normalizeDecision(f),
        afterDetail: f,
      };
    }
  );
  const body = {
    ranAt: new Date().toISOString(),
    scope: actionId ? "single" : "suite",
    method: "IAM policy simulator (read-only). 'Before' = the four AWS managed policies the role used to have. 'After' = the deployed role including its permissions boundary.",
    rows,
    summary: lib.summarize(rows),
    cached: false,
  };
  if (!actionId) checkCache = { at: Date.now(), body };
  return body;
}

async function health() {
  const started = Date.now();
  let notes = { ok: false, status: null };
  try {
    const res = await fetch(NOTES_API_URL, { signal: AbortSignal.timeout(4000) });
    notes = { ok: res.ok, status: res.status, latencyMs: Date.now() - started };
  } catch (e) {
    notes = { ok: false, status: null, error: String(e.name || "error") };
  }
  return { ok: notes.ok, notesApi: notes, modelId: MODEL_ID, region: process.env.AWS_REGION, checkedAt: new Date().toISOString() };
}

async function explain(body) {
  let parsed;
  try {
    parsed = JSON.parse(body || "{}");
  } catch {
    return respond(400, { error: "invalid json" });
  }
  const finding = bundled.findings.find((f) => f.id === parsed.findingId);
  if (!finding) return respond(404, { error: "unknown finding" }); // only bundled findings are accepted, so callers cannot supply prompt text
  // Cost control: the findings are fixed, so a validated answer is reused for an hour per finding.
  const hit = explainCache.get(finding.id);
  if (hit && Date.now() - hit.at < EXPLAIN_TTL_MS) return respond(200, { ...hit.payload, cached: true });
  const prompt = lib.buildExplainPrompt(finding);
  let text;
  try {
    const out = await bedrock.send(
      new ConverseCommand({
        modelId: MODEL_ID,
        system: [{ text: prompt.system }],
        messages: [{ role: "user", content: [{ text: prompt.user }] }],
        inferenceConfig: { maxTokens: 400, temperature: 0.2 },
      })
    );
    text = out.output.message.content.map((c) => c.text || "").join("");
  } catch (e) {
    console.error("bedrock error", e.name);
    return respond(502, { error: "model unavailable" });
  }
  let explanation;
  try {
    explanation = lib.validateExplain(lib.extractJson(text));
  } catch (e) {
    console.error("model output rejected:", e.message);
    return respond(502, { error: "model output failed validation" });
  }
  const payload = {
    findingId: finding.id,
    explanation,
    generated: true,
    modelId: MODEL_ID,
    disclaimer: "AI-generated explanation. It is not verified evidence. See the review report for evidence.",
  };
  explainCache.set(finding.id, { at: Date.now(), payload });
  return respond(200, { ...payload, cached: false });
}

exports.handler = async (event) => {
  const method = event.httpMethod;
  const path = event.path || "";
  try {
    if (method === "GET" && path === "/health") return respond(200, await health());
    if (method === "POST" && path === "/check") {
      let actionId;
      try {
        actionId = JSON.parse(event.body || "{}").actionId;
      } catch {
        return respond(400, { error: "invalid json" });
      }
      if (actionId !== undefined && typeof actionId !== "string") return respond(400, { error: "actionId must be a string" });
      const result = await runCheck(actionId);
      return result ? respond(200, result) : respond(404, { error: "unknown action" });
    }
    if (method === "POST" && path === "/explain") return await explain(event.body);
    return respond(404, { error: "not found" });
  } catch (e) {
    if (lib.isThrottle(e)) {
      // Not a bug in this API: an AWS service asked us to slow down. Tell the caller to retry instead of reporting a failure.
      console.warn("throttled", e.name);
      return respond(503, { error: "busy, retry shortly" }, { "retry-after": "2" });
    }
    console.error("unhandled", e.name, e.message);
    return respond(500, { error: "internal error" });
  }
};
