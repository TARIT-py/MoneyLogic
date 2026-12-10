import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { fixture, getCSV } from './helpers/server.js';

const month = '2026-12';
const mockedGemini = {
  GEMINI_MODEL: 'gemini-fixture',
  GEMINI_API_KEY: 'test-placeholder-only',
  NODE_OPTIONS: '--import=' + new URL('./helpers/mock-gemini-transport.js', import.meta.url).href,
};

async function importFixture(app, name) {
  const { body } = await app.preview(await getCSV(name));
  const saved = await app.commit(body);
  assert.equal(saved.status, 201);
}

async function allocate(app, category, allocated_amount) {
  const result = await app.api('POST', '/api/budgets', { budget_month: month, category, allocated_amount });
  assert.equal(result.status, 201);
}

function extractGeneratedPDFText(pdf) {
  const raw = pdf.toString('latin1');
  const streams = raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g);
  const pages = [];
  for (const stream of streams) {
    let text;
    try {
      text = inflateSync(Buffer.from(stream[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    const commands = [...text.matchAll(/\[((?:<[\da-f]+>|[-+\d.\s])+)\]\s*TJ/gi)];
    if (commands.length) {
      pages.push(commands.map(([_, sequence]) => [...sequence.matchAll(/<([\da-f]+)>/gi)]
        .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join('')).join('\n'));
    }
  }
  return pages;
}

function assertPDF(result, aiStatus) {
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'application/pdf');
  assert.match(result.headers.get('content-disposition'), /^attachment; filename=("?)financial-report-2026-12\.pdf\1$/);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('x-report-ai'), aiStatus);
  assert.match(result.body.subarray(0, 8).toString(), /^%PDF-/);
  assert.match(result.body.toString('latin1'), /%%EOF\s*$/);
  const pages = extractGeneratedPDFText(result.body);
  assert.ok(pages.length >= 2 && pages.length <= 4, 'Generated PDF must contain two to four readable pages');
  assert.equal([...result.body.toString('latin1').matchAll(/\/Type \/Page\b/g)].length, pages.length);
  for (const [index, page] of pages.entries()) {
    assert.ok(page.includes('Page ' + (index + 1)));
    assert.ok(page.split('\n').length > 5, 'PDF must have no blank spill pages');
  }
  return pages;
}

test('monthly report preserves the authoritative snapshot, warnings and independently calculated normal fixture', async (context) => {
  const app = await fixture(context);
  await importFixture(app, '01-normal.csv');
  await allocate(app, 'Food', '1000');
  await allocate(app, 'Travel', '120');

  const { status, body: { report, ai_configured } } = await app.api('GET', '/api/reports/monthly?month=' + month);
  assert.equal(status, 200);
  assert.equal(ai_configured, false);
  assert.deepEqual(report.period, { start: '2026-12-01', end: '2026-12-31' });
  const { summary, analysis } = report;
  assert.equal(summary.income_paise, '1500000');
  assert.equal(summary.expenses_paise, '295050');
  assert.equal(summary.savings_transfers_paise, '200000');
  assert.equal(summary.spendable_balance_paise, '1004950');
  assert.equal(summary.expense_ratio, 19.67);
  assert.equal(summary.savings_transfer_rate.toFixed(2), '13.33');
  assert.deepEqual(summary.categories.filter(({ amount_paise }) => amount_paise !== '0').map(({ category, amount_paise }) =>
    [category, amount_paise]), [['Food', '80050'], ['Travel', '15000'], ['Education', '90000'], ['Shopping', '110000']]);
  assert.equal(analysis.total_planned_paise, '112000');
  assert.deepEqual(analysis.observations.categories_exceeding_budget, [{ category: 'Travel', overrun_paise: '3000' }]);
  assert.match(report.warnings[0], /Incomplete or rejected rows are excluded/);
  assert.match(report.warnings[0], /count is unavailable/);
  assert.equal(report.ai.status, 'not_configured');
  const comparison = await app.api('GET', '/api/budgets/analysis?month=' + month);
  assert.deepEqual(comparison.body, { summary, analysis });
});

test('downloaded PDF has verified figures, pagination, budget overruns, and explicit no-AI reporting', async (context) => {
  const app = await fixture(context);
  await importFixture(app, '01-normal.csv');
  await allocate(app, 'Travel', '120');
  const pages = assertPDF(await app.api('POST', '/api/reports/monthly/pdf', { month, include_ai: true }), 'not_configured');
  assert.equal(pages.length, 2);
  assert.match(pages[0], /Monthly financial report/);
  assert.match(pages[0], /Reporting period 2026-12-01 to 2026-12-31/);
  assert.match(pages[0], /INR 15,000\.00/);
  assert.match(pages[0], /INR 2,950\.50/);
  assert.match(pages[0], /INR 10,049\.50/);
  assert.match(pages[0], /INR 800\.50/);
  assert.match(pages[1], /Budget overruns: Travel INR 30\.00/);
  assert.match(pages[1], /Incomplete or rejected rows are excluded/);
  assert.match(pages[1], /Gemini is not configured/);
  assert.match(pages[1], /does not provide professional financial advice/);
});

test('provisional and empty monthly reports preserve review and denominator states', async (context) => {
  const app = await fixture(context);
  await importFixture(app, '04-unusual.csv');
  await importFixture(app, '03-duplicates.csv');
  const result = await app.api('GET', '/api/reports/monthly?month=' + month);
  assert.equal(result.body.report.summary.review.provisional, true);
  assert.equal(result.body.report.analysis.observations.uncategorised_spending_paise, '615000');
  assert.equal(result.body.report.summary.review.duplicate_count, 2);
  assert.match(result.body.report.warnings.join('\n'), /Potential duplicate flags: 2/);
  const provisional = assertPDF(await app.api('POST', '/api/reports/monthly/pdf', { month }), 'not_configured');
  assert.match(provisional[0], /PROVISIONAL FIGURES/);
  assert.match(provisional[0], /INR -1,11,770\.00/);
  assert.match(provisional[1], /Uncategorised consumption: INR 6,150\.00/);
  const absent = await app.api('GET', '/api/reports/monthly?month=2028-02');
  assert.deepEqual(absent.body.report.period, { start: '2028-02-01', end: '2028-02-29' });
  assert.equal(absent.body.report.summary.expense_ratio, null);
  assert.equal(absent.body.report.summary.savings_transfer_rate, null);
});

test('report AI is opt-in, uses the same verified snapshot, and has a provider-failure fallback', async (context) => {
  const app = await fixture(context, mockedGemini);
  await importFixture(app, '01-normal.csv');
  const noAI = assertPDF(await app.api('POST', '/api/reports/monthly/pdf', { month }), 'not_requested');
  assert.match(noAI.join('\n'), /Gemini observations were not requested/);
  const included = assertPDF(await app.api('POST', '/api/reports/monthly/pdf', {
    month, include_ai: true, profile: 'young_professional', income_paise: '999900000000',
  }), 'included');
  assert.match(included.join('\n'), /Educational suggestion: Check this category alongside any known regular commitments/);
  assert.doesNotMatch(included.join('\n'), /999900000000|test-placeholder-only/);

  const broken = await fixture(context, { ...mockedGemini, GEMINI_FIXTURE_REPORT_FAIL: '1' });
  await importFixture(broken, '01-normal.csv');
  const fallback = assertPDF(await broken.api('POST', '/api/reports/monthly/pdf', { month, include_ai: true }), 'unavailable');
  assert.match(fallback.join('\n'), /Gemini could not produce validated observations/);
  assert.match(fallback[0], /INR 2,950\.50/);
});

test('report inputs, local-only origin signals and browser response headers are enforced', async (context) => {
  const app = await fixture(context);
  assert.equal((await app.api('GET', '/api/reports/monthly?month=2026-13')).status, 400);
  assert.equal((await app.api('POST', '/api/reports/monthly/pdf', { month, include_ai: 'true' })).status, 400);
  assert.equal((await app.api('POST', '/api/reports/monthly/pdf', { month, include_ai: true, profile: 'invented' })).status, 400);
  assert.equal((await app.api('GET', '/api/reports/monthly?month=' + month, undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  const dashboard = await app.api('GET', '/');
  assert.match(dashboard.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(dashboard.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(dashboard.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await app.api('GET', '/.env')).status, 404);
  assert.equal((await app.api('GET', '/data/finance.sqlite')).status, 404);
});
