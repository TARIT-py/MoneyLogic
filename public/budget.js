import { jsonRequest, showFeedback } from './http.js';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const percentageFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const calendar = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const states = {
  unbudgeted: 'Unbudgeted', on_track: 'On track', approaching: 'Approaching limit',
  at_limit: 'At limit', over_budget: 'Over budget',
};
const find = (id) => document.getElementById(id);

function decimalRupees(paise) {
  const amount = BigInt(paise);
  const absolute = amount < 0n ? -amount : amount;
  return (amount < 0n ? '-' : '') + absolute / 100n + '.' + String(absolute % 100n).padStart(2, '0');
}

function money(paise) {
  return currency.format(decimalRupees(paise));
}

function percent(value) {
  if (value > 0 && value < 0.01) return '<0.01%';
  return percentageFormat.format(value) + '%';
}

function monthLabel(month) {
  return calendar.format(new Date(month + '-01T00:00:00.000Z'));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderMetric(id, captionId, value, caption) {
  const metric = find(id);
  metric.textContent = value === null ? '—' : money(value);
  metric.classList.toggle('negative-amount', value !== null && BigInt(value) < 0n);
  find(captionId).textContent = caption;
}

function renderMetrics(summary) {
  const counts = summary?.counts;
  renderMetric('monthly-income', 'income-caption', counts?.income ? summary.income_paise : null,
    counts ? (counts.income ? 'Income received this month' : 'No income recorded') : '');
  renderMetric('monthly-expenses', 'expense-caption', counts?.expense ? summary.expenses_paise : null,
    counts ? (summary.expense_ratio === null
      ? (counts.expense ? 'Expense ratio unavailable without income' : 'No expenses recorded')
      : counts.expense ? percent(summary.expense_ratio) + ' of income' : 'No expenses recorded') : '');
  renderMetric('monthly-savings', 'savings-caption', counts?.savings_transfer ? summary.savings_transfers_paise : null,
    counts ? (counts.savings_transfer
      ? (summary.savings_transfer_rate === null ? 'Transfer rate unavailable without income' : percent(summary.savings_transfer_rate) + ' of income')
      : 'No savings transfers recorded') : '');
  renderMetric('monthly-balance', 'balance-caption', summary?.transaction_count ? summary.spendable_balance_paise : null,
    summary ? (summary.transaction_count ? 'After expenses and savings transfers' : 'No transactions recorded') : '');
}

function renderChart(summary) {
  const chart = find('expense-chart');
  chart.replaceChildren();
  const hasExpenses = Boolean(summary?.counts.expense);
  chart.hidden = !hasExpenses;
  find('expense-empty').hidden = hasExpenses;
  find('expense-empty-text').textContent = summary ? 'No consumption expenses recorded for this month.' : 'Expense breakdown unavailable.';
  if (!hasExpenses) return;

  for (const { category, amount_paise, percentage } of summary.categories) {
    if (amount_paise === '0') continue;
    const item = element('li', null, category === null ? 'uncategorised-chart-row' : '');
    const label = element('span', category ?? 'Uncategorised');
    const figures = element('span', money(amount_paise), 'chart-figures');
    figures.append(element('small', percent(percentage)));
    const heading = element('div', null, 'chart-heading');
    heading.append(label, figures);
    const track = element('div', null, 'chart-track');
    const bar = element('span');
    bar.style.width = Math.min(percentage, 100) + '%';
    track.setAttribute('aria-hidden', 'true');
    track.append(bar);
    item.append(heading, track);
    chart.append(item);
  }
}

function renderReview(summary) {
  const review = summary?.review;
  const notice = find('month-review');
  const messages = [];
  if (review?.provisional) messages.push('Provisional totals.');
  if (review?.pending_duplicate_count) {
    messages.push(review.pending_duplicate_count + ' transaction(s) are part of potential duplicate matches awaiting review.');
  }
  if (review && review.duplicate_count > review.pending_duplicate_count) {
    messages.push((review.duplicate_count - review.pending_duplicate_count) + ' transaction(s) in reviewed duplicate matches were kept.');
  }
  if (review?.uncategorised_count) messages.push(review.uncategorised_count + ' uncategorised expense(s) are included in total expenses.');
  if (review?.large_expense_count) messages.push(review.large_expense_count + ' large expense(s) flagged at ₹50,000 or above.');
  notice.hidden = !messages.length;
  notice.dataset.state = review?.provisional ? 'review' : 'info';
  find('review-message').textContent = messages.join(' ');
}

function renderBudgetOverview(summary, analysis) {
  const overview = find('budget-glance');
  const observations = find('month-observations');
  observations.replaceChildren();
  observations.hidden = true;
  overview.hidden = !analysis;
  if (!analysis) {
    find('budget-overview-caption').textContent = 'Planned allocations and actual spending';
    return;
  }

  find('budget-overview-caption').textContent = analysis.allocation_count ?
    (summary.review.provisional ? 'Actual spending is provisional while records need review.' : 'Planned allocations and actual spending') :
    'No allocations for this month.';
  find('total-planned').textContent = analysis.allocation_count ? money(analysis.total_planned_paise) : '—';
  find('allocated-actual').textContent = analysis.allocation_count && summary.transaction_count ?
    money(analysis.allocated_categories_actual_paise) : '—';
  find('unbudgeted-actual').textContent = summary.transaction_count ? money(analysis.unbudgeted_spending_paise) : '—';

  const pattern = analysis.observations;
  if (pattern.highest_spending_categories.length) {
    const label = pattern.highest_spending_categories.length > 1 ? 'Highest spending, tied' : 'Highest spending';
    observations.append(element('li', label + ' · ' + pattern.highest_spending_categories.join(', ') + ' ' + money(pattern.highest_spending_paise)));
  }
  if (pattern.categories_exceeding_budget.length) {
    const over = pattern.categories_exceeding_budget.map(({ category, overrun_paise }) => category + ' ' + money(overrun_paise));
    observations.append(element('li', 'Over budget · ' + over.join(', '), 'overrun-observation'));
  }
  observations.hidden = !observations.children.length;
}

function monthFromBrowser() {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
}

export function initBudget({ onMonthChange, onReview, onDataChange }) {
  const period = find('dashboard-month');
  const rows = find('budget-rows');
  const feedback = find('budget-feedback');
  const editDialog = find('budget-dialog');
  const deleteDialog = find('budget-delete-dialog');
  const editForm = find('budget-form');
  const deleteForm = find('budget-delete-form');
  const save = find('save-allocation');
  const remove = find('confirm-delete-allocation');
  let month = monthFromBrowser();
  let controller;
  let selectedAllocation;
  period.value = month;

  function fillBudgetTable(summary, analysis) {
    rows.replaceChildren();
    find('allocation-period').textContent = monthLabel(summary.month) +
      (summary.review.provisional ? ' · Actual spending is provisional' : '');
    find('budget-threshold').textContent = 'Approaching limit starts at ' + analysis.approaching_threshold_percent +
      '% of the category allocation. Actual spending includes recorded consumption expenses only.';

    for (const allocation of analysis.categories) {
      const { category, id, allocated_amount_paise, actual_spending_paise, remaining_paise, utilisation, status } = allocation;
      const row = rows.insertRow();
      const heading = element('th', category, 'budget-category');
      heading.scope = 'row';
      row.append(heading);
      row.append(
        element('td', id ? money(allocated_amount_paise) : '—', 'number-cell'),
        element('td', summary.transaction_count ? money(actual_spending_paise) : '—', 'number-cell'),
        element('td', id ? money(remaining_paise) : '—', 'number-cell' + (status === 'over_budget' ? ' negative-amount' : '')),
      );
      const statusCell = row.insertCell();
      statusCell.className = 'budget-status';
      const statusLine = element('div', null, 'budget-status-line');
      statusLine.append(element('span', states[status], 'budget-state budget-state-' + status));
      if (id && summary.transaction_count) {
        statusLine.append(element('small', percent(utilisation)));
        const progress = element('div', null, 'chart-track budget-track');
        progress.setAttribute('aria-hidden', 'true');
        const fill = element('span');
        fill.style.width = Math.min(utilisation, 100) + '%';
        progress.classList.add('budget-progress-' + status);
        progress.append(fill);
        statusCell.append(statusLine, progress);
      } else {
        statusCell.append(statusLine);
      }

      const actions = element('div', null, 'row-actions');
      const edit = element('button', id ? 'Edit' : 'Set limit', 'row-button');
      edit.type = 'button';
      edit.setAttribute('aria-label', (id ? 'Edit ' : 'Set limit for ') + category + (id ? ' allocation' : ''));
      edit.addEventListener('click', () => openAllocation(allocation, false));
      actions.append(edit);
      if (id) {
        const clear = element('button', 'Delete', 'row-button');
        clear.type = 'button';
        clear.setAttribute('aria-label', 'Delete ' + category + ' allocation');
        clear.addEventListener('click', () => openAllocation(allocation, true));
        actions.append(clear);
      }
      row.insertCell().append(actions);
    }
  }

  function tableMessage(message) {
    rows.replaceChildren();
    const cell = element('td', message, 'table-state');
    cell.colSpan = 6;
    rows.insertRow().append(cell);
  }

  async function refresh() {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    renderMetrics(null);
    renderChart(null);
    find('expense-empty-text').textContent = 'Loading expense breakdown…';
    renderBudgetOverview(null, null);
    renderReview(null);
    find('allocation-period').textContent = monthLabel(month);
    find('budget-threshold').textContent = '';
    tableMessage('Loading allocations…');
    showFeedback(find('dashboard-status'), 'Loading monthly figures…');
    try {
      const { summary, analysis } = await jsonRequest('/api/budgets/analysis?month=' + encodeURIComponent(month), 'GET', undefined, request.signal);
      if (request.signal.aborted) return;
      renderMetrics(summary);
      renderChart(summary);
      renderReview(summary);
      renderBudgetOverview(summary, analysis);
      fillBudgetTable(summary, analysis);
      showFeedback(find('dashboard-status'), '');
    } catch (error) {
      if (!request.signal.aborted) {
        showFeedback(find('dashboard-status'), 'Could not load monthly figures. ' + error.message, 'error');
        find('expense-empty-text').textContent = 'Expense breakdown unavailable.';
        tableMessage('Budget allocations unavailable.');
      }
    }
  }

  function changeMonth(value) {
    if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
      period.value = month;
      return;
    }
    month = value;
    period.value = month;
    find('previous-month').disabled = month === '0001-01';
    find('next-month').disabled = month === '9999-12';
    showFeedback(feedback, '');
    refresh();
    onMonthChange();
  }

  function navigate(offset) {
    const date = new Date(month + '-01T00:00:00.000Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    changeMonth(date.toISOString().slice(0, 7));
  }

  function openAllocation(allocation, deleting) {
    selectedAllocation = { ...allocation, month };
    const { category, id, allocated_amount_paise } = allocation;
    if (deleting) {
      find('budget-delete-description').textContent = 'Remove the ' + category + ' allocation for ' + monthLabel(month) + '?';
      showFeedback(find('budget-delete-error'), '');
      deleteDialog.showModal();
    } else {
      find('budget-dialog-title').textContent = (id ? 'Edit ' : 'Set ') + category + ' allocation';
      find('budget-dialog-month').textContent = monthLabel(month);
      editForm.elements.amount.value = id ? decimalRupees(allocated_amount_paise) : '';
      showFeedback(find('budget-form-error'), '');
      editDialog.showModal();
      editForm.elements.amount.focus();
    }
  }

  async function submit(event, deleting) {
    if (event.submitter?.formMethod === 'dialog') return;
    event.preventDefault();
    const action = deleting ? remove : save;
    if (action.disabled) return;
    action.disabled = true;
    const errorBox = find(deleting ? 'budget-delete-error' : 'budget-form-error');
    showFeedback(errorBox, '');
    const { id, category, month: budgetMonth } = selectedAllocation;
    const endpoint = '/api/budgets' + (id ? '/' + id : '');
    try {
      if (deleting) {
        await jsonRequest(endpoint, 'DELETE');
      } else {
        await jsonRequest(endpoint, id ? 'PUT' : 'POST', {
          budget_month: budgetMonth, category, allocated_amount: editForm.elements.amount.value,
        });
      }
      const dialog = deleting ? deleteDialog : editDialog;
      dialog.close();
      showFeedback(feedback, deleting ? 'Allocation deleted.' : 'Allocation saved.', 'success');
      onDataChange();
      await refresh();
      find('allocations-heading').focus({ preventScroll: true });
    } catch (error) {
      showFeedback(errorBox, [error.message, ...Object.values(error.details?.fields ?? {})].join(' '), 'error');
    } finally {
      action.disabled = false;
    }
  }

  editForm.addEventListener('submit', (event) => submit(event, false));
  deleteForm.addEventListener('submit', (event) => submit(event, true));
  for (const [dialog, action] of [[editDialog, save], [deleteDialog, remove]]) {
    dialog.addEventListener('cancel', (event) => {
      if (action.disabled) event.preventDefault();
    });
    dialog.querySelector('[formmethod="dialog"]').addEventListener('click', (event) => {
      if (action.disabled) event.preventDefault();
    });
  }

  find('allocations-heading').tabIndex = -1;
  period.addEventListener('change', () => changeMonth(period.value));
  find('previous-month').addEventListener('click', () => navigate(-1));
  find('next-month').addEventListener('click', () => navigate(1));
  find('review-month').addEventListener('click', () => onReview(month));
  refresh();
  return { refresh, selectedMonth: () => month };
}
