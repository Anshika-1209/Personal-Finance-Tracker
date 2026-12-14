const express = require("express");
const {
  createLoan,
  getLoans,
  recordRepayment,
} = require("../controllers/loanController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/", authMiddleware, getLoans);
router.post("/", authMiddleware, createLoan);
router.post("/:id/repayments", authMiddleware, recordRepayment);

module.exports = router;
