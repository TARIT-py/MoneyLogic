import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fixture, getCSV } from './helpers/server.js';

const header = 'transaction_date,description,amount,transaction_type,category,notes\n';
const grocery = {
  transaction_date: '2026-12-10', description: 'Grocery shopping', amount: '800.25',
  transaction_type: 'expense', category: '', notes: 'Fictional record',
};

test('creates and lists valid transactions with exact paise and separate types', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { status, body } = await app.add(grocery);
  assert.equal(status, 201);
  assert.equal(body.transaction.amount_paise, 80025);
  assert.equal(body.transaction.category, 'Food');
  assert.equal(body.transaction.source, 'manual');
  assert.ok(body.transaction.created_at);
  assert.equal((await app.add({ ...grocery, amount: '99.01', transaction_type: 'income' })).body.transaction.category, 'Other');
  assert.equal((await app.add({ ...grocery, amount: '400', transaction_type: 'savings_transfer' })).body.transaction.category, 'Savings');
  assert.deepEqual((await app.list('?type=expense')).map(({ transaction_type }) => transaction_type), ['expense']);
  assert.deepEqual((await app.list('?type=savings_transfer')).map(({ amount_paise }) => amount_paise), [40000]);
  assert.equal((await app.list('?month=2026-12&category=Food&search=GROCERY&sort=amount_asc')).length, 1);
  assert.equal((await app.list('?month=2026-11')).length, 0);
  assert.deepEqual((await app.list('?sort=amount_desc')).map(({ amount_paise }) => amount_paise), [80025, 40000, 9901]);
  assert.equal((await app.request('GET', '?sort=unexpected')).status, 400);
});

test('rejects invalid input, including impossible dates and malformed amounts', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  for (const transaction_date of ['2026-02-29', '2026-04-31', '12/10/2026', '2026-12-01T10:30', '0000-01-01', '']) {
    const response = await app.add({ ...grocery, transaction_date });
    assert.equal(response.status, 422);
    assert.ok(response.body.fields.transaction_date);
  }
  for (const amount of ['0', '-5', '20.001', '123abc', '₹800', '1,000', '1e3', '1000000000', '', {}, null]) {
    const response = await app.add({ ...grocery, amount });
    assert.equal(response.status, 422);
    assert.ok(response.body.fields.amount);
  }
  for (const [name, value] of [
    ['transaction_type', 'transfer'], ['description', '   '], ['category', 'Savings'], ['notes', 'a'.repeat(501)],
  ]) {
    const response = await app.add({ ...grocery, [name]: value });
    assert.equal(response.status, 422);
    assert.ok(response.body.fields[name]);
  }
  assert.equal((await app.add({ ...grocery, transaction_type: 'savings_transfer', category: 'Food' })).status, 422);
  assert.equal((await app.request('POST', '', [])).status, 400);
  assert.deepEqual(await app.list(), []);
});

test('edits while preserving category and provenance, then deletes by ID', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { body } = await app.add({ ...grocery, category: 'Other' });
  const { id, created_at: created } = body.transaction;
  const updated = await app.request('PUT', '/' + id, { ...grocery, category: undefined, description: 'Metro fee', amount: '99.95' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.transaction.description, 'Metro fee');
  assert.equal(updated.body.transaction.amount_paise, 9995);
  assert.equal(updated.body.transaction.category, 'Other');
  assert.equal(updated.body.transaction.source, 'manual');
  assert.equal(updated.body.transaction.created_at, created);
  assert.ok(updated.body.transaction.updated_at >= created);
  assert.equal((await app.request('DELETE', '/not-an-id')).status, 400);
  assert.equal((await app.request('DELETE', '/' + id)).status, 204);
  assert.equal((await app.request('DELETE', '/' + id)).status, 404);
  assert.equal((await app.request('PUT', '/' + id, grocery)).status, 404);
  assert.deepEqual(await app.list(), []);
});

test('imports the normal dataset only after review and rejects a replayed preview', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { body: preview } = await app.preview(await getCSV('01-normal.csv'));
  assert.deepEqual(preview.summary, { ready: 6, invalid: 0, excluded: 0, flagged: 0 });
  assert.equal((await app.list()).length, 0);
  assert.equal((await app.request('POST', '/import/commit', { rows: preview.rows })).status, 400);
  const result = await app.commit(preview);
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.summary, { successful: 6, rejected: 0, flagged: 0, skipped: 0 });
  assert.ok((await app.list()).every(({ source }) => source === 'csv'));
  assert.equal((await app.commit(preview)).status, 409);
  assert.equal((await app.list()).length, 6);
});

test('keeps incomplete rows reviewable, supports correction and explicitly excludes invalid rows', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { body: preview } = await app.preview(await getCSV('02-incomplete.csv'));
  assert.deepEqual(preview.summary, { ready: 2, invalid: 3, excluded: 0, flagged: 0 });
  assert.deepEqual(preview.rows.filter(({ errors }) => Object.keys(errors).length).map(({ line }) => line), [3, 4, 5]);
  assert.equal((await app.commit(preview)).status, 422);
  assert.deepEqual(await app.list(), []);

  const { body: corrected } = await app.preview(preview.rows.map((row) => {
    if (row.line === 3) return { ...row, values: { ...row.values, amount: '220.50' } };
    return { ...row, included: !Object.keys(row.errors).length };
  }));
  const { status, body } = await app.commit(corrected);
  assert.equal(status, 201);
  assert.deepEqual(body.summary, { successful: 3, rejected: 2, flagged: 0, skipped: 0 });
  assert.deepEqual(body.skipped.map(({ line, errors }) => [line, Object.keys(errors)[0]]), [[4, 'description'], [5, 'transaction_date']]);
  assert.equal((await app.list('?search=grocery'))[0].amount_paise, 22050);
});

