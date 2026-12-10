import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { calculateSummary } from '../src/budget.js';
import { fixture, getCSV } from './helpers/server.js';

const month = '2026-12';
const fixtureCases = [
  {
    file: '01-normal.csv', month,
    totals: ['1500000', '295050', '200000', '1004950'],
    categories: { Food: '80050', Travel: '15000', Education: '90000', Shopping: '110000' },
    plans: { Food: ['1000', '19950', 80.05, 'approaching'], Travel: ['200', '5000', 75, 'on_track'] },
    planned: '120000', unbudgeted: '200000',
  },
  {
    file: '02-incomplete.csv', month, excluded: [3, 4, 5],
    totals: ['18000', '45000', '0', '-27000'], categories: { Travel: '45000' },
    plans: { Travel: ['400', '-5000', 112.5, 'over_budget'] },
    planned: '40000', unbudgeted: '0',
  },
  {
    file: '03-duplicates.csv', month,
    totals: ['0', '38000', '0', '-38000'], categories: { Travel: '38000' },
    plans: { Travel: ['380', '0', 100, 'at_limit'] },
    planned: '38000', unbudgeted: '0', duplicate: 2,
  },
  {
    file: '04-unusual.csv', month,
    totals: ['875000', '6914000', '5100000', '-11139000'],
    categories: { Shopping: '6299000', Uncategorised: '615000' },
    plans: { Shopping: ['60000', '-299000', 104.9833333333, 'over_budget'] },
    planned: '6000000', unbudgeted: '615000', uncategorised: 2, large: 1,
  },
  {
    file: '05-spending-patterns.csv', month: '2026-10',
    totals: ['1400000', '865000', '50000', '485000'],
    categories: { Food: '95000', Travel: '70000', Education: '700000' },
    plans: { Education: ['8000', '100000', 87.5, 'approaching'] },
    planned: '800000', unbudgeted: '165000',
  },
  {
    file: '05-spending-patterns.csv', month: '2026-11',
    totals: ['4500000', '880000', '800000', '2820000'],
    categories: { Food: '410000', Travel: '240000', Shopping: '170000', Entertainment: '60000' },
    plans: { Food: ['4000', '-10000', 102.5, 'over_budget'], Entertainment: ['750', '15000', 80, 'approaching'] },
    planned: '475000', unbudgeted: '410000',
  },
];

function closeTo(got, expected) {
  assert.ok(Math.abs(got - expected) < 1e-8, 'Expected ' + got + ' to be close to ' + expected);
}

async function readAnalysis(app, period = month) {
  const response = await app.api('GET', '/api/budgets/analysis?month=' + period);
  assert.equal(response.status, 200);
  return response.body;
}

function allocate(app, category, allocated_amount, budget_month = month) {
  return app.api('POST', '/api/budgets', { budget_month, category, allocated_amount });
}

function entry(description, amount, transaction_date = '2026-12-31', transaction_type = 'expense') {
  return { description, amount, transaction_date, transaction_type };
}

