# MiniBank – Serverless Digital Banking Application

MiniBank is a simulated digital banking application built using Next.js, Node.js, AWS Lambda, and Amazon DynamoDB.

The project focuses on user registration, authentication, account management, secure banking transactions, passbook history, administrator controls, and serverless backend development.

## Tech Stack

### Frontend
- Next.js
- React.js
- JavaScript
- Tailwind CSS
- ESLint

### Backend
- Node.js 22
- AWS Lambda
- AWS SAM
- Amazon API Gateway
- Amazon DynamoDB
- AWS Secrets Manager
- bcryptjs
- JSON Web Tokens (JWT)

### Testing
- Node.js built-in test runner (`node:test`)
- Node.js strict assertions
- Mock database for backend unit testing

## Project Setup

### Frontend Setup
- [x] Initialized Next.js frontend using JavaScript.
- [x] Configured Tailwind CSS and ESLint.
- [x] Verified the frontend development server.
- [x] Created responsive MiniBank login and registration interface.
- [x] Added mobile number and password validation.
- [x] Added password visibility toggle.
- [x] Connected login and registration forms to the authentication API.
- [x] Added JWT session storage and dashboard redirect after login.
- [x] Created responsive customer dashboard.
- [x] Integrated account balance and account details API.
- [x] Added deposit and withdrawal forms.
- [x] Integrated transaction history with pagination.
- [x] Added account status handling for active, frozen, and closed accounts.
- [x] Added logout functionality.
- [ ] Verify frontend integration against the deployed API.
- [ ] Verify frontend ESLint and production build.

### Backend Setup
- [x] Initialized AWS SAM application.
- [x] Selected Node.js 22 runtime.
- [x] Configured Lambda with structured JSON logging.
- [x] Configured DynamoDB table using AWS SAM.
- [x] Added partition and sort keys.
- [x] Configured on-demand billing.
- [x] Added Lambda DynamoDB permissions.
- [x] Configured API Gateway routes.
- [x] Added transaction Global Secondary Indexes.
- [x] Configured JWT secret through AWS Secrets Manager.
- [x] Successfully validated the SAM template.
- [x] Successfully built the SAM application.

## Development Log

### 1. Backend Dependency Cleanup and Testing

**Completed:**
- Removed unused Mocha and Chai testing dependencies.
- Switched to Node.js built-in test runner (`node --test`).
- Replaced starter tests with Node.js native test assertions.
- Retained AWS SDK DynamoDB packages and bcryptjs.
- Verified dependencies with `npm audit`: 0 vulnerabilities.

### 2. Health Check and Routing

**Completed:**
- Updated the AWS Lambda handler for MiniBank.
- Added API route handling for `GET /hello` and `POST /register`.
- Added route fallback using API Gateway's resource and path.
- Added registration validation for name, mobile number, and password.
- Added password hashing using bcrypt.
- Added DynamoDB conditional writes to prevent duplicate mobile registrations.
- Updated backend unit tests using Node.js built-in test runner.

### 3. Registration API

**Completed:**
- Implemented `POST /register`.
- Validates user name, mobile number, and password.
- Uses bcrypt to hash passwords.
- Prevents duplicate mobile number registration.
- Stores user profiles in DynamoDB.
- Returns HTTP 201 after successful registration.
- Returns HTTP 409 when a mobile number is already registered.
- Prevents public registration from creating administrator accounts.

### 4. User Login API

**Completed:**
- Implemented `POST /login`.
- Validates mobile number and password.
- Retrieves user information from DynamoDB.
- Verifies passwords using bcrypt.
- Generates JWT authentication tokens.
- JWT tokens expire after one hour.
- Returns HTTP 401 for invalid credentials.

### 5. JWT Authentication and Protected Routes

**Completed:**
- Added JWT authentication for protected API endpoints.
- Implemented `GET /account` to retrieve authenticated user account details.
- Added token verification using the configured JWT secret.
- Rejects missing, invalid, and expired JWT tokens.
- Implemented `GET /admin` with administrator authorization.
- Returns HTTP 403 when a normal user attempts to access administrator endpoints.
- Ensures password hashes are not exposed in API responses.

### 6. Deposit, Withdrawal, and Passbook APIs

**Completed:**
- Implemented `POST /deposit` for authenticated deposits.
- Implemented `POST /withdraw` for authenticated withdrawals.
- Validates transaction amounts to ensure they are positive and have no more than two decimal places.
- Converts amounts to paise for accurate balance calculations.
- Prevents withdrawals when the available balance is insufficient.
- Prevents transactions on frozen accounts.
- Uses DynamoDB transactional writes to update account balances and create passbook entries atomically.
- Uses conditional balance updates to protect against concurrent transaction conflicts.
- Generates a unique transaction ID for every successful transaction.
- Stores transaction type, amount, previous balance, new balance, timestamp, and status.

