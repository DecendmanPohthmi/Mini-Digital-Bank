
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({});
const db = DynamoDBDocumentClient.from(client);

const TABLE_NAME = process.env.TABLE_NAME;
const ADMIN_TRANSACTION_INDEX = "TransactionIndex";
const MOBILE_TRANSACTION_INDEX = "MobileTransactionIndex";
const PAGE_TOKEN_VERSION = "minibank-pagination-v1";

export const createLambdaHandler =
  ({
    database = db,
    tableName = TABLE_NAME,
    jwtSecret = process.env.JWT_SECRET,
  } = {}) =>
  async (event) => {
    try {
      const method = event.httpMethod;
      const route = event.resource || event.path;

      if (method === "POST" && route === "/register")
        return await registerUser(event, database, tableName);

      if (method === "POST" && route === "/login")
        return await loginUser(event, database, tableName, jwtSecret);

      if (method === "GET" && route === "/hello")
        return response(200, { message: "MiniBank API is running" });

      if (method === "GET" && route === "/account") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;
        return await getAccount(auth.user, database, tableName);
      }

      if (method === "PATCH" && route === "/account") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;
        return await updateAccount(event, auth.user, database, tableName);
      }

      if (method === "POST" && route === "/account/close") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;
        return await closeAccount(auth.user, database, tableName);
      }

      if (method === "GET" && route === "/admin") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        const admin = await authorizeAdmin(auth.user, database, tableName);
        if (admin.error) return admin.error;

        return response(200, {
          message: "Welcome to the MiniBank Admin Dashboard",
        });
      }

      if (method === "POST" && route === "/admin/freeze") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        const admin = await authorizeAdmin(auth.user, database, tableName);
        if (admin.error) return admin.error;

        return await updateAccountStatus(
          event, database, tableName, "ACTIVE", "FROZEN"
        );
      }

      if (method === "POST" && route === "/admin/unfreeze") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        const admin = await authorizeAdmin(auth.user, database, tableName);
        if (admin.error) return admin.error;

        return await updateAccountStatus(
          event, database, tableName, "FROZEN", "ACTIVE"
        );
      }

      if (method === "GET" && route === "/admin/transactions") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        const admin = await authorizeAdmin(auth.user, database, tableName);
        if (admin.error) return admin.error;

        return await getAdminTransactions(
          event, database, tableName, jwtSecret
        );
      }

      if (method === "POST" && route === "/deposit") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        return await createTransaction(
          event, auth.user, database, tableName, "DEPOSIT"
        );
      }

      if (method === "POST" && route === "/withdraw") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        return await createTransaction(
          event, auth.user, database, tableName, "WITHDRAWAL"
        );
      }

      if (method === "GET" && route === "/transactions") {
        const auth = authenticateUser(event, jwtSecret);
        if (auth.error) return auth.error;

        return await getTransactions(
          event, auth.user, database, tableName, jwtSecret
        );
      }

      return response(404, { message: "Route not found" });
    } catch (error) {
      console.error("Request failed:", error);
      return response(500, { message: "Internal server error" });
    }
  };

export const lambdaHandler = createLambdaHandler();

function response(statusCode, data) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    },
    body: JSON.stringify(data),
  };
}

function parseBody(event) {
  try {
    return { data: JSON.parse(event.body || "{}") };
  } catch {
    return {
      error: response(400, { message: "Invalid JSON body" }),
    };
  }
}

function getProfileKey(mobile) {
  return { PK: `USER#${mobile}`, SK: "PROFILE" };
}

