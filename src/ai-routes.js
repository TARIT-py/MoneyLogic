import { Router } from 'express';
import { assistantInput } from './ai.js';
import { buildAIContext } from './ai-evidence.js';

import { requestSignal } from './request-signal.js';

export function aiRoutes(database, threshold, ai) {
  const router = Router();

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/status', (_request, response) => response.json(ai.status));

  router.post('/assistant', async (request, response) => {
    const input = assistantInput(request.body);
    const context = buildAIContext(database, threshold, input);
    const analysis = await ai.analyze(context, requestSignal(response));
    response.json({ month: input.month, profile: input.profile, analysis });
  });

  router.post('/category', async (request, response) => {
    const suggestion = await ai.categorise(database, request.body, requestSignal(response));
    response.json({ suggestion });
  });

  return router;
}