### 7. Transaction History and Secure Pagination

**Completed:**
- Implemented `GET /transactions` for authenticated users.
- Retrieves transaction history from DynamoDB.
- Returns passbook entries in reverse chronological order.
- Limits each response to 10 transactions.
- Added pagination using continuation page tokens.
- Added signed pagination tokens using HMAC-SHA256.
- Validates page-token signatures before querying transaction records.
- Prevents modified or cross-account pagination tokens from being reused.

### 8. AWS SAM API Configuration

**Completed:**
- Configured API Gateway routes for health check, registration, login, account management, and administrator operations.
- Added routes for deposit and withdrawal.
- Added transaction history route.
- Added administrator freeze and unfreeze routes.
- Added administrator transaction search and filtering route.
- Added account update and account closure routes.
- Configured transaction Global Secondary Indexes.
- Validated the updated SAM template successfully.

### 9. Admin Account Freeze and Unfreeze APIs

**Completed:**
- Implemented `POST /admin/freeze`.
- Implemented `POST /admin/unfreeze`.
- Added administrator authorization for both endpoints.
- Allows administrators to freeze an active customer account using the customer's mobile number.
- Allows administrators to unfreeze a frozen customer account.
- Prevents normal users from accessing freeze and unfreeze operations.
- Returns HTTP 404 when the requested account does not exist.
- Handles invalid mobile numbers and invalid JSON input.
- Prevents repeated freeze and unfreeze operations when the account is already in the requested state.
- Uses conditional DynamoDB updates to protect against concurrent account status changes.
- Preserves account balance and transaction history during status changes.

### 10. Admin Transaction Management, Search, and Filtering

**Completed:**
- Implemented `GET /admin/transactions` for administrator access.
- Added database-backed administrator authorization.
- Allows administrators to retrieve transaction records across customer accounts.
- Added transaction search using a customer's 10-digit mobile number.
- Added filtering by `DEPOSIT` and `WITHDRAWAL`.
- Limits each query to 10 evaluated records.
- Added signed continuation page tokens.
- Binds pagination tokens to the selected index, mobile-number search, and transaction-type filter.
- Added separate DynamoDB indexes for all transactions and mobile-specific transactions.
- Uses timestamp-first index sort keys for newest-first transaction ordering.
- Added dedicated unit tests for administrator transaction access, search, filtering, chronological ordering, and pagination.

**Pagination note:** DynamoDB applies `FilterExpression` after evaluating records. Therefore, a filtered response may contain fewer than 10 matching transactions even when more matching transactions exist beyond the current page.

**Important:** Existing transaction records created before timestamp-first index attributes were introduced need an index backfill before they can appear correctly in administrator transaction queries.

### 11. Database-Backed Administrator Authorization

**Completed:**
- Updated administrator authorization to verify the user's DynamoDB profile.
- Checks the database role, account ID, and account status against the authenticated JWT.
- Rejects administrator access when the database account is missing or mismatched.
- Rejects frozen administrator accounts.
- Prevents public registration from creating administrator accounts, even when an admin role is supplied.
- Updated administrator and registration unit tests.

### 12. Account Management

**Completed:**
- Implemented `PATCH /account` to update the authenticated user's name.
- Validates that the name is not empty and does not exceed 80 characters.
- Prevents frozen and closed accounts from being updated.
- Uses conditional DynamoDB updates to protect against concurrent status changes.
- Implemented `POST /account/close` to close an account.
- Allows account closure only when the balance is zero.
- Prevents frozen accounts from being closed.
- Prevents an already closed account from being closed again.
- Preserves account records and transaction history instead of permanently deleting them.
- Added unit tests for account updates, account closure, validation, and concurrent changes.

### 13. Signed Pagination Security

**Completed:**
- Added HMAC-SHA256 signatures to pagination tokens.
- Validates token signatures before accepting continuation requests.
- Rejects modified and invalid tokens.
- Prevents personal transaction tokens from being reused across accounts.
- Binds administrator pagination tokens to their search and filter parameters.
- Added tests for signed token generation, tampering, and invalid token reuse.

