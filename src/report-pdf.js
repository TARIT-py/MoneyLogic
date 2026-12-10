import PDFDocument from 'pdfkit';

const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const generatedFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const currency = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ratio = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const statusLabels = {
  on_track: 'On track', approaching: 'Approaching limit', at_limit: 'At limit', over_budget: 'Over budget', unbudgeted: 'Unbudgeted',
};
const ink = '#182723';
const muted = '#42584f';
const green = '#17624c';
const line = '#dce8e2';

function money(paise) {
  if (paise === null) return 'N/A';
  const number = BigInt(paise);
  const absolute = number < 0n ? -number : number;
  const decimal = (number < 0n ? '-' : '') + absolute / 100n + '.' + String(absolute % 100n).padStart(2, '0');
  return 'INR ' + currency.format(decimal);
}

function percentage(value) {
  if (value === null) return 'N/A';
  return value > 0 && value < 0.01 ? '<0.01%' : ratio.format(value) + '%';
}

function pdfLayout(doc, report) {
  const x = doc.page.margins.left;
  const width = doc.page.width - x * 2;
  const maxY = () => doc.page.height - 64;
  let y = 35;
  let pageNumber = 0;
  const month = monthFormat.format(new Date(report.period.start + 'T00:00:00.000Z'));

  function type(bold = false, size = 10, color = ink) {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  }

  function lineText(text, left, top, maxWidth, options = {}) {
    doc.text(text, left, top, { width: maxWidth, lineGap: 2, ...options });
  }

  function page() {
    if (pageNumber) doc.addPage();
    pageNumber += 1;
    type(true, 9, green);
    lineText('FINANCIAL LITERACY & BUDGET PLANNING ASSISTANT', x, 34, width);
    doc.strokeColor(line).moveTo(x, 51).lineTo(x + width, 51).stroke();
    type(false, 8, muted);
    const footer = doc.page.height - 55;
    lineText(month + '  |  Fictional financial records', x, footer, width * 0.8);
    lineText('Page ' + pageNumber, x + width * 0.8, footer, width * 0.2, { align: 'right' });
    y = 65;
  }

  function ensureRoom(height) {
    if (y + height > maxY()) page();
  }

  function heading(text, minContent = 25) {
    ensureRoom(minContent + 37);
    y += 10;
    type(true, 15);
    lineText(text, x, y, width);
    y += 23;
  }

  function paragraph(text, { bold = false, color = muted, inset = 0, gap = 7 } = {}) {
    type(bold, 10, color);
    const height = doc.heightOfString(text, { width: width - inset, lineGap: 2 });
    ensureRoom(height + gap);
    type(bold, 10, color);
    lineText(text, x + inset, y, width - inset);
    y += height + gap;
  }

  function bar(left, top, barWidth, value, color) {
    doc.roundedRect(left, top, barWidth, 4, 2).fill('#e7efeb');
    const measured = Math.min(value ?? 0, 100) / 100 * barWidth;
    if (measured > 0) doc.rect(left, top, Math.max(1, measured), 4).fill(color);
  }

  function table(columns, rows) {
    function rowHeight(cells, chart, bold) {
      type(bold, 9);
      const heights = cells.map((value, i) => doc.heightOfString(value, {
        width: columns[i].width - 12, lineGap: 2,
      }) + (chart?.column === i ? 8 : 0));
      return Math.max(24, ...heights.map((height) => height + 11));
    }

    function draw(cells, height, { chart, header, stripe }) {
      if (header || stripe) doc.rect(x, y, width, height).fill(header ? '#ebf3ef' : '#f7faf8');
      let left = x;
      for (let i = 0; i < cells.length; i++) {
        const col = columns[i];
        type(header, 9, header ? green : ink);
        lineText(cells[i], left + 6, y + 6, col.width - 12, { align: col.align ?? 'left' });
        if (chart?.column === i) bar(left + 6, y + height - 7, col.width - 12, chart.value, chart.color);
        left += col.width;
      }
      doc.strokeColor(line).moveTo(x, y + height).lineTo(x + width, y + height).stroke();
      y += height;
    }

    const labels = columns.map(({ label }) => label);
    const headerHeight = rowHeight(labels, null, true);
    ensureRoom(headerHeight + 24);
    draw(labels, headerHeight, { header: true });
    for (const [index, { cells, chart }] of rows.entries()) {
      const height = rowHeight(cells, chart, false);
      if (y + height > maxY()) {
        page();
        draw(labels, headerHeight, { header: true });
      }
      draw(cells, height, { chart, stripe: index % 2 === 1 });
    }
    y += 9;
  }

  page();
  type(true, 26);
  lineText('Monthly financial report', x, y, width);
  y += 34;
  paragraph('Reporting period ' + report.period.start + ' to ' + report.period.end, { bold: true });
  paragraph('Generated ' + generatedFormat.format(new Date(report.generated_at)).replace(/\s+/gu, ' ') + ' IST');
  if (report.summary.review.provisional) {
    doc.roundedRect(x, y, width, 32, 5).fill('#fff1d5');
    type(true, 12, '#70480a');
    lineText('PROVISIONAL FIGURES - transaction review required', x + 9, y + 9, width - 18);
    y += 40;
  }

  const summary = report.summary;
  heading('01  Financial summary', 95);
  const summaryRows = [
    ['Total monthly income', money(summary.income_paise)],
    ['Total consumption expenses', money(summary.expenses_paise)],
    ['Outgoing savings transfers', money(summary.savings_transfers_paise)],
    ['Remaining spendable balance', money(summary.spendable_balance_paise)],
    ['Expense ratio', percentage(summary.expense_ratio)],
    ['Savings transfer rate', percentage(summary.savings_transfer_rate)],
  ];
  table([{ label: 'Metric', width: width * 0.6 }, { label: 'Recorded result', width: width * 0.4, align: 'right' }],
    summaryRows.map((cells) => ({ cells })));

  heading('02  Category expenditure', 70);
  if (!summary.counts.expense) paragraph('No consumption expenses recorded for this month.');
  else {
    table([
      { label: 'Category', width: width * 0.34 },
      { label: 'Amount', width: width * 0.31, align: 'right' },
      { label: 'Share of expenses', width: width * 0.35 },
    ], summary.categories.filter(({ amount_paise }) => amount_paise !== '0')
      .map(({ category, amount_paise, percentage: share }) => ({
        cells: [category ?? 'Uncategorised', money(amount_paise), percentage(share)],
        chart: { column: 2, value: share, color: category ? green : '#a4772b' },
      })));
  }

  page();
  heading('03  Budget plan and actual spending', 120);
  paragraph('Total planned ' + money(report.analysis.total_planned_paise) +
    '  |  Total consumption ' + money(report.analysis.total_actual_paise), { bold: true });
  paragraph('Unbudgeted spending ' + money(report.analysis.unbudgeted_spending_paise) +
    '. Approaching limit starts at ' + report.analysis.approaching_threshold_percent + '% utilisation.');
  if (!report.analysis.allocation_count) paragraph('No budget allocations were recorded for this month.');
  table([
    { label: 'Category', width: width * 0.16 },
    { label: 'Planned', width: width * 0.18, align: 'right' },
    { label: 'Actual', width: width * 0.18, align: 'right' },
    { label: 'Remaining', width: width * 0.19, align: 'right' },
    { label: 'Utilisation', width: width * 0.12 },
    { label: 'Status', width: width * 0.17 },
  ], report.analysis.categories.map((item) => ({
    cells: [
      item.category, money(item.allocated_amount_paise), money(item.actual_spending_paise),
      money(item.remaining_paise), percentage(item.utilisation), statusLabels[item.status],
    ],
    chart: item.utilisation === null ? null : {
      column: 4, value: item.utilisation, color: item.status === 'over_budget' ? '#a9362e' : green,
    },
  })));
  const overruns = report.analysis.observations.categories_exceeding_budget;
  paragraph(overruns.length ? 'Budget overruns: ' + overruns.map(({ category, overrun_paise }) =>
    category + ' ' + money(overrun_paise)).join('; ') + '.' : 'No recorded category budget overruns.', { bold: Boolean(overruns.length) });

  heading('04  Review warnings and assumptions', 50);
  paragraph('Uncategorised consumption: ' + money(report.analysis.observations.uncategorised_spending_paise) + '.');
  for (const warning of report.warnings) paragraph(warning);
  for (const assumption of report.assumptions) paragraph(assumption, { inset: 9 });
  heading('05  AI-assisted educational observations', 35);
  paragraph(report.ai.message);
  if (report.ai.interpretation) {
    const content = report.ai.interpretation;
    paragraph(content.summary, { bold: true });
    const observations = new Set([...content.key_observations, ...content.spending_patterns, ...content.budget_concerns]);
    for (const id of observations) paragraph('Evidence: ' + content.verified_evidence[id].label + '.', { inset: 9 });
    for (const { text, evidence_ref } of content.recommendations) {
      paragraph('Educational suggestion: ' + text + ' Evidence: ' + content.verified_evidence[evidence_ref].label + '.', { inset: 9 });
    }
    for (const { term, explanation } of content.concepts) paragraph(term + ': ' + explanation, { inset: 9 });
    for (const assumption of content.assumptions) paragraph('Assumption: ' + assumption, { inset: 9 });
    for (const limitation of content.limitations) paragraph('Limitation: ' + limitation, { inset: 9 });
  }
  heading('Responsible financial guidance', 35);
  paragraph(report.disclaimer, { bold: true });
}

export function renderReportPDF(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margin: 42,
      info: { Title: 'Monthly financial report - ' + report.summary.month, Subject: 'Academic financial literacy case study' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);
    try {
      pdfLayout(doc, report);
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}
