# Finora Personal Finance Tracker

Finora is a personal finance application built with React, Vite, Express, Node.js, MongoDB, and JWT authentication. This README summarizes the implemented functionality and explains how to run and test the active application.

## Project Overview

Finora helps users track income, expenses, account balances, budgets, and loans in one authenticated personal-finance application. The active application is run from `frontend/` and `server/`. The repository also contains `client/` and `backend/` auxiliary implementations; they are documented separately below and are not used by the active run commands.

### Main Features

- Secure registration/login and user-owned financial records.
- Live dashboard summaries, monthly charts, category breakdowns, and recent activity.
- Transaction create, edit, delete, search, filter, sort, and account linking.
- Multiple manually managed accounts, balance targets, credit limits, and transfer handling.
- Loan/debt tracking with partial repayments and due-date reminders.
- Monthly category budgets with spending-threshold warnings.

## Technology Stack

### Languages and tracked file formats

- **JavaScript (`.js`)** — Express API, services, tests, and application entry points.
- **JSX (`.jsx`)** — React UI components; GitHub Linguist groups JSX with JavaScript.
- **HTML (`.html`)** — Vite page entry points.
- **CSS (`.css`)** — application layouts and responsive styling.
- **SVG (`.svg`)** — vector icons and graphics; SVG is XML-based markup.
- **JSON (`.json`)** — npm manifests, lock files, and tool configuration.
- **Markdown (`.md`)** — project and folder documentation.

No TypeScript, SQL, or other programming-language source files are present in the tracked project. GitHub derives its Languages display from the tracked file types; no placeholder files or generated dependencies are added to influence its percentages.

### Active application (`frontend/` and `server/`)

- **Runtime and package manager:** Node.js and npm.
- **Frontend:** React 19, React DOM, Vite 8, and the Vite React plugin.
- **Backend:** Express 5 on Node.js.
- **Database:** MongoDB Atlas, accessed through Mongoose 9.
- **Authentication and security:** JWT via `jsonwebtoken`; password hashing via `bcryptjs`.
- **API configuration:** `cors` and `dotenv`.
- **Frontend development tools:** ESLint, `@eslint/js`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, and `globals`. The React type packages are present for tooling; the project has no TypeScript source.
- **Backend development and tests:** Nodemon and Node.js's built-in test runner (`node:test`).
- **Project tools:** Git/GitHub and npm.

### Auxiliary project folders

- **`client/`** — an additional React/Vite frontend that imports React Router and Recharts; its lint script uses Oxlint. Axios is declared in its package manifest but is not imported by the tracked client source.
- **`backend/`** — an additional Express/Mongoose backend using CORS and dotenv, with scheduled jobs (`node-cron`), email (`nodemailer`), and CSV/PDF report generation (`json2csv`, `pdfkit`).

## Implemented Features

### Authentication and user data

- User registration and login with JWT authentication.
- Password hashes are stored instead of plaintext passwords.
- Financial API requests are scoped to the authenticated user.
- Profile settings include name, currency preference, and monthly income.

### Dashboard and reports

- Dashboard values are calculated from the authenticated user's stored transactions, accounts, budgets, and loans.
- Shows available balance, all-time transaction balance, income, expenses, and monthly budget remaining.
- Monthly selector updates income, expense, category, budget, and chart views.
- Includes spending-by-category breakdown, recent transactions, and a six-month income-versus-expenses chart.
- Data loading, synchronization, and API error states are shown instead of always claiming data is live.
- Available balance and total transaction balance are separate measures:
  - **Available balance** uses owned account balances, unlinked transaction activity, and recorded loan cash movements. Unused credit is not treated as money.
  - **Total transaction balance** is all-time transaction income minus expenses; transfers and loan principal are excluded.

### Transactions

- Create, view, edit, and delete income, expense, and transfer records.
- Transaction fields include title, amount, category, date, payment method, notes, and linked account.
- Search by title or notes; filter by type, category, and date range; sort by newest, oldest, highest amount, or lowest amount.
- Amounts are validated on both the frontend and backend.
- Expenses are checked against the selected account balance or available credit. Unlinked expenses are checked against available balance.
- Payment methods offered for new records: Cash, Card, Bank Transfer, and UPI.
- Transaction categories include Loan and Insurance.
- Destructive deletion asks for confirmation.

### Accounts and balances