## API Endpoints

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/hello` | API health check | Public |
| POST | `/register` | Register a new user | Public |
| POST | `/login` | Authenticate user and generate JWT | Public |
| GET | `/account` | Retrieve account details | JWT required |
| PATCH | `/account` | Update account name | JWT required |
| POST | `/account/close` | Close account when balance is zero | JWT required |
| POST | `/deposit` | Deposit money | JWT required |
| POST | `/withdraw` | Withdraw money | JWT required |
| GET | `/transactions` | Retrieve personal passbook history | JWT required |
| GET | `/admin` | Access administrator endpoint | Admin required |
| POST | `/admin/freeze` | Freeze a customer account | Admin required |
| POST | `/admin/unfreeze` | Unfreeze a customer account | Admin required |
| GET | `/admin/transactions` | Retrieve, search, and filter transactions | Admin required |

### Authentication

Protected endpoints require a JWT in the request header:

`Authorization: Bearer <token>`

JWT tokens are signed using the configured secret and expire after one hour.

### Request Examples

**Register – `POST /register`**

```json
{
  "name": "John",
  "mobile": "9876543210",
  "password": "password123"
}
```

**Login – `POST /login`**

```json
{
  "mobile": "9876543210",
  "password": "password123"
}
```

**Deposit – `POST /deposit`**

```json
{
  "amount": 500
}
```

**Withdrawal – `POST /withdraw`**

```json
{
  "amount": 200
}
```

**Update Account – `PATCH /account`**

```json
{
  "name": "John Updated"
}
```

**Close Account – `POST /account/close`**

No request body is required. The account must have a zero balance.

**Freeze Account – `POST /admin/freeze`**

```json
{
  "mobile": "9876543210"
}
```

**Unfreeze Account – `POST /admin/unfreeze`**

```json
{
  "mobile": "9876543210"
}
```

### Transaction History

`GET /transactions`

Returns up to 10 personal passbook entries per request. Use the returned `nextPageToken` as the `pageToken` query parameter to retrieve the next page.

### Admin Transaction Search

Retrieve all transactions:

`GET /admin/transactions`

Search by mobile number:

`GET /admin/transactions?mobile=9876543210`

Filter by transaction type:

`GET /admin/transactions?type=DEPOSIT`

Search and filter together:

`GET /admin/transactions?mobile=9876543210&type=WITHDRAWAL`

Use the returned `nextPageToken` as the `pageToken` query parameter to continue pagination. The signed page token is valid only for the same search and filter combination.

## Database Configuration

### Amazon DynamoDB

- Configured the `MiniBankTable` table.
- Uses `PK` as the partition key.
- Uses `SK` as the sort key.
- Uses on-demand billing (`PAY_PER_REQUEST`).
- Stores user account information and transaction records.
- Uses conditional writes to prevent duplicate mobile registrations.
- Uses atomic transactional writes for balance updates and passbook entries.
- Uses conditional updates for account status changes.
- Configures `TransactionIndex` for administrator transaction queries.
- Configures `MobileTransactionIndex` for mobile-specific transaction queries.

### Data Organization

- User profile: `PK = USER#mobile`, `SK = PROFILE`
- Transaction record: `PK = USER#mobile`, `SK = TRANSACTION#timestamp#uuid`
- All-transactions index partition: `GSI1PK = ALL_TRANSACTIONS`
- Mobile-specific index partition: `GSI2PK = MOBILE#mobile`
- All-transactions index sort key: `GSI1SK = timestamp#transactionId`
- Mobile-specific index sort key: `GSI2SK = timestamp#transactionId`
- Transaction type is stored as a separate attribute and used for filtering.

## Security

- Passwords are hashed using bcrypt.
- Passwords are never stored in plain text.
- Duplicate mobile numbers are rejected.
- JWT authentication protects account and transaction endpoints.
- JWT tokens expire after one hour.
- Administrator endpoints verify the administrator's role, account ID, and active status against the DynamoDB account record.
- Public registration always creates normal user accounts.
- Password hashes are not returned in API responses.
- Invalid and expired JWT tokens are rejected.
- Pagination tokens are signed and validated using HMAC-SHA256.
- Withdrawals cannot make account balances negative.
- Frozen accounts cannot deposit or withdraw.
- Frozen accounts can still view their balance and transaction history.
- Closed accounts retain their records and transaction history.
- Account status updates use conditional DynamoDB operations.
- JWT secret is configured through AWS Secrets Manager.

**Pending security task:** Secure first-administrator provisioning has not yet been implemented. Public registration cannot create administrator accounts.

## Testing

The backend uses Node.js's built-in test runner.

Tests cover:

