import { Router } from 'express';
import { deleteBudget, getBudgetAnalysis, listBudgets, saveBudget } from './budget.js';
import { RequestError } from './transactions.js';

function budgetId(value) {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) {
    throw new RequestError(400, 'Invalid budget ID.');
  }
  return id;
}

export function budgetRoutes(database, threshold) {
  const router = Router();
  router.get('/', (request, response) => {
    response.json({ month: request.query.month, budgets: listBudgets(database, request.query.month) });
  });
  router.get('/analysis', (request, response) => {
    response.json(getBudgetAnalysis(database, request.query.month, threshold));
  });
  router.post('/', (request, response) => {
    response.status(201).json({ budget: saveBudget(database, request.body) });
  });
  router.put('/:id', (request, response) => {
    response.json({ budget: saveBudget(database, request.body, budgetId(request.params.id)) });
  });
  router.delete('/:id', (request, response) => {
    deleteBudget(database, budgetId(request.params.id));
    response.status(204).end();
  });
  return router;
}
