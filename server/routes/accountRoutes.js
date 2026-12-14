const express = require("express");
const {
  archiveAccount,
  createAccount,
  getAccountTransactions,
  getAccounts,
  updateAccount,
  updateOverallBalanceTarget,
} = require("../controllers/accountController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authMiddleware);
router.get("/", getAccounts);
router.post("/", createAccount);
router.put("/overview-target", updateOverallBalanceTarget);
router.get("/:id/transactions", getAccountTransactions);
router.put("/:id", updateAccount);
router.delete("/:id", archiveAccount);

module.exports = router;
