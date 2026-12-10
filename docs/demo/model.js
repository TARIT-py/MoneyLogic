export const categories = ['Food', 'Travel', 'Education', 'Shopping', 'Entertainment', 'Other'];

export const profiles = {
  student: {
    name: 'Student',
    month: 'October 2026',
    allocations: { Food: 120000, Travel: 60000, Education: 800000 },
    transactions: [
      ['2026-10-01', 'College allowance', 'Other', 'income', 1400000],
      ['2026-10-02', 'College fees', 'Education', 'expense', 580000],
      ['2026-10-04', 'Semester textbooks', 'Education', 'expense', 120000],
      ['2026-10-07', 'Monthly bus pass', 'Travel', 'expense', 70000],
      ['2026-10-08', 'Groceries', 'Food', 'expense', 65000],
      ['2026-10-09', 'Savings transfer', 'Savings', 'savings', 50000],
      ['2026-10-17', 'Campus lunch', 'Food', 'expense', 30000],
    ],
  },
  professional: {
    name: 'Young professional',
    month: 'November 2026',
    allocations: { Food: 360000, Travel: 300000, Shopping: 240000 },
    transactions: [
      ['2026-11-01', 'Monthly salary', 'Other', 'income', 4500000],
      ['2026-11-02', 'Ride-share commute', 'Travel', 'expense', 180000],
      ['2026-11-04', 'Groceries', 'Food', 'expense', 280000],
      ['2026-11-07', 'Work clothing', 'Shopping', 'expense', 170000],
      ['2026-11-09', 'Gaming subscription', 'Entertainment', 'expense', 60000],
      ['2026-11-10', 'Savings transfer', 'Savings', 'savings', 800000],
      ['2026-11-14', 'Restaurant meals', 'Food', 'expense', 130000],
      ['2026-11-19', 'Metro top-up', 'Travel', 'expense', 60000],
    ],
  },
};

export function calculate(transactions, allocations) {
  const totals = { income: 0, expense: 0, savings: 0 };
  const spending = new Map(categories.map((category) => [category, 0]));
  for (const [, , category, type, amount] of transactions) {
    totals[type] += amount;
    if (type === 'expense') spending.set(category, spending.get(category) + amount);
  }

  const breakdown = categories.map((category) => {
    const actual = spending.get(category);
    const plan = allocations[category] ?? 0;
    return {
      category, actual, plan,
      share: totals.expense ? actual / totals.expense * 100 : null,
      utilisation: plan ? actual / plan * 100 : null,
      remaining: plan ? plan - actual : null,
      state: !plan ? 'Unbudgeted' : actual > plan ? 'Over budget' : actual === plan ? 'At limit'
        : actual * 100 >= plan * 80 ? 'Near limit' : 'On track',
    };
  });

  const planned = breakdown.reduce((sum, row) => sum + row.plan, 0);
  const allocatedActual = breakdown.reduce((sum, row) => sum + (row.plan ? row.actual : 0), 0);
  return {
    totals, breakdown, planned, allocatedActual,
    balance: totals.income - totals.expense - totals.savings,
    unbudgeted: totals.expense - allocatedActual,
  };
}
