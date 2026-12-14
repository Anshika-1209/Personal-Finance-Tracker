const mongoose = require("mongoose");
const Account = require("../models/Account");
const Loan = require("../models/Loan");
const Transaction = require("../models/Transaction");
const User = require("../models/User");

class FinancialWriteError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "FinancialWriteError";
    this.statusCode = statusCode;
  }
}

function toCents(amount) {
  const numericAmount = Number(amount);
  return Number.isFinite(numericAmount)
    ? Math.round((numericAmount + Number.EPSILON) * 100)
    : 0;
}

function fromCents(amount) {
  return amount / 100;
}

function attachSession(query, session) {
  return session && query && typeof query.session === "function"
    ? query.session(session)
    : query;
}

async function createFinancialDocument(Model, details, session) {
  const [document] = await Model.create([details], { session });
  return document;
}

async function withFinancialWrite(userId, operation) {
  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      const accountUpdate = await User.updateOne(
        { _id: userId },
        { $inc: { financialRevision: 1 } },
        { session }
      );

      if (accountUpdate.matchedCount === 0) {
        throw new FinancialWriteError(404, "User not found.");
      }

      result = await operation(session);
    });

    return result;
  } finally {
    await session.endSession();
  }
}

function calculateFinancialSummary(transactions, loans, accounts = []) {
  const totals = transactions.reduce(
    (result, transaction) => {
      const amount = toCents(transaction.amount);
      if (transaction.type === "income") result.income += amount;
      if (transaction.type === "expense") result.expenses += amount;
      return result;
    },
    { income: 0, expenses: 0 }
  );

  const legacyTransactionNet = transactions.reduce((total, transaction) => {
    if (transaction.accountId || transaction.type === "transfer") return total;
    const amount = toCents(transaction.amount);
    return total + (transaction.type === "income" ? amount : -amount);
  }, 0);

  const accountTotals = accounts.reduce(
    (result, account) => {
      const balance = toCents(account.balance);
      if (account.type === "bank") result.bank += balance;
      if (account.type === "cash" || account.type === "wallet") {
        result.cash += balance;
      }
      if (account.type === "savings") result.savings += balance;
      if (account.type === "credit_card") {
        result.creditCardOutstanding += balance;
        result.availableCredit += Math.max(
          0,
          toCents(account.creditLimit) - balance
        );
      }
      if (account.type === "other") result.other += balance;
      return result;
    },
    {
      bank: 0,
      cash: 0,
      savings: 0,
      other: 0,
      creditCardOutstanding: 0,
      availableCredit: 0,
    }
  );

  const loanTotals = loans.reduce((result, loan) => {
    const principal = toCents(loan.amount);
    const repaid = Math.min(
      principal,
      (loan.repayments || []).reduce(
        (sum, repayment) => sum + toCents(repayment.amount),
        0
      )
    );
    const outstanding = principal - repaid;

    if (loan.direction === "borrowed") {
      result.cashFlow += outstanding;
      result.borrowed += outstanding;
    } else {
      result.cashFlow -= outstanding;
      result.lent += outstanding;
    }
    return result;
  }, { cashFlow: 0, borrowed: 0, lent: 0 });
  const loanCashFlow = loanTotals.cashFlow;

  return {
    totalIncome: fromCents(totals.income),
    totalExpenses: fromCents(totals.expenses),
    transactionBalance: fromCents(totals.income - totals.expenses),
    loanCashFlow: fromCents(loanCashFlow),
    totalBankBalance: fromCents(accountTotals.bank),
    totalCashAvailable: fromCents(accountTotals.cash),
    totalSavings: fromCents(accountTotals.savings),
    totalOtherBalances: fromCents(accountTotals.other),
    totalCreditCardOutstanding: fromCents(
      accountTotals.creditCardOutstanding
    ),
    totalAvailableCredit: fromCents(accountTotals.availableCredit),
    totalOwedByUser: fromCents(loanTotals.borrowed),
    totalOwedToUser: fromCents(loanTotals.lent),
    totalOwnedBalance: fromCents(
      accountTotals.bank +
        accountTotals.cash +
        accountTotals.savings +
        accountTotals.other +
        legacyTransactionNet
    ),
    availableBalance: fromCents(
      accountTotals.bank +
        accountTotals.cash +
        accountTotals.savings +
        accountTotals.other +
        legacyTransactionNet +
        loanCashFlow
    ),
    netWorth: fromCents(
      accountTotals.bank +
        accountTotals.cash +
        accountTotals.savings +
        accountTotals.other +
        legacyTransactionNet +
        loanCashFlow -
        accountTotals.creditCardOutstanding -
        loanTotals.borrowed +
        loanTotals.lent
    ),
  };
}

async function getFinancialSummary(userId, options = {}) {
  const transactionQuery = { userId };
  if (options.excludeTransactionId) {
    transactionQuery._id = { $ne: options.excludeTransactionId };
  }

  let transactionQueryResult = Transaction.find(transactionQuery);
  let loanQueryResult = Loan.find({ userId });
  let accountQueryResult = Account.find({ userId });
  transactionQueryResult = attachSession(
    transactionQueryResult,
    options.session
  );
  loanQueryResult = attachSession(loanQueryResult, options.session);
  accountQueryResult = attachSession(accountQueryResult, options.session);

  const [transactions, loans, accounts] = await Promise.all([
    transactionQueryResult.sort({ createdAt: 1 }),
    loanQueryResult.sort({ date: 1 }),
    accountQueryResult.sort({ createdAt: 1 }),
  ]);

  return calculateFinancialSummary(transactions, loans, accounts);
}

module.exports = {
  attachSession,
  calculateFinancialSummary,
  createFinancialDocument,
  FinancialWriteError,
  getFinancialSummary,
  toCents,
  withFinancialWrite,
};