for (const scenario of fixtureCases) {
  test('independent calculation fixture ' + scenario.file + ' ' + scenario.month, { timeout: 10_000 }, async (context) => {
    const app = await fixture(context);
    let { body: preview } = await app.preview(await getCSV(scenario.file));
    assert.deepEqual((await readAnalysis(app)).summary.transaction_count, 0);
    if (scenario.excluded) {
      assert.equal(preview.summary.invalid, scenario.excluded.length);
      assert.equal((await app.commit(preview)).status, 422);
      ({ body: preview } = await app.preview(preview.rows.map((row) => ({
        ...row, included: !scenario.excluded.includes(row.line),
      }))));
    }
    assert.equal((await app.commit(preview)).status, 201);
    for (const [category, [amount]] of Object.entries(scenario.plans)) {
      assert.equal((await allocate(app, category, amount, scenario.month)).status, 201);
    }

    const { summary, analysis } = await readAnalysis(app, scenario.month);
    const { income_paise, expenses_paise, savings_transfers_paise, spendable_balance_paise } = summary;
    assert.deepEqual([income_paise, expenses_paise, savings_transfers_paise, spendable_balance_paise], scenario.totals);
    assert.deepEqual(
      Object.fromEntries(summary.categories.filter(({ amount_paise }) => amount_paise !== '0')
        .map(({ category, amount_paise }) => [category ?? 'Uncategorised', amount_paise])),
      scenario.categories,
    );
    for (const { category, percentage } of summary.categories) {
      closeTo(percentage, Number(scenario.categories[category ?? 'Uncategorised'] ?? 0) * 100 / Number(scenario.totals[1]));
    }
    if (scenario.totals[0] === '0') {
      assert.equal(summary.savings_transfer_rate, null);
      assert.equal(summary.expense_ratio, null);
    } else {
      closeTo(summary.expense_ratio, Number(scenario.totals[1]) * 100 / Number(scenario.totals[0]));
      closeTo(summary.savings_transfer_rate, Number(scenario.totals[2]) * 100 / Number(scenario.totals[0]));
    }
    assert.equal(analysis.total_planned_paise, scenario.planned);
    assert.equal(analysis.unbudgeted_spending_paise, scenario.unbudgeted);
    assert.equal(analysis.total_actual_paise, scenario.totals[1]);
    assert.equal(summary.review.duplicate_count, scenario.duplicate ?? 0);
    assert.equal(summary.review.pending_duplicate_count, 0);
    assert.equal(summary.review.uncategorised_count, scenario.uncategorised ?? 0);
    assert.equal(summary.review.large_expense_count, scenario.large ?? 0);
    assert.equal(summary.review.provisional, Boolean(scenario.uncategorised));
    for (const row of analysis.categories) {
      const plan = scenario.plans[row.category];
      if (plan) {
        const [, remaining, utilisation, status] = plan;
        assert.equal(row.remaining_paise, remaining);
        closeTo(row.utilisation, utilisation);
        assert.equal(row.status, status);
        assert.equal(row.actual_spending_paise, scenario.categories[row.category]);
      } else {
        assert.equal(row.status, 'unbudgeted');
        assert.equal(row.allocated_amount_paise, null);
        assert.equal(row.remaining_paise, null);
        assert.equal(row.utilisation, null);
      }
    }
    const over = analysis.categories.filter(({ status }) => status === 'over_budget');
    assert.deepEqual(analysis.observations.categories_exceeding_budget, over.map((row) => ({
      category: row.category, overrun_paise: row.remaining_paise.slice(1),
    })));
  });
}

test('validates month boundaries and returns null percentages for empty denominators', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  for (const invalid of ['', '?month=2026-2', '?month=2026-13', '?month=0000-12', '?month=2026-12&month=2026-11']) {
    assert.equal((await app.api('GET', '/api/summary' + invalid)).status, 400);
  }
  for (const record of [
    entry('Other-month income', '40', '2026-11-30', 'income'),
    entry('December income', '332.01', '2026-12-01', 'income'),
    entry('December savings', '80.02', '2026-12-31', 'savings_transfer'),
    entry('Other-month grocery', '120', '2027-01-01'),
  ]) assert.equal((await app.add(record)).status, 201);

  const { summary, analysis } = await readAnalysis(app);
  assert.equal(summary.income_paise, '33201');
  assert.equal(summary.savings_transfers_paise, '8002');
  assert.equal(summary.expenses_paise, '0');
  assert.equal(summary.spendable_balance_paise, '25199');
  assert.equal(summary.expense_ratio, 0);
  assert.ok(summary.categories.every(({ percentage }) => percentage === null));
  assert.deepEqual(analysis.observations.highest_spending_categories, []);

  const empty = (await app.api('GET', '/api/summary?month=2026-10')).body.summary;
  assert.equal(empty.transaction_count, 0);
  assert.equal(empty.savings_transfer_rate, null);
  const expensesOnly = (await readAnalysis(app, '2027-01')).summary;
  assert.equal(expensesOnly.expense_ratio, null);
  assert.equal(expensesOnly.spendable_balance_paise, '-12000');
});

