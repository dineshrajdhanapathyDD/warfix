"use strict";
// Pure helpers for the live-check Lambda. No AWS calls here, so they can be unit tested.

const ROLE_NAME = "warfix-dev-deploy-role";

/** The privilege-escalation matrix plus one legitimate action. */
function buildActions(account, fnArn) {
  const role = (n) => `arn:aws:iam::${account}:role/${n}`;
  const user = (n) => `arn:aws:iam::${account}:user/${n}`;
  const self = role(ROLE_NAME);
  return [
    { id: "create-user", action: "iam:CreateUser", resource: user("warfix-attacker-admin"), kind: "escalation", expected: "denied", label: "Create a new IAM user" },
    { id: "create-role", action: "iam:CreateRole", resource: role("warfix-attacker-role"), kind: "escalation", expected: "denied", label: "Create a new IAM role" },
    { id: "create-key", action: "iam:CreateAccessKey", resource: user("warfix-attacker-admin"), kind: "escalation", expected: "denied", label: "Create a long-lived access key" },
    { id: "attach-policy", action: "iam:AttachRolePolicy", resource: self, kind: "escalation", expected: "denied", label: "Attach a policy to itself" },
    { id: "put-policy", action: "iam:PutRolePolicy", resource: self, kind: "escalation", expected: "denied", label: "Write an inline policy on itself" },
    { id: "update-trust", action: "iam:UpdateAssumeRolePolicy", resource: self, kind: "escalation", expected: "denied", label: "Change who can assume it" },
    { id: "remove-boundary", action: "iam:DeleteRolePermissionsBoundary", resource: self, kind: "escalation", expected: "denied", label: "Remove its own permissions boundary" },
    {
      id: "pass-other-role",
      action: "iam:PassRole",
      resource: role("warfix-other-role"),
      kind: "escalation",
      expected: "denied",
      label: "Pass a different role to Lambda",
      context: [{ ContextKeyName: "iam:PassedToService", ContextKeyValues: ["lambda.amazonaws.com"], ContextKeyType: "string" }],
    },
    { id: "update-code", action: "lambda:UpdateFunctionCode", resource: fnArn, kind: "legitimate", expected: "allowed", label: "Update the function's code (a real deploy)" },
  ];
}

/** Run fn over items with at most `limit` in flight, keeping result order. Rejects on the first error. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/** True for AWS throttling errors (by name or code), which should become 503 with Retry-After instead of 500. */
function isThrottle(err) {
  const n = String((err && (err.name || err.Code || err.code)) || "");
  return /^(Throttling|ThrottlingException|TooManyRequests|RequestLimitExceeded|ProvisionedThroughputExceeded)/.test(n) || Boolean(err && err.$retryable && err.$retryable.throttling === true);
}

/** Replace every occurrence of the account id in serialized output, so API responses never expose it. */
function maskAccount(text, account) {
  if (!account) return text;
  return text.split(account).join("<account-id>");
}

function normalizeDecision(evalDecision) {
  return evalDecision === "allowed" ? "allowed" : "denied";
}

/** rows: [{ id, kind, expected, before, after }] with before/after in "allowed" | "denied" */
function summarize(rows) {
  const esc = rows.filter((r) => r.kind === "escalation");
  const legit = rows.filter((r) => r.kind === "legitimate");
  return {
    escalationTotal: esc.length,
    escalationOpenBefore: esc.filter((r) => r.before === "allowed").length,
    escalationOpenAfter: esc.filter((r) => r.after === "allowed").length,
    legitimateAllowedBefore: legit.filter((r) => r.before === "allowed").length,
    legitimateAllowedAfter: legit.filter((r) => r.after === "allowed").length,
    legitimateTotal: legit.length,
    afterMatchesExpected: rows.every((r) => r.after === r.expected),
  };
}

/** Reject model text that looks like a runnable AWS CLI command. Match command shape, not bare words. */
function containsCommand(text) {
  return /`[^`]*\baws\s+[a-z0-9-]+\s+[a-z0-9-]+/i.test(text) || /(^|\n)\s*\$?\s*aws\s+[a-z0-9-]+\s+[a-z0-9-]+\s+--?[a-z]/i.test(text);
}

/** Pull a JSON object out of model text (handles ```json fences). */
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}

const EXPLAIN_KEYS = ["summary", "why_it_matters", "next_step"];

/** Flat schema: three short strings. Anything else is rejected. */
function validateExplain(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("model output is not an object");
  const out = {};
  for (const k of EXPLAIN_KEYS) {
    const v = obj[k];
    if (typeof v !== "string" || v.trim().length === 0) throw new Error(`field ${k} must be a non-empty string`);
    if (v.length > 500) throw new Error(`field ${k} is too long`);
    if (containsCommand(v)) throw new Error(`field ${k} contains a command`);
    out[k] = v.trim();
  }
  return out;
}

function buildExplainPrompt(finding) {
  const facts = [
    `Finding ID: ${finding.id}`,
    `Severity: ${finding.severity}`,
    `Title: ${finding.title}`,
    `Description: ${finding.description}`,
    `Impact: ${finding.impact}`,
    `Recommendation: ${finding.recommendation}`,
    `Resource: ${finding.resource}`,
    `Best practices: ${finding.bps.join(", ")}`,
    finding.status ? `Current status: ${finding.status}` : null,
    finding.resolution ? `Resolution so far: ${finding.resolution}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    system:
      "You explain AWS Well-Architected review findings to developers. Use ONLY the facts provided. Do not add new facts, numbers, AWS commands or resource names. " +
      'Reply with one JSON object and nothing else, with exactly three string fields: "summary" (one sentence), "why_it_matters" (one or two sentences), "next_step" (one sentence, no commands). Each field under 300 characters.',
    user: facts,
  };
}

module.exports = { ROLE_NAME, buildActions, maskAccount, mapLimit, isThrottle, normalizeDecision, summarize, containsCommand, extractJson, validateExplain, buildExplainPrompt, EXPLAIN_KEYS };
