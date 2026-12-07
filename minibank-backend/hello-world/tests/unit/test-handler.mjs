
import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import {
  GetCommand,
  TransactWriteCommand,
  QueryCommand
} from '@aws-sdk/lib-dynamodb';

// Set test table name before importing the handler
process.env.TABLE_NAME = 'MiniBankTable';

const {
  lambdaHandler,
  createLambdaHandler
} = await import('../../app.mjs');

const TEST_SECRET = 'minibank-test-secret';

// Request helpers
function registrationEvent(body) {
  return {
    httpMethod: 'POST',
    resource: '/register',
    path: '/Prod/register',
    body: JSON.stringify(body)
  };
}

function loginEvent(body) {
  return {
    httpMethod: 'POST',
    resource: '/login',
    path: '/Prod/login',
    body: JSON.stringify(body)
  };
}

function protectedEvent(path, token) {
  return {
    httpMethod: 'GET',
    resource: path,
    path: `/Prod${path}`,
    headers: token
      ? { Authorization: `Bearer ${token}` }
      : {}
  };
}

function transactionEvent(path, token, body) {
  return {
    httpMethod: 'POST',
    resource: path,
    path: `/Prod${path}`,
    headers: token
      ? { Authorization: `Bearer ${token}` }
      : {},
    body: JSON.stringify(body)
  };
}

// Test accounts
const testPasswordHash = await bcrypt.hash('password123', 10);

const testUser = {
  PK: 'USER#9876543210',
  SK: 'PROFILE',
  accountId: 'test-account-123',
  name: 'John',
  mobile: '9876543210',
  passwordHash: testPasswordHash,
  balance: 1000,
  role: 'user',
  status: 'ACTIVE'
};

const adminUser = {
  PK: 'USER#9999999999',
  SK: 'PROFILE',
  accountId: 'admin-account-123',
  name: 'Admin',
  mobile: '9999999999',
  passwordHash: testPasswordHash,
  balance: 0,
  role: 'admin',
  status: 'ACTIVE'
};

// JWT helpers
function createTestToken(overrides = {}, options = {}) {
  return jwt.sign(
    {
      sub: testUser.accountId,
      mobile: testUser.mobile,
      role: testUser.role,
      ...overrides
    },
    TEST_SECRET,
    options
  );
}

function createAdminToken(overrides = {}, options = {}) {
  return jwt.sign(
    {
      sub: adminUser.accountId,
      mobile: adminUser.mobile,
      role: adminUser.role,
      ...overrides
    },
    TEST_SECRET,
    options
  );
}

const validToken = createTestToken();

// Mock database for transaction tests
function createTransactionDatabase({
  account = testUser,
  transactionError = null,
  transactions = [],
  lastEvaluatedKey = undefined
} = {}) {
  const calls = [];

  const database = {
    send: async (command) => {
      calls.push(command);

      if (command instanceof GetCommand) {
        return {
          Item: account
        };
      }

      if (command instanceof TransactWriteCommand) {
        if (transactionError) {
          throw transactionError;
        }

        return {};
      }

      if (command instanceof QueryCommand) {
        return {
          Items: transactions,
          LastEvaluatedKey: lastEvaluatedKey
        };
      }

      throw new Error(
        `Unexpected DynamoDB command: ${command.constructor.name}`
      );
    }
  };

  return {
    database,
    calls
  };
}

// 1. Health check tests

test('Health endpoint returns HTTP 200', async () => {
  const response = await lambdaHandler({
    httpMethod: 'GET',
    resource: '/hello',
    path: '/Prod/hello'
  });

  assert.equal(response.statusCode, 200);
});

test('Health endpoint returns MiniBank API message', async () => {
  const response = await lambdaHandler({
    httpMethod: 'GET',
    resource: '/hello',
    path: '/Prod/hello'
  });

  const body = JSON.parse(response.body);

  assert.equal(body.message, 'MiniBank API is running');
});

test('Unknown route returns HTTP 404', async () => {
  const response = await lambdaHandler({
    httpMethod: 'GET',
    resource: '/unknown',
    path: '/Prod/unknown'
  });

  assert.equal(response.statusCode, 404);
});

// 2. Registration validation tests

test('Registration rejects a missing name', async () => {
  const response = await lambdaHandler(
    registrationEvent({
      mobile: '9876543210',
      password: 'password123'
    })
  );

  assert.equal(response.statusCode, 400);
});

