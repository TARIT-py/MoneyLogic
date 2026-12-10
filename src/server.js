import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAI } from './ai.js';
import { aiRoutes } from './ai-routes.js';
import { budgetRoutes } from './budget-routes.js';
import { getMonthlySummary } from './budget.js';
import { openDatabase } from './db.js';
import { reportRoutes } from './report-routes.js';
import { transactionRoutes } from './transaction-routes.js';
import { RequestError } from './transactions.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function createApp(database, budgetThreshold, host) {
  const app = express();
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    response.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    if (loopbackHosts.has(host) && !loopbackHosts.has(request.hostname?.toLowerCase())) {
      return response.status(403).type('text').send('Use the local workspace address.');
    }
    next();
  });
  app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (['cross-site', 'same-site'].includes(request.get('Sec-Fetch-Site'))) {
      return response.status(403).json({ error: 'Open the dashboard directly to access its local API.' });
    }
    next();
  });

  app.get('/api/health', (_request, response) => {
    response.set('Cache-Control', 'no-store');
    try {
      database.prepare('SELECT 1').get();
      response.json({ status: 'ok', database: 'ready' });
    } catch (error) {
      console.error('Database health check failed:', error);
      response.status(503).json({ status: 'unavailable', database: 'unavailable' });
    }
  });

  app.use('/api/transactions', express.json({ limit: '4mb' }), transactionRoutes(database));
  app.get('/api/summary', (request, response) => {
    response.json({ summary: getMonthlySummary(database, request.query.month) });
  });
  app.use('/api/budgets', express.json({ limit: '16kb' }), budgetRoutes(database, budgetThreshold));
  const ai = createAI();
  app.use('/api/ai', express.json({ limit: '8kb' }), aiRoutes(database, budgetThreshold, ai));
  app.use('/api/reports', express.json({ limit: '4kb' }), reportRoutes(database, budgetThreshold, ai));

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'API route not found.' });
  });

  app.use(express.static(resolve(projectRoot, 'public')));
  app.use((_request, response) => {
    response.status(404).type('text').send('Page not found.');
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      return next(error);
    }

    if (error instanceof RequestError) {
      return response.status(error.status).json({ error: error.message, ...error.details });
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
    if (status === 500) console.error('Request failed:', error);
    if (request.path.startsWith('/api/')) {
      const message = {
        413: 'Request is too large.',
        500: 'Internal server error.',
      }[status] ?? 'Invalid request.';
      return response.status(status).json({ error: message });
    }
    response.status(status).type('text').send(status === 500 ? 'Internal server error.' : 'Invalid request.');
  });

  return app;
}

async function start() {
  const host = process.env.HOST ?? '127.0.0.1';
  const portSetting = process.env.PORT ?? '3000';
  const port = Number(portSetting);
  if (!/^\d+$/.test(portSetting) || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535.');
  }
  const thresholdSetting = process.env.BUDGET_APPROACHING_PERCENT ?? '80';
  if (!/^[1-9]\d?$/.test(thresholdSetting)) {
    throw new Error('BUDGET_APPROACHING_PERCENT must be an integer from 1 to 99.');
  }

  const databasePath = resolve(projectRoot, process.env.DB_PATH ?? 'data/finance.sqlite');
  const database = openDatabase(databasePath);
  const server = createServer(createApp(database, Number(thresholdSetting), host.toLowerCase()));

  try {
    await once(server.listen(port, host), 'listening');
  } catch (error) {
    database.close();
    throw error;
  }

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}. Closing the server.`);

    const deadline = setTimeout(() => server.closeAllConnections(), 5_000);
    deadline.unref();

    server.close((error) => {
      clearTimeout(deadline);
      try {
        database.close();
      } catch (closeError) {
        console.error('Could not close SQLite:', closeError);
        process.exitCode = 1;
      }
      if (error) {
        console.error('Could not close the server:', error);
        process.exitCode = 1;
      }
    });
  }

  process.on('SIGINT', shutdown.bind(null, 'SIGINT'));
  process.on('SIGTERM', shutdown.bind(null, 'SIGTERM'));

  const address = server.address();
  const displayHost = address.family === 'IPv6' ? `[${host}]` : host;
  console.log(`Dashboard available at http://${displayHost}:${address.port}`);
}

start().catch((error) => {
  console.error('Could not start the dashboard:', error.message);
  process.exitCode = 1;
});
