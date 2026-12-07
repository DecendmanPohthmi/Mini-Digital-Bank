
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import {
  GetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";

import { createLambdaHandler } from "../../app.mjs";

const JWT_SECRET = "minibank-test-secret";
const TABLE_NAME = "MiniBankTable";

const adminAccount = {
  PK: "USER#9999999999",
  SK: "PROFILE",
  accountId: "admin-001",
  name: "Admin",
  mobile: "9999999999",
  balance: 0,
  role: "admin",
  status: "ACTIVE",
};

const userAccount = {
  PK: "USER#9876543210",
  SK: "PROFILE",
  accountId: "user-001",
  name: "John",
  mobile: "9876543210",
  balance: 1000,
  role: "user",
  status: "ACTIVE",
};

const sampleTransactions = [
  {
    transactionId: "transaction-001",
    mobile: "9876543210",
    type: "DEPOSIT",
    amount: 500,
    timestamp: "2026-12-07T10:00:00.000Z",
  },
];

const sampleLastEvaluatedKey = {
  PK: "USER#9876543210",
  SK: "TRANSACTION#2026-12-07T10:00:00.000Z#transaction-001",
  GSI1PK: "ALL_TRANSACTIONS",
  GSI1SK: "2026-12-07T10:00:00.000Z#transaction-001",
  GSI2PK: "MOBILE#9876543210",
  GSI2SK: "2026-12-07T10:00:00.000Z#transaction-001",
};

function createToken(role = "admin", overrides = {}) {
  return jwt.sign(
    {
      sub: role === "admin" ? "admin-001" : "user-001",
      mobile: role === "admin" ? "9999999999" : "9876543210",
      role,
      ...overrides,
    },
    JWT_SECRET,
    { expiresIn: "1h" },
  );
}

function adminEvent({
  role = "admin",
  token = createToken(role),
  queryStringParameters = undefined,
} = {}) {
  return {
    httpMethod: "GET",
    resource: "/admin/transactions",
    headers: token
      ? { Authorization: `Bearer ${token}` }
      : {},
    queryStringParameters,
  };
}

function createDatabase({
  items = sampleTransactions,
  lastEvaluatedKey = undefined,
  admin = adminAccount,
  user = userAccount,
} = {}) {
  const calls = [];

  const database = {
    async send(command) {
      calls.push(command);

      if (command instanceof GetCommand) {
        const mobile = command.input.Key.PK.replace("USER#", "");

        if (mobile === "9999999999") {
          return admin ? { Item: admin } : {};
        }

        if (mobile === "9876543210") {
          return user ? { Item: user } : {};
        }

        return {};
      }

      if (command instanceof QueryCommand) {
        return {
          Items: items,
          LastEvaluatedKey: lastEvaluatedKey,
        };
      }

      throw new Error(
        `Unexpected database command: ${command.constructor.name}`,
      );
    },
  };

  return { database, calls };
}

function createHandler(database) {
  return createLambdaHandler({
    database,
    tableName: TABLE_NAME,
    jwtSecret: JWT_SECRET,
  });
}

function parseResponse(result) {
  return {
    statusCode: result.statusCode,
    body: JSON.parse(result.body),
  };
}

function getQueryCommand(calls) {
  return calls.find(
    (command) => command instanceof QueryCommand,
  );
}

function assertNoTransactionQuery(calls) {
  assert.equal(
    calls.some((command) => command instanceof QueryCommand),
    false,
  );
}

// Generate a genuine signed admin pagination token.
async function createAdminPageToken() {
  const mock = createDatabase({
    lastEvaluatedKey: sampleLastEvaluatedKey,
  });

  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(adminEvent()),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(typeof result.body.nextPageToken, "string");

  return result.body.nextPageToken;
}

// 1. Authorization tests

test("Admin transaction endpoint rejects a missing token", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = await handler(
    adminEvent({ token: null }),
  );

  assert.equal(result.statusCode, 401);
  assert.equal(mock.calls.length, 0);
});

test("Normal user cannot access admin transactions", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = await handler(
    adminEvent({ role: "user" }),
  );

  assert.equal(result.statusCode, 403);
  assert.equal(mock.calls.length, 1);
  assertNoTransactionQuery(mock.calls);
});

test("Admin JWT cannot access transactions without a database admin account", async () => {
  const mock = createDatabase({
    admin: null,
  });

  const handler = createHandler(mock.database);

  const result = await handler(
    adminEvent(),
  );

  assert.equal(result.statusCode, 403);
  assert.equal(mock.calls.length, 1);
  assertNoTransactionQuery(mock.calls);
});

test("Admin JWT with a mismatched account ID is rejected", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = await handler(
    adminEvent({
      token: createToken("admin", {
        sub: "different-account-id",
      }),
    }),
  );

  assert.equal(result.statusCode, 403);
  assertNoTransactionQuery(mock.calls);
});

test("Frozen administrator cannot access admin transactions", async () => {
  const mock = createDatabase({
    admin: {
      ...adminAccount,
      status: "FROZEN",
    },
  });

  const handler = createHandler(mock.database);

  const result = await handler(
    adminEvent(),
  );

  assert.equal(result.statusCode, 403);
  assertNoTransactionQuery(mock.calls);
});

// 2. Retrieve and search transactions

