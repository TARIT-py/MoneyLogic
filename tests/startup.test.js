import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const entryPoint = join(projectRoot, 'src', 'server.js');

async function temporaryDirectory(context) {
  const directory = await mkdtemp(join(tmpdir(), 'finance-startup-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('serves the dashboard and health check, initialises SQLite, and shuts down', { timeout: 10_000 }, async (context) => {
  const directory = await temporaryDirectory(context);
  const dbPath = join(directory, 'nested', 'test.sqlite');
  await writeFile(join(directory, '.env'), `HOST=127.0.0.1\nPORT=0\nDB_PATH=${dbPath}\n`);

  const child = spawn(process.execPath, ['--env-file-if-exists=.env', entryPoint], {
    cwd: directory,
    env: {},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  context.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await once(child, 'exit');
    }
  });

  const url = await new Promise((resolve, reject) => {
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      const match = output.match(/Dashboard available at (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) resolve(match[1]);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { errors += chunk; });
    child.once('exit', (code) => reject(new Error(`Server exited before startup (${code}): ${errors}`)));
    child.once('error', reject);
  });

  const health = await fetch(`${url}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await health.json(), { status: 'ok', database: 'ready' });

  const dashboard = await fetch(url);
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /<h1>Financial overview<\/h1>/);

  for (const asset of ['styles.css', 'app.js']) {
    const result = await fetch(`${url}/${asset}`);
    assert.equal(result.status, 200);
    assert.ok((await result.text()).length > 0);
  }

  const missing = await fetch(`${url}/api/missing`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'API route not found.' });

  const stopped = once(child, 'exit');
  assert.equal(child.kill('SIGTERM'), true);
  assert.deepEqual(await stopped, [0, null]);

  const database = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(database.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    assert.equal(database.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.equal(database.prepare('PRAGMA user_version').get().user_version, 2);
    assert.equal(database.prepare('SELECT count(*) AS count FROM transactions').get().count, 0);
  } finally {
    database.close();
  }
});

test('rejects an invalid port with a startup error', () => {
  const result = spawnSync(process.execPath, [entryPoint], {
    env: { PORT: 'invalid' }, encoding: 'utf8', timeout: 5_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /PORT must be an integer/);
});

test('fails cleanly when the configured port is already in use', { timeout: 10_000 }, async (context) => {
  const directory = await temporaryDirectory(context);
  const occupied = createServer().listen(0, '127.0.0.1');
  context.after(() => occupied.close());
  await once(occupied, 'listening');

  const result = spawnSync(process.execPath, [entryPoint], {
    env: {
      HOST: '127.0.0.1',
      PORT: String(occupied.address().port),
      DB_PATH: join(directory, 'test.sqlite'),
    },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EADDRINUSE/);
});
