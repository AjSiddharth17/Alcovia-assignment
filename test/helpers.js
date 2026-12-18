import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDevConsole } from '../src/dev-console.js';
import { DataStore } from '../src/store.js';

const silentLogger = { error() {}, warn() {}, log() {} };

export async function startService({ actionsLogPath, withConsole = false } = {}) {
  const logPath = actionsLogPath ?? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'alcovia-')), 'actions_log.jsonl');
  const config = loadConfig({});
  const store = new DataStore({ dataDir: config.dataDir, actionsLogPath: logPath });
  const devConsole = withConsole ? createDevConsole({ store, testRunner: null, publicDir: config.publicDir }) : null;
  const app = createApp({ store, logger: silentLogger, devConsole });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const request = async (method, route, body, headers = {}) => {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
    return { status: response.status, body: parsed, contentType: response.headers.get('content-type') };
  };

  const call = async (tool, callerId, role, args = {}) => (await request('POST', `/tools/${tool}`, { caller_id: callerId, role, args })).body;

  return {
    store,
    logPath,
    request,
    call,
    reset: () => request('POST', '/reset'),
    loggedActions: () => (fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '').split('\n').filter(Boolean).map((line) => JSON.parse(line)),
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

export const ids = (items, key) => items.map((item) => item[key]);
