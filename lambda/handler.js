const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand, QueryCommand } = require("@aws-sdk/lib-dynamodb");
const { randomUUID } = require("node:crypto");

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.TABLE_NAME;
const VERSION = process.env.APP_VERSION || "v1";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  const method = event.httpMethod;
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
    const item = { pk: "NOTE", id: randomUUID(), text: data.text, createdAt: new Date().toISOString() };
    await db.send(new PutCommand({ TableName: TABLE, Item: item }));
    return json(201, item);
  }
  if (method === "GET") {
    const res = await db.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: "pk = :p",
        ExpressionAttributeValues: { ":p": "NOTE" },
        Limit: 50,
      })
    );
    return json(200, { version: VERSION, notes: res.Items ?? [] });
  }
  return json(405, { error: "method not allowed" });
};
