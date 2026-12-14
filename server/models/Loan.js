const mongoose = require("mongoose");

const repaymentSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    date: {
      type: Date,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },
  },
  { timestamps: true }
);

const loanSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    direction: {
      type: String,
      enum: ["borrowed", "lent"],
      required: true,
    },
    counterpartyName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    date: {
      type: Date,
      required: true,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    interestRate: {
      type: Number,
      min: 0,
      max: 100,
    },
    note: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },
    repayments: {
      type: [repaymentSchema],
      default: [],
    },
  },
  { timestamps: true }
);

loanSchema.index({ userId: 1, dueDate: 1 });

module.exports = mongoose.model("Loan", loanSchema);