function publicAccount(user) {
  return {
    accountId: user.accountId,
    name: user.name,
    mobile: user.mobile,
    balance: user.balance,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function activeAccountError(status) {
  if (status === "FROZEN") {
    return response(403, {
      message: "Account is frozen. This action is not allowed.",
    });
  }

  if (status === "CLOSED") {
    return response(403, {
      message: "Account is closed. This action is not allowed.",
    });
  }

  return response(403, {
    message: "Account is not active. This action is not allowed.",
  });
}

// Public registration always creates a normal user.
async function registerUser(event, database, tableName) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const parsed = parseBody(event);
  if (parsed.error) return parsed.error;

  const { name, mobile, password } = parsed.data;

  if (
    typeof name !== "string" ||
    typeof mobile !== "string" ||
    typeof password !== "string" ||
    !name.trim() ||
    name.trim().length > 80 ||
    !/^\d{10}$/.test(mobile) ||
    password.length < 8 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return response(400, {
      message:
        "Enter a valid name (maximum 80 characters), 10-digit mobile number and password between 8 and 72 characters",
    });
  }

  const accountId = randomUUID();
  const passwordHash = await bcrypt.hash(password, 12);

  const user = {
    ...getProfileKey(mobile),
    accountId,
    name: name.trim(),
    mobile,
    passwordHash,
    balance: 0,
    role: "user",
    status: "ACTIVE",
    createdAt: new Date().toISOString(),
  };

  try {
    await database.send(
      new PutCommand({
        TableName: tableName,
        Item: user,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    );
  } catch (error) {
    if (error.name === "ConditionalCheckFailedException") {
      return response(409, {
        message: "An account with this mobile number already exists",
      });
    }
    throw error;
  }

  return response(201, {
    message: "Account created successfully",
    account: {
      accountId,
      name: user.name,
      mobile,
      balance: 0,
      role: "user",
      status: "ACTIVE",
    },
  });
}

async function loginUser(event, database, tableName, jwtSecret) {
  if (!tableName || !jwtSecret)
    return response(500, { message: "Server configuration missing" });

  const parsed = parseBody(event);
  if (parsed.error) return parsed.error;

  const { mobile, password } = parsed.data;

  if (
    typeof mobile !== "string" ||
    typeof password !== "string" ||
    !/^\d{10}$/.test(mobile) ||
    !password ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return response(400, {
      message: "Enter a valid mobile number and password",
    });
  }

  const result = await database.send(
    new GetCommand({
      TableName: tableName,
      Key: getProfileKey(mobile),
    })
  );

  const user = result.Item;

  if (
    !user ||
    typeof user.passwordHash !== "string" ||
    !(await bcrypt.compare(password, user.passwordHash))
  ) {
    return response(401, {
      message: "Invalid mobile number or password",
    });
  }

  // Closed accounts may log in to view their retained account history.
  const token = jwt.sign(
    {
      sub: user.accountId,
      mobile: user.mobile,
      role: user.role,
    },
    jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  return response(200, {
    message: "Login successful",
    token,
    account: publicAccount(user),
  });
}

function authenticateUser(event, jwtSecret) {
  if (!jwtSecret) {
    return {
      error: response(500, { message: "Server configuration missing" }),
    };
  }

  const authorization =
    event.headers?.Authorization || event.headers?.authorization;

  if (
    typeof authorization !== "string" ||
    !authorization.startsWith("Bearer ")
  ) {
    return {
      error: response(401, { message: "Authentication token required" }),
    };
  }

  const token = authorization.slice(7).trim();

  if (!token) {
    return {
      error: response(401, { message: "Authentication token required" }),
    };
  }

  try {
    const decoded = jwt.verify(token, jwtSecret, {
      algorithms: ["HS256"],
    });

    if (
      typeof decoded !== "object" ||
      typeof decoded.sub !== "string" ||
      typeof decoded.mobile !== "string" ||
      !/^\d{10}$/.test(decoded.mobile)
    ) {
      throw new Error("Invalid token claims");
    }

    return { user: decoded };
  } catch {
    return {
      error: response(401, {
        message: "Invalid or expired authentication token",
      }),
    };
  }
}

// The database is authoritative for administrator permissions.
async function authorizeAdmin(authenticatedUser, database, tableName) {
  if (!tableName) {
    return {
      error: response(500, { message: "Database configuration missing" }),
    };
  }

  const result = await database.send(
    new GetCommand({
      TableName: tableName,
      Key: getProfileKey(authenticatedUser.mobile),
    })
  );

  const adminAccount = result.Item;

  if (
    !adminAccount ||
    adminAccount.accountId !== authenticatedUser.sub ||
    adminAccount.role !== "admin" ||
    authenticatedUser.role !== "admin" ||
    adminAccount.status !== "ACTIVE"
  ) {
    return {
      error: response(403, {
        message: "Access denied. Active administrator account required.",
      }),
    };
  }

  return { account: adminAccount };
}

async function getAccount(authenticatedUser, database, tableName) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const result = await database.send(
    new GetCommand({
      TableName: tableName,
      Key: getProfileKey(authenticatedUser.mobile),
    })
  );

  const user = result.Item;

  if (!user || user.accountId !== authenticatedUser.sub) {
    return response(404, { message: "Account not found" });
  }

  return response(200, {
    message: "Account details retrieved successfully",
    account: publicAccount(user),
  });
}

async function updateAccount(event, authenticatedUser, database, tableName) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const parsed = parseBody(event);
  if (parsed.error) return parsed.error;

  const { name } = parsed.data;

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 80
  ) {
    return response(400, {
      message: "Name must contain 1 to 80 characters",
    });
  }

  const key = getProfileKey(authenticatedUser.mobile);
  const result = await database.send(
    new GetCommand({ TableName: tableName, Key: key })
  );

  const account = result.Item;

  if (!account || account.accountId !== authenticatedUser.sub) {
    return response(404, { message: "Account not found" });
  }

  if (account.status !== "ACTIVE") {
    return activeAccountError(account.status);
  }

  const updatedAt = new Date().toISOString();

  try {
    await database.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression: "SET #name = :name, updatedAt = :updatedAt",
        ConditionExpression:
          "accountId = :accountId AND #status = :active",
        ExpressionAttributeNames: {
          "#name": "name",
          "#status": "status",
        },
        ExpressionAttributeValues: {
          ":name": name.trim(),
          ":updatedAt": updatedAt,
          ":accountId": account.accountId,
          ":active": "ACTIVE",
        },
      })
    );
  } catch (error) {
    if (
      error.name === "ConditionalCheckFailedException" ||
      error.name === "TransactionCanceledException"
    ) {
      return response(409, {
        message: "Account status changed. Refresh and try again.",
      });
    }
    throw error;
  }

  return response(200, {
    message: "Account details updated successfully",
    account: {
      ...publicAccount(account),
      name: name.trim(),
      updatedAt,
    },
  });
}