- Health endpoint responses.
- Unknown route handling.
- Registration input validation.
- Invalid JSON handling.
- Successful user registration.
- Duplicate mobile number rejection.
- Prevention of public administrator registration.
- Successful login.
- Incorrect password rejection.
- Nonexistent account rejection.
- JWT token generation and verification.
- Missing, invalid, and expired JWT token rejection.
- Authenticated account access.
- Password hash exclusion from account responses.
- Normal-user access denial for administrator endpoints.
- Database-backed administrator authorization.
- Mismatched administrator account ID rejection.
- Frozen administrator access rejection.
- Successful deposits and atomic passbook creation.
- Rejection of zero and negative deposit amounts.
- Rejection of amounts with more than two decimal places.
- Successful withdrawals and atomic passbook creation.
- Insufficient funds validation.
- Concurrent withdrawal protection.
- Frozen account deposit and withdrawal restrictions.
- Personal transaction history retrieval.
- Transaction pagination.
- Signed pagination token generation and validation.
- Modified and cross-account pagination token rejection.
- Admin freeze and unfreeze authorization.
- Successful account freeze and unfreeze.
- Repeated freeze and unfreeze handling.
- Nonexistent account handling.
- Invalid freeze request validation.
- Concurrent account status conflict handling.
- Admin transaction retrieval and authorization.
- Newest-first transaction ordering.
- Mobile-number transaction search.
- Deposit and withdrawal filtering.
- Invalid search and filter input rejection.
- Admin transaction pagination and signed page-token validation.
- Rejection of pagination tokens reused with different filters.
- Account name update validation.
- Frozen and closed account update restrictions.
- Account closure with zero-balance validation.
- Frozen and already closed account closure restrictions.
- Concurrent account update and closure conflict handling.

### Latest Test Results

Command:

`npm test`

- Total tests: **85**
- Passed: **85**
- Failed: **0**
- Skipped: **0**

### AWS SAM Validation

Command:

`sam validate`

Result: **Valid SAM Template**

### AWS SAM Build

Command:

`sam build`

Result: **Build Succeeded**

The application was built using the Node.js 22 runtime.

OpenSSL DSA deprecation warnings from local SAM CLI dependencies are non-blocking and did not prevent validation or building.

## AWS API Configuration

The SAM template configures:

- MiniBank DynamoDB table.
- Main Lambda function using Node.js 22.
- API Gateway routes for the backend endpoints.
- DynamoDB environment variable.
- DynamoDB CRUD permissions.
- Secrets Manager dynamic reference for `JWT_SECRET`.
- Global Secondary Indexes for administrator transaction queries.

**Deployment status:** The SAM application has been validated and built locally. Deployment to AWS has not yet been performed.

## Upcoming Development Tasks

- [ ] Implement secure first-administrator provisioning.
- [ ] Backfill existing transaction records with index attributes.
- [ ] Implement ID proof uploads using Amazon S3 (PDF/JPG, maximum 2 MB).
- [ ] Configure appropriate CORS settings for frontend integration.
- [ ] Deploy the backend using AWS SAM.
- [ ] Test deployed API endpoints.
- [ ] Connect the Next.js frontend to the backend APIs.
- [ ] Build the customer Dashboard and Add/Edit pages.
- [ ] Implement role-based frontend access.
- [ ] Complete final documentation and project demonstration.

## Current Project Status

| Component | Status |
|---|---|
| Next.js frontend setup | Completed |
| Login and Registration interface | Completed |
| Frontend lint and production build | Passed |
| Backend Lambda handler | Completed for implemented endpoints |
| User registration and login | Completed |
| JWT authentication | Completed |
| Deposit and withdrawal | Completed |
| Passbook transaction history | Completed |
| Admin freeze and unfreeze | Completed |
| Admin transaction search and filtering | Completed |
| Account update and closure | Completed |
| Signed pagination | Completed |
| Backend unit tests | 85 passed |
| SAM template validation | Passed |
| SAM build | Passed |
| AWS deployment | Pending |
| S3 ID proof upload | Pending |
| Frontend-backend integration | Pending |

---

**MiniBank has completed its initial backend implementation and local frontend authentication interface. The next major milestone is building the customer dashboard, followed by backend deployment and frontend-backend integration.**

### Customer Dashboard Frontend

**Implemented:**
- Customer dashboard with account balance and account information.
- Deposit and withdrawal forms connected to backend endpoints.
- Recent transaction history with load-more pagination.
- Account status display and read-only behavior for frozen or closed accounts.
- JWT-authenticated account and transaction requests.
- Logout functionality and redirect to the login page.
- Responsive dashboard layout using a dedicated CSS Module.

**Verification pending:**
- Run frontend lint and production build.
- Test login, registration, deposits, withdrawals, and transaction history against the deployed API.
