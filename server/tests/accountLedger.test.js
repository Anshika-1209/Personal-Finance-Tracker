const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Account = require("../models/Account");
const Loan = require("../models/Loan");
const Transaction = require("../models/Transaction");
const User = require("../models/User");
const {
  archiveAccount,
  createAccount,
  getAccounts,
  updateAccount,
  updateOverallBalanceTarget,
} = require("../controllers/accountController");
const {
  createTransaction,
  deleteTransaction,
  updateTransaction,
} = require("../controllers/transactionController");

const originalMethods = {
  accountCreate: Account.create,
  accountFind: Account.find,
  accountFindOne: Account.findOne,
  loanFind: Loan.find,
  transactionCreate: Transaction.create,
  transactionDeleteOne: Transaction.deleteOne,
  transactionFind: Transaction.find,
  transactionFindOne: Transaction.findOne,
  userFindById: User.findById,
  userUpdateOne: User.updateOne,
  startSession: mongoose.startSession,
};

const accounts = [];
const transactions = [];
const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();
let overallBalanceTarget = 0;

function decorateDocument(record) {
  Object.defineProperties(record, {
    toObject: {
      value() {
        return { ...record };
      },
    },
    save: {
      value: async () => record,
    },
  });
  return record;
}

function matches(record, query) {
  return Object.entries(query).every(([key, value]) => {
    if (key === "$or") {
      return value.some((condition) =>
        Object.entries(condition).some(
          ([field, expected]) => String(record[field]) === String(expected)
        )
      );
    }
    if (key === "_id" && value && value.$ne) {
      return String(record._id) !== String(value.$ne);
    }
    if (key === "date" && value?.$gte) {
      return (
        new Date(record.date) >= value.$gte &&
        (!value.$lt || new Date(record.date) < value.$lt)
      );
    }
    if (value && value.$exists) {
      return value.$exists
        ? record[key] !== undefined
        : record[key] === undefined;
    }
    return String(record[key]) === String(value);
  });
}

function queryFor(records, query) {
  const found = records.filter((record) => matches(record, query));
  return {
    session() {
      return this;
    },
    select() {
      return this;
    },
    sort: async () => found,
    then(resolve, reject) {
      return Promise.resolve(found).then(resolve, reject);
    },
  };
}

function singleQuery(record) {
  return {
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(record || null).then(resolve, reject);
    },
  };
}

Account.create = async (input) => {
  const details = Array.isArray(input) ? input[0] : input;
  const account = decorateDocument({
    ...details,
    _id: new mongoose.Types.ObjectId().toString(),
    isArchived: false,
  });
  accounts.push(account);
  return Array.isArray(input) ? [account] : account;
};
Account.find = (query) => queryFor(accounts, query);
Account.findOne = (query) =>
  singleQuery(accounts.find((account) => matches(account, query)));

Loan.find = (query) => queryFor([], query);

Transaction.create = async (input) => {
  const details = Array.isArray(input) ? input[0] : input;
  const transaction = decorateDocument({
    ...details,
    _id: new mongoose.Types.ObjectId().toString(),
  });
  transactions.push(transaction);
  return Array.isArray(input) ? [transaction] : transaction;
};
Transaction.find = (query) => queryFor(transactions, query);
Transaction.findOne = (query) =>
  singleQuery(transactions.find((transaction) => matches(transaction, query)));
Transaction.deleteOne = async (query) => {
  const index = transactions.findIndex((transaction) =>
    matches(transaction, query)
  );
  if (index >= 0) transactions.splice(index, 1);
  return { deletedCount: index >= 0 ? 1 : 0 };
};

User.findById = () => ({
  select: async () => ({ overallBalanceTarget }),
});
User.updateOne = async (query, update) => {
  if (update.$set?.overallBalanceTarget !== undefined) {
    overallBalanceTarget = update.$set.overallBalanceTarget;
  }
  return { matchedCount: 1 };
};
mongoose.startSession = async () => ({
  withTransaction: async (operation) => operation(),
  endSession: async () => {},
});