async function closeAccount(authenticatedUser, database, tableName) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const key = getProfileKey(authenticatedUser.mobile);
  const result = await database.send(
    new GetCommand({ TableName: tableName, Key: key })
  );

  const account = result.Item;

  if (!account || account.accountId !== authenticatedUser.sub) {
    return response(404, { message: "Account not found" });
  }

  if (account.status !== "ACTIVE") {
    if (account.status === "CLOSED") {
      return response(409, { message: "Account is already closed" });
    }
    return activeAccountError(account.status);
  }

  const balance = Number(account.balance);

  if (!Number.isFinite(balance) || balance < 0) {
    return response(500, { message: "Account balance is invalid" });
  }

  if (balance !== 0) {
    return response(409, {
      message: "Account can only be closed when its balance is zero",
      currentBalance: balance,
    });
  }

  const closedAt = new Date().toISOString();

  try {
    await database.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression:
          "SET #status = :closed, closedAt = :closedAt, updatedAt = :closedAt",
        ConditionExpression:
          "accountId = :accountId AND #status = :active AND #balance = :zero",
        ExpressionAttributeNames: {
          "#status": "status",
          "#balance": "balance",
        },
        ExpressionAttributeValues: {
          ":closed": "CLOSED",
          ":active": "ACTIVE",
          ":zero": 0,
          ":accountId": account.accountId,
          ":closedAt": closedAt,
        },
      })
    );
  } catch (error) {
    if (
      error.name === "ConditionalCheckFailedException" ||
      error.name === "TransactionCanceledException"
    ) {
      return response(409, {
        message:
          "Account changed while closing. Refresh the account and try again.",
      });
    }
    throw error;
  }

  return response(200, {
    message: "Account closed successfully. Your passbook has been retained.",
    account: {
      accountId: account.accountId,
      mobile: account.mobile,
      status: "CLOSED",
      balance: 0,
      closedAt,
    },
  });
}

