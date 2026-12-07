
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import {
  GetCommand,
  UpdateCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";

import { createLambdaHandler } from "../../app.mjs";

const SECRET = "minibank-test-secret";
const TABLE = "MiniBankTable";

const user = {
  PK: "USER#9876543210",
  SK: "PROFILE",
  accountId: "account-123",
  name: "John",
  mobile: "9876543210",
  balance: 0,
  role: "user",
  status: "ACTIVE",
  createdAt: "2026-12-01T00:00:00.000Z",
};

const token = jwt.sign(
  {
    sub: user.accountId,
    mobile: user.mobile,
    role: "user",
  },
  SECRET,
  { expiresIn: "1h" }
);

function event(method, path, body, queryStringParameters) {
  return {
    httpMethod: method,
    resource: path,
    path: `/Prod${path}`,
    headers: { Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    queryStringParameters,
  };
}

function makeHandler({
  account = user,
  updateError = null,
  lastEvaluatedKey,
} = {}) {
  const calls = [];

  const database = {
    send: async (command) => {
      calls.push(command);

      if (command instanceof GetCommand) {
        return account ? { Item: account } : {};
      }

      if (command instanceof UpdateCommand) {
        if (updateError) throw updateError;
        return {};
      }

      if (command instanceof QueryCommand) {
        return {
          Items: [],
          LastEvaluatedKey: lastEvaluatedKey,
        };
      }

      throw new Error(`Unexpected command: ${command.constructor.name}`);
    },
  };

  return {
    handler: createLambdaHandler({
      database,
      tableName: TABLE,
      jwtSecret: SECRET,
    }),
    calls,
  };
}

test("PATCH /account updates the user's name", async () => {
  const { handler, calls } = makeHandler();

  const result = await handler(
    event("PATCH", "/account", { name: "John Smith" })
  );

  const body = JSON.parse(result.body);
  const update = calls.find((command) => command instanceof UpdateCommand);

  assert.equal(result.statusCode, 200);
  assert.equal(body.account.name, "John Smith");
  assert.ok(update);
  assert.match(update.input.ConditionExpression, /#status = :active/);
});

test("PATCH /account rejects an empty name", async () => {
  const { handler, calls } = makeHandler();

  const result = await handler(
    event("PATCH", "/account", { name: "   " })
  );

  assert.equal(result.statusCode, 400);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("PATCH /account rejects a name longer than 80 characters", async () => {
  const { handler } = makeHandler();

  const result = await handler(
    event("PATCH", "/account", { name: "A".repeat(81) })
  );

  assert.equal(result.statusCode, 400);
});

test("Frozen accounts cannot update their name", async () => {
  const { handler, calls } = makeHandler({
    account: { ...user, status: "FROZEN" },
  });

  const result = await handler(
    event("PATCH", "/account", { name: "New Name" })
  );

  assert.equal(result.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("Closed accounts cannot update their name", async () => {
  const { handler, calls } = makeHandler({
    account: { ...user, status: "CLOSED" },
  });

  const result = await handler(
    event("PATCH", "/account", { name: "New Name" })
  );

  assert.equal(result.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("PATCH /account returns 404 when the account does not exist", async () => {
  const { handler } = makeHandler({ account: null });

  const result = await handler(
    event("PATCH", "/account", { name: "New Name" })
  );

  assert.equal(result.statusCode, 404);
});

test("Account update returns 409 when its status changes concurrently", async () => {
  const error = new Error("Conditional update failed");
  error.name = "ConditionalCheckFailedException";

  const { handler } = makeHandler({ updateError: error });

  const result = await handler(
    event("PATCH", "/account", { name: "New Name" })
  );

  assert.equal(result.statusCode, 409);
});

test("Account can be closed when its balance is zero", async () => {
  const { handler, calls } = makeHandler();

  const result = await handler(
    event("POST", "/account/close")
  );

  const body = JSON.parse(result.body);
  const update = calls.find((command) => command instanceof UpdateCommand);

  assert.equal(result.statusCode, 200);
  assert.equal(body.account.status, "CLOSED");
  assert.ok(update);
  assert.match(update.input.ConditionExpression, /#balance = :zero/);
  assert.match(update.input.ConditionExpression, /#status = :active/);
});

test("Account cannot be closed when its balance is positive", async () => {
  const { handler, calls } = makeHandler({
    account: { ...user, balance: 50 },
  });

  const result = await handler(
    event("POST", "/account/close")
  );

  assert.equal(result.statusCode, 409);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("Frozen account cannot be closed", async () => {
  const { handler, calls } = makeHandler({
    account: { ...user, status: "FROZEN" },
  });

  const result = await handler(
    event("POST", "/account/close")
  );

  assert.equal(result.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("Already closed account cannot be closed again", async () => {
  const { handler, calls } = makeHandler({
    account: { ...user, status: "CLOSED" },
  });

  const result = await handler(
    event("POST", "/account/close")
  );

  assert.equal(result.statusCode, 409);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false
  );
});

test("Account closure returns 404 when the account does not exist", async () => {
  const { handler } = makeHandler({ account: null });

  const result = await handler(
    event("POST", "/account/close")
  );

  assert.equal(result.statusCode, 404);
});

test("Account closure returns 409 when the balance changes concurrently", async () => {
  const error = new Error("Conditional update failed");
  error.name = "ConditionalCheckFailedException";

  const { handler } = makeHandler({ updateError: error });

  const result = await handler(
    event("POST", "/account/close")
  );

  assert.equal(result.statusCode, 409);
});

test("Transaction history creates a signed pagination token", async () => {
  const lastEvaluatedKey = {
    PK: "USER#9876543210",
    SK: "TRANSACTION#2026-12-07T10:00:00.000Z#txn-001",
  };

  const { handler } = makeHandler({ lastEvaluatedKey });

  const result = await handler(
    event("GET", "/transactions")
  );

  const body = JSON.parse(result.body);

  assert.equal(result.statusCode, 200);
  assert.ok(body.nextPageToken);
  assert.equal(body.nextPageToken.split(".").length, 2);
});

test("Transaction history rejects a modified signed page token", async () => {
  const lastEvaluatedKey = {
    PK: "USER#9876543210",
    SK: "TRANSACTION#2026-12-07T10:00:00.000Z#txn-001",
  };

  const { handler } = makeHandler({ lastEvaluatedKey });

  const firstResult = await handler(
    event("GET", "/transactions")
  );

  const firstBody = JSON.parse(firstResult.body);
  const tokenParts = firstBody.nextPageToken.split(".");
  const modifiedToken = `${tokenParts[0]}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`;

  const secondResult = await handler(
    event("GET", "/transactions", undefined, {
      pageToken: modifiedToken,
    })
  );

  assert.equal(secondResult.statusCode, 400);
  assert.equal(
    JSON.parse(secondResult.body).message,
    "Invalid page token"
  );
});

test("Transaction history rejects a page token belonging to another account", async () => {
  const { handler } = makeHandler();

  const result = await handler(
    event("GET", "/transactions", undefined, {
      pageToken: Buffer.from(
        JSON.stringify({
          PK: "USER#1111111111",
          SK: "TRANSACTION#2026-12-07#txn",
        })
      ).toString("base64url"),
    })
  );

  assert.equal(result.statusCode, 400);
});

