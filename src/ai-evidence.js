import { getBudgetAnalysis } from './budget.js';

const formatINR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const formatPercent = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

function money(paise) {
  const value = BigInt(paise);
  const abs = value < 0n ? -value : value;
  return formatINR.format((value < 0n ? '-' : '') + abs / 100n + '.' + String(abs % 100n).padStart(2, '0'));
}

function percent(value) {
  return value === null ? 'Unavailable' : formatPercent.format(value) + '%';
}

export function buildAIContext(database, threshold, input, snapshot) {
  const { month, profile, mode, question, previous_questions } = input;
  const evidence = {};
  const scope = { month, profile, mode, question, previous_questions, evidence };
  if (mode === 'explain') return scope;

  const { summary, analysis } = snapshot ?? getBudgetAnalysis(database, month, threshold);
  const { counts, review } = summary;
  function fact(id, kind, label, values, actions = [], budgetStatus) {
    evidence[id] = { kind, label, values, allowed_actions: actions };
    if (budgetStatus) evidence[id].budget_status = budgetStatus;
  }

  if (summary.transaction_count) {
    fact('income', 'total', 'Recorded income', { amount: money(summary.income_paise) });
    fact('expenses', 'total', 'Recorded consumption expenses', { amount: money(summary.expenses_paise) },
      counts.expense ? ['track_by_category'] : []);
    fact('savings', 'total', 'Recorded savings transfers', { amount: money(summary.savings_transfers_paise) },
      counts.income ? ['review_transfer_habit'] : []);
    fact('balance', 'total', 'Remaining spendable balance', { amount: money(summary.spendable_balance_paise) },
      ['review_cash_flow']);
  }
  if (counts.income) {
    fact('expense_ratio', 'pattern', 'Consumption expenses as a share of recorded income', { share: percent(summary.expense_ratio) });
    fact('savings_rate', 'pattern', 'Savings transfers as a share of recorded income', { share: percent(summary.savings_transfer_rate) },
      ['review_transfer_habit']);
  }
  if (analysis.observations.highest_spending_categories.length) {
    fact('highest', 'pattern', 'Largest recorded named spending categories', {
      categories: analysis.observations.highest_spending_categories.join(', '), amount_per_category: money(analysis.observations.highest_spending_paise),
    });
  }
  for (const { category, amount_paise, percentage } of summary.categories) {
    if (amount_paise === '0') continue;
    fact(category ? 'spending_' + category.toLowerCase() : 'uncategorised', 'pattern',
      (category ?? 'Uncategorised') + ' consumption expenses', { amount: money(amount_paise), share_of_expenses: percent(percentage) },
      [category ? 'track_by_category' : 'review_category']);
  }
  for (const allocation of analysis.categories) {
    const { category, allocated_amount_paise, actual_spending_paise, remaining_paise, utilisation, status } = allocation;
    if (!allocation.id && actual_spending_paise === '0') continue;
    fact('budget_' + category.toLowerCase(), 'budget', category + ' budget', {
      planned: allocation.id ? money(allocated_amount_paise) : 'No allocation',
      recorded_actual: money(actual_spending_paise),
      remaining: allocation.id ? money(remaining_paise) : 'Unavailable',
      utilisation: percent(utilisation),
    }, [allocation.id ? 'review_allocation' : 'set_category_limit'], status);
  }
  if (analysis.allocation_count) {
    fact('planned', 'total', 'Total allocated budget', { amount: money(analysis.total_planned_paise) });
  }
  if (analysis.unbudgeted_spending_paise !== '0') {
    fact('unbudgeted', 'pattern', 'Recorded spending without an allocation', { amount: money(analysis.unbudgeted_spending_paise) });
  }
  if (review.duplicate_count) {
    fact('duplicate_review', 'review', 'Potential duplicate review', {
      matched_transactions: review.duplicate_count, awaiting_review: review.pending_duplicate_count,
    }, review.pending_duplicate_count ? ['review_duplicates'] : []);
  }
  if (review.uncategorised_count) {
    fact('category_review', 'review', 'Uncategorised expense review', { transaction_count: review.uncategorised_count }, ['review_category']);
  }
  fact('incomplete_records', 'review', 'Incomplete records', {
    excluded_from_totals: 'Yes', historical_rejected_count: 'Unavailable',
  });

  return {
    ...scope, recorded_transactions: summary.transaction_count, income_available: Boolean(counts.income),
    allocations_available: Boolean(analysis.allocation_count), provisional: review.provisional,
  };
}