async function updateAccountStatus(
  event,
  database,
  tableName,
  expectedStatus,
  newStatus
) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const parsed = parseBody(event);
  if (parsed.error) return parsed.error;

  const { mobile } = parsed.data;

  if (typeof mobile !== "string" || !/^\d{10}$/.test(mobile)) {
    return response(400, {
      message: "Enter a valid 10-digit mobile number",
    });
  }

  const key = getProfileKey(mobile);
  const result = await database.send(
    new GetCommand({ TableName: tableName, Key: key })
  );

  const account = result.Item;

  if (!account)
    return response(404, { message: "Account not found" });

  if (account.status === newStatus) {
    return response(200, {
      message:
        newStatus === "FROZEN"
          ? "Account is already frozen"
          : "Account is already active",
      account: {
        accountId: account.accountId,
        name: account.name,
        mobile: account.mobile,
        status: account.status,
      },
    });
  }

  if (account.status !== expectedStatus) {
    return response(409, {
      message: `Account status changed. Expected ${expectedStatus}.`,
      currentStatus: account.status,
    });
  }

  try {
    await database.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression:
          "SET #status = :newStatus, updatedAt = :updatedAt",
        ConditionExpression:
          "accountId = :accountId AND #status = :expectedStatus",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":newStatus": newStatus,
          ":expectedStatus": expectedStatus,
          ":accountId": account.accountId,
          ":updatedAt": new Date().toISOString(),
        },
      })
    );
  } catch (error) {
    if (
      error.name === "ConditionalCheckFailedException" ||
      error.name === "TransactionCanceledException"
    ) {
      return response(409, {
        message: "Account status changed. Please refresh and try again.",
      });
    }
    throw error;
  }

  return response(200, {
    message:
      newStatus === "FROZEN"
        ? "Account frozen successfully"
        : "Account unfrozen successfully",
    account: {
      accountId: account.accountId,
      name: account.name,
      mobile: account.mobile,
      status: newStatus,
    },
  });
}

function convertAmountToPaise(amount) {
  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isSafeInteger(Math.round(amount * 100)) ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001
  ) {
    return null;
  }

  return Math.round(amount * 100);
}

async function createTransaction(
  event,
  authenticatedUser,
  database,
  tableName,
  transactionType
) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const parsed = parseBody(event);
  if (parsed.error) return parsed.error;

  const amountInPaise = convertAmountToPaise(parsed.data.amount);

  if (amountInPaise === null) {
    return response(400, {
      message:
        "Amount must be a positive number with at most two decimal places",
    });
  }

  const amount = amountInPaise / 100;

  const accountResult = await database.send(
    new GetCommand({
      TableName: tableName,
      Key: getProfileKey(authenticatedUser.mobile),
    })
  );

  const account = accountResult.Item;

  if (!account || account.accountId !== authenticatedUser.sub) {
    return response(404, { message: "Account not found" });
  }

  if (account.status !== "ACTIVE") {
    return activeAccountError(account.status);
  }

  const previousBalance = Number(account.balance);

  if (!Number.isFinite(previousBalance) || previousBalance < 0) {
    return response(500, { message: "Account balance is invalid" });
  }

  const previousBalancePaise = Math.round(previousBalance * 100);

  if (
    transactionType === "WITHDRAWAL" &&
    amountInPaise > previousBalancePaise
  ) {
    return response(400, {
      message: "Insufficient Funds",
      availableBalance: previousBalance,
    });
  }

  const newBalancePaise =
    transactionType === "DEPOSIT"
      ? previousBalancePaise + amountInPaise
      : previousBalancePaise - amountInPaise;

  if (!Number.isSafeInteger(newBalancePaise)) {
    return response(400, { message: "Transaction amount is too large" });
  }

  const newBalance = newBalancePaise / 100;
  const transactionId = randomUUID();
  const timestamp = new Date().toISOString();

  const transaction = {
    PK: `USER#${authenticatedUser.mobile}`,
    SK: `TRANSACTION#${timestamp}#${transactionId}`,
    GSI1PK: "ALL_TRANSACTIONS",
    GSI1SK: `${timestamp}#${transactionId}`,
    GSI2PK: `MOBILE#${account.mobile}`,
    GSI2SK: `${timestamp}#${transactionId}`,
    transactionId,
    accountId: account.accountId,
    mobile: account.mobile,
    type: transactionType,
    amount,
    previousBalance,
    newBalance,
    timestamp,
    status: "SUCCESS",
  };

  try {
    await database.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: tableName,
              Key: getProfileKey(authenticatedUser.mobile),
              UpdateExpression: "SET #balance = :newBalance",
              ConditionExpression:
                "#balance = :previousBalance AND #status = :active",
              ExpressionAttributeNames: {
                "#balance": "balance",
                "#status": "status",
              },
              ExpressionAttributeValues: {
                ":newBalance": newBalance,
                ":previousBalance": previousBalance,
                ":active": "ACTIVE",
              },
            },
          },
          {
            Put: {
              TableName: tableName,
              Item: transaction,
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
        ],
      })
    );
  } catch (error) {
    if (
      error.name === "TransactionCanceledException" ||
      error.name === "ConditionalCheckFailedException"
    ) {
      const latestResult = await database.send(
        new GetCommand({
          TableName: tableName,
          Key: getProfileKey(authenticatedUser.mobile),
        })
      );

      const latestAccount = latestResult.Item;

      if (!latestAccount || latestAccount.accountId !== authenticatedUser.sub) {
        return response(404, { message: "Account not found" });
      }

      if (latestAccount.status !== "ACTIVE") {
        return activeAccountError(latestAccount.status);
      }

      if (
        transactionType === "WITHDRAWAL" &&
        amount > Number(latestAccount.balance)
      ) {
        return response(400, {
          message: "Insufficient Funds",
          availableBalance: latestAccount.balance,
        });
      }

      return response(409, {
        message: "Account balance changed. Please retry the transaction.",
      });
    }
    throw error;
  }

  return response(201, {
    message:
      transactionType === "DEPOSIT"
        ? "Deposit successful"
        : "Withdrawal successful",
    transaction,
    account: {
      accountId: account.accountId,
      balance: newBalance,
    },
  });
}

