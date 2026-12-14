const mongoose = require("mongoose");
const Account = require("../models/Account");
const {
  attachSession,
  FinancialWriteError,
  toCents,
} = require("./financialSummary");

async function loadAccount(userId, accountId, session, requireActive) {
  if (!mongoose.isValidObjectId(accountId)) {
    throw new FinancialWriteError(400, "Please select a valid account.");
  }

  let query = Account.findOne({
    _id: accountId,
    userId,
  });
  query = attachSession(query, session);

  const account = await query;
  if (!account) {
    throw new FinancialWriteError(404, "Account not found.");
  }
  if (requireActive && account.isArchived) {
    throw new FinancialWriteError(
      400,
      "Archived accounts cannot receive new transactions."
    );
  }

  return account;
}

async function getTransactionEffects(
  userId,
  transaction,
  session,
  requireActive
) {
  const accounts = new Map();
  const effects = new Map();

  if (!transaction) return { accounts, effects };

  const load = async (accountId) => {
    const key = String(accountId);
    if (!accounts.has(key)) {
      accounts.set(
        key,
        await loadAccount(userId, accountId, session, requireActive)
      );
    }
    return accounts.get(key);
  };

  const amount = toCents(transaction.amount);
  if (transaction.type === "transfer") {
    if (
      !transaction.accountId ||
      !transaction.transferAccountId ||
      String(transaction.accountId) === String(transaction.transferAccountId)
    ) {
      throw new FinancialWriteError(
        400,
        "Choose two different accounts for a transfer."
      );
    }

    const source = await load(transaction.accountId);
    const destination = await load(transaction.transferAccountId);
    if (source.type === "credit_card") {
      throw new FinancialWriteError(
        400,
        "Credit cards cannot be used as transfer source accounts."
      );
    }

    effects.set(String(source._id), -amount);
    effects.set(
      String(destination._id),
      destination.type === "credit_card" ? -amount : amount
    );
    return { accounts, effects };
  }

  if (!transaction.accountId) return { accounts, effects };

  const account = await load(transaction.accountId);
  if (transaction.type === "income" && account.type === "credit_card") {
    throw new FinancialWriteError(
      400,
      "Income cannot be deposited into a credit card account."
    );
  }

  const effect =
    transaction.type === "income"
      ? amount
      : account.type === "credit_card"
        ? amount
        : -amount;
  effects.set(String(account._id), effect);
  return { accounts, effects };
}

async function applyTransactionAccountChanges(
  userId,
  previousTransaction,
  nextTransaction,
  session
) {
  const previous = await getTransactionEffects(
    userId,
    previousTransaction,
    session,
    false
  );
  const next = await getTransactionEffects(
    userId,
    nextTransaction,
    session,
    false
  );
  for (const accountId of next.effects.keys()) {
    const account = next.accounts.get(accountId);
    if (account.isArchived && !previous.effects.has(accountId)) {
      throw new FinancialWriteError(
        400,
        "Archived accounts cannot receive new transactions."
      );
    }
  }
  const accountIds = new Set([
    ...previous.effects.keys(),
    ...next.effects.keys(),
  ]);
  const updatedAccounts = [];

  for (const accountId of accountIds) {
    const account =
      next.accounts.get(accountId) || previous.accounts.get(accountId);
    const change =
      (next.effects.get(accountId) || 0) -
      (previous.effects.get(accountId) || 0);
    const nextBalance = toCents(account.balance) + change;

    if (nextBalance < 0) {
      throw new FinancialWriteError(
        400,
        `Insufficient funds in ${account.name}. Available balance: ₹${(
          toCents(account.balance) / 100
        ).toLocaleString("en-IN", { maximumFractionDigits: 2 })}.`
      );
    }

    if (
      account.type === "credit_card" &&
      nextBalance > toCents(account.creditLimit)
    ) {
      throw new FinancialWriteError(
        400,
        `This transaction exceeds the available credit on ${account.name}.`
      );
    }

    account.balance = nextBalance / 100;
    await account.save({ session });
    updatedAccounts.push(account.toObject());
  }

  return updatedAccounts;
}

module.exports = {
  applyTransactionAccountChanges,
};
