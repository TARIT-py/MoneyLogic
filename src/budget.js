import { inWriteTransaction } from './db.js';
import { expenseCategories, isRecord, parsePaise, RequestError, unusualExpensePaise, validCalendarDate } from './transactions.js';

export function validBudgetMonth(month) {
  return typeof month === 'string' && validCalendarDate(month + '-01');
}

export function requireMonth(month) {
  if (!validBudgetMonth(month)) throw new RequestError(400, 'Choose a valid month in YYYY-MM format.');
  return month;
}

function readMonthlyTransactions(database, month) {
  const match = 'd.transaction_date = t.transaction_date AND d.description_key = t.description_key ' +
    'AND d.amount_paise = t.amount_paise AND d.transaction_type = t.transaction_type AND d.id <> t.id';
  return database.prepare(
    'SELECT t.transaction_type, t.category, t.amount_paise, ' +
    'EXISTS (SELECT 1 FROM transactions d WHERE ' + match + ') AS duplicate, ' +
    'EXISTS (SELECT 1 FROM transactions d WHERE ' + match + ' AND NOT EXISTS (' +
      'SELECT 1 FROM duplicate_reviews r WHERE r.first_id = min(t.id, d.id) AND r.second_id = max(t.id, d.id)' +
    ')) AS pending_duplicate ' +
    'FROM transactions t WHERE t.transaction_date BETWEEN ? AND ?',
  ).iterate(month + '-01', month + '-31');
}

function percent(amount, total) {
  return total === 0n ? null : Number(amount) / Number(total) * 100;
}

export function calculateSummary(month, transactions) {
  const totals = { income: 0n, expense: 0n, savings_transfer: 0n };
  const counts = { income: 0, expense: 0, savings_transfer: 0 };
  const categories = new Map([...expenseCategories, null].map((category) => [category, 0n]));
  let duplicateCount = 0;
  let pendingDuplicateCount = 0;
  let uncategorisedCount = 0;
  let largeExpenseCount = 0;

  for (const row of transactions) {
    const amount = BigInt(row.amount_paise);
    totals[row.transaction_type] += amount;
    counts[row.transaction_type] += 1;
    if (row.duplicate) duplicateCount += 1;
    if (row.pending_duplicate) pendingDuplicateCount += 1;
    if (row.transaction_type === 'expense') {
      categories.set(row.category, categories.get(row.category) + amount);
      if (row.category === null) uncategorisedCount += 1;
      if (amount >= BigInt(unusualExpensePaise)) largeExpenseCount += 1;
    }
  }

  return {
    month,
    transaction_count: counts.income + counts.expense + counts.savings_transfer,
    counts,
    income_paise: totals.income.toString(),
    expenses_paise: totals.expense.toString(),
    savings_transfers_paise: totals.savings_transfer.toString(),
    spendable_balance_paise: (totals.income - totals.expense - totals.savings_transfer).toString(),
    savings_transfer_rate: percent(totals.savings_transfer, totals.income),
    expense_ratio: percent(totals.expense, totals.income),
    categories: [...categories].map(([category, amount]) => ({
      category, amount_paise: amount.toString(), percentage: percent(amount, totals.expense),
    })),
    review: {
      provisional: pendingDuplicateCount > 0 || uncategorisedCount > 0,
      duplicate_count: duplicateCount,
      pending_duplicate_count: pendingDuplicateCount,
      uncategorised_count: uncategorisedCount,
      large_expense_count: largeExpenseCount,
    },
  };
}

export function getMonthlySummary(database, month) {
  return calculateSummary(month, readMonthlyTransactions(database, requireMonth(month)));
}

export function listBudgets(database, month) {
  return database.prepare('SELECT * FROM budgets WHERE budget_month = ? ORDER BY category').all(requireMonth(month));
}

