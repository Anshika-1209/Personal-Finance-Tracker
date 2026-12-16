const express = require("express");
const cronAuth = require("../middleware/cronAuth");
const {
  runRecurringTransactions,
  checkBudgetAlerts,
} = require("../services/automationService");

const router = express.Router();

router.post("/run", cronAuth, async (req, res) => {
  try {
    const recurring = await runRecurringTransactions();
    const alerts = await checkBudgetAlerts();
    res.json({ ok: true, recurring, alerts });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