// Page tokens are signed so clients cannot alter DynamoDB keys or filters.
function getPaginationKey(secret) {
  if (!secret) throw new Error("Pagination signing secret is missing");

  return createHmac("sha256", secret)
    .update(PAGE_TOKEN_VERSION)
    .digest();
}

function createPageToken(payload, secret) {
  const encodedPayload = Buffer.from(
    JSON.stringify({ version: 1, ...payload })
  ).toString("base64url");

  const signature = createHmac("sha256", getPaginationKey(secret))
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

function readPageToken(token, secret) {
  if (typeof token !== "string" || token.length > 4096) {
    throw new Error("Invalid page token");
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Invalid page token");
  }

  const [encodedPayload, suppliedSignature] = parts;
  const expectedSignature = createHmac(
    "sha256",
    getPaginationKey(secret)
  )
    .update(encodedPayload)
    .digest();

  const actualSignature = Buffer.from(suppliedSignature, "base64url");

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new Error("Invalid page token signature");
  }

  const payload = JSON.parse(
    Buffer.from(encodedPayload, "base64url").toString("utf8")
  );

  if (!payload || payload.version !== 1) {
    throw new Error("Unsupported page token");
  }

  return payload;
}

async function getTransactions(
  event,
  authenticatedUser,
  database,
  tableName,
  jwtSecret
) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const accountResult = await database.send(
    new GetCommand({
      TableName: tableName,
      Key: getProfileKey(authenticatedUser.mobile),
    })
  );

  const account = accountResult.Item;

  if (!account || account.accountId !== authenticatedUser.sub) {
    return response(404, { message: "Account not found" });
  }

  let exclusiveStartKey;
  const pageToken = event.queryStringParameters?.pageToken;

  if (pageToken) {
    try {
      const payload = readPageToken(pageToken, jwtSecret);

      if (
        payload.scope !== "USER_TRANSACTIONS" ||
        payload.mobile !== authenticatedUser.mobile ||
        payload.accountId !== authenticatedUser.sub ||
        !payload.key ||
        payload.key.PK !== `USER#${authenticatedUser.mobile}` ||
        typeof payload.key.SK !== "string" ||
        !payload.key.SK.startsWith("TRANSACTION#")
      ) {
        throw new Error("Page token does not match this account");
      }

      exclusiveStartKey = payload.key;
    } catch {
      return response(400, { message: "Invalid page token" });
    }
  }

  const result = await database.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression:
        "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `USER#${authenticatedUser.mobile}`,
        ":prefix": "TRANSACTION#",
      },
      ScanIndexForward: false,
      Limit: 10,
      ...(exclusiveStartKey
        ? { ExclusiveStartKey: exclusiveStartKey }
        : {}),
    })
  );

  const nextPageToken = result.LastEvaluatedKey
    ? createPageToken(
        {
          scope: "USER_TRANSACTIONS",
          mobile: authenticatedUser.mobile,
          accountId: authenticatedUser.sub,
          key: result.LastEvaluatedKey,
        },
        jwtSecret
      )
    : null;

  return response(200, {
    message: "Transaction history retrieved successfully",
    transactions: result.Items || [],
    nextPageToken,
  });
}

