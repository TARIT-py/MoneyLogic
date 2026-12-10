import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAI, assistantInput } from '../src/ai.js';
import { buildAIContext } from '../src/ai-evidence.js';
import { openDatabase } from '../src/db.js';
import { saveBudget } from '../src/budget.js';
import { saveManualTransaction } from '../src/transactions.js';
import { fixture, getCSV } from './helpers/server.js';
import { modelPlan, providerReply } from './helpers/gemini-fixture.js';

const env = { GEMINI_API_KEY: 'test-only-placeholder', GEMINI_MODEL: 'gemini-test-model' };
const input = { month: '2026-12', profile: 'student', mode: 'analysis', question: 'Summarise this month.' };
const expense = { transaction_date: '2026-12-02', amount: '800.50', transaction_type: 'expense', description: 'Grocery demo' };
const ambiguous = { description: 'Theatre matinee ticket', transaction_type: 'expense' };

function databaseFor(context) {
  const database = openDatabase(':memory:');
  context.after(() => database.close());
  saveManualTransaction(database, { ...expense, notes: 'This local-only note must not leave SQLite.' });
  saveManualTransaction(database, { ...expense, transaction_type: 'income', description: 'Fictional income', amount: '15000' });
  saveManualTransaction(database, { ...expense, transaction_type: 'savings_transfer', description: 'Fictional savings transfer', amount: '2000' });
  saveBudget(database, { budget_month: input.month, category: 'Food', allocated_amount: '750' });
  return database;
}

function serializedMock(plan, inspect = () => {}) {
  return async (requestInput, init) => {
    const request = new Request(requestInput, init);
    const body = await request.json();
    inspect(request, body, JSON.parse(body.contents[0].parts[0].text));
    return providerReply(plan);
  };
}

function problem(code, status) {
  return (error) => error.details?.code === code && error.status === status;
}

test('Gemini configuration is server-only and SDK sends the configured model and JSON schema', async (context) => {
  const database = databaseFor(context);
  let calls = 0;
  const ai = createAI({ env, fetch: serializedMock(modelPlan(), (request, requestBody, payload) => {
    calls += 1;
    assert.equal(new URL(request.url).hostname, 'generativelanguage.googleapis.com');
    assert.match(request.url, /\/v1beta\/models\/gemini-test-model:generateContent$/);
    assert.equal(request.headers.get('x-goog-api-key'), env.GEMINI_API_KEY);
    assert.equal(requestBody.generationConfig.responseMimeType, 'application/json');
    assert.equal(requestBody.generationConfig.responseJsonSchema.type, 'object');
    assert.equal(payload.evidence.expenses.values.amount, '₹800.50');
    assert.equal(payload.evidence.savings.values.amount, '₹2,000.00');
    assert.equal(payload.evidence.incomplete_records.values.historical_rejected_count, 'Unavailable');
    assert.doesNotMatch(JSON.stringify(payload), /local-only note|Grocery demo|test-only-placeholder/);
  }) });
  assert.deepEqual(Object.keys(ai.status), ['configured', 'message']);
  assert.equal(calls, 0);
  const response = await ai.analyze(buildAIContext(database, 80, assistantInput(input)));
  assert.equal(calls, 1);
  assert.equal(response.verified_evidence.expenses.values.amount, '₹800.50');
  assert.equal(response.verified_evidence.spending_food.values.share_of_expenses, '100%');
});

test('missing key or bad configuration stays local and leaves deterministic categorisation available', async (context) => {
  const app = await fixture(context);
  const status = await app.api('GET', '/api/ai/status');
  assert.equal(status.body.configured, false);
  assert.match(status.body.message, /GEMINI_API_KEY/);
  const blocked = await app.api('POST', '/api/ai/assistant', input);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.body.code, 'gemini_not_configured');
  assert.equal((await app.add(expense)).status, 201);
  assert.equal((await app.api('GET', '/api/summary?month=' + input.month)).body.summary.expenses_paise, '80050');
  const rule = await app.api('POST', '/api/ai/category', { ...ambiguous, description: 'Metro commute' });
  assert.equal(rule.body.suggestion.source, 'rule');
  assert.equal(rule.body.suggestion.category, 'Travel');
  assert.equal(createAI({ env: { ...env, GEMINI_TIMEOUT_MS: 'oops' } }).status.configured, false);
  assert.equal(createAI({ env: { ...env, GEMINI_MODEL: 'outside-choice' } }).status.configured, false);
});

test('SDK identifies quota errors without retrying or exposing provider details', async (context) => {
  let calls = 0;
  const ai = createAI({ env, fetch: async () => {
    calls++;
    return Response.json({ error: { status: 'RESOURCE_EXHAUSTED', message: 'test-only-placeholder' } }, { status: 429 });
  } });
  await assert.rejects(ai.analyze(buildAIContext(databaseFor(context), 80, assistantInput(input))), (error) => {
    assert.equal(problem('gemini_quota', 429)(error), true);
    assert.doesNotMatch(error.message, /test-only-placeholder/);
    return true;
  });
  assert.equal(calls, 1);
});

