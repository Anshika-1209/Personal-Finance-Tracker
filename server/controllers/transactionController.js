const Transaction = require("../models/Transaction");
const mongoose = require("mongoose");
const {
  createFinancialDocument,
  FinancialWriteError,
  getFinancialSummary,
  toCents,
  withFinancialWrite,
} = require("../services/financialSummary");
const { applyTransactionAccountChanges } = require("../services/accountLedger");

const PAYMENT_METHODS = ["Cash", "Card", "Bank Transfer", "UPI"];

function formatAmount(amount) {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(Math.max(0, amount));
}

function insufficientBalanceError(availableBalance) {
  return new FinancialWriteError(
    400,
    `Insufficient balance. You only have ₹${formatAmount(
      availableBalance
    )} available.`
  );
}

function isValidDate(date) {
  if (date === undefined || date === null) return true;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(date)
  ) {
    return false;
  }

  const datePart = date.slice(0, 10);
  const calendarDate = new Date(`${datePart}T00:00:00.000Z`);
  const parsedDate = new Date(date);

  return (
    Number.isFinite(calendarDate.getTime()) &&
    calendarDate.toISOString().slice(0, 10) === datePart &&
    Number.isFinite(parsedDate.getTime())
  );
}

function isValidTransactionDetails({
  title,
  amount,
  type,
  category,
  date,
  paymentMethod,
  note,
  accountId,
  transferAccountId,
}) {
  const numericAmount = Number(amount);

  return (
    typeof title === "string" &&
    title.trim().length > 0 &&
    title.trim().length <= 120 &&
    amount !== undefined &&
    amount !== null &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0 &&
    toCents(numericAmount) > 0 &&
    ["income", "expense", "transfer"].includes(type) &&
    typeof category === "string" &&
    category.trim().length > 0 &&
    category.trim().length <= 50 &&
    isValidDate(date) &&
    (paymentMethod === undefined ||
      PAYMENT_METHODS.includes(paymentMethod)) &&
    (note === undefined ||
      (typeof note === "string" && note.length <= 1000)) &&
    (accountId === undefined ||
      accountId === null ||
      accountId === "" ||
      mongoose.isValidObjectId(accountId)) &&
    (transferAccountId === undefined ||
      transferAccountId === null ||
      transferAccountId === "" ||
      mongoose.isValidObjectId(transferAccountId)) &&
    (type !== "transfer" ||
      (mongoose.isValidObjectId(accountId) &&
        mongoose.isValidObjectId(transferAccountId) &&
        String(accountId) !== String(transferAccountId))) &&
    (type === "transfer" || !transferAccountId)
  );
}

const createTransaction = async (req, res) => {
  try {
    const body = req.body || {};
    const {
      title,
      amount,
      type,
      category,
      date,
      paymentMethod,
      note,
      accountId,
      transferAccountId,
    } = body;

    if (
      !isValidTransactionDetails({
        title,
        amount,
        type,
        category,
        date,
        paymentMethod,
        note,
        accountId,
        transferAccountId,
      })
    ) {
      return res.status(400).json({
        message: "Please provide valid transaction details.",
      });
    }

    const result = await withFinancialWrite(
      req.userId,
      async (session) => {
        if (type === "expense" && !accountId) {
          const { availableBalance } = await getFinancialSummary(
            req.userId,
            { session }
          );
          if (toCents(amount) > toCents(availableBalance)) {
            throw insufficientBalanceError(availableBalance);
          }
        }

        const details = {
          userId: req.userId,
          title: title.trim(),
          amount: toCents(amount) / 100,
          type,
          category: category.trim(),
          date: date || Date.now(),
          paymentMethod: paymentMethod || "Cash",
          note: note?.trim() || "",
          ...(accountId ? { accountId } : {}),
          ...(type === "transfer" ? { transferAccountId } : {}),
        };
        const accountUpdates = await applyTransactionAccountChanges(
          req.userId,
          null,
          details,
          session
        );
        const transaction = await createFinancialDocument(
          Transaction,
          details,
          session
        );
        return { transaction, accountUpdates };
      }
    );

    return res.status(201).json({
      message: "Transaction added successfully! 💚",
      ...result,
    });
  } catch (error) {
    console.error("Create transaction error:", error.message);

    if (error instanceof FinancialWriteError) {
      return res.status(error.statusCode).json({
        message: error.message,
      });
    }

    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({
        message: "Please provide valid transaction details.",
      });
    }

    return res.status(500).json({
      message: "Unable to create transaction.",
    });
  }
};

