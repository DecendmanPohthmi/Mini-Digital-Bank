
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import {
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

import { createLambdaHandler } from "../../app.mjs";

const TEST_SECRET = "minibank-test-secret";

const adminAccount = {
  PK: "USER#9999999999",
  SK: "PROFILE",
  accountId: "admin-account-123",
  name: "Admin",
  mobile: "9999999999",
  balance: 0,
  role: "admin",
  status: "ACTIVE",
};

const testAccount = {
  PK: "USER#9876543210",
  SK: "PROFILE",
  accountId: "test-account-123",
  name: "John",
  mobile: "9876543210",
  balance: 1000,
  role: "user",
  status: "ACTIVE",
};

function createToken({
  role = "admin",
  sub = "admin-account-123",
  mobile = "9999999999",
} = {}) {
  return jwt.sign(
    { sub, mobile, role },
    TEST_SECRET,
    { expiresIn: "1h" },
  );
}

function adminEvent(path, token, body) {
  return {
    httpMethod: "POST",
    resource: path,
    path: `/Prod${path}`,
    headers: token
      ? { Authorization: `Bearer ${token}` }
      : {},
    body: JSON.stringify(body),
  };
}

function createAdminDatabase({
  admin = adminAccount,
  targetAccount = testAccount,
  updateError = null,
} = {}) {
  const calls = [];

  const database = {
    send: async (command) => {
      calls.push(command);

      if (command instanceof GetCommand) {
        const mobile = command.input.Key.PK.replace("USER#", "");

        if (mobile === adminAccount.mobile) {
          return admin ? { Item: admin } : {};
        }

        if (mobile === testAccount.mobile) {
          return targetAccount ? { Item: targetAccount } : {};
        }

        return {};
      }

      if (command instanceof UpdateCommand) {
        if (updateError) {
          throw updateError;
        }

        return {};
      }

      throw new Error(
        `Unexpected DynamoDB command: ${command.constructor.name}`,
      );
    },
  };

  return { database, calls };
}

function createHandler(database) {
  return createLambdaHandler({
    database,
    tableName: "MiniBankTable",
    jwtSecret: TEST_SECRET,
  });
}

// 1. Admin authentication

test("Normal user cannot freeze an account", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken({
        role: "user",
        sub: testAccount.accountId,
        mobile: testAccount.mobile,
      }),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

test("Normal user cannot unfreeze an account", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/unfreeze",
      createToken({
        role: "user",
        sub: testAccount.accountId,
        mobile: testAccount.mobile,
      }),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

test("Freeze endpoint rejects a missing authentication token", async () => {
  const { database } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      null,
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 401);
});

test("Admin JWT cannot access admin routes without a matching database admin", async () => {
  const { database } = createAdminDatabase({
    admin: null,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 403);
});

test("Admin JWT with a mismatched account ID is rejected", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken({
        sub: "different-account-id",
      }),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

test("Administrator with a frozen account cannot access admin routes", async () => {
  const { database, calls } = createAdminDatabase({
    admin: {
      ...adminAccount,
      status: "FROZEN",
    },
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 403);
  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

// 2. Freeze account

test("Admin can freeze an active account", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.message, "Account frozen successfully");
  assert.equal(body.account.status, "FROZEN");

  const updateCommand = calls.find(
    (command) => command instanceof UpdateCommand,
  );

  assert.ok(updateCommand);

  assert.equal(
    updateCommand.input.ExpressionAttributeValues[":newStatus"],
    "FROZEN",
  );

  assert.equal(
    updateCommand.input.ExpressionAttributeValues[":expectedStatus"],
    "ACTIVE",
  );

  assert.match(
    updateCommand.input.ConditionExpression,
    /accountId = :accountId/,
  );
});

test("Admin cannot freeze an already frozen account again", async () => {
  const frozenAccount = {
    ...testAccount,
    status: "FROZEN",
  };

  const { database, calls } = createAdminDatabase({
    targetAccount: frozenAccount,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.message, "Account is already frozen");

  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

// 3. Unfreeze account

test("Admin can unfreeze a frozen account", async () => {
  const frozenAccount = {
    ...testAccount,
    status: "FROZEN",
  };

  const { database, calls } = createAdminDatabase({
    targetAccount: frozenAccount,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/unfreeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.message, "Account unfrozen successfully");
  assert.equal(body.account.status, "ACTIVE");

  const updateCommand = calls.find(
    (command) => command instanceof UpdateCommand,
  );

  assert.ok(updateCommand);

  assert.equal(
    updateCommand.input.ExpressionAttributeValues[":newStatus"],
    "ACTIVE",
  );

  assert.equal(
    updateCommand.input.ExpressionAttributeValues[":expectedStatus"],
    "FROZEN",
  );
});

test("Admin cannot unfreeze an already active account again", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/unfreeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.message, "Account is already active");

  assert.equal(
    calls.some((command) => command instanceof UpdateCommand),
    false,
  );
});

// 4. Input and account validation

test("Freeze endpoint rejects an invalid mobile number", async () => {
  const { database, calls } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: "12345" },
    ),
  );

  assert.equal(response.statusCode, 400);

  assert.equal(
    calls.some(
      (command) =>
        command instanceof GetCommand &&
        command.input.Key.PK === "USER#12345",
    ),
    false,
  );
});

test("Freeze endpoint returns 404 for a nonexistent account", async () => {
  const { database } = createAdminDatabase({
    targetAccount: null,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 404);

  const body = JSON.parse(response.body);
  assert.equal(body.message, "Account not found");
});

test("Unfreeze endpoint returns 404 for a nonexistent account", async () => {
  const { database } = createAdminDatabase({
    targetAccount: null,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/unfreeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 404);
});

test("Freeze endpoint rejects invalid JSON", async () => {
  const { database } = createAdminDatabase();
  const handler = createHandler(database);

  const response = await handler({
    httpMethod: "POST",
    resource: "/admin/freeze",
    path: "/Prod/admin/freeze",
    headers: {
      Authorization: `Bearer ${createToken()}`,
    },
    body: "{invalid json",
  });

  assert.equal(response.statusCode, 400);
});

// 5. Database update failures

test("Freeze returns conflict when the account status changes concurrently", async () => {
  const updateError = new Error("Conditional update failed");
  updateError.name = "ConditionalCheckFailedException";

  const { database } = createAdminDatabase({
    updateError,
  });

  const handler = createHandler(database);

  const response = await handler(
    adminEvent(
      "/admin/freeze",
      createToken(),
      { mobile: testAccount.mobile },
    ),
  );

  assert.equal(response.statusCode, 409);

  const body = JSON.parse(response.body);

  assert.equal(
    body.message,
    "Account status changed. Please refresh and try again.",
  );
});