after(() => {
  Account.create = originalMethods.accountCreate;
  Account.find = originalMethods.accountFind;
  Account.findOne = originalMethods.accountFindOne;
  Loan.find = originalMethods.loanFind;
  Transaction.create = originalMethods.transactionCreate;
  Transaction.deleteOne = originalMethods.transactionDeleteOne;
  Transaction.find = originalMethods.transactionFind;
  Transaction.findOne = originalMethods.transactionFindOne;
  User.findById = originalMethods.userFindById;
  User.updateOne = originalMethods.userUpdateOne;
  mongoose.startSession = originalMethods.startSession;
});

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function call(handler, request) {
  const response = responseRecorder();
  await handler(request, response);
  return response;
}

function accountRequest(body, ownerId = userId) {
  return { userId: ownerId, body };
}

function transactionRequest(body, ownerId = userId) {
  return { userId: ownerId, body };
}

test("linked purchases, transfers, card payments, edits, and deletes stay balanced", async () => {
  accounts.length = 0;
  transactions.length = 0;
  const bankResponse = await call(
    createAccount,
    accountRequest({
      name: "Main bank",
      type: "bank",
      balance: 0,
      targetBalance: 1500,
      usageLimit: 700,
    })
  );
  const cardResponse = await call(
    createAccount,
    accountRequest({
      name: "Travel card",
      type: "credit_card",
      balance: 0,
      creditLimit: 600,
    })
  );
  const savingsResponse = await call(
    createAccount,
    accountRequest({
      name: "Rainy day savings",
      type: "savings",
      balance: 0,
    })
  );
  assert.equal(bankResponse.statusCode, 201);
  assert.equal(cardResponse.statusCode, 201);
  assert.equal(savingsResponse.statusCode, 201);
  const bank = bankResponse.body.account;
  const card = cardResponse.body.account;
  const savings = savingsResponse.body.account;

  const foreignAccount = await call(
    createAccount,
    accountRequest(
      { name: "Private account", type: "bank", balance: 1000 },
      otherUserId
    )
  );

  const income = await call(
    createTransaction,
    transactionRequest({
      title: "Pay day",
      amount: 1000,
      type: "income",
      category: "Salary",
      date: "2026-12-01",
      accountId: bank._id,
    })
  );
  assert.equal(income.statusCode, 201);

  const bankExpense = await call(
    createTransaction,
    transactionRequest({
      title: "Groceries",
      amount: 250,
      type: "expense",
      category: "Food",
      date: "2026-12-02",
      accountId: bank._id,
    })
  );
  const cardPurchase = await call(
    createTransaction,
    transactionRequest({
      title: "Hotel",
      amount: 500,
      type: "expense",
      category: "Travel",
      date: "2026-12-03",
      accountId: card._id,
    })
  );
  assert.equal(bankExpense.statusCode, 201);
  assert.equal(cardPurchase.statusCode, 201);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 750);
  assert.equal(accounts.find((item) => item._id === card._id).balance, 500);

  const ownAccountTransfer = await call(
    createTransaction,
    transactionRequest({
      title: "Move to savings",
      amount: 100,
      type: "transfer",
      category: "Transfer",
      date: "2026-12-03",
      accountId: bank._id,
      transferAccountId: savings._id,
    })
  );
  assert.equal(ownAccountTransfer.statusCode, 201);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 650);
  assert.equal(accounts.find((item) => item._id === savings._id).balance, 100);

  const overLimitPurchase = await call(
    createTransaction,
    transactionRequest({
      title: "Over limit",
      amount: 101,
      type: "expense",
      category: "Travel",
      date: "2026-12-04",
      accountId: card._id,
    })
  );
  assert.equal(overLimitPurchase.statusCode, 400);
  assert.match(overLimitPurchase.body.message, /available credit/i);

  const foreignAccountUse = await call(
    createTransaction,
    transactionRequest({
      title: "Foreign account",
      amount: 10,
      type: "expense",
      category: "Other",
      date: "2026-12-05",
      accountId: foreignAccount.body.account._id,
    })
  );
  assert.equal(foreignAccountUse.statusCode, 404);

  const cardPayment = await call(
    createTransaction,
    transactionRequest({
      title: "Card bill payment",
      amount: 200,
      type: "transfer",
      category: "Transfer",
      date: "2026-12-06",
      accountId: bank._id,
      transferAccountId: card._id,
    })
  );
  assert.equal(cardPayment.statusCode, 201);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 450);
  assert.equal(accounts.find((item) => item._id === card._id).balance, 300);
  assert.equal(cardPayment.body.transaction.type, "transfer");

  const totals = require("../services/financialSummary").calculateFinancialSummary(
    transactions,
    [],
    accounts.filter((account) => account.userId === userId)
  );
  assert.equal(totals.totalIncome, 1000);
  assert.equal(totals.totalExpenses, 750);
  assert.equal(totals.availableBalance, 550);
  assert.equal(totals.totalSavings, 100);
  assert.equal(totals.totalCreditCardOutstanding, 300);
  assert.equal(totals.totalAvailableCredit, 300);
  assert.equal(totals.netWorth, 250);

  const updatedPurchase = await call(updateTransaction, {
    userId,
    params: { id: cardPurchase.body.transaction._id },
    body: {
      title: "Hotel",
      amount: 450,
      type: "expense",
      category: "Travel",
      date: "2026-12-03",
      accountId: card._id,
    },
  });
  assert.equal(updatedPurchase.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === card._id).balance, 250);

  const updatedBankExpense = await call(updateTransaction, {
    userId,
    params: { id: bankExpense.body.transaction._id },
    body: {
      title: "Groceries",
      amount: 300,
      type: "expense",
      category: "Food",
      date: "2026-12-02",
      accountId: bank._id,
    },
  });
  assert.equal(updatedBankExpense.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 400);

  const deleteCardPurchaseBeforePayment = await call(deleteTransaction, {
    userId,
    params: { id: cardPurchase.body.transaction._id },
  });
  assert.equal(deleteCardPurchaseBeforePayment.statusCode, 400);

  const deleteBankExpense = await call(deleteTransaction, {
    userId,
    params: { id: bankExpense.body.transaction._id },
  });
  assert.equal(deleteBankExpense.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 700);

  const deletePayment = await call(deleteTransaction, {
    userId,
    params: { id: cardPayment.body.transaction._id },
  });
  assert.equal(deletePayment.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 900);
  assert.equal(accounts.find((item) => item._id === card._id).balance, 450);

  const deleteInternalTransfer = await call(deleteTransaction, {
    userId,
    params: { id: ownAccountTransfer.body.transaction._id },
  });
  assert.equal(deleteInternalTransfer.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === bank._id).balance, 1000);
  assert.equal(accounts.find((item) => item._id === savings._id).balance, 0);

  const deleteCardPurchase = await call(deleteTransaction, {
    userId,
    params: { id: cardPurchase.body.transaction._id },
  });
  assert.equal(deleteCardPurchase.statusCode, 200);
  assert.equal(accounts.find((item) => item._id === card._id).balance, 0);
});

