import { expenseCategories, isRecord, RequestError } from './transactions.js';

const headings = {
  monthly_overview: 'Monthly expense analysis',
  category_spending: 'Spending in the selected month',
  budget_review: 'Budget review',
  savings_habits: 'Savings habits',
  concept_explanation: 'Financial concept',
  unavailable: 'That information is unavailable',
};

const assumptions = {
  recorded_activity: 'The analysis covers recorded activity in the selected month.',
  profile_style: 'Your selected profile changes the explanation style.',
};

const limitations = {
  unavailable_information: 'The supplied month does not contain enough information to answer that part of the question.',
  spending_reason_unknown: 'The records show spending amounts and categories. They do not establish why the spending occurred.',
  no_comparison_months: 'This analysis covers a single month. It cannot establish a trend.',
  no_income: 'Recorded income is unavailable, so income-based ratios cannot be determined.',
  no_allocations: 'There are no recorded budget allocations for this month.',
  no_records: 'No transactions are recorded for this month.',
  incomplete_history: 'Incomplete rows are excluded. Historical rejected-row counts are unavailable.',
  provisional_month: 'Some saved transactions still need review. The monthly figures are provisional.',
  outside_scope: 'The assistant covers financial literacy and the supplied fictional records.',
};

const concepts = {
  budgeting: ['Budgeting', 'A budget is a plan for how you intend to use available money. You can give spending categories limits and compare those limits with what you spend.'],
  savings_transfer_rate: ['Savings transfer rate', 'This is the share of recorded income moved out as savings transfers. You need recorded income for the comparison.'],
  expense_ratio: ['Expense ratio', 'This is the share of recorded income used for consumption expenses. It leaves out outgoing savings transfers.'],
  discretionary_expenses: ['Discretionary expenses', 'These are choices you may be able to adjust, delay, or skip. What is discretionary depends on your circumstances.'],
  essential_expenses: ['Essential expenses', 'These are costs you need to meet basic commitments. The category label alone cannot tell you whether a purchase is essential.'],
  budget_utilisation: ['Budget utilisation', 'This compares recorded category spending with its allocation. An unbudgeted category has no utilisation percentage.'],
  savings_vs_balance: ['Savings transfers and spendable balance', 'A savings transfer is a recorded movement of money set aside. The spendable balance is what remains from recorded income after consumption and those transfers.'],
  consumption_expenses: ['Consumption expenses', 'These are payments for goods or services. Moving money into savings is tracked separately in this workspace.'],
};

const recommendations = {
  track_by_category: [
    'Check this category weekly. For a student-style budget, a quick review can help decide which flexible purchases can wait.',
    'Check this category alongside any known regular commitments and compare it with prior records when available.',
  ],
  review_allocation: [
    'Review which recorded purchases were essential or flexible before adjusting the category limit.',
    'Review recorded category spending and any known recurring commitments before adjusting the allocation.',
  ],
  set_category_limit: [
    'Try setting a category limit based on recorded costs and reviewing it after your next allowance or income cycle, if applicable.',
    'Consider setting a separate limit for this category after checking which recorded costs are likely to repeat.',
  ],
  review_transfer_habit: [
    'If your essentials fit within your available income, consider a small savings transfer you can review after your next income cycle.',
    'If verified commitments leave room, consider a regular savings transfer and revisit it when your recorded income or expenses change.',
  ],
  review_cash_flow: [
    'Check essential costs and any missing income entries before treating the balance as available for new purchases.',
    'Reconcile the recorded income, consumption and transfers before using the balance for a budgeting decision.',
  ],
  review_category: [
    'Review uncategorised items before deciding which flexible category might need a limit.',
    'Resolve unclassified records before comparing category allocations and recurring spending.',
  ],
  review_duplicates: [
    'Review the flagged records and confirm which purchases are distinct before interpreting the month.',
    'Reconcile the flagged records before using the month to compare allocations.',
  ],
};

const categoryReasons = {
  food_purchase: ['Food', 'The description suggests a meal, drink, or grocery purchase.'],
  travel_cost: ['Travel', 'The description suggests a fare or other transport cost.'],
  education_cost: ['Education', 'The description suggests coursework, study materials, or a tuition expense.'],
  retail_purchase: ['Shopping', 'The description suggests a retail purchase outside the other named categories.'],
  leisure_event: ['Entertainment', 'The description suggests a ticket or activity for leisure.'],
  other_cost: ['Other', 'The description suggests a cost outside the named expense categories.'],
  insufficient_detail: [null, 'The description does not identify the purchase clearly enough.'],
  mixed_signals: [null, 'The description could reasonably fit several categories.'],
};

const string = { type: 'string' };
const enumOf = (values) => ({ type: 'string', enum: [...values] });
const listOf = (items, maxItems = 8) => ({ type: 'array', items, maxItems });
const object = (properties) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});

export const analysisSchema = object({
  summary: enumOf(Object.keys(headings)),
  key_observations: listOf(string),
  spending_patterns: listOf(string),
  budget_concerns: listOf(string),
  recommendations: listOf(object({
    action: enumOf(Object.keys(recommendations)), evidence_ref: string,
  }), 4),
  assumptions: listOf(enumOf(Object.keys(assumptions)), 2),
  limitations: listOf(enumOf(Object.keys(limitations))),
  concepts: listOf(enumOf(Object.keys(concepts)), 4),
  evidence_references: listOf(string, 20),
});

