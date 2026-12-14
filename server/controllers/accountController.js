const mongoose = require("mongoose");
const Account = require("../models/Account");
const Transaction = require("../models/Transaction");
const User = require("../models/User");
const {
  attachSession,
  createFinancialDocument,
  FinancialWriteError,
  getFinancialSummary,
  toCents,
  withFinancialWrite,
} = require("../services/financialSummary");

const ACCOUNT_TYPES = [
  "bank",
  "cash",
  "wallet",
  "credit_card",
  "savings",
  "other",
];

function parseNonNegativeAmount(value, fieldName, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw new FinancialWriteError(400, `${fieldName} is required.`);
    }
    return undefined;
  }

  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new FinancialWriteError(
      400,
      `${fieldName} must be a non-negative amount.`
    );
  }

  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function parseAccountDetails(body, existingAccount) {
  const name = body.name === undefined ? existingAccount?.name : body.name;
  const type = body.type === undefined ? existingAccount?.type : body.type;

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 80 ||
    !ACCOUNT_TYPES.includes(type)
  ) {
    throw new FinancialWriteError(
      400,
      "Provide a valid account name and type."
    );
  }
  if (existingAccount && type !== existingAccount.type) {
    throw new FinancialWriteError(
      400,
      "An account type cannot be changed after creation."
    );
  }

  const balance = parseNonNegativeAmount(
    body.balance,
    "Current balance",
    !existingAccount
  );
  const creditLimit = parseNonNegativeAmount(
    body.creditLimit,
    "Credit limit",
    type === "credit_card" && !existingAccount
  );
  const targetBalance = parseNonNegativeAmount(
    body.targetBalance,
    "Target balance"
  );
  const usageLimit = parseNonNegativeAmount(body.usageLimit, "Spending limit");
  const hasTargetBalance = Object.prototype.hasOwnProperty.call(
    body,
    "targetBalance"
  );
  const hasUsageLimit = Object.prototype.hasOwnProperty.call(
    body,
    "usageLimit"
  );
  const nextBalance = balance ?? existingAccount?.balance ?? 0;

  if (
    type === "credit_card" &&
    (!creditLimit && !existingAccount?.creditLimit)
  ) {
    throw new FinancialWriteError(
      400,
      "A credit card must have a credit limit greater than zero."
    );
  }

  const nextCreditLimit = creditLimit ?? existingAccount?.creditLimit;
  if (
    type === "credit_card" &&
    (nextCreditLimit <= 0 || nextBalance > nextCreditLimit)
  ) {
    throw new FinancialWriteError(
      400,
      "The credit limit must be greater than or equal to the current balance."
    );
  }

  if (targetBalance === 0 || usageLimit === 0) {
    throw new FinancialWriteError(
      400,
      "Targets and spending limits must be greater than zero when provided."
    );
  }

  const resolvedTargetBalance =
    targetBalance !== undefined
      ? targetBalance
      : hasTargetBalance
        ? undefined
        : existingAccount?.targetBalance;
  const resolvedUsageLimit =
    usageLimit !== undefined
      ? usageLimit
      : hasUsageLimit
        ? undefined
        : existingAccount?.usageLimit;

  return {
    name: name.trim(),
    type,
    ...(balance !== undefined ? { balance } : {}),
    ...(type === "credit_card"
      ? { creditLimit: nextCreditLimit }
      : { creditLimit: undefined }),
    targetBalance: resolvedTargetBalance,
    usageLimit: resolvedUsageLimit,
  };
}

function respondWithError(res, error, fallbackMessage) {
  console.error(`${fallbackMessage}:`, error.message);
  if (error instanceof FinancialWriteError) {
    return res.status(error.statusCode).json({ message: error.message });
  }
  if (error.name === "ValidationError" || error.name === "CastError") {
    return res
      .status(400)
      .json({ message: "Please provide valid account details." });
  }
  return res.status(500).json({ message: fallbackMessage });
}

