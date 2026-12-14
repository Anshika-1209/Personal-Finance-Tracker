const mongoose = require("mongoose");
const Loan = require("../models/Loan");
const {
  attachSession,
  createFinancialDocument,
  FinancialWriteError,
  getFinancialSummary,
  toCents,
  withFinancialWrite,
} = require("../services/financialSummary");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:T.*)?$/;

function isValidDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    return false;
  }

  const datePart = value.slice(0, 10);
  const calendarDate = new Date(`${datePart}T00:00:00.000Z`);
  const parsedDate = new Date(value);

  return (
    Number.isFinite(calendarDate.getTime()) &&
    calendarDate.toISOString().slice(0, 10) === datePart &&
    Number.isFinite(parsedDate.getTime())
  );
}

function serializeLoan(loan) {
  const document =
    typeof loan.toObject === "function" ? loan.toObject() : loan;
  const totalRepaid = (document.repayments || []).reduce(
    (sum, repayment) => sum + Number(repayment.amount || 0),
    0
  );
  const outstanding =
    Math.max(0, toCents(document.amount) - toCents(totalRepaid)) / 100;

  return {
    ...document,
    totalRepaid,
    outstanding,
    status:
      outstanding === 0
        ? "paid"
        : totalRepaid > 0
          ? "partial"
          : "pending",
  };
}

function formatAmount(amount) {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(Math.max(0, amount));
}

function validateLoan(body) {
  const amount = Number(body.amount);
  const interestRate =
    body.interestRate === undefined ||
    body.interestRate === null ||
    body.interestRate === ""
      ? undefined
      : Number(body.interestRate);

  return {
    valid:
      ["borrowed", "lent"].includes(body.direction) &&
      typeof body.counterpartyName === "string" &&
      body.counterpartyName.trim().length > 0 &&
      body.counterpartyName.trim().length <= 100 &&
      Number.isFinite(amount) &&
      amount > 0 &&
      isValidDate(body.date) &&
      isValidDate(body.dueDate) &&
      (interestRate === undefined ||
        (Number.isFinite(interestRate) &&
          interestRate >= 0 &&
          interestRate <= 100)) &&
      (body.note === undefined ||
        (typeof body.note === "string" && body.note.length <= 1000)),
    amount,
    interestRate,
  };
}

async function getLoans(req, res) {
  try {
    const loans = await Loan.find({ userId: req.userId }).sort({
      dueDate: 1,
      createdAt: -1,
    });

    return res.status(200).json({
      loans: loans.map(serializeLoan),
    });
  } catch (error) {
    console.error("Get loans error:", error.message);
    return res.status(500).json({
      message: "Unable to fetch loans.",
    });
  }
}

async function createLoan(req, res) {
  try {
    const body = req.body || {};
    const { valid, amount, interestRate } = validateLoan(body);

    if (!valid) {
      return res.status(400).json({
        message: "Please provide valid loan details.",
      });
    }

    const loan = await withFinancialWrite(
      req.userId,
      async (session) => {
        if (body.direction === "lent") {
          const { availableBalance } = await getFinancialSummary(
            req.userId,
            { session }
          );
          if (toCents(amount) > toCents(availableBalance)) {
            throw new FinancialWriteError(
              400,
              `Insufficient balance. You only have ₹${formatAmount(
                availableBalance
              )} available.`
            );
          }
        }

        return createFinancialDocument(
          Loan,
          {
            userId: req.userId,
            direction: body.direction,
            counterpartyName: body.counterpartyName.trim(),
            amount,
            date: body.date,
            dueDate: body.dueDate,
            ...(interestRate === undefined ? {} : { interestRate }),
            note: body.note?.trim() || "",
            repayments: [],
          },
          session
        );
      }
    );

    return res.status(201).json({
      message: "Loan saved successfully.",
      loan: serializeLoan(loan),
    });
  } catch (error) {
    console.error("Create loan error:", error.message);

    if (error instanceof FinancialWriteError) {
      return res.status(error.statusCode).json({
        message: error.message,
      });
    }

    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({
        message: "Please provide valid loan details.",
      });
    }

    return res.status(500).json({
      message: "Unable to create loan.",
    });
  }
}

async function recordRepayment(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid loan ID.",
      });
    }

    const body = req.body || {};
    const amount = Number(body.amount);
    const date = body.date || new Date().toISOString().slice(0, 10);

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !isValidDate(date) ||
      (body.note !== undefined &&
        (typeof body.note !== "string" || body.note.length > 1000))
    ) {
      return res.status(400).json({
        message: "Enter a valid positive repayment amount and date.",
      });
    }

    const updatedLoan = await withFinancialWrite(
      req.userId,
      async (session) => {
        let loanQuery = Loan.findOne({
          _id: req.params.id,
          userId: req.userId,
        });
        loanQuery = attachSession(loanQuery, session);
        const loan = await loanQuery;

        if (!loan) {
          throw new FinancialWriteError(404, "Loan not found.");
        }

        const currentLoan = serializeLoan(loan);
        if (toCents(amount) > toCents(currentLoan.outstanding)) {
          throw new FinancialWriteError(
            400,
            `Repayment cannot exceed the outstanding principal of ₹${formatAmount(
              currentLoan.outstanding
            )}.`
          );
        }

        if (loan.direction === "borrowed") {
          const { availableBalance } = await getFinancialSummary(
            req.userId,
            { session }
          );
          if (toCents(amount) > toCents(availableBalance)) {
            throw new FinancialWriteError(
              400,
              `Insufficient balance. You only have ₹${formatAmount(
                availableBalance
              )} available.`
            );
          }
        }

        const updatedLoan = await Loan.findOneAndUpdate(
          {
            _id: req.params.id,
            userId: req.userId,
            $expr: {
              $gte: [
                {
                  $subtract: [
                    "$amount",
                    { $ifNull: [{ $sum: "$repayments.amount" }, 0] },
                  ],
                },
                amount,
              ],
            },
          },
          {
            $push: {
              repayments: {
                amount,
                date,
                note: body.note?.trim() || "",
              },
            },
          },
          {
            returnDocument: "after",
            runValidators: true,
            session,
          }
        );

        if (!updatedLoan) {
          throw new FinancialWriteError(
            409,
            "The outstanding amount changed. Refresh the loan and try again."
          );
        }

        return updatedLoan;
      }
    );

    return res.status(200).json({
      message: "Repayment recorded successfully.",
      loan: serializeLoan(updatedLoan),
    });
  } catch (error) {
    console.error("Record repayment error:", error.message);

    if (error instanceof FinancialWriteError) {
      return res.status(error.statusCode).json({
        message: error.message,
      });
    }

    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({
        message: "Please provide a valid repayment.",
      });
    }

    return res.status(500).json({
      message: "Unable to record repayment.",
    });
  }
}

module.exports = {
  createLoan,
  getLoans,
  recordRepayment,
  serializeLoan,
};