test('SDK maps network failures to a recoverable user-facing error', async (context) => {
  const ai = createAI({ env, fetch: async () => { throw new TypeError('getaddrinfo test-only-placeholder'); } });
  await assert.rejects(ai.analyze(buildAIContext(databaseFor(context), 80, assistantInput(input))), (error) => {
    assert.equal(problem('gemini_unavailable', 503)(error), true);
    assert.doesNotMatch(error.message, /getaddrinfo|test-only-placeholder/);
    return true;
  });
});

test('SDK times out a stalled request using its abort signal', async (context) => {
  const ai = createAI({
    env: { ...env, GEMINI_TIMEOUT_MS: '100' },
    fetch: async (inputRequest, init) => {
      const { signal } = new Request(inputRequest, init);
      return new Promise((resolve, reject) => {
        const keepAlive = setTimeout(() => resolve(providerReply(modelPlan())), 2_000);
        signal.addEventListener('abort', () => {
          clearTimeout(keepAlive);
          reject(signal.reason);
        }, { once: true });
      });
    },
  });
  await assert.rejects(ai.analyze(buildAIContext(databaseFor(context), 80, assistantInput(input))), problem('gemini_timeout', 504));
});

test('malformed, unsafe and schema-invalid Gemini responses never become chat content', async (context) => {
  const contextData = buildAIContext(databaseFor(context), 80, assistantInput(input));
  for (const payload of [
    '{malformed', modelPlan({ recommendations: ['buy an investment product'] }),
    modelPlan({ fabricated_total_paise: '99999' }),
    modelPlan({ summary: 'Your income is ₹9000' }),
    modelPlan({ evidence_references: null }),
  ]) {
    const ai = createAI({ env, fetch: serializedMock(payload) });
    await assert.rejects(ai.analyze(contextData), problem('invalid_ai_response', 502));
  }
  const blocked = createAI({ env, fetch: async () => providerReply(modelPlan(), 'SAFETY') });
  await assert.rejects(blocked.analyze(contextData), problem('invalid_ai_response', 502));
});

test('unsupported evidence, wrong evidence types, and ungrounded recommendations are rejected', async (context) => {
  const contextData = buildAIContext(databaseFor(context), 80, assistantInput(input));
  for (const plan of [
    modelPlan({ key_observations: ['private_rent'], evidence_references: ['private_rent', 'spending_food'] }),
    modelPlan({ spending_patterns: ['expenses'] }),
    modelPlan({ recommendations: [{ action: 'set_category_limit', evidence_ref: 'spending_food' }] }),
    modelPlan({ limitations: ['no_income'] }),
  ]) {
    const ai = createAI({ env, fetch: serializedMock(plan) });
    await assert.rejects(ai.analyze(contextData), problem('invalid_ai_response', 502));
  }
});

test('student and young professional prompts pair with final expense and budget prompts', async (context) => {
  const database = databaseFor(context);
  const studentAI = createAI({ env, fetch: serializedMock(modelPlan(), (_request, body) => {
    const system = body.systemInstruction.parts[0].text;
    assert.match(system, /verified summary/);
    assert.match(system, /student profile/);
  }) });
  const student = await studentAI.analyze(buildAIContext(database, 80, assistantInput(input)));
  assert.match(student.recommendations[0].text, /student-style/);

  const budgetPlan = modelPlan({
    summary: 'budget_review', spending_patterns: [],
    budget_concerns: ['budget_food'], recommendations: [{ action: 'review_allocation', evidence_ref: 'budget_food' }],
    evidence_references: ['expenses', 'budget_food'],
  });
  const professionalAI = createAI({ env, fetch: serializedMock(budgetPlan, (_request, body) => {
    const system = body.systemInstruction.parts[0].text;
    assert.match(system, /young-professional profile/);
    assert.match(system, /existing allocations and actual consumption/);
  }) });
  const professional = await professionalAI.analyze(buildAIContext(database, 80, assistantInput({
    ...input, profile: 'young_professional', mode: 'budget',
  })));
  assert.match(professional.recommendations[0].text, /recurring commitments/);
  assert.equal(professional.verified_evidence.budget_food.budget_status, 'over_budget');
});

test('concept explanations use no financial payload and missing information has a scoped answer', async (context) => {
  const database = databaseFor(context);
  const concept = modelPlan({
    summary: 'concept_explanation', key_observations: [], spending_patterns: [], recommendations: [],
    assumptions: [], concepts: ['savings_vs_balance'], evidence_references: [],
  });
  const ai = createAI({ env, fetch: serializedMock(concept, (_request, body, payload) => {
    assert.deepEqual(payload.evidence, {});
    assert.deepEqual(payload.previous_questions, []);
    assert.match(body.systemInstruction.parts[0].text, /plain language/);
  }) });
  const response = await ai.analyze(buildAIContext(database, 80, assistantInput({
    ...input, mode: 'explain', previous_questions: ['How much did I record in Travel?'],
  })));
  assert.match(response.concepts[0].explanation, /set aside/);

  const unavailableAI = createAI({ env, fetch: serializedMock({
    ...concept, summary: 'unavailable', concepts: [], limitations: ['no_comparison_months'],
  }) });
  const unavailable = await unavailableAI.analyze(buildAIContext(database, 80, assistantInput(input)));
  assert.match(unavailable.limitations[0], /single month/);
  assert.deepEqual(unavailable.verified_evidence, {});
});