- Manually create and edit bank, cash, wallet, savings, credit-card, and custom accounts.
- Set an opening/current balance, balance target, monthly spending limit, and credit-card limit.
- Account cards show balances, card debt, available credit, usage, targets, and progress indicators.
- Green, yellow, and red progress states indicate normal, near-limit, and limit-reached usage.
- Transactions can be linked to the account whose balance they affect. UPI is a payment method, so select its linked bank or wallet account; select the credit-card account for a card purchase.
- Account activity lists linked transactions and transfers.
- Account removal archives the account rather than deleting its history. Archived balances remain included in financial totals.
- The application does not claim to connect to banks or sync balances automatically.

### Loans and debts

- Record money borrowed or lent, counterparty, principal, dates, optional interest rate, and notes.
- Record full or partial repayments and track outstanding principal and status.
- Show amounts owed by the user separately from amounts owed to the user.
- Display upcoming and overdue repayment reminders.
- Loan principal and repayments affect available cash calculations without being counted again as transaction income or expenses.
- Interest rates are informational; interest does not accrue automatically.

### Budgets

- Create, update, and remove monthly category budgets.
- Compare actual expenses with budget limits using stored transactions.
- Show warnings at 70%, 90%, 100%, and above the configured limit.

### Financial integrity and persistence

- Financial records are stored in MongoDB and remain scoped to their owner.
- Financial writes use MongoDB sessions and a user-level revision update to serialize related balance changes.
- Credit-card purchases increase card debt and count as expenses.
- Paying a credit-card bill is represented as a transfer from an owned-money account to the card, not as a second expense.
- Transfers between a user's own accounts change the account balances without changing income or expense totals.
- Existing transactions without an account assignment remain unlinked; the app does not guess whether they belong to cash, a bank, or a card. Their net activity can contribute to available balance, but not to a specific account's balance.

## Project Structure

- `frontend/` — active authenticated React/Vite application.
- `server/` — active Express API, authentication, MongoDB models, controllers, and tests.
- `client/` and `backend/` — other project folders; the features documented here are implemented in `frontend/` and `server/`.

## Requirements and Setup

- Node.js 22.12 or newer.
- MongoDB Atlas access configured through the existing server environment file.
- Do not commit `.env` files or share database credentials.

### 1. Configure and run the backend

The backend loads `server/.env` using a path based on `__dirname`, so it can be started from the project root or the server folder. Configure these variables in the existing `server/.env` without changing the existing database credentials or database name:

```env
MONGODB_URI=your_existing_mongodb_connection_string
JWT_SECRET=your_long_random_secret
PORT=5000
```

In a terminal:

```bash
cd server
npm install
npm run dev
```

Alternatively, run `npm start` for a non-watch server process. The API listens on port `5000` by default.

### 2. Run the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The Vite development server prints the local URL to open. The current frontend API base URL is `http://localhost:5000/api`, so the backend must be running on port `5000`.

## API Routes

All routes below are under `/api`. Except for registration and login, routes require a valid JWT bearer token.

| Area | Method and path | Purpose |
| --- | --- | --- |
| Authentication | `POST /auth/register` | Register a user |
| Authentication | `POST /auth/login` | Log in |
| Authentication | `GET /auth/verify` | Verify a token |
| Profile | `GET /profile` | Read the authenticated user's profile |
| Profile | `PUT /profile` | Update profile preferences |
| Transactions | `GET /transactions` | List the user's transactions |
| Transactions | `POST /transactions` | Create an income, expense, or transfer |
| Transactions | `PUT /transactions/:id` | Edit an owned transaction |
| Transactions | `DELETE /transactions/:id` | Delete an owned transaction |
| Budgets | `GET /budgets?month=YYYY-MM` | Read monthly budgets and spending |
| Budgets | `POST /budgets` | Create or update a budget |
| Budgets | `DELETE /budgets/:id` | Delete an owned budget |
| Loans | `GET /loans` | List the user's loans and debts |
| Loans | `POST /loans` | Record borrowed or lent money |
| Loans | `POST /loans/:id/repayments` | Record a repayment |
| Accounts | `GET /accounts` | Read accounts and financial overview |
| Accounts | `POST /accounts` | Create an account |
| Accounts | `PUT /accounts/:id` | Update an owned account |
| Accounts | `DELETE /accounts/:id` | Archive an owned account |
| Accounts | `GET /accounts/:id/transactions` | Read an account's transaction history |
| Accounts | `PUT /accounts/overview-target` | Set the overall balance target |

## Tests and Build

Run backend tests:

```bash
cd server
npm test
```

Lint and build the frontend:

```bash
cd frontend
npm run lint
npm run build
```

The backend test suite exercises CRUD, ownership checks, account balances, transfers, card payments, limits, and loan flows with mocked model operations. Run a separate staging/live MongoDB verification before relying on live Atlas behavior.