test('creates, edits, persists, and deletes unique month/category allocations', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context, { BUDGET_APPROACHING_PERCENT: '90' });
  assert.equal((await allocate(app, 'Savings', '200')).status, 422);
  assert.equal((await allocate(app, 'Food', '0')).status, 422);
  assert.equal((await allocate(app, 'Food', '2.001')).status, 422);
  assert.equal((await allocate(app, 'Food', '10', '2026-00')).status, 422);
  assert.equal((await app.add(entry('Grocery', '90'))).status, 201);
  const { body, status } = await allocate(app, 'Food', '100');
  assert.equal(status, 201);
  const { id } = body.budget;
  const endpoint = '/api/budgets/' + id;
  assert.equal((await allocate(app, 'Food', '100')).status, 409);
  assert.equal((await allocate(app, 'Food', '50', '2026-11')).status, 201);
  assert.equal((await readAnalysis(app)).analysis.categories[0].status, 'approaching');

  assert.equal((await app.api('PUT', endpoint, { budget_month: month, category: 'Food', allocated_amount: '100.01' })).status, 200);
  assert.equal((await readAnalysis(app)).analysis.categories[0].status, 'on_track');
  assert.equal((await app.api('PUT', endpoint, { budget_month: '2026-11', category: 'Food', allocated_amount: '99' })).status, 409);
  assert.equal((await app.api('PUT', endpoint, { budget_month: month, category: 'Food', allocated_amount: '90.01' })).status, 200);
  await app.stop();
  await app.start();
  assert.equal((await app.api('GET', '/api/budgets?month=' + month)).body.budgets[0].allocated_amount_paise, 9001);
  assert.equal((await readAnalysis(app)).analysis.categories[0].remaining_paise, '1');
  assert.equal((await app.api('DELETE', endpoint)).status, 204);
  assert.equal((await app.api('DELETE', endpoint)).status, 404);
  assert.equal((await app.api('DELETE', '/api/budgets/invalid')).status, 400);
  assert.equal((await readAnalysis(app)).analysis.categories[0].status, 'unbudgeted');
});

test('migrates version 1 without altering records and makes legacy duplicate review explicit', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const record = entry('Grocery', '9.01');
  const first = (await app.add(record)).body.transaction;
  const second = (await app.add({ ...record, confirm_duplicate: true })).body.transaction;
  await app.stop();

  const database = new DatabaseSync(app.database);
  const original = database.prepare('SELECT * FROM transactions ORDER BY id').all();
  database.exec('DROP TABLE duplicate_reviews; DROP TABLE budgets; PRAGMA user_version = 1;');
  database.close();

  await app.start();
  const migrated = new DatabaseSync(app.database, { readOnly: true });
  assert.deepEqual(migrated.prepare('SELECT * FROM transactions ORDER BY id').all(), original);
  assert.equal(migrated.prepare('PRAGMA user_version').get().user_version, 2);
  migrated.close();

  const review = (await readAnalysis(app)).summary.review;
  assert.equal(review.pending_duplicate_count, 2);
  assert.equal(review.provisional, true);
  const url = '/' + first.id;
  assert.equal((await app.request('PUT', url, record)).status, 409);
  assert.equal((await app.request('PUT', url, { ...record, confirm_duplicate: true })).status, 200);
  const resolved = (await readAnalysis(app)).summary;
  assert.equal(resolved.review.duplicate_count, 2);
  assert.equal(resolved.review.provisional, false);
  assert.equal(resolved.expenses_paise, '1802');
  assert.equal((await app.request('PUT', url, { ...record, description: 'Other grocery' })).status, 200);
  assert.equal((await app.request('PUT', url, record)).status, 409);
  assert.equal((await app.request('DELETE', '/' + second.id)).status, 204);
  assert.equal((await readAnalysis(app)).summary.expenses_paise, '901');
});

test('keeps per-transaction and aggregate paise exact at large values', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  assert.equal((await app.add(entry('Fictional textbook', '999999999.99'))).status, 201);
  assert.equal((await app.add(entry('Fictional allowance', '999999999.98', '2026-12-01', 'income'))).status, 201);
  const { summary } = await readAnalysis(app);
  assert.equal(summary.spendable_balance_paise, '-1');
  const largeAggregate = calculateSummary(month, [
    { transaction_type: 'income', amount_paise: 900719925474099300n },
    { transaction_type: 'expense', amount_paise: 900719925474099299n, category: 'Food' },
  ]);
  assert.equal(largeAggregate.expenses_paise, '900719925474099299');
  assert.equal(largeAggregate.spendable_balance_paise, '1');
});
