const mongoose = require("mongoose");

const accountSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    type: {
      type: String,
      enum: ["bank", "cash", "wallet", "credit_card", "savings", "other"],
      required: true,
    },
    balance: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    creditLimit: {
      type: Number,
      min: 0,
    },
    targetBalance: {
      type: Number,
      min: 0,
    },
    usageLimit: {
      type: Number,
      min: 0,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

accountSchema.index({ userId: 1, isArchived: 1, type: 1 });

module.exports = mongoose.model("Account", accountSchema);
