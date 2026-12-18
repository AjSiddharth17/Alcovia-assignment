import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  return {
    port: Number.parseInt(env.PORT ?? '3000', 10),
    host: env.HOST ?? '0.0.0.0',
    dataDir: path.resolve(env.DATA_DIR ?? path.join(projectRoot, 'data')),
    actionsLogPath: path.resolve(env.ACTIONS_LOG_PATH ?? path.join(projectRoot, 'actions_log.jsonl')),
    resetToken: env.RESET_TOKEN || null,
    devConsole: env.DEV_CONSOLE !== 'false',
    testRunner: env.TEST_RUNNER !== 'false',
    projectRoot,
    publicDir: path.join(projectRoot, 'public'),
  };
}
