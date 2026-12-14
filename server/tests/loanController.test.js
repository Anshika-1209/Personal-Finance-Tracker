const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Account = require("../models/Account");
const Loan = require("../models/Loan");
const Transaction = require("../models/Transaction");
const User = require("../models/User");
const {
  createLoan,
  getLoans,
  recordRepayment,
} = require("../controllers/loanController");
const { createTransaction } = require("../controllers/transactionController");

const originalMethods = {
  loanCreate: Loan.create,
  loanFind: Loan.find,
  loanFindOne: Loan.findOne,
  loanFindOneAndUpdate: Loan.findOneAndUpdate,
  transactionCreate: Transaction.create,
  transactionFind: Transaction.find,
  accountFind: Account.find,
  userUpdateOne: User.updateOne,
  startSession: mongoose.startSession,
};

const loans = [];
const transactions = [];

Loan.create = async (input) => {
  const details = Array.isArray(input) ? input[0] : input;
  const loan = {
    ...details,
    _id: new mongoose.Types.ObjectId().toString(),
    repayments: [],
  };
  loans.push(loan);
  return Array.isArray(input) ? [loan] : loan;
};

Loan.find = (query) => ({
  sort: async () => loans.filter((loan) => loan.userId === query.userId),
});

Loan.findOne = async (query) =>
  loans.find(
    (loan) =>
      loan._id === query._id && loan.userId === query.userId
  ) || null;

Loan.findOneAndUpdate = async (query, changes) => {
  const loan = loans.find(
    (item) => item._id === query._id && item.userId === query.userId
  );
  if (!loan) return null;

  loan.repayments.push(changes.$push.repayments);
  return loan;
};

Transaction.create = async (input) => {
  const details = Array.isArray(input) ? input[0] : input;
  const transaction = {
    ...details,
    _id: new mongoose.Types.ObjectId().toString(),
  };
  transactions.push(transaction);
  return Array.isArray(input) ? [transaction] : transaction;
};

Transaction.find = (query) => ({
  sort: async () =>
    transactions.filter(
      (transaction) =>
        transaction.userId === query.userId &&
        (!query._id || transaction._id !== query._id.$ne)
    ),
});

Account.find = () => ({
  sort: async () => [],
});

User.updateOne = async () => ({ matchedCount: 1 });
mongoose.startSession = async () => ({
  withTransaction: async (operation) => operation(),
  endSession: async () => {},
});

after(() => {
  Loan.create = originalMethods.loanCreate;
  Loan.find = originalMethods.loanFind;
  Loan.findOne = originalMethods.loanFindOne;
  Loan.findOneAndUpdate = originalMethods.loanFindOneAndUpdate;
  Transaction.create = originalMethods.transactionCreate;
  Transaction.find = originalMethods.transactionFind;
  Account.find = originalMethods.accountFind;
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

function loanRequest(userId, direction, amount, counterpartyName = "Alex") {
  return {
    userId,
    body: {
      direction,
      counterpartyName,
      amount,
      date: "2026-05-01",
      dueDate: "2026-06-01",
      interestRate: 4.5,
      note: "Test loan",
    },
  };
}

test("loan cash flows, repayments, and insufficient balance stay accurate and owner-scoped", async () => {
  loans.length = 0;
  transactions.length = 0;

  const userId = new mongoose.Types.ObjectId().toString();
  const otherUserId = new mongoose.Types.ObjectId().toString();
  transactions.push({
    userId,
    title: "Test income",
    amount: 200,
    type: "income",
    date: new Date("2026-05-01"),
  });

  const unaffordableExpense = await call(createTransaction, {
    userId,
    body: {
      title: "Too expensive",
      amount: 201,
      type: "expense",
      category: "Other",
      date: "2026-05-01",
    },
  });
  assert.equal(unaffordableExpense.statusCode, 400);
  assert.match(
    unaffordableExpense.body.message,
    /only have ₹200 available/i
  );

  const lent = await call(
    createLoan,
    loanRequest(userId, "lent", 150, "Sam")
  );
  assert.equal(lent.statusCode, 201);
  assert.equal(lent.body.loan.outstanding, 150);

  const excessiveLent = await call(
    createLoan,
    loanRequest(userId, "lent", 100, "Taylor")
  );
  assert.equal(excessiveLent.statusCode, 400);
  assert.match(excessiveLent.body.message, /only have ₹50 available/i);

  const lentRepayment = await call(recordRepayment, {
    userId,
    params: { id: lent.body.loan._id },
    body: { amount: 40, date: "2026-05-15" },
  });
  assert.equal(lentRepayment.statusCode, 200);
  assert.equal(lentRepayment.body.loan.outstanding, 110);
  assert.equal(lentRepayment.body.loan.status, "partial");

  const borrowed = await call(
    createLoan,
    loanRequest(userId, "borrowed", 100, "Jordan")
  );
  assert.equal(borrowed.statusCode, 201);

  const expense = await call(createTransaction, {
    userId,
    body: {
      title: "Test expense",
      amount: 180,
      type: "expense",
      category: "Other",
      date: "2026-05-16",
    },
  });
  assert.equal(expense.statusCode, 201);

  const unaffordableRepayment = await call(recordRepayment, {
    userId,
    params: { id: borrowed.body.loan._id },
    body: { amount: 15, date: "2026-05-17" },
  });
  assert.equal(unaffordableRepayment.statusCode, 400);
  assert.match(
    unaffordableRepayment.body.message,
    /only have ₹10 available/i
  );

  const affordableRepayment = await call(recordRepayment, {
    userId,
    params: { id: borrowed.body.loan._id },
    body: { amount: 10, date: "2026-05-17" },
  });
  assert.equal(affordableRepayment.statusCode, 200);
  assert.equal(affordableRepayment.body.loan.outstanding, 90);

  const ownerLoans = await call(getLoans, { userId });
  const foreignLoans = await call(getLoans, { userId: otherUserId });
  assert.equal(ownerLoans.body.loans.length, 2);
  assert.equal(foreignLoans.body.loans.length, 0);

  const foreignRepayment = await call(recordRepayment, {
    userId: otherUserId,
    params: { id: borrowed.body.loan._id },
    body: { amount: 1, date: "2026-05-18" },
  });
  assert.equal(foreignRepayment.statusCode, 404);
});