export function saveBudget(database, input, id) {
  if (!isRecord(input)) throw new RequestError(400, 'Provide a budget allocation object.');
  const { budget_month: month, category, allocated_amount: amount } = input;
  const paise = parsePaise(amount);
  const fields = {};
  if (!validBudgetMonth(month)) fields.budget_month = 'Choose a valid month in YYYY-MM format.';
  if (!expenseCategories.includes(category)) fields.category = 'Choose one of the six expense categories.';
  if (paise === null) fields.allocated_amount = 'Enter a positive INR amount up to 999999999.99 with no more than two decimal places.';
  if (Object.keys(fields).length) throw new RequestError(422, 'Check the budget fields.', { fields });

  return inWriteTransaction(database, () => {
    if (id && !database.prepare('SELECT 1 FROM budgets WHERE id = ?').get(id)) {
      throw new RequestError(404, 'Budget allocation not found.');
    }
    const existing = database.prepare('SELECT id FROM budgets WHERE budget_month = ? AND category = ?').get(month, category);
    if (existing && existing.id !== id) throw new RequestError(409, 'This category already has an allocation for the selected month.');
    if (!id) {
      return database.prepare('INSERT INTO budgets (budget_month, category, allocated_amount_paise) VALUES (?, ?, ?) RETURNING *')
        .get(month, category, paise);
    }
    return database.prepare(
      "UPDATE budgets SET budget_month = ?, category = ?, allocated_amount_paise = ?, " +
      "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING *",
    ).get(month, category, paise, id);
  });
}

export function deleteBudget(database, id) {
  if (!database.prepare('DELETE FROM budgets WHERE id = ?').run(id).changes) {
    throw new RequestError(404, 'Budget allocation not found.');
  }
}

function budgetStatus(actual, allocated, threshold) {
  if (allocated === null) return 'unbudgeted';
  if (actual > allocated) return 'over_budget';
  if (actual === allocated) return 'at_limit';
  return actual * 100n >= allocated * BigInt(threshold) ? 'approaching' : 'on_track';
}

export function analyzeBudgets(summary, budgets, threshold) {
  const byCategory = new Map(budgets.map((budget) => [budget.category, budget]));
  let plannedTotal = 0n;
  let allocatedActual = 0n;
  let unbudgeted = 0n;
  let highest = 0n;
  let highestCategories = [];
  const overruns = [];

  const categories = summary.categories.filter(({ category }) => category !== null).map(({ category, amount_paise }) => {
    const budget = byCategory.get(category);
    const allocated = budget ? BigInt(budget.allocated_amount_paise) : null;
    const actual = BigInt(amount_paise);
    const status = budgetStatus(actual, allocated, threshold);

    if (allocated === null) {
      unbudgeted += actual;
    } else {
      plannedTotal += allocated;
      allocatedActual += actual;
    }

    if (actual > highest) {
      highest = actual;
      highestCategories = [category];
    } else if (actual > 0n && actual === highest) {
      highestCategories.push(category);
    }
    if (status === 'over_budget') {
      overruns.push({ category, overrun_paise: (actual - allocated).toString() });
    }

    return {
      category,
      id: budget?.id ?? null,
      allocated_amount_paise: allocated?.toString() ?? null,
      actual_spending_paise: actual.toString(),
      remaining_paise: allocated === null ? null : (allocated - actual).toString(),
      utilisation: allocated === null ? null : percent(actual, allocated),
      status,
    };
  });

  const uncategorised = BigInt(summary.categories.find(({ category }) => category === null).amount_paise);
  return {
    month: summary.month,
    approaching_threshold_percent: threshold,
    allocation_count: budgets.length,
    total_planned_paise: plannedTotal.toString(),
    allocated_categories_actual_paise: allocatedActual.toString(),
    total_actual_paise: summary.expenses_paise,
    unbudgeted_spending_paise: (unbudgeted + uncategorised).toString(),
    categories,
    observations: {
      highest_spending_categories: highestCategories,
      highest_spending_paise: highest.toString(),
      categories_exceeding_budget: overruns,
      unbudgeted_spending_paise: (unbudgeted + uncategorised).toString(),
      savings_transfer_rate: summary.savings_transfer_rate,
      spendable_balance_paise: summary.spendable_balance_paise,
      uncategorised_spending_paise: uncategorised.toString(),
    },
  };
}

export function getBudgetAnalysis(database, month, threshold) {
  requireMonth(month);
  database.exec('BEGIN');
  try {
    const summary = getMonthlySummary(database, month);
    const analysis = analyzeBudgets(summary, listBudgets(database, month), threshold);
    database.exec('COMMIT');
    return { summary, analysis };
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
