const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../lambda/live/lib.js");

test("action matrix has 8 escalation actions and 1 legitimate action", () => {
  const a = lib.buildActions("123456789012", "arn:aws:lambda:us-east-1:123456789012:function:f");
  assert.equal(a.filter((x) => x.kind === "escalation").length, 8);
  assert.equal(a.filter((x) => x.kind === "legitimate").length, 1);
  assert.ok(a.filter((x) => x.kind === "escalation").every((x) => x.expected === "denied"));
});

test("summarize counts open paths", () => {
  const rows = [
    { kind: "escalation", expected: "denied", before: "allowed", after: "denied" },
    { kind: "escalation", expected: "denied", before: "allowed", after: "allowed" },
    { kind: "legitimate", expected: "allowed", before: "allowed", after: "allowed" },
  ];
  const s = lib.summarize(rows);
  assert.equal(s.escalationOpenBefore, 2);
  assert.equal(s.escalationOpenAfter, 1);
  assert.equal(s.afterMatchesExpected, false);
});

test("normalizeDecision treats every deny as denied", () => {
  assert.equal(lib.normalizeDecision("allowed"), "allowed");
  assert.equal(lib.normalizeDecision("explicitDeny"), "denied");
  assert.equal(lib.normalizeDecision("implicitDeny"), "denied");
});

test("containsCommand matches command shape, not bare words", () => {
  assert.equal(lib.containsCommand("Run `aws iam create-user --user-name x` now"), true);
  assert.equal(lib.containsCommand("$ aws lambda invoke --function-name f"), true);
  assert.equal(lib.containsCommand("Complete the AWS Project review and use AWS best practices."), false);
});

test("extractJson handles fenced and bare output", () => {
  assert.deepEqual(lib.extractJson('```json\n{"a":"b"}\n```'), { a: "b" });
  assert.deepEqual(lib.extractJson('Here: {"a":"b"} done'), { a: "b" });
  assert.throws(() => lib.extractJson("no json here"));
});

test("validateExplain accepts a flat object and rejects bad shapes", () => {
  const ok = { summary: "s", why_it_matters: "w", next_step: "n" };
  assert.deepEqual(lib.validateExplain(ok), ok);
  assert.throws(() => lib.validateExplain({ summary: "s", why_it_matters: "w" }));
  assert.throws(() => lib.validateExplain({ summary: 1, why_it_matters: "w", next_step: "n" }));
  assert.throws(() => lib.validateExplain({ ...ok, next_step: "x".repeat(501) }));
  assert.throws(() => lib.validateExplain({ ...ok, next_step: "Run `aws iam list-users --output json`" }));
  assert.throws(() => lib.validateExplain([]));
});

test("explain prompt contains only bundled finding facts", () => {
  const p = lib.buildExplainPrompt({ id: "H1", severity: "High", title: "t", description: "d", impact: "i", recommendation: "r", resource: "res", bps: ["SEC03-BP01"] });
  assert.match(p.user, /Finding ID: H1/);
  assert.match(p.system, /ONLY the facts provided/);
});
