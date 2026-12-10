import { calculate, profiles } from './model.js';

const byId = (id) => document.getElementById(id);
const inr = new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency' });
const percentages = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const colors = ['#17624c', '#a56634', '#4b6796', '#3c9d81', '#9273b2', '#a5ab7c'];
const allocations = Object.fromEntries(Object.entries(profiles).map(([id, profile]) => [id, { ...profile.allocations }]));
const setText = (id, text) => { byId(id).textContent = text; };
const money = (paise) => inr.format(paise / 100);
const percent = (value) => value === null ? '—' : percentages.format(value) + '%';
const profileControl = byId('profile');
const filter = byId('filter');
const dialog = byId('budget-dialog');
const amountInput = byId('allocation');
let editingCategory;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function tableRow(values, headings = []) {
  const row = element('tr');
  values.forEach((value, index) => {
    const column = element(headings.includes(index) ? 'th' : 'td');
    if (headings.includes(index)) column.scope = 'row';
    if (value instanceof Node) column.append(value);
    else column.textContent = value;
    row.append(column);
  });
  return row;
}

function pairedList(target, rows) {
  target.replaceChildren(...rows.map(([label, value]) => {
    const pair = element('div');
    pair.append(element('dt', label), element('dd', value));
    return pair;
  }));
}

function renderBreakdown(breakdown, totals) {
  let stop = 0;
  const painted = [];
  const rows = breakdown
    .map((row, index) => ({ ...row, color: colors[index] }))
    .filter(({ actual }) => actual > 0)
    .sort((a, b) => b.actual - a.actual);

  byId('categories').replaceChildren(...rows.map(({ category, actual, share, color }, index) => {
    const from = stop;
    stop = index === rows.length - 1 ? 100 : stop + share;
    painted.push(color + ' ' + from + '% ' + stop + '%');
    const row = element('li');
    const chip = element('span', undefined, 'legend-dot');
    chip.style.backgroundColor = color;
    chip.setAttribute('aria-hidden', 'true');
    row.append(chip, element('span', category), element('strong', money(actual)), element('small', percent(share)));
    return row;
  }));
  byId('donut').style.background = painted.length ? 'conic-gradient(' + painted.join(', ') + ')' : '#e7ece8';
  setText('chart-total', money(totals.expense));
}