const getTransactions = async (req, res) => {
  try {
    const transactions = await Transaction.find({
      userId: req.userId,
    }).sort({ date: -1, createdAt: -1 });

    return res.status(200).json({
      transactions,
    });
  } catch (error) {
    console.error("Get transactions error:", error.message);

    return res.status(500).json({
      message: "Unable to fetch transactions.",
    });
  }
};

const deleteTransaction = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid transaction ID.",
      });
    }

    const accountUpdates = await withFinancialWrite(
      req.userId,
      async (session) => {
        let transactionQuery = Transaction.findOne({
          _id: req.params.id,
          userId: req.userId,
        });
        if (session && typeof transactionQuery.session === "function") {
          transactionQuery = transactionQuery.session(session);
        }
        const transaction = await transactionQuery;

        if (!transaction) {
          throw new FinancialWriteError(404, "Transaction not found.");
        }
        const updates = await applyTransactionAccountChanges(
          req.userId,
          transaction,
          null,
          session
        );
        await Transaction.deleteOne(
          { _id: transaction._id, userId: req.userId },
          { session }
        );
        return updates;
      }
    );

    return res.status(200).json({
      message: "Transaction deleted successfully! 💚",
      accountUpdates,
    });
  } catch (error) {
    console.error("Delete transaction error:", error.message);

    if (error instanceof FinancialWriteError) {
      return res.status(error.statusCode).json({
        message: error.message,
      });
    }

    if (error.name === "CastError") {
      return res.status(400).json({
        message: "Invalid transaction ID.",
      });
    }

    return res.status(500).json({
      message: "Unable to delete transaction.",
    });
  }
};

const updateTransaction = async (req, res) => {
  try {
    const body = req.body || {};
    const {
      title,
      amount,
      type,
      category,
      date,
      paymentMethod,
      note,
      accountId,
      transferAccountId,
    } = body;

    if (
      !isValidTransactionDetails({
        title,
        amount,
        type,
        category,
        date,
        paymentMethod,
        note,
        accountId,
        transferAccountId,
      })
    ) {
      return res.status(400).json({
        message: "Please provide valid transaction details.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid transaction ID.",
      });
    }

    const result = await withFinancialWrite(
      req.userId,
      async (session) => {
        const filter = {
          _id: req.params.id,
          userId: req.userId,
        };
        let existingQuery = Transaction.findOne(filter);
        if (session && typeof existingQuery.session === "function") {
          existingQuery = existingQuery.session(session);
        }

        const existingTransaction = await existingQuery;
        if (!existingTransaction) {
          throw new FinancialWriteError(404, "Transaction not found.");
        }

        const update = {
          title: title.trim(),
          amount: toCents(amount) / 100,
          type,
          category: category.trim(),
          date: date || existingTransaction.date,
          paymentMethod: paymentMethod || existingTransaction.paymentMethod,
          note: note !== undefined ? note.trim() : existingTransaction.note,
          accountId: Object.prototype.hasOwnProperty.call(body, "accountId")
            ? accountId || undefined
            : existingTransaction.accountId,
          transferAccountId:
            type === "transfer"
              ? Object.prototype.hasOwnProperty.call(body, "transferAccountId")
                ? transferAccountId || undefined
                : existingTransaction.transferAccountId
              : undefined,
        };
        const proposedTransaction = {
          ...existingTransaction.toObject(),
          ...update,
        };
        const accountUpdates = await applyTransactionAccountChanges(
          req.userId,
          existingTransaction,
          proposedTransaction,
          session
        );

        if (type === "expense" && !update.accountId) {
          const { availableBalance } = await getFinancialSummary(
            req.userId,
            {
              excludeTransactionId: req.params.id,
              session,
            }
          );
          if (toCents(amount) > toCents(availableBalance)) {
            throw insufficientBalanceError(availableBalance);
          }
        }

        Object.assign(existingTransaction, update);
        await existingTransaction.save({ session });
        return { transaction: existingTransaction, accountUpdates };
      }
    );

    return res.status(200).json({
      message: "Transaction updated successfully! 💚",
      ...result,
    });
  } catch (error) {
    console.error("Update transaction error:", error.message);

    if (error instanceof FinancialWriteError) {
      return res.status(error.statusCode).json({
        message: error.message,
      });
    }

    if (error.name === "CastError" || error.name === "ValidationError") {
      return res.status(400).json({
        message: "Please provide valid transaction details.",
      });
    }

    return res.status(500).json({
      message: "Unable to update transaction.",
    });
  }
};


module.exports = {
  createTransaction,
  getTransactions,
  deleteTransaction,
  updateTransaction,
};