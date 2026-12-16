const express = require("express");
const { Parser } = require("json2csv");
const PDFDocument = require("pdfkit");
const Transaction = require("../models/Transaction");

const router = express.Router();

router.get("/csv", async (req, res) => {
  try {
    const rows = await Transaction.find().sort({ date: -1 }).lean();
    const fields = ["_id", "title", "type", "category", "amount", "paymentMethod", "date", "note"];
    const parser = new Parser({ fields });
    const csv = parser.parse(rows);

    res.header("Content-Type", "text/csv");
    res.attachment("finora-transactions.csv");
    res.send(csv);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get("/pdf", async (req, res) => {
  try {
    const rows = await Transaction.find().sort({ date: -1 }).lean();
    const doc = new PDFDocument({ margin: 40 });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="finora-report.pdf"');
    doc.pipe(res);

    doc.fontSize(18).text("Finora Transactions Report", { underline: true });
    doc.moveDown();

    rows.forEach((t) => {
      const d = t.date ? new Date(t.date).toISOString().slice(0, 10) : "";
      doc.fontSize(11).text(`${d} | ${String(t.type || "").toUpperCase()} | ${t.category} | ${t.title} | ${t.amount}`);
    });

    doc.end();
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
