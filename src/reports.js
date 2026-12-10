import { getBudgetAnalysis } from './budget.js';
import { buildAIContext } from './ai-evidence.js';
import { assistantInput } from './ai.js';
import { isRecord, RequestError } from './transactions.js';

export const reportDisclaimer = 'This report is for financial education and does not provide professional financial advice. Use fictional data for the case study.';

const assumptions = [
  'Only saved transactions dated within the reporting month are included. The report has no opening balance.',
  'Outgoing savings transfers are shown separately from consumption. Spendable balance is the recorded monthly remainder.',
  'A ratio is unavailable when its denominator is zero. An unbudgeted category has no utilisation or remaining allocation.',
];

const aiMessages = {
  not_requested: 'Gemini observations were not requested for this report.',
  not_configured: 'Gemini observations are unavailable because Gemini is not configured.',
  no_records: 'Gemini observations are unavailable because no transactions are recorded for this month.',
  unavailable: 'Gemini could not produce validated observations. The calculated report is available.',
  included: 'Gemini interpretation is provided for financial education.',
};

function warningsFor(summary) {
  const { review } = summary;
  const warnings = [
    'Incomplete or rejected rows are excluded from saved totals. The historical rejected-row count is unavailable.',
  ];
  if (review.duplicate_count) {
    warnings.push(
      'Potential duplicate flags: ' + review.duplicate_count + ' saved matching transaction(s) contribute to the totals. ' +
      review.pending_duplicate_count + ' transaction(s) are awaiting duplicate review.',
    );
  } else {
    warnings.push('No potential duplicate matches were found among saved records for this month.');
  }
  if (review.uncategorised_count) {
    warnings.push(review.uncategorised_count + ' uncategorised expense(s) are included in consumption and unbudgeted spending.');
  }
  if (review.large_expense_count) {
    warnings.push(review.large_expense_count + ' consumption expense(s) reached the INR 50,000 review threshold.');
  }
  if (!summary.transaction_count) warnings.push('No saved transactions were recorded for this month.');
  return warnings;
}

function reportingPeriod(month) {
  const lastDay = new Date(month + '-01T00:00:00.000Z');
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  return { start: month + '-01', end: lastDay.toISOString().slice(0, 10) };
}

export function monthlyReport(database, threshold, ai, month) {
  const snapshot = getBudgetAnalysis(database, month, threshold);
  const status = ai.status.configured ? 'not_requested' : 'not_configured';
  return {
    ...snapshot,
    period: reportingPeriod(month),
    generated_at: new Date().toISOString(),
    warnings: warningsFor(snapshot.summary),
    assumptions,
    disclaimer: reportDisclaimer,
    ai: { status, message: aiMessages[status] },
  };
}

export async function reportForDownload(database, threshold, ai, input, signal) {
  if (!isRecord(input) || (input.include_ai !== undefined && typeof input.include_ai !== 'boolean')) {
    throw new RequestError(400, 'Provide a report month and an optional AI selection.');
  }
  const { month, include_ai: includeAI = false, profile = 'student' } = input;
  const report = monthlyReport(database, threshold, ai, month);
  if (!includeAI) return report;

  const contextInput = assistantInput({
    month, profile, mode: 'analysis',
    question: 'Provide a monthly expense and budget analysis for the academic report. Highlight relevant evidence and review limitations.',
  });
  if (!ai.status.configured) return report;
  if (!report.summary.transaction_count) {
    report.ai = { status: 'no_records', message: aiMessages.no_records };
    return report;
  }

  try {
    const context = buildAIContext(database, threshold, contextInput, report);
    const interpretation = await ai.analyze(context, signal);
    report.ai = { status: 'included', message: aiMessages.included, interpretation };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (!(error instanceof RequestError) || !error.details?.code) throw error;
    report.ai = { status: 'unavailable', message: aiMessages.unavailable };
  }
  return report;
}
