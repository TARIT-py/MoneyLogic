import { Router } from 'express';
import { commitImport, previewImport } from './csv-import.js';
import { deleteTransaction, listTransactions, RequestError, saveManualTransaction } from './transactions.js';

function transactionId(value) {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) {
    throw new RequestError(400, 'Invalid transaction ID.');
  }
  return id;
}

export function transactionRoutes(database) {
  const router = Router();

  router.get('/', (request, response) => {
    response.json({ transactions: listTransactions(database, request.query) });
  });
  router.post('/', (request, response) => {
    response.status(201).json({ transaction: saveManualTransaction(database, request.body) });
  });
  router.put('/:id', (request, response) => {
    response.json({ transaction: saveManualTransaction(database, request.body, transactionId(request.params.id)) });
  });
  router.delete('/:id', (request, response) => {
    deleteTransaction(database, transactionId(request.params.id));
    response.status(204).end();
  });
  router.post('/import/preview', (request, response) => {
    response.json(previewImport(database, request.body));
  });
  router.post('/import/commit', (request, response) => {
    response.status(201).json(commitImport(database, request.body));
  });

  return router;
}
