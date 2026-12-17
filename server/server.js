const path = require("path");

require("dotenv").config({
  path: path.join(__dirname, ".env"),
});

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const cron = require("node-cron");

const authRoutes = require("./routes/authRoutes");
const transactionRoutes = require("./routes/transactionRoutes");
const budgetRoutes = require("./routes/budgetRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const profileRoutes = require("./routes/profileRoutes");
const loanRoutes = require("./routes/loanRoutes");
const accountRoutes = require("./routes/accountRoutes");
const jobRoutes = require("./routes/jobRoutes");
const reportRoutes = require("./routes/reportRoutes");
const {
  runRecurringTransactions,
  checkBudgetAlerts,
} = require("./services/automationService");

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_CONNECTION_STRING = process.env.MONGODB_URI || process.env.MONGO_URI;

app.use(cors());
app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api", analyticsRoutes);
app.use("/api/loans", loanRoutes);
app.use("/api/accounts", accountRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/reports", reportRoutes);

app.get("/", (req, res) => {
  res.json({
    message: "Finora backend is running successfully!",
  });
});

function startCronJobs() {
  cron.schedule("0 8 * * *", async () => {
    try {
      const recurring = await runRecurringTransactions();
      const alerts = await checkBudgetAlerts();
      console.log("[CRON] Completed:", { recurring, alerts });
    } catch (err) {
      console.error("[CRON] Failed:", err.message);
    }
  });
}

// MongoDB Connection
mongoose
  .connect(MONGO_CONNECTION_STRING)
  .then(() => {
    console.log("MongoDB connected successfully!");
    startCronJobs();

    app.listen(PORT, () => {
      console.log(`Finora server running on port ${PORT}💚`);
    });
  })
  .catch((error) => {
    console.error("MongoDB connection failed:", error.message);
  });
