const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.AWS_REGION ||= "us-east-1";
const { createHandler } = require("../lambda/handler.js");

const KEY = "11111111-2222-3333-4444-555555555555";
const call = (h, ev) => h({ httpMethod: "POST", headers: {}, body: JSON.stringify({ text: "hello" }), ...ev });

function fakeDb(behavior) {
  const sent = [];
  return { sent, send: async (cmd) => (sent.push(cmd), behavior(cmd)) };
}
const err = (name) => Object.assign(new Error(name), { name });
const quiet = async (fn) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

test("inline code stays under the 4096-character CloudFormation limit", () => {
  const size = fs.readFileSync(path.join(__dirname, "..", "lambda", "handler.js"), "utf8").length;
  assert.ok(size < 4096, `handler.js is ${size} characters`);
});

test("POST creates a note with a generated id and a conditional put", async () => {
  const db = fakeDb(() => ({}));
  const res = await quiet(() => call(createHandler(db, { TABLE_NAME: "t" }), {}));
  assert.equal(res.statusCode, 201);
  const body = JSON.parse(res.body);
  assert.match(body.id, /^[0-9a-f-]{36}$/);
  assert.equal(db.sent[0].input.ConditionExpression, "attribute_not_exists(id)");
});

test("POST with an Idempotency-Key uses it as the id, in any header case", async () => {
  const db = fakeDb(() => ({}));
  const res = await quiet(() => call(createHandler(db, { TABLE_NAME: "t" }), { headers: { "Idempotency-Key": KEY } }));
  assert.equal(res.statusCode, 201);
  assert.equal(JSON.parse(res.body).id, KEY);
  assert.equal(db.sent[0].input.Item.id, KEY);
});

test("a retried POST with the same key is a no-op: 200 and duplicate:true, no second note", async () => {
  const db = fakeDb(() => {
    throw err("ConditionalCheckFailedException");
  });
  const res = await quiet(() => call(createHandler(db, { TABLE_NAME: "t" }), { headers: { "idempotency-key": KEY } }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { id: KEY, duplicate: true });
});

test("a malformed Idempotency-Key is rejected before touching the table", async () => {
  const db = fakeDb(() => ({}));
  const res = await quiet(() => call(createHandler(db, { TABLE_NAME: "t" }), { headers: { "idempotency-key": "short" } }));
  assert.equal(res.statusCode, 400);
  assert.equal(db.sent.length, 0);
});

test("input validation: bad JSON and bad text return 400", async () => {
  const h = createHandler(fakeDb(() => ({})), { TABLE_NAME: "t" });
  assert.equal((await call(h, { body: "{not json" })).statusCode, 400);
  assert.equal((await call(h, { body: JSON.stringify({ text: "" }) })).statusCode, 400);
  assert.equal((await call(h, { body: JSON.stringify({ text: "x".repeat(501) }) })).statusCode, 400);
});

test("DynamoDB throttling returns 503 with Retry-After instead of an opaque 502", async () => {
  const db = fakeDb(() => {
    throw err("ProvisionedThroughputExceededException");
  });
  const res = await quiet(() => call(createHandler(db, { TABLE_NAME: "t" }), {}));
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers["retry-after"], "1");
});

test("an unexpected storage error returns a JSON 500 and logs structured output", async () => {
  const lines = [];
  const { error } = console;
  console.error = (l) => lines.push(l);
  const db = fakeDb(() => {
    throw err("InternalServerError");
  });
  let res;
  try {
    res = await call(createHandler(db, { TABLE_NAME: "t" }), {});
  } finally {
    console.error = error;
  }
  assert.equal(res.statusCode, 500);
  assert.deepEqual(JSON.parse(res.body), { error: "internal error" });
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.level, "error");
  assert.equal(entry.errorName, "InternalServerError");
});

test("GET also survives a storage error", async () => {
  const db = fakeDb(() => {
    throw err("InternalServerError");
  });
  const res = await quiet(() => createHandler(db, { TABLE_NAME: "t" })({ httpMethod: "GET" }));
  assert.equal(res.statusCode, 500);
});

test("GET lists notes and other methods get 405", async () => {
  const db = fakeDb(() => ({ Items: [{ id: "a" }] }));
  const h = createHandler(db, { TABLE_NAME: "t", APP_VERSION: "v9" });
  const res = await h({ httpMethod: "GET" });
  assert.deepEqual(JSON.parse(res.body), { version: "v9", notes: [{ id: "a" }] });
  assert.equal((await h({ httpMethod: "DELETE" })).statusCode, 405);
});
