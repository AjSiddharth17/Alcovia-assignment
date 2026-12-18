import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const RUN_TIMEOUT_MS = 180_000;

function collectResults(lines) {
  const stacks = new Map();
  const tests = [];
  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const stack = stacks.get(event.file) ?? [];
    stacks.set(event.file, stack);
    if (event.type === 'test:start') {
      stack.length = event.nesting;
      stack.push(event.name);
      continue;
    }
    if (event.kind === 'suite') continue;
    tests.push({
      file: event.file ? path.basename(event.file) : 'unknown',
      suite: stack.slice(0, event.nesting).join(' / ') || null,
      name: event.name,
      status: event.type === 'test:pass' ? 'pass' : 'fail',
      duration_ms: event.duration === null ? null : Math.round(event.duration * 10) / 10,
      error: event.error,
    });
  }
  return tests;
}

export function createTestRunner({ projectRoot }) {
  const reporter = path.join(projectRoot, 'scripts', 'json-reporter.mjs');
  const testDir = path.join(projectRoot, 'test');
  let running = false;

  return {
    get available() {
      return fs.existsSync(testDir) && fs.existsSync(reporter);
    },
    get running() {
      return running;
    },
    run() {
      running = true;
      const startedAt = Date.now();
      return new Promise((resolve) => {
        const child = spawn(process.execPath, ['--test', '--test-concurrency=1', `--test-reporter=${reporter}`], {
          cwd: projectRoot,
          env: { ...process.env, PORT: '', NODE_ENV: 'test' },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        const timer = setTimeout(() => child.kill('SIGKILL'), RUN_TIMEOUT_MS);
        child.on('close', (exitCode, signal) => {
          clearTimeout(timer);
          running = false;
          const tests = collectResults(stdout.split('\n'));
          const passed = tests.filter((test) => test.status === 'pass').length;
          resolve({
            summary: { total: tests.length, passed, failed: tests.length - passed, duration_ms: Date.now() - startedAt, exit_code: exitCode, timed_out: signal === 'SIGKILL' },
            tests,
            stderr: stderr.slice(-4000),
          });
        });
      });
    },
  };
}
