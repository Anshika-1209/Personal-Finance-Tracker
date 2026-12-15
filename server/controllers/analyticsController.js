const mongoose = require("mongoose");
const Transaction = require("../models/Transaction");

const getDashboardSummary = async (req, res) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.userId);

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const [result] = await Transaction.aggregate([
      {
        $match: {
          userId,
          type: { $in: ["income", "expense"] },
        },
      },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: "$type",
                total: { $sum: "$amount" },
              },
            },
          ],
          categoryReport: [
            { $match: { type: "expense" } },
            {
              $group: {
                _id: "$category",
                total: { $sum: "$amount" },
              },
            },
            { $sort: { total: -1 } },
          ],
          monthlyReport: [
            {
              $match: {
                date: { $gte: sixMonthsAgo },
              },
            },
            {
              $group: {
                _id: {
                  year: { $year: "$date" },
                  month: { $month: "$date" },
                },
                income: {
                  $sum: {
                    $cond: [
                      { $eq: ["$type", "income"] },
                      "$amount",
                      0,
                    ],
                  },
                },
                expenses: {
                  $sum: {
                    $cond: [
                      { $eq: ["$type", "expense"] },
                      "$amount",
                      0,
                    ],
                  },
                },
              },
            },
            { $sort: { "_id.year": 1, "_id.month": 1 } },
          ],
        },
      },
    ]);

    const totals = result.totals || [];

    const income =
      totals.find((item) => item._id === "income")?.total || 0;

    const expenses =
      totals.find((item) => item._id === "expense")?.total || 0;

    const balance = income - expenses;

    const savingsRate =
      income > 0 ? (balance / income) * 100 : 0;

    return res.status(200).json({
      income,
      expenses,
      balance,
      savingsRate,
      categoryReport: result.categoryReport || [],
      monthlyReport: result.monthlyReport || [],
    });
  } catch (error) {
    console.error("Dashboard analytics error:", error);

    return res.status(500).json({
      message: "Unable to fetch dashboard analytics.",
    });
  }
};

module.exports = { getDashboardSummary };