async function getAdminTransactions(
  event,
  database,
  tableName,
  jwtSecret
) {
  if (!tableName)
    return response(500, { message: "Database configuration missing" });

  const params = event.queryStringParameters || {};
  const mobile = params.mobile;
  const type = params.type ? String(params.type).toUpperCase() : null;

  if (
    mobile !== undefined &&
    (typeof mobile !== "string" || !/^\d{10}$/.test(mobile))
  ) {
    return response(400, {
      message: "Enter a valid 10-digit mobile number",
    });
  }

  if (type !== null && !["DEPOSIT", "WITHDRAWAL"].includes(type)) {
    return response(400, {
      message: "Transaction type must be DEPOSIT or WITHDRAWAL",
    });
  }

  const indexName = mobile
    ? MOBILE_TRANSACTION_INDEX
    : ADMIN_TRANSACTION_INDEX;

  const partitionKeyName = mobile ? "GSI2PK" : "GSI1PK";
  const sortKeyName = mobile ? "GSI2SK" : "GSI1SK";

  const partitionKeyValue = mobile
    ? `MOBILE#${mobile}`
    : "ALL_TRANSACTIONS";

  let exclusiveStartKey;
  const pageToken = params.pageToken;

  if (pageToken) {
    try {
      const payload = readPageToken(pageToken, jwtSecret);

      if (
        payload.scope !== "ADMIN_TRANSACTIONS" ||
        payload.indexName !== indexName ||
        payload.mobile !== (mobile || null) ||
        payload.type !== (type || null) ||
        !payload.key ||
        payload.key[partitionKeyName] !== partitionKeyValue ||
        typeof payload.key[sortKeyName] !== "string"
      ) {
        throw new Error("Page token does not match these filters");
      }

      exclusiveStartKey = payload.key;
    } catch {
      return response(400, { message: "Invalid page token" });
    }
  }

  const expressionAttributeNames = {
    "#partitionKey": partitionKeyName,
  };

  const expressionAttributeValues = {
    ":partitionValue": partitionKeyValue,
  };

  const queryInput = {
    TableName: tableName,
    IndexName: indexName,
    KeyConditionExpression: "#partitionKey = :partitionValue",
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues,
    ScanIndexForward: false,
    Limit: 10,
    ...(exclusiveStartKey
      ? { ExclusiveStartKey: exclusiveStartKey }
      : {}),
  };

  if (type) {
    queryInput.FilterExpression = "#type = :type";
    queryInput.ExpressionAttributeNames["#type"] = "type";
    queryInput.ExpressionAttributeValues[":type"] = type;
  }

  const result = await database.send(new QueryCommand(queryInput));

  const nextPageToken = result.LastEvaluatedKey
    ? createPageToken(
        {
          scope: "ADMIN_TRANSACTIONS",
          indexName,
          mobile: mobile || null,
          type: type || null,
          key: result.LastEvaluatedKey,
        },
        jwtSecret
      )
    : null;

  return response(200, {
    message: "Admin transactions retrieved successfully",
    filters: {
      mobile: mobile || null,
      type: type || null,
    },
    transactions: result.Items || [],
    count: (result.Items || []).length,
    nextPageToken,
  });
}