test('Registration rejects an invalid mobile number', async () => {
  const response = await lambdaHandler(
    registrationEvent({
      name: 'John',
      mobile: '12345',
      password: 'password123'
    })
  );

  assert.equal(response.statusCode, 400);
});

test('Registration rejects a short password', async () => {
  const response = await lambdaHandler(
    registrationEvent({
      name: 'John',
      mobile: '9876543210',
      password: '12345'
    })
  );

  assert.equal(response.statusCode, 400);
});

test('Registration rejects invalid JSON', async () => {
  const response = await lambdaHandler({
    httpMethod: 'POST',
    resource: '/register',
    path: '/Prod/register',
    body: '{invalid json'
  });

  assert.equal(response.statusCode, 400);

  const body = JSON.parse(response.body);

  assert.equal(body.message, 'Invalid JSON body');
});

// 3. Registration database tests

test('Registration creates an account successfully', async () => {
  let savedUser;

  const mockDatabase = {
    send: async (command) => {
      savedUser = command.input.Item;
      return {};
    }
  };

  const handler = createLambdaHandler({
    database: mockDatabase,
    tableName: 'MiniBankTable'
  });

  const response = await handler(
    registrationEvent({
      name: 'John',
      mobile: '9876543210',
      password: 'password123'
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 201);
  assert.equal(body.message, 'Account created successfully');
  assert.equal(savedUser.mobile, '9876543210');
  assert.notEqual(savedUser.passwordHash, 'password123');
  assert.equal(savedUser.role, 'user');
});

test('Registration cannot create an administrator by supplying an admin role', async () => {
  let savedUser;

  const mockDatabase = {
    send: async (command) => {
      savedUser = command.input.Item;
      return {};
    }
  };

  const handler = createLambdaHandler({
    database: mockDatabase,
    tableName: 'MiniBankTable'
  });

  const response = await handler(
    registrationEvent({
      name: 'Attacker',
      mobile: '9123456789',
      password: 'password123',
      role: 'admin'
    })
  );

  assert.equal(response.statusCode, 201);
  assert.equal(savedUser.role, 'user');
});

test('Registration rejects a duplicate mobile number', async () => {
  const mockDatabase = {
    send: async () => {
      const error = new Error('Duplicate account');
      error.name = 'ConditionalCheckFailedException';
      throw error;
    }
  };

  const handler = createLambdaHandler({
    database: mockDatabase,
    tableName: 'MiniBankTable'
  });

  const response = await handler(
    registrationEvent({
      name: 'John',
      mobile: '9876543210',
      password: 'password123'
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 409);
  assert.equal(
    body.message,
    'An account with this mobile number already exists'
  );
});

// 4. Login tests

test('Login succeeds with valid credentials', async () => {
  const mockDatabase = {
    send: async () => ({
      Item: testUser
    })
  };

  const handler = createLambdaHandler({
    database: mockDatabase,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    loginEvent({
      mobile: '9876543210',
      password: 'password123'
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.message, 'Login successful');
  assert.ok(body.token);

  const decoded = jwt.verify(body.token, TEST_SECRET);

  assert.equal(decoded.sub, testUser.accountId);
  assert.equal(decoded.mobile, testUser.mobile);
  assert.equal(decoded.role, testUser.role);
});

test('Login rejects an incorrect password', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: testUser
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    loginEvent({
      mobile: '9876543210',
      password: 'wrongpassword'
    })
  );

  assert.equal(response.statusCode, 401);
});

test('Login rejects a nonexistent account', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: undefined
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    loginEvent({
      mobile: '9876543210',
      password: 'password123'
    })
  );

  assert.equal(response.statusCode, 401);
});

test('Login rejects an invalid mobile number', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: testUser
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    loginEvent({
      mobile: '12345',
      password: 'password123'
    })
  );

  assert.equal(response.statusCode, 400);
});

test('Login rejects invalid JSON', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: testUser
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler({
    httpMethod: 'POST',
    resource: '/login',
    path: '/Prod/login',
    body: '{invalid json'
  });

  assert.equal(response.statusCode, 400);

  const body = JSON.parse(response.body);

  assert.equal(body.message, 'Invalid JSON body');
});

// 5. JWT authentication and protected route tests

