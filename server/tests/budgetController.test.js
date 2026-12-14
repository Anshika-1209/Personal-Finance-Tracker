const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const mongoose = require("mongoose");
const Budget = require("../models/Budget");
const {
  createOrUpdateBudget,
  deleteBudget,
} = require("../controllers/budgetController");

const originalMethods = {
  findOneAndUpdate: Budget.findOneAndUpdate,
  findOneAndDelete: Budget.findOneAndDelete,
};

let savedBudget;
let savedQuery;

Budget.findOneAndUpdate = async (query, update, options) => {
  savedQuery = query;
  savedBudget = {
    _id: new mongoose.Types.ObjectId().toString(),
    ...query,
    ...update.$set,
  };
  assert.equal(options.returnDocument, "after");
  return savedBudget;
};

Budget.findOneAndDelete = async (query) => {
  if (
    savedBudget &&
    savedBudget._id === query._id &&
    savedBudget.userId === query.userId
  ) {
    return savedBudget;
  }
  return null;
};

after(() => {
  Budget.findOneAndUpdate = originalMethods.findOneAndUpdate;
  Budget.findOneAndDelete = originalMethods.findOneAndDelete;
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

test("budget limits validate month and amount and stay owner-scoped", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const otherUserId = new mongoose.Types.ObjectId().toString();

  const invalidMonth = await call(createOrUpdateBudget, {
    userId,
    body: { category: "Food", amount: 100, month: "2026-99" },
  });
  assert.equal(invalidMonth.statusCode, 400);

  const invalidAmount = await call(createOrUpdateBudget, {
    userId,
    body: { category: "Food", amount: 0.99, month: "2026-05" },
  });
  assert.equal(invalidAmount.statusCode, 400);

  const created = await call(createOrUpdateBudget, {
    userId,
    body: { category: "Food", amount: 1000, month: "2026-05" },
  });
  assert.equal(created.statusCode, 200);
  assert.equal(savedQuery.userId, userId);
  assert.equal(savedQuery.category, "Food");
  assert.equal(savedQuery.month, "2026-05");
  assert.equal(created.body.budget.amount, 1000);

  const foreignDelete = await call(deleteBudget, {
    userId: otherUserId,
    params: { id: savedBudget._id },
  });
  assert.equal(foreignDelete.statusCode, 404);

  const ownerDelete = await call(deleteBudget, {
    userId,
    params: { id: savedBudget._id },
  });
  assert.equal(ownerDelete.statusCode, 200);
});
