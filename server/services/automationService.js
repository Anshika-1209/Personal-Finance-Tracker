const nodemailer = require("nodemailer");
const RecurringRule = require("../models/RecurringRule");
const Transaction = require("../models/Transaction");
const Budget = require("../models/Budget");
const User = require("../models/User");

function getMailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

function advanceDate(date, frequency) {
  const next = new Date(date);
  if (frequency === "daily") next.setDate(next.getDate() + 1);
  else if (frequency === "weekly") next.setDate(next.getDate() + 7);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

async function runRecurringTransactions(now = new Date()) {
  const dueRules = await RecurringRule.find({
    active: true,
    nextRunDate: { $lte: now },
  });

  let createdCount = 0;
  for (const rule of dueRules) {
    await Transaction.create({
      userId: rule.userId,
      title: rule.title,
      amount: rule.amount,
      type: rule.type,
      accountId: rule.accountId,
      category: rule.category,
      date: now,
      paymentMethod: rule.paymentMethod || "Cash",
      note: rule.note || `Auto-created (${rule.frequency})`,
    });
    rule.nextRunDate = advanceDate(rule.nextRunDate, rule.frequency);
    await rule.save();
    createdCount += 1;
  }

  return { checkedRules: dueRules.length, createdTransactions: createdCount };
}

async function checkBudgetAlerts(now = new Date()) {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const startOfMonth = new Date(`${month}-01T00:00:00.000Z`);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const budgets = await Budget.find({ month });
  const mailer = getMailer();
  const sender = process.env.ALERT_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER;
  let alertsSent = 0;

  for (const budget of budgets) {
    const spentAgg = await Transaction.aggregate([
      {
        $match: {
          userId: budget.userId,
          type: "expense",
          category: budget.category,
          date: { $gte: startOfMonth, $lt: endOfMonth },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);

    const spent = spentAgg[0]?.total || 0;
    if (spent >= budget.amount && mailer) {
      const user = await User.findById(budget.userId).select("email name");
      const recipient = user?.email || process.env.ALERT_EMAIL_TO;
      if (recipient) {
        await mailer.sendMail({
          from: sender,
          to: recipient,
          subject: `Finora Budget Alert: ${budget.category} (${month})`,
          text: `Hi ${user?.name || "there"}, your ${budget.category} spending for ${month} is ${spent}, which reached or exceeded your budget of ${budget.amount}.`,
        });
        alertsSent += 1;
      }
    }
  }

  return { month, budgetsChecked: budgets.length, alertsSent };
}

module.exports = { runRecurringTransactions, checkBudgetAlerts };