function renderBudgetOverview(summary) {
  setText('planned', money(summary.planned));
  setText('allocated-actual', money(summary.allocatedActual));
  setText('unbudgeted', money(summary.unbudgeted) + ' in categories without an allocation.');
  const preview = summary.breakdown.filter(({ plan }) => plan).slice(0, 3);
  const cards = preview.map(({ category, utilisation, state }) => {
    const item = element('div', undefined, 'progress');
    const labels = element('div', undefined, 'progress-label');
    labels.append(element('strong', category), element('span', percent(utilisation)));
    const track = element('div', undefined, 'progress-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = element('span', undefined, state === 'Over budget' ? 'over' : state === 'Near limit' ? 'near' : '');
    fill.style.width = Math.min(utilisation, 100) + '%';
    track.append(fill);
    item.append(labels, track);
    return item;
  });
  byId('budget-preview').replaceChildren(...(cards.length ? cards : [element('p', 'No sample allocations.', 'supporting')]));
}

function renderTransactions() {
  const records = profiles[profileControl.value].transactions
    .filter((record) => filter.value === 'all' || record[3] === filter.value)
    .sort(([a], [b]) => b.localeCompare(a));
  const typeNames = { income: 'Income', expense: 'Expense', savings: 'Savings transfer' };
  setText('transaction-count', records.length + (records.length === 1 ? ' fictional record' : ' fictional records'));
  byId('transaction-rows').replaceChildren(...records.map(([date, description, category, type, paise]) => {
    const row = tableRow([
      description,
      dates.format(new Date(date + 'T00:00:00Z')),
      category,
      element('span', typeNames[type], 'type-pill ' + type),
      money(paise),
    ], [0]);
    row.cells[4].className = 'number';
    return row;
  }));
}

function renderBudgetTable(breakdown) {
  byId('budget-rows').replaceChildren(...breakdown.map(({ category, plan, actual, remaining, utilisation, state }) => {
    const stateLabel = element('span', state, 'type-pill budget-pill ' + state.toLowerCase().replaceAll(' ', '-'));
    const meter = element('div', undefined, 'utilisation');
    meter.append(element('span', percent(utilisation)), stateLabel);
    const edit = element('button', 'Edit', 'button compact');
    edit.type = 'button';
    edit.dataset.category = category;
    edit.setAttribute('aria-label', 'Edit ' + category + ' allocation');
    const row = tableRow([
      category, plan ? money(plan) : '—', money(actual), remaining === null ? '—' : money(remaining), meter, edit,
    ], [0]);
    for (const index of [1, 2, 3]) row.cells[index].className = 'number';
    return row;
  }));
  const id = profileControl.value;
  byId('reset-budget').disabled = breakdown.every(({ category, plan }) => plan === (profiles[id].allocations[category] ?? 0));
}

function renderInsights(summary) {
  const largest = [...summary.breakdown].sort((a, b) => b.actual - a.actual)[0];
  const over = summary.breakdown.filter(({ state }) => state === 'Over budget');
  const notes = [
    largest.category + ' is the largest expense category at ' + money(largest.actual) + ' (' + percent(largest.share) + ' of expenses).',
    over.length ? over.map(({ category, remaining }) => category + ' is ' + money(-remaining) + ' over its sample allocation').join('. ') + '.'
      : 'No allocated category is over budget.',
    profileControl.value === 'student'
      ? 'For the student example, compare the allowance with recurring travel and term-related education costs before choosing category limits.'
      : 'For the professional example, distinguish regular commuting costs from purchases that vary month to month before choosing category limits.',
  ];
  byId('insight-list').replaceChildren(...notes.map((note) => element('li', note)));
}

function render() {
  const id = profileControl.value;
  const profile = profiles[id];
  const summary = calculate(profile.transactions, allocations[id]);
  const { totals, breakdown, balance } = summary;

  setText('scenario-month', profile.month);
  setText('income', money(totals.income));
  setText('expenses', money(totals.expense));
  setText('savings', money(totals.savings));
  setText('balance', money(balance));
  setText('expense-rate', percent(totals.income ? totals.expense / totals.income * 100 : null) + ' of monthly income');
  setText('savings-rate', percent(totals.income ? totals.savings / totals.income * 100 : null) + ' of monthly income');
  renderBreakdown(breakdown, totals);
  renderBudgetOverview(summary);
  renderTransactions();
  renderBudgetTable(breakdown);
  renderInsights(summary);

  setText('report-period', profile.name + ' · ' + profile.month);
  pairedList(byId('report-summary'), [
    ['Income', money(totals.income)], ['Expenses', money(totals.expense)],
    ['Savings transfers', money(totals.savings)], ['Spendable balance', money(balance)],
  ]);
  byId('report-rows').replaceChildren(...breakdown.map(({ category, actual, share, plan, utilisation }) => {
    const row = tableRow([category, money(actual), percent(share), plan ? money(plan) : '—', percent(utilisation)], [0]);
    for (let index = 1; index < row.cells.length; index++) row.cells[index].className = 'number';
    return row;
  }));
}

function highlightNavigation() {
  const links = [...document.querySelectorAll('nav a')];
  const current = links.find((link) => link.hash === location.hash) ?? links[0];
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  setText('location', current.lastChild.textContent.trim());
}

profileControl.addEventListener('change', () => {
  filter.value = 'all';
  setText('budget-status', '');
  render();
});
filter.addEventListener('change', renderTransactions);
window.addEventListener('hashchange', highlightNavigation);
byId('print-report').addEventListener('click', () => window.print());
byId('reset-budget').addEventListener('click', () => {
  const id = profileControl.value;
  allocations[id] = { ...profiles[id].allocations };
  render();
  setText('budget-status', 'Sample allocations reset.');
  byId('budget').focus({ preventScroll: true });
});

byId('budget-rows').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-category]');
  if (!button) return;
  editingCategory = button.dataset.category;
  setText('edit-category', editingCategory + ' · ' + profiles[profileControl.value].month);
  setText('allocation-error', '');
  amountInput.value = ((allocations[profileControl.value][editingCategory] ?? 0) / 100).toFixed(2);
  dialog.showModal();
  amountInput.select();
});
byId('cancel-edit').addEventListener('click', () => dialog.close());
byId('budget-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amountInput.value)) {
    setText('allocation-error', 'Enter an amount with up to two decimal places.');
    return;
  }
  const [rupees, fraction = ''] = amountInput.value.split('.');
  allocations[profileControl.value][editingCategory] = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  dialog.close();
  render();
  setText('budget-status', editingCategory + ' allocation updated for this tab.');
  const edit = [...byId('budget-rows').querySelectorAll('button')].find((button) => button.dataset.category === editingCategory);
  edit?.focus();
});

highlightNavigation();
render();