test("Admin can retrieve all transactions in newest-first order", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(adminEvent()),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(
    result.body.message,
    "Admin transactions retrieved successfully",
  );

  assert.equal(result.body.transactions.length, 1);
  assert.equal(result.body.count, 1);
  assert.equal(result.body.filters.mobile, null);
  assert.equal(result.body.filters.type, null);

  const queryCommand = getQueryCommand(mock.calls);
  assert.ok(queryCommand);

  const query = queryCommand.input;

  assert.equal(query.IndexName, "TransactionIndex");
  assert.equal(
    query.ExpressionAttributeValues[":partitionValue"],
    "ALL_TRANSACTIONS",
  );
  assert.equal(
    query.KeyConditionExpression,
    "#partitionKey = :partitionValue",
  );
  assert.equal(query.FilterExpression, undefined);
  assert.equal(query.Limit, 10);
  assert.equal(query.ScanIndexForward, false);
});

test("Admin can search transactions by mobile number", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          mobile: "9876543210",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.filters.mobile, "9876543210");

  const queryCommand = getQueryCommand(mock.calls);
  assert.ok(queryCommand);

  const query = queryCommand.input;

  assert.equal(query.IndexName, "MobileTransactionIndex");
  assert.equal(
    query.ExpressionAttributeValues[":partitionValue"],
    "MOBILE#9876543210",
  );
  assert.equal(query.ScanIndexForward, false);
});

test("Admin can filter transactions by deposit type", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          type: "deposit",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.filters.type, "DEPOSIT");

  const queryCommand = getQueryCommand(mock.calls);
  assert.ok(queryCommand);

  const query = queryCommand.input;

  assert.equal(query.IndexName, "TransactionIndex");
  assert.equal(
    query.KeyConditionExpression,
    "#partitionKey = :partitionValue",
  );
  assert.equal(query.FilterExpression, "#type = :type");
  assert.equal(
    query.ExpressionAttributeNames["#type"],
    "type",
  );
  assert.equal(
    query.ExpressionAttributeValues[":type"],
    "DEPOSIT",
  );
  assert.equal(
    query.ExpressionAttributeValues[":sortPrefix"],
    undefined,
  );
  assert.equal(query.ScanIndexForward, false);
});

test("Admin can search by mobile and filter withdrawal transactions", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          mobile: "9876543210",
          type: "WITHDRAWAL",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.filters.mobile, "9876543210");
  assert.equal(result.body.filters.type, "WITHDRAWAL");

  const queryCommand = getQueryCommand(mock.calls);
  assert.ok(queryCommand);

  const query = queryCommand.input;

  assert.equal(query.IndexName, "MobileTransactionIndex");
  assert.equal(
    query.ExpressionAttributeValues[":partitionValue"],
    "MOBILE#9876543210",
  );
  assert.equal(query.FilterExpression, "#type = :type");
  assert.equal(
    query.ExpressionAttributeValues[":type"],
    "WITHDRAWAL",
  );
});

// 3. Search and filter validation

test("Admin transaction search rejects an invalid mobile number", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          mobile: "12345",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 400);
  assert.equal(
    result.body.message,
    "Enter a valid 10-digit mobile number",
  );
  assertNoTransactionQuery(mock.calls);
});

test("Admin transaction filter rejects an invalid type", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          type: "TRANSFER",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 400);
  assert.equal(
    result.body.message,
    "Transaction type must be DEPOSIT or WITHDRAWAL",
  );
  assertNoTransactionQuery(mock.calls);
});

// 4. Pagination tests

test("Admin transaction endpoint returns a signed next page token with its filters", async () => {
  const mock = createDatabase({
    lastEvaluatedKey: sampleLastEvaluatedKey,
  });

  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(adminEvent()),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(typeof result.body.nextPageToken, "string");

  const tokenParts = result.body.nextPageToken.split(".");

  assert.equal(tokenParts.length, 2);

  const decoded = JSON.parse(
    Buffer.from(
      tokenParts[0],
      "base64url",
    ).toString("utf8"),
  );

  assert.equal(decoded.scope, "ADMIN_TRANSACTIONS");
  assert.equal(decoded.indexName, "TransactionIndex");
  assert.equal(decoded.mobile, null);
  assert.equal(decoded.type, null);
  assert.deepEqual(decoded.key, sampleLastEvaluatedKey);
});

test("Admin transaction endpoint rejects an invalid page token", async () => {
  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          pageToken: "invalid-token",
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.message, "Invalid page token");
  assertNoTransactionQuery(mock.calls);
});

test("Admin transaction endpoint uses the supplied signed page token", async () => {
  const pageToken = await createAdminPageToken();

  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          pageToken,
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 200);

  const queryCommand = getQueryCommand(mock.calls);
  assert.ok(queryCommand);

  assert.deepEqual(
    queryCommand.input.ExclusiveStartKey,
    sampleLastEvaluatedKey,
  );
});

test("Admin page token cannot be reused with a different transaction type", async () => {
  const pageToken = await createAdminPageToken();

  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          type: "DEPOSIT",
          pageToken,
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.message, "Invalid page token");
  assertNoTransactionQuery(mock.calls);
});

test("Admin page token cannot be reused with a different mobile number", async () => {
  const pageToken = await createAdminPageToken();

  const mock = createDatabase();
  const handler = createHandler(mock.database);

  const result = parseResponse(
    await handler(
      adminEvent({
        queryStringParameters: {
          mobile: "9123456789",
          pageToken,
        },
      }),
    ),
  );

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.message, "Invalid page token");
  assertNoTransactionQuery(mock.calls);
});
