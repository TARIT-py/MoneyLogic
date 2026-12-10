import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../../src/server.js', import.meta.url));

export async function fixture(context, env = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'finance-transactions-'));
  const database = join(directory, 'test.sqlite');
  let child;
  let url;
  let log = '';

  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exit = once(child, 'exit');
    child.kill('SIGTERM');
    assert.deepEqual(await exit, [0, null]);
  }

  context.after(async () => {
    try {
      await stop();
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });

  async function start() {
    log = '';
    child = spawn(process.execPath, [entry], {
      env: { HOST: '127.0.0.1', PORT: '0', DB_PATH: database, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    url = await new Promise((resolve, reject) => {
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        log += chunk;
        const address = log.match(/Dashboard available at (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
        if (address) resolve(address[1]);
      });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { log += chunk; });
      child.once('exit', (code) => reject(new Error('Startup exited (' + code + '): ' + log)));
      child.once('error', reject);
    });
  }

  async function api(method = 'GET', path = '', data, headers = {}) {
    const response = await fetch(url + path, {
      method,
      signal: AbortSignal.timeout(5000),
      headers: data === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const type = response.headers.get('Content-Type') ?? '';
    let body = null;
    if (response.status !== 204) {
      if (type.startsWith('application/json')) body = await response.json();
      else if (type.startsWith('application/pdf')) body = Buffer.from(await response.arrayBuffer());
      else body = await response.text();
    }
    return { status: response.status, body, headers: response.headers };
  }

  const request = (method = 'GET', path = '', data) => api(method, '/api/transactions' + path, data);

  await start();
  return {
    database, request, api, start, stop,
    async list(query = '') { return (await request('GET', query)).body.transactions; },
    add(row) { return request('POST', '', row); },
    preview(input) {
      return request('POST', '/import/preview', typeof input === 'string' ? { csv: input } : { rows: input });
    },
    commit(preview) {
      return request('POST', '/import/commit', { rows: preview.rows, reviewToken: preview.reviewToken });
    },
  };
}

export async function getCSV(name) {
  return readFile(new URL('../../data/fixtures/' + name, import.meta.url), 'utf8');
}
