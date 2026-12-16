async function runRecurringTransactions(now = new Date()) {
  const dueRules = await RecurringRule.find({
    active: true,
    nextRunDate: { $lte: now },
  });

  let createdCount = 0;
  for (const rule of dueRules) {
    // <-- PUT IT RIGHT HERE inside the loop
    await Transaction.create({
      title: rule.title,
      category: rule.category,
      amount: rule.amount,
      type: rule.type,
      date: now,
    });

    rule.nextRunDate = advanceDate(rule.nextRunDate, rule.frequency);
    await rule.save();
    createdCount += 1;
  }

  return { checkedRules: dueRules.length, createdTransactions: createdCount };
}