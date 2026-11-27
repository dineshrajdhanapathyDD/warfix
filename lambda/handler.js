const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand, QueryCommand } = require("@aws-sdk/lib-dynamodb");
const { randomUUID } = require("node:crypto");

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/; // accepted Idempotency-Key format
const BUSY = new Set(["ProvisionedThroughputExceededException", "ThrottlingException", "RequestLimitExceeded"]);

const json = (statusCode, body, headers) => ({
  statusCode,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

// db is injected so the logic can be unit tested without AWS.
function createHandler(db, env = process.env) {
  const TABLE = env.TABLE_NAME;
  const VERSION = env.APP_VERSION || "v1";
  const log = (level, msg, extra) => console[level === "error" ? "error" : "log"](JSON.stringify({ level, msg, ...extra }));

  return async (event) => {
    const method = event.httpMethod;
    try {
      if (method === "POST") {
        let data;
        try {
          data = JSON.parse(event.body || "{}");
        } catch {
          return json(400, { error: "invalid json" });
        }
        if (typeof data.text !== "string" || data.text.length === 0 || data.text.length > 500) {
          return json(400, { error: "text must be 1-500 chars" });
        }
        const headers = Object.fromEntries(Object.entries(event.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
        const key = headers["idempotency-key"];
        if (key !== undefined && !KEY_RE.test(key)) return json(400, { error: "Idempotency-Key must be 8-64 letters, digits or hyphens" });
        // With a key, a retry reuses the same id, and the conditional put turns a repeat into a no-op.
        const item = { pk: "NOTE", id: key ?? randomUUID(), text: data.text, createdAt: new Date().toISOString() };
        try {
          await db.send(new PutCommand({ TableName: TABLE, Item: item, ConditionExpression: "attribute_not_exists(id)" }));
        } catch (e) {
          if (e.name === "ConditionalCheckFailedException") return json(200, { id: item.id, duplicate: true });
          throw e;
        }
        log("info", "note_created", { idempotent: key !== undefined });
        return json(201, item);
      }
      if (method === "GET") {
        const res = await db.send(
          new QueryCommand({ TableName: TABLE, KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": "NOTE" }, Limit: 50 })
        );
        return json(200, { version: VERSION, notes: res.Items ?? [] });
      }
      return json(405, { error: "method not allowed" });
    } catch (e) {
      if (BUSY.has(e.name)) {
        log("warn", "storage_busy", { method, errorName: e.name });
        return json(503, { error: "busy, retry shortly" }, { "retry-after": "1" });
      }
      log("error", "storage_error", { method, errorName: e.name });
      return json(500, { error: "internal error" });
    }
  };
}

exports.createHandler = createHandler;
exports.handler = createHandler(DynamoDBDocumentClient.from(new DynamoDBClient({})));
