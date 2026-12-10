import { modelPlan, providerReply } from './gemini-fixture.js';

const originalFetch = globalThis.fetch;
let attempts = 0;
let evaluationPayload;

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname !== 'generativelanguage.googleapis.com') return originalFetch(request);
  const data = await request.json();
  const payload = JSON.parse(data.contents[0].parts[0].text);
  if (process.env.GEMINI_FIXTURE_REPORT_FAIL && payload.question?.includes('academic report')) {
    return Response.json({ error: { status: 'UNAVAILABLE', message: 'Fixture provider message' } }, { status: 503 });
  }

  if (payload.question === 'Summarise expense patterns and explain how to review the monthly budget.') {
    const current = JSON.stringify(payload);
    if (evaluationPayload && evaluationPayload !== current) throw new Error('Prompt variants must receive identical data.');
    evaluationPayload = current;
    const instruction = data.systemInstruction.parts[0].text;
    if (instruction.startsWith('Analyse the supplied expenses')) {
      return providerReply('The fixture shows consumption spending. Review the categories with the largest amounts.');
    }
    if (instruction.startsWith('You are a financial literacy assistant.')) {
      return providerReply({
        summary: 'The fixture lists recorded consumption spending.',
        spending_patterns: ['Compare the largest categories.'],
        recommendations: ['Review each category allocation.'],
        assumptions: ['Only the supplied month is covered.'],
      });
    }
  }

  if (payload.description) {
    return providerReply({
      category: 'Entertainment',
      confidence: 'medium',
      reason_code: 'leisure_event',
    });
  }
  if (payload.question.includes('Simulate a temporary outage') && attempts++ === 0) {
    return Response.json({ error: { status: 'UNAVAILABLE', message: 'Fixture provider message' } }, { status: 503 });
  }
  if (payload.mode === 'explain') return providerReply(modelPlan({
    summary: 'concept_explanation', key_observations: [], spending_patterns: [], recommendations: [],
    assumptions: ['profile_style'], concepts: ['savings_vs_balance'], evidence_references: [],
  }));
  if (payload.mode === 'budget') return providerReply(modelPlan({
    summary: 'budget_review', spending_patterns: [],
    budget_concerns: ['budget_food'], recommendations: [{ action: 'review_allocation', evidence_ref: 'budget_food' }],
    evidence_references: ['expenses', 'budget_food'],
  }));
  return providerReply(modelPlan());
};