const getAccounts = async (req, res) => {
  try {
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );
    const monthEnd = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
    );
    const [accounts, currentMonthExpenses, summary, user] = await Promise.all([
      Account.find({ userId: req.userId }).sort({ type: 1, name: 1 }),
      Transaction.find({
        userId: req.userId,
        type: "expense",
        date: { $gte: monthStart, $lt: monthEnd },
        accountId: { $exists: true },
      }).select("accountId amount"),
      getFinancialSummary(req.userId),
      User.findById(req.userId).select("overallBalanceTarget"),
    ]);

    const spentByAccount = new Map();
    currentMonthExpenses.forEach((transaction) => {
      const key = String(transaction.accountId);
      spentByAccount.set(
        key,
        (spentByAccount.get(key) || 0) + toCents(transaction.amount)
      );
    });

    return res.status(200).json({
      accounts: accounts.map((account) => ({
        ...account.toObject(),
        spentThisMonth: (spentByAccount.get(String(account._id)) || 0) / 100,
      })),
      summary,
      overallBalanceTarget: user?.overallBalanceTarget || 0,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to fetch accounts.");
  }
};

const createAccount = async (req, res) => {
  try {
    const details = parseAccountDetails(req.body || {});
    const account = await withFinancialWrite(req.userId, (session) =>
      createFinancialDocument(
        Account,
        { userId: req.userId, ...details },
        session
      )
    );

    return res.status(201).json({
      message: "Account created successfully.",
      account,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to create account.");
  }
};

const updateAccount = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid account ID." });
    }

    const account = await withFinancialWrite(req.userId, async (session) => {
      let existingQuery = Account.findOne({
        _id: req.params.id,
        userId: req.userId,
        isArchived: false,
      });
      existingQuery = attachSession(existingQuery, session);
      const existingAccount = await existingQuery;
      if (!existingAccount) {
        throw new FinancialWriteError(404, "Account not found.");
      }

      const details = parseAccountDetails(req.body || {}, existingAccount);
      Object.assign(existingAccount, details);
      await existingAccount.save({ session });
      return existingAccount;
    });

    return res.status(200).json({
      message: "Account updated successfully.",
      account,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to update account.");
  }
};

const archiveAccount = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid account ID." });
    }

    await withFinancialWrite(req.userId, async (session) => {
      let accountQuery = Account.findOne({
        _id: req.params.id,
        userId: req.userId,
        isArchived: false,
      });
      accountQuery = attachSession(accountQuery, session);
      const account = await accountQuery;
      if (!account) {
        throw new FinancialWriteError(404, "Account not found.");
      }

      account.isArchived = true;
      await account.save({ session });
    });

    return res.status(200).json({
      message:
        "Account archived. Its balance remains included in your financial totals.",
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to archive account.");
  }
};

const getAccountTransactions = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid account ID." });
    }

    const account = await Account.findOne({
      _id: req.params.id,
      userId: req.userId,
    }).select("_id");
    if (!account) {
      return res.status(404).json({ message: "Account not found." });
    }

    const transactions = await Transaction.find({
      userId: req.userId,
      $or: [
        { accountId: account._id },
        { transferAccountId: account._id },
      ],
    }).sort({ date: -1, createdAt: -1 });

    return res.status(200).json({ transactions });
  } catch (error) {
    return respondWithError(res, error, "Unable to fetch account activity.");
  }
};

const updateOverallBalanceTarget = async (req, res) => {
  try {
    const target = parseNonNegativeAmount(
      req.body?.target,
      "Overall balance target",
      true
    );
    await withFinancialWrite(req.userId, async (session) => {
      const result = await User.updateOne(
        { _id: req.userId },
        { $set: { overallBalanceTarget: target } },
        { session, runValidators: true }
      );
      if (result.matchedCount === 0) {
        throw new FinancialWriteError(404, "User not found.");
      }
    });

    return res.status(200).json({
      message: "Overall balance target updated.",
      overallBalanceTarget: target,
    });
  } catch (error) {
    return respondWithError(
      res,
      error,
      "Unable to update overall balance target."
    );
  }
};

module.exports = {
  archiveAccount,
  createAccount,
  getAccountTransactions,
  getAccounts,
  updateAccount,
  updateOverallBalanceTarget,
};