test('warns on manual and CSV duplicates and allows keeping or removing them', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { body: preview } = await app.preview(await getCSV('03-duplicates.csv'));
  assert.equal(preview.summary.flagged, 2);
  assert.deepEqual(preview.rows[0].warnings[0].lines, [3]);
  const selected = preview.rows.map((row) => ({ ...row, included: row.line !== 3 }));
  const { body: revised } = await app.preview(selected);
  assert.equal(revised.summary.flagged, 0);
  assert.equal((await app.commit(revised)).body.summary.skipped, 1);

  const matching = {
    ...grocery, transaction_date: '2026-12-11', description: 'METRO    fare', amount: '90.00',
  };
  const conflict = await app.add(matching);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.warnings[0].code, 'potential_duplicate');
  assert.equal(conflict.body.warnings[0].transactionIds.length, 1);
  const kept = await app.add({ ...matching, confirm_duplicate: true });
  assert.equal(kept.status, 201);
  assert.equal((await app.list()).filter(({ warnings }) => warnings.length).length, 2);
  assert.equal((await app.request('DELETE', '/' + kept.body.transaction.id)).status, 204);
  assert.equal((await app.list()).filter(({ warnings }) => warnings.length).length, 0);
});

test('requires review again if an existing duplicate appears during CSV review', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const csv = header + '2026-12-10,Grocery shopping,800.25,expense,,\n';
  const { body: preview } = await app.preview(csv);
  assert.equal(preview.summary.flagged, 0);
  await app.add(grocery);
  const stale = await app.commit(preview);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.preview.summary.flagged, 1);
  assert.equal((await app.list()).length, 1);
  const accepted = await app.commit(stale.body.preview);
  assert.equal(accepted.body.summary.flagged, 1);
  assert.equal((await app.list()).length, 2);
});

test('supports CSV punctuation, quoted newlines, BOM, and recoverable width errors', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const csv = '\uFEFF' + header.trimEnd() + '\r\n' +
    '2024-02-29,"Grocery, ""fictional""",1.05,expense,,"a\r\nb"\r\n' +
    '2026-12-12,Metro,9,expense,Travel\r\n' +
    '2026-12-13,Bus,9,expense,Travel,';
  const { body: preview } = await app.preview(csv);
  assert.equal(preview.rows[0].values.description, 'Grocery, "fictional"');
  assert.equal(preview.rows[0].values.notes, 'a\nb');
  assert.equal(preview.rows[1].line, 4);
  assert.ok(preview.rows[1].errors.columns);
  assert.equal(preview.rows[2].values.notes, '');
  assert.equal((await app.preview(header + '2026-12-10,"unclosed')).status, 400);
  assert.equal((await app.preview(header + '2026-12-10,a"b,8,expense,Food,')).status, 400);
  assert.equal((await app.preview('amount,description\n1,Grocery')).status, 400);
  assert.equal((await app.preview(header + header.repeat(501))).status, 413);
});

test('flags large and unresolved expenses and accepts both spending profiles', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const { body: unusual } = await app.preview(await getCSV('04-unusual.csv'));
  assert.deepEqual(unusual.summary, { ready: 5, invalid: 0, excluded: 0, flagged: 3 });
  assert.equal(unusual.rows[0].warnings[0].code, 'large_expense');
  assert.equal(unusual.rows[2].warnings[0].code, 'unresolved_category');
  assert.deepEqual(unusual.rows[4].warnings, []);
  assert.equal((await app.commit(unusual)).status, 201);
  assert.equal((await app.list('?category=unresolved')).length, 2);

  const { body: profiles } = await app.preview(await getCSV('05-spending-patterns.csv'));
  assert.deepEqual(profiles.summary, { ready: 12, invalid: 0, excluded: 0, flagged: 0 });
  await app.commit(profiles);
  assert.equal((await app.list('?month=2026-10')).length, 6);
  assert.equal((await app.list('?month=2026-11')).length, 6);
  const explicit = await app.add({ ...grocery, description: 'Textbook', category: null });
  assert.equal(explicit.body.transaction.category, null);
});

test('preserves transactions through server restart', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  const first = (await app.add(grocery)).body.transaction;
  await app.stop();
  await app.start();
  assert.deepEqual(await app.list(), [first]);
});

test('rolls back the entire import if a later SQLite insert fails', { timeout: 10_000 }, async (context) => {
  const app = await fixture(context);
  await app.add(grocery);
  const database = new DatabaseSync(app.database);
  try {
    database.exec("CREATE TRIGGER simulate_failure BEFORE INSERT ON transactions WHEN NEW.description = 'Reject synthetic row' BEGIN SELECT RAISE(ABORT, 'forced test failure'); END;");
  } finally {
    database.close();
  }
  const csv = header + '2026-12-08,Metro,18,expense,Travel,\n2026-12-09,Reject synthetic row,19,expense,Other,';
  const { body: preview } = await app.preview(csv);
  assert.equal(preview.summary.ready, 2);
  assert.equal((await app.commit(preview)).status, 500);
  assert.deepEqual((await app.list()).map(({ description }) => description), [grocery.description]);
});
