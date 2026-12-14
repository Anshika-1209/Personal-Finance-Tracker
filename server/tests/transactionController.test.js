const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Account = require("../models/Account");
const Loan = require("../models/Loan");
const Transaction = require("../models/Transaction");
const User = require("../models/User");
const {
  createTransaction,
  getTransactions,
  updateTransaction,
  deleteTransaction,
} = require("../controllers/transactionController");

const originalMethods = {
  create: Transaction.create,
  find: Transaction.find,
  findOne: Transaction.findOne,
  findOneAndUpdate: Transaction.findOneAndUpdate,
  findOneAndDelete: Transaction.findOneAndDelete,
  deleteOne: Transaction.deleteOne,
  loanFind: Loan.find,
  accountFind: Account.find,
  userUpdateOne: User.updateOne,
  startSession: mongoose.startSession,
};

const records = [];
const loans = [];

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

Transaction.create = async (input) => {
  const details = Array.isArray(input) ? input[0] : input;
  const record = decorateDocument({
    ...details,
    _id: new mongoose.Types.ObjectId().toString(),
  });
  records.push(record);
  return Array.isArray(input) ? [record] : record;
};

Transaction.find = (query) => ({
  sort: async () =>
    records
      .filter(
        (record) =>
          record.userId === query.userId &&
          (!query._id || record._id !== query._id.$ne)
      )
      .sort((first, second) => new Date(second.date) - new Date(first.date)),
});

Transaction.findOne = async (query) =>
  records.find(
    (record) =>
      record._id === query._id && record.userId === query.userId
  ) || null;

Transaction.findOneAndUpdate = async (query, changes) => {
  const record = records.find(
    (item) => item._id === query._id && item.userId === query.userId
  );

  if (!record) return null;
  Object.assign(record, changes);
  return record;
};

Transaction.findOneAndDelete = async (query) => {
  const index = records.findIndex(
    (record) =>
      record._id === query._id && record.userId === query.userId
  );

  if (index < 0) return null;
  return records.splice(index, 1)[0];
};

Transaction.deleteOne = async (query) => {
  const index = records.findIndex(
    (record) =>
      record._id === String(query._id) && record.userId === query.userId
  );
  if (index >= 0) records.splice(index, 1);
  return { deletedCount: index >= 0 ? 1 : 0 };
};

Loan.find = (query) => ({
  sort: async () =>
    loans.filter((loan) => loan.userId === query.userId),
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
  Transaction.create = originalMethods.create;
  Transaction.find = originalMethods.find;
  Transaction.findOne = originalMethods.findOne;
  Transaction.findOneAndUpdate = originalMethods.findOneAndUpdate;
  Transaction.findOneAndDelete = originalMethods.findOneAndDelete;
  Transaction.deleteOne = originalMethods.deleteOne;
  Loan.find = originalMethods.loanFind;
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

test("transaction CRUD persists details, refreshes totals, and scopes by owner", async () => {
  records.length = 0;
  loans.length = 0;

  const incomeResponse = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Pay day",
      amount: 2500,
      type: "income",
      category: "Salary",
      date: "2026-12-01",
      paymentMethod: "Bank Transfer",
      note: "Monthly pay",
    },
  });
  assert.equal(incomeResponse.statusCode, 201);
  assert.equal(incomeResponse.body.transaction.userId, "user-a");
  assert.equal(incomeResponse.body.transaction.paymentMethod, "Bank Transfer");
  assert.equal(incomeResponse.body.transaction.note, "Monthly pay");

  const expenseResponse = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Lunch",
      amount: 50,
      type: "expense",
      category: "Food",
      date: "2026-12-02",
      paymentMethod: "UPI",
      note: "Team lunch",
    },
  });
  assert.equal(expenseResponse.statusCode, 201);

  const ownerList = await call(getTransactions, { userId: "user-a" });
  const otherUserList = await call(getTransactions, { userId: "user-b" });
  assert.equal(ownerList.body.transactions.length, 2);
  assert.equal(otherUserList.body.transactions.length, 0);

  const expenseId = expenseResponse.body.transaction._id;
  const updateResponse = await call(updateTransaction, {
    userId: "user-a",
    params: { id: expenseId },
    body: {
      title: "Lunch",
      amount: 80,
      type: "expense",
      category: "Food",
      date: "2026-12-03",
      paymentMethod: "Card",
      note: "Updated lunch details",
    },
  });
  assert.equal(updateResponse.statusCode, 200);
  assert.equal(updateResponse.body.transaction.amount, 80);
  assert.equal(updateResponse.body.transaction.paymentMethod, "Card");
  assert.equal(updateResponse.body.transaction.note, "Updated lunch details");

  const foreignUpdate = await call(updateTransaction, {
    userId: "user-b",
    params: { id: expenseId },
    body: {
      title: "Lunch",
      amount: 1,
      type: "expense",
      category: "Food",
      date: "2026-12-03",
    },
  });
  assert.equal(foreignUpdate.statusCode, 404);

  const updatedList = await call(getTransactions, { userId: "user-a" });
  const totalsBeforeDelete = updatedList.body.transactions.reduce(
    (totals, transaction) => {
      totals[transaction.type] += transaction.amount;
      return totals;
    },
    { income: 0, expense: 0 }
  );
  assert.deepEqual(totalsBeforeDelete, { income: 2500, expense: 80 });

  const foreignDelete = await call(deleteTransaction, {
    userId: "user-b",
    params: { id: expenseId },
  });
  assert.equal(foreignDelete.statusCode, 404);

  const deleteResponse = await call(deleteTransaction, {
    userId: "user-a",
    params: { id: expenseId },
  });
  assert.equal(deleteResponse.statusCode, 200);

  const remainingList = await call(getTransactions, { userId: "user-a" });
  const totalsAfterDelete = remainingList.body.transactions.reduce(
    (totals, transaction) => {
      totals[transaction.type] += transaction.amount;
      return totals;
    },
    { income: 0, expense: 0 }
  );
  assert.deepEqual(totalsAfterDelete, { income: 2500, expense: 0 });
});

test("transaction creation rejects invalid amount and payment method", async () => {
  records.length = 0;
  loans.length = 0;

  const invalidAmount = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Invalid",
      amount: 0,
      type: "expense",
      category: "Food",
    },
  });
  assert.equal(invalidAmount.statusCode, 400);

  const invalidMethod = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Invalid",
      amount: 10,
      type: "expense",
      category: "Food",
      paymentMethod: "Unsupported",
    },
  });
  assert.equal(invalidMethod.statusCode, 400);

  const removedMethod = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Removed payment method",
      amount: 10,
      type: "expense",
      category: "Food",
      paymentMethod: "Other",
    },
  });
  assert.equal(removedMethod.statusCode, 400);

  const invalidDate = await call(createTransaction, {
    userId: "user-a",
    body: {
      title: "Invalid",
      amount: 10,
      type: "expense",
      category: "Food",
      date: "2026-02-31",
    },
  });
  assert.equal(invalidDate.statusCode, 400);
  assert.equal(records.length, 0);
});