export const categorisationSchema = object({
  category: { anyOf: [enumOf(expenseCategories), { type: 'null' }] },
  confidence: enumOf(['low', 'medium', 'high']),
  reason_code: enumOf(Object.keys(categoryReasons)),
});

export function invalidOutput() {
  return new RequestError(502, 'Gemini returned an invalid or unsupported response. Please try again.', { code: 'invalid_ai_response' });
}

function matchesSchema(value, schema) {
  if (schema.anyOf) return schema.anyOf.some((supported) => matchesSchema(value, supported));
  if (schema.type === 'null') return value === null;
  if (schema.type === 'string') {
    return typeof value === 'string' && (schema.enum ? schema.enum.includes(value) : value.length > 0 && value.length <= 240);
  }
  if (schema.type === 'array') {
    return Array.isArray(value) && value.length <= schema.maxItems && value.every((item) => matchesSchema(item, schema.items));
  }
  return isRecord(value) && Object.keys(value).length === schema.required.length &&
    schema.required.every((key) => Object.hasOwn(value, key) && matchesSchema(value[key], schema.properties[key]));
}

export function decodePlan(text, schema) {
  if (typeof text !== 'string' || text.length > 16_000) throw invalidOutput();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw invalidOutput();
  }
  if (!matchesSchema(result, schema)) throw invalidOutput();
  return result;
}

function distinct(values) {
  return new Set(values).size === values.length;
}

export function groundAnalysis(plan, context) {
  const { evidence, profile, mode } = context;
  const refs = [...plan.key_observations, ...plan.spending_patterns, ...plan.budget_concerns,
    ...plan.recommendations.map(({ evidence_ref }) => evidence_ref)];
  const supported = new Set(refs);

  if (!distinct(plan.evidence_references) || supported.size !== plan.evidence_references.length ||
      !plan.evidence_references.every((id) => Object.hasOwn(evidence, id) && supported.has(id)) ||
      ![plan.key_observations, plan.spending_patterns, plan.budget_concerns, plan.assumptions, plan.limitations, plan.concepts].every(distinct) ||
      !distinct(plan.recommendations.map(({ evidence_ref, action }) => evidence_ref + ':' + action))) {
    throw invalidOutput();
  }

  if (!plan.spending_patterns.every((id) => evidence[id].kind === 'pattern') ||
      !plan.budget_concerns.every((id) => evidence[id].kind === 'budget' &&
        ['approaching', 'at_limit', 'over_budget', 'unbudgeted'].includes(evidence[id].budget_status)) ||
      !plan.recommendations.every(({ evidence_ref, action }) => evidence[evidence_ref].allowed_actions.includes(action))) {
    throw invalidOutput();
  }
  if (plan.summary === 'unavailable') {
    if (refs.length || plan.concepts.length || !plan.limitations.length) throw invalidOutput();
  } else if (plan.summary === 'concept_explanation') {
    if (!plan.concepts.length) throw invalidOutput();
  } else if (!(plan.key_observations.length || plan.spending_patterns.length || plan.budget_concerns.length) || mode === 'explain') {
    throw invalidOutput();
  }

  const needs = {
    no_income: context.income_available === false,
    no_allocations: context.allocations_available === false,
    no_records: context.recorded_transactions === 0,
    provisional_month: context.provisional === true,
    incomplete_history: mode !== 'explain',
  };
  if (plan.limitations.some((code) => Object.hasOwn(needs, code) && !needs[code])) throw invalidOutput();

  const caveats = new Set(plan.limitations);
  if (context.provisional) caveats.add('provisional_month');
  if (context.recorded_transactions === 0) caveats.add('no_records');
  if (plan.summary === 'budget_review' && needs.no_allocations) caveats.add('no_allocations');
  if (plan.summary === 'unavailable' &&
      !plan.limitations.some((code) => code !== 'provisional_month' && code !== 'incomplete_history')) {
    throw invalidOutput();
  }

  return {
    summary: headings[plan.summary],
    key_observations: plan.key_observations,
    spending_patterns: plan.spending_patterns,
    budget_concerns: plan.budget_concerns,
    recommendations: plan.recommendations.map(({ action, evidence_ref }) => ({
      text: recommendations[action][profile === 'student' ? 0 : 1], evidence_ref,
    })),
    assumptions: plan.assumptions.map((code) => assumptions[code]),
    limitations: [...caveats].map((code) => limitations[code]),
    concepts: plan.concepts.map((code) => ({ term: concepts[code][0], explanation: concepts[code][1] })),
    evidence_references: plan.evidence_references,
    verified_evidence: Object.fromEntries(plan.evidence_references.map((id) => [id, evidence[id]])),
  };
}

export function validateCategory(text) {
  const { category, confidence, reason_code } = decodePlan(text, categorisationSchema);
  const [expectedCategory, reason] = categoryReasons[reason_code];
  if (category !== expectedCategory || (category === null && confidence !== 'low')) {
    throw invalidOutput();
  }
  return { category, confidence, reason };
}