test('ambiguous category requests can suggest or abstain without writing any category', async (context) => {
  const database = databaseFor(context);
  const before = saveManualTransaction(database, { ...expense, ...ambiguous }).category;
  assert.equal(before, null);
  const id = database.prepare('SELECT id FROM transactions WHERE description = ?').get(ambiguous.description).id;
  const ai = createAI({ env, fetch: serializedMock({
    category: 'Entertainment', confidence: 'medium', reason_code: 'leisure_event',
  }, (_request, _body, sent) => {
    assert.deepEqual(Object.keys(sent), ['description', 'allowed_categories']);
    assert.equal(sent.description, ambiguous.description);
  }) });
  const result = await ai.categorise(database, { ...ambiguous, transaction_id: id });
  assert.deepEqual(result, {
    source: 'gemini', category: 'Entertainment', confidence: 'medium', reason: 'The description suggests a ticket or activity for leisure.',
  });
  assert.equal(database.prepare('SELECT category FROM transactions WHERE id = ?').get(id).category, null);
  const uncertain = createAI({ env, fetch: serializedMock({ category: null, confidence: 'low', reason_code: 'insufficient_detail' }) });
  assert.equal((await uncertain.categorise(database, ambiguous)).category, null);
});

test('manual category precedence, deterministic fallback, and protected expense types bypass the SDK', async (context) => {
  const database = databaseFor(context);
  const ai = createAI({ env, fetch: async () => assert.fail('A provider call was not expected') });
  const { id } = saveManualTransaction(database, { ...expense, ...ambiguous, category: 'Other' });
  await assert.rejects(ai.categorise(database, { ...ambiguous, transaction_id: id }), { status: 409 });
  await assert.rejects(ai.categorise(database, { ...ambiguous, category: 'Education' }), { status: 409 });
  await assert.rejects(ai.categorise(database, { ...ambiguous, transaction_type: 'savings_transfer' }), { status: 422 });
  const deterministic = await ai.categorise(database, { ...ambiguous, description: 'Train via metro' });
  assert.equal(deterministic.category, 'Travel');
  assert.throws(() => assistantInput({ ...input, question: 'My password: fictional-secret' }), { status: 400 });
  assert.throws(() => assistantInput({ ...input, profile: ['student'] }), { status: 400 });
  const forbidden = createAI({ env, fetch: serializedMock({ category: 'Savings', confidence: 'high', reason_code: 'other_cost' }) });
  await assert.rejects(forbidden.categorise(database, ambiguous), problem('invalid_ai_response', 502));
  const mismatch = createAI({ env, fetch: serializedMock({ category: 'Travel', confidence: 'high', reason_code: 'leisure_event' }) });
  await assert.rejects(mismatch.categorise(database, ambiguous), problem('invalid_ai_response', 502));
});

test('HTTP assistant integrates with official SDK via a mocked transport and keeps evidence server-owned', async (context) => {
  const mock = new URL('./helpers/mock-gemini-transport.js', import.meta.url).href;
  const app = await fixture(context, { ...env, NODE_OPTIONS: '--import=' + mock });
  const { body: preview } = await app.preview(await getCSV('01-normal.csv'));
  assert.equal((await app.commit(preview)).status, 201);
  const result = await app.api('POST', '/api/ai/assistant', {
    ...input, verified_evidence: { expenses: { amount: '₹990,000.00' } },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.analysis.verified_evidence.expenses.values.amount, '₹2,950.50');
  assert.equal(result.body.analysis.verified_evidence.spending_food.values.amount, '₹800.50');
  assert.doesNotMatch(JSON.stringify(result.body), /990,000|test-only-placeholder/);
  const overview = await app.api('GET', '/api/budgets/analysis?month=' + input.month);
  assert.equal(overview.body.summary.spendable_balance_paise, '1004950');
});

test('prompt evaluator exercises all three variants with the same fixture and preserves raw outputs', async () => {
  const evaluator = fileURLToPath(new URL('../scripts/gemini-evaluation.js', import.meta.url));
  const mock = new URL('./helpers/mock-gemini-transport.js', import.meta.url).href;
  const { stdout } = await promisify(execFile)(process.execPath, [evaluator], {
    env: { ...env, NODE_OPTIONS: '--import=' + mock },
    timeout: 5_000,
  });
  const { results, fixture: filename } = JSON.parse(stdout);
  assert.equal(filename, '01-normal.csv');
  assert.deepEqual(results.map(({ variant }) => variant), ['initial', 'improved', 'final']);
  assert.match(results[0].raw, /^The fixture shows/);
  assert.deepEqual(JSON.parse(results[1].raw).assumptions, ['Only the supplied month is covered.']);
  assert.equal(results[2].validated.verified_evidence.expenses.values.amount, '₹2,950.50');
});