test('Account endpoint rejects a missing JWT token', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({ Item: testUser })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(protectedEvent('/account'));

  assert.equal(response.statusCode, 401);
});

test('Account endpoint rejects an invalid JWT token', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({ Item: testUser })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/account', 'invalid-token')
  );

  assert.equal(response.statusCode, 401);
});

test('Account endpoint rejects an expired JWT token', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({ Item: testUser })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const expiredToken = createTestToken(
    {},
    { expiresIn: -1 }
  );

  const response = await handler(
    protectedEvent('/account', expiredToken)
  );

  assert.equal(response.statusCode, 401);
});

test('Account endpoint returns account details with a valid JWT token', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({ Item: testUser })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/account', validToken)
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.account.name, testUser.name);
  assert.equal(body.account.mobile, testUser.mobile);
  assert.equal(body.account.balance, testUser.balance);
  assert.equal(body.account.passwordHash, undefined);
});

test('Normal user cannot access the admin endpoint', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({ Item: testUser })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/admin', validToken)
  );

  assert.equal(response.statusCode, 403);
});

test('Admin can access the admin endpoint with a matching database admin account', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async (command) => {
        assert.ok(command instanceof GetCommand);
        assert.equal(
          command.input.Key.PK,
          `USER#${adminUser.mobile}`
        );

        return {
          Item: adminUser
        };
      }
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/admin', createAdminToken())
  );

  assert.equal(response.statusCode, 200);
});

test('A normal database user cannot access admin using an admin JWT role claim', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: testUser
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const forgedAdminToken = createTestToken({
    role: 'admin'
  });

  const response = await handler(
    protectedEvent('/admin', forgedAdminToken)
  );

  assert.equal(response.statusCode, 403);
});

test('Admin endpoint rejects a JWT with a mismatched account ID', async () => {
  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: adminUser
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const mismatchedToken = createAdminToken({
    sub: 'another-account-id'
  });

  const response = await handler(
    protectedEvent('/admin', mismatchedToken)
  );

  assert.equal(response.statusCode, 403);
});

test('Frozen administrator cannot access the admin endpoint', async () => {
  const frozenAdmin = {
    ...adminUser,
    status: 'FROZEN'
  };

  const handler = createLambdaHandler({
    database: {
      send: async () => ({
        Item: frozenAdmin
      })
    },
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/admin', createAdminToken())
  );

  assert.equal(response.statusCode, 403);
});

// 6. Deposit tests

test('Deposit successfully creates an atomic balance update and passbook entry', async () => {
  const { database, calls } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/deposit', validToken, {
      amount: 500
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 201);
  assert.equal(body.message, 'Deposit successful');
  assert.equal(body.transaction.type, 'DEPOSIT');
  assert.equal(body.transaction.amount, 500);
  assert.equal(body.transaction.previousBalance, 1000);
  assert.equal(body.transaction.newBalance, 1500);
  assert.ok(body.transaction.transactionId);

  const transactionCommand = calls.find(
    command => command instanceof TransactWriteCommand
  );

  assert.ok(transactionCommand);

  assert.equal(
    transactionCommand.input.TransactItems.length,
    2
  );
});

test('Deposit rejects a zero or negative amount', async () => {
  const { database } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const zeroResponse = await handler(
    transactionEvent('/deposit', validToken, {
      amount: 0
    })
  );

  const negativeResponse = await handler(
    transactionEvent('/deposit', validToken, {
      amount: -100
    })
  );

  assert.equal(zeroResponse.statusCode, 400);
  assert.equal(negativeResponse.statusCode, 400);
});

test('Deposit rejects an amount with more than two decimal places', async () => {
  const { database } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/deposit', validToken, {
      amount: 100.123
    })
  );

  assert.equal(response.statusCode, 400);
});

// 7. Withdrawal tests

