import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDevConsole } from './dev-console.js';
import { DataStore } from './store.js';
import { createTestRunner } from './suite-runner.js';

const config = loadConfig();
const store = new DataStore({ dataDir: config.dataDir, actionsLogPath: config.actionsLogPath });
for (const warning of store.warnings) console.warn(`[data] ${warning}`);

const testRunner = config.testRunner ? createTestRunner({ projectRoot: config.projectRoot }) : null;
const devConsole = config.devConsole ? createDevConsole({ store, testRunner, publicDir: config.publicDir }) : null;
const app = createApp({ store, resetToken: config.resetToken, devConsole });
const server = app.listen(config.port, config.host, () => {
  console.log(`Alcovia tool layer listening on http://${config.host}:${config.port} (now = ${store.nowIso})`);
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

function shutdown(signal) {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection', reason));