test("account settings and archive actions are owner-scoped and persisted", async () => {
  accounts.length = 0;
  transactions.length = 0;
  overallBalanceTarget = 0;

  const created = await call(
    createAccount,
    accountRequest({
      name: "Savings",
      type: "savings",
      balance: 8000,
      targetBalance: 10000,
      usageLimit: 1000,
    })
  );
  assert.equal(created.statusCode, 201);

  const updated = await call(updateAccount, {
    userId,
    params: { id: created.body.account._id },
    body: {
      name: "Emergency savings",
      type: "savings",
      balance: 8200,
      targetBalance: 12000,
      usageLimit: 1500,
    },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.account.balance, 8200);
  assert.equal(updated.body.account.targetBalance, 12000);

  const foreignUpdate = await call(updateAccount, {
    userId: otherUserId,
    params: { id: created.body.account._id },
    body: { name: "Stolen", type: "savings", balance: 0 },
  });
  assert.equal(foreignUpdate.statusCode, 404);

  const beforeArchive = await call(getAccounts, { userId });
  assert.equal(beforeArchive.body.accounts.length, 1);
  assert.equal(beforeArchive.body.summary.totalSavings, 8200);

  const targetUpdate = await call(updateOverallBalanceTarget, {
    userId,
    body: { target: 12000 },
  });
  assert.equal(targetUpdate.statusCode, 200);
  assert.equal(targetUpdate.body.overallBalanceTarget, 12000);

  const archived = await call(archiveAccount, {
    userId,
    params: { id: created.body.account._id },
  });
  assert.equal(archived.statusCode, 200);
  assert.equal(accounts[0].isArchived, true);

  const afterArchive = await call(getAccounts, { userId });
  assert.equal(afterArchive.body.accounts.length, 1);
  assert.equal(afterArchive.body.accounts[0].isArchived, true);
  assert.equal(afterArchive.body.summary.totalSavings, 8200);
});
