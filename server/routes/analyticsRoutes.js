const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const {
  getDashboardSummary,
} = require("../controllers/analyticsController");

const router = express.Router();

router.get(
  "/dashboard-summary",
  authMiddleware,
  getDashboardSummary
);

module.exports = router;
