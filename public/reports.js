import { jsonRequest, showFeedback } from './http.js';

const moneyFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const ratioFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const find = (id) => document.getElementById(id);

function money(paise) {
  const value = BigInt(paise);
  const abs = value < 0n ? -value : value;
  return moneyFormat.format((value < 0n ? '-' : '') + abs / 100n + '.' + String(abs % 100n).padStart(2, '0'));
}

function percentage(value) {
  if (value === null) return 'Unavailable';
  return value > 0 && value < 0.01 ? '<0.01%' : ratioFormat.format(value) + '%';
}

function renderReportSummary(report) {
  const summary = report.summary;
  const figures = [
    ['Recorded income', money(summary.income_paise)],
    ['Consumption expenses', money(summary.expenses_paise)],
    ['Outgoing savings transfers', money(summary.savings_transfers_paise)],
    ['Spendable balance', money(summary.spendable_balance_paise)],
    ['Expense ratio', percentage(summary.expense_ratio)],
    ['Savings transfer rate', percentage(summary.savings_transfer_rate)],
  ];
  const list = find('report-totals');
  list.replaceChildren();
  for (const [label, value] of figures) {
    const pair = document.createElement('div');
    const term = document.createElement('dt');
    const amount = document.createElement('dd');
    term.textContent = label;
    amount.textContent = value;
    pair.append(term, amount);
    list.append(pair);
  }

  const review = find('report-review');
  review.hidden = !summary.review.provisional;
  review.dataset.state = 'review';
  review.textContent = 'Provisional figures. The PDF will identify the transactions that still need category or duplicate review by count.';
}

export function initReports(selectedDashboardMonth) {
  const form = find('report-form');
  const month = find('report-month');
  const includeAI = find('report-include-ai');
  const aiNote = find('report-ai-note');
  const status = find('report-status');
  const generate = find('report-generate');
  const dialog = find('report-dialog');
  const frame = find('report-frame');
  const download = find('report-download');
  month.value = selectedDashboardMonth();
  let reader;
  let writer;
  let pdfUrl;
  let dirty = true;

  function closePreview() {
    if (!pdfUrl) return;
    frame.removeAttribute('src');
    download.removeAttribute('href');
    URL.revokeObjectURL(pdfUrl);
    pdfUrl = undefined;
  }

  async function load() {
    reader?.abort();
    const request = new AbortController();
    reader = request;
    generate.disabled = true;
    includeAI.disabled = true;
    aiNote.textContent = '';
    find('report-snapshot').hidden = true;
    showFeedback(status, 'Loading the report summary…');
    try {
      const { report, ai_configured } = await jsonRequest(
        '/api/reports/monthly?month=' + encodeURIComponent(month.value), 'GET', undefined, request.signal,
      );
      if (request.signal.aborted) return;
      renderReportSummary(report);
      find('report-snapshot').hidden = false;
      includeAI.disabled = !ai_configured;
      if (!ai_configured) includeAI.checked = false;
      aiNote.textContent = ai_configured ? 'Selecting Gemini sends the month’s aggregated fictional figures.' : report.ai.message;
      generate.disabled = Boolean(writer);
      dirty = false;
      showFeedback(status, report.summary.transaction_count ? '' : 'No saved transactions for this month. You can still generate its report.');
    } catch (error) {
      if (!request.signal.aborted) showFeedback(status, 'Could not load the report. ' + error.message, 'error');
    }
  }

  async function preview(event) {
    event.preventDefault();
    if (writer || generate.disabled) return;
    const request = new AbortController();
    writer = request;
    const period = month.value;
    generate.disabled = true;
    month.disabled = true;
    includeAI.disabled = true;
    showFeedback(status, 'Generating the PDF…');
    try {
      const response = await fetch('/api/reports/monthly/pdf', {
        method: 'POST', signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: period, include_ai: includeAI.checked, profile: find('assistant-profile').value,
        }),
      });
      if (!response.ok) {
        const failure = await response.json();
        throw new Error(failure.error ?? 'The report could not be generated.');
      }
      if (!response.headers.get('Content-Type')?.startsWith('application/pdf')) {
        throw new Error('The server did not return a PDF.');
      }
      const pdf = await response.blob();
      if (request.signal.aborted) return;

      closePreview();
      pdfUrl = URL.createObjectURL(pdf);
      const label = monthFormat.format(new Date(period + '-01T00:00:00.000Z'));
      find('report-dialog-title').textContent = label + ' PDF preview';
      frame.src = pdfUrl;
      download.href = pdfUrl;
      download.download = 'financial-report-' + period + '.pdf';
      const messages = {
        included: 'This PDF contains validated Gemini observations.',
        not_requested: 'Gemini observations were not requested.',
        not_configured: 'Gemini is not configured. The verified report is ready.',
        no_records: 'No saved transactions are available for Gemini analysis.',
        unavailable: 'Gemini could not return validated observations. The verified report is ready.',
      };
      find('report-preview-message').textContent = messages[response.headers.get('X-Report-AI')] ?? 'The verified report is ready.';
      dialog.showModal();
      showFeedback(status, 'PDF ready.', 'success');
    } catch (error) {
      if (!request.signal.aborted) showFeedback(status, error.message, 'error');
    } finally {
      if (writer === request) {
        writer = undefined;
        month.disabled = false;
        if (dirty) load();
        else {
          generate.disabled = false;
          includeAI.disabled = aiNote.textContent.startsWith('Gemini observations are unavailable');
        }
      }
    }
  }

  function invalidate() {
    dirty = true;
    if (window.location.hash === '#reports' && !writer) load();
  }

  month.addEventListener('change', invalidate);
  form.addEventListener('submit', preview);
  dialog.addEventListener('close', closePreview);
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#reports' && dirty && !writer) load();
  });
  if (window.location.hash === '#reports') load();

  return {
    invalidate,
    syncMonth() {
      month.value = selectedDashboardMonth();
      invalidate();
    },
  };
}
