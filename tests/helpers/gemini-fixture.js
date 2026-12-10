export function modelPlan(overrides = {}) {
  return {
    summary: 'monthly_overview',
    key_observations: ['expenses'],
    spending_patterns: ['spending_food'],
    budget_concerns: [],
    recommendations: [{ action: 'track_by_category', evidence_ref: 'spending_food' }],
    assumptions: ['recorded_activity'],
    limitations: [],
    concepts: [],
    evidence_references: ['expenses', 'spending_food'],
    ...overrides,
  };
}

export function providerReply(plan, finishReason = 'STOP') {
  const text = typeof plan === 'string' ? plan : JSON.stringify(plan);
  return Response.json({ candidates: [{ finishReason, content: { role: 'model', parts: [{ text }] } }] });
}
