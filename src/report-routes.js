import { Router } from 'express';
import { monthlyReport, reportForDownload } from './reports.js';
import { renderReportPDF } from './report-pdf.js';
import { requestSignal } from './request-signal.js';

export function reportRoutes(database, threshold, ai) {
  const router = Router();
  router.get('/monthly', (request, response) => {
    response.json({ report: monthlyReport(database, threshold, ai, request.query.month), ai_configured: ai.status.configured });
  });
  router.post('/monthly/pdf', async (request, response) => {
    const signal = requestSignal(response);
    const report = await reportForDownload(database, threshold, ai, request.body, signal);
    if (signal.aborted) return;
    const pdf = await renderReportPDF(report);
    if (signal.aborted) return;
    response.set('X-Report-AI', report.ai.status);
    response.attachment('financial-report-' + report.summary.month + '.pdf').send(pdf);
  });
  return router;
}