test('Withdrawal successfully creates an atomic balance update and passbook entry', async () => {
  const { database, calls } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', validToken, {
      amount: 300
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 201);
  assert.equal(body.message, 'Withdrawal successful');
  assert.equal(body.transaction.type, 'WITHDRAWAL');
  assert.equal(body.transaction.amount, 300);
  assert.equal(body.transaction.previousBalance, 1000);
  assert.equal(body.transaction.newBalance, 700);

  assert.ok(body.transaction.transactionId);

  const transactionCommand = calls.find(
    command => command instanceof TransactWriteCommand
  );

  assert.ok(transactionCommand);

  const update = transactionCommand.input.TransactItems[0].Update;

  assert.match(update.ConditionExpression, /#balance = :previousBalance/);
  assert.match(update.ConditionExpression, /#status = :active/);
});

test('Withdrawal rejects insufficient funds', async () => {
  const { database, calls } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', validToken, {
      amount: 1500
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(body.message, 'Insufficient Funds');

  assert.equal(
    calls.some(command => command instanceof TransactWriteCommand),
    false
  );
});

test('Withdrawal rejects invalid amounts', async () => {
  const { database } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', validToken, {
      amount: -50
    })
  );

  assert.equal(response.statusCode, 400);
});

test('Withdrawal cannot make the balance negative after a concurrent update', async () => {
  const cancellationError = new Error('Transaction cancelled');
  cancellationError.name = 'TransactionCanceledException';

  const updatedAccount = {
    ...testUser,
    balance: 100
  };

  const { database } = createTransactionDatabase({
    account: updatedAccount,
    transactionError: cancellationError
  });

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', validToken, {
      amount: 500
    })
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(body.message, 'Insufficient Funds');
  assert.equal(body.availableBalance, 100);
});

// 8. Frozen account tests

test('Frozen account cannot deposit money', async () => {
  const frozenAccount = {
    ...testUser,
    status: 'FROZEN'
  };

  const { database, calls } = createTransactionDatabase({
    account: frozenAccount
  });

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/deposit', validToken, {
      amount: 100
    })
  );

  assert.equal(response.statusCode, 403);

  assert.equal(
    calls.some(command => command instanceof TransactWriteCommand),
    false
  );
});

test('Frozen account cannot withdraw money', async () => {
  const frozenAccount = {
    ...testUser,
    status: 'FROZEN'
  };

  const { database, calls } = createTransactionDatabase({
    account: frozenAccount
  });

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', validToken, {
      amount: 100
    })
  );

  assert.equal(response.statusCode, 403);

  assert.equal(
    calls.some(command => command instanceof TransactWriteCommand),
    false
  );
});

// 9. Transaction authentication tests

test('Deposit rejects a missing authentication token', async () => {
  const { database } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/deposit', null, {
      amount: 100
    })
  );

  assert.equal(response.statusCode, 401);
});

test('Withdrawal rejects a missing authentication token', async () => {
  const { database } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    transactionEvent('/withdraw', null, {
      amount: 100
    })
  );

  assert.equal(response.statusCode, 401);
});

// 10. Transaction history tests

test('Transaction history returns passbook entries', async () => {
  const sampleTransactions = [
    {
      transactionId: 'txn-001',
      type: 'DEPOSIT',
      amount: 500,
      newBalance: 1500
    }
  ];

  const { database, calls } = createTransactionDatabase({
    transactions: sampleTransactions
  });

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/transactions', validToken)
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(body.transactions.length, 1);
  assert.equal(body.transactions[0].transactionId, 'txn-001');

  const queryCommand = calls.find(
    command => command instanceof QueryCommand
  );

  assert.ok(queryCommand);
  assert.equal(queryCommand.input.Limit, 10);
  assert.equal(queryCommand.input.ScanIndexForward, false);
});

test('Transaction history returns a next page token when more records exist', async () => {
  const lastEvaluatedKey = {
    PK: 'USER#9876543210',
    SK: 'TRANSACTION#2026-12-07T10:00:00.000Z#txn-001'
  };

  const { database } = createTransactionDatabase({
    transactions: [],
    lastEvaluatedKey
  });

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler(
    protectedEvent('/transactions', validToken)
  );

  const body = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.ok(body.nextPageToken);
});

test('Transaction history rejects an invalid page token', async () => {
  const { database, calls } = createTransactionDatabase();

  const handler = createLambdaHandler({
    database,
    tableName: 'MiniBankTable',
    jwtSecret: TEST_SECRET
  });

  const response = await handler({
    ...protectedEvent('/transactions', validToken),
    queryStringParameters: {
      pageToken: Buffer.from(
        JSON.stringify({
          PK: 'USER#WRONG',
          SK: 'PROFILE'
        })
      ).toString('base64url')
    }
  });

  assert.equal(response.statusCode, 400);

  assert.equal(
    calls.some(command => command instanceof QueryCommand),
    false
  );
});
