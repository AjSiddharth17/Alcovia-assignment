import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startService } from './helpers.js';

let withConsole;
let withoutConsole;

before(async () => {
  withConsole = await startService({ withConsole: true });
  withoutConsole = await startService();
  await withConsole.reset();
});
after(async () => {
  await withConsole.stop();
  await withoutConsole.stop();
});

describe('developer console', () => {
  test('is off unless the server enables it', async () => {
    assert.equal((await withoutConsole.request('GET', '/')).status, 404);
    assert.equal((await withoutConsole.request('GET', '/dev/identities')).status, 404);
  });

  test('serves the console page at the root', async () => {
    const page = await withConsole.request('GET', '/');
    assert.equal(page.status, 200);
    assert.match(page.contentType, /text\/html/);
  });

  test('lists identities by role for the caller picker', async () => {
    const { body } = await withConsole.request('GET', '/dev/identities');
    assert.deepEqual(body.data.parent.find((p) => p.id === 'P004').student_ids, ['ST005', 'ST006']);
    assert.equal(body.data.teen.find((t) => t.id === 'ST011').name, 'Aarav Khanna');
    assert.equal(body.data.now, '2026-12-21T10:00:00+05:30');
  });

  test('shows accepted actions newest first and never refused ones', async () => {
    await withConsole.call('log_feedback', 'ST001', 'teen', { text: 'First' });
    await withConsole.call('get_roadmap', 'P001', 'parent', { student_id: 'ST002' });
    await withConsole.call('log_feedback', 'ST001', 'teen', { text: 'Second' });
    const { body } = await withConsole.request('GET', '/dev/actions');
    assert.deepEqual(body.data.actions.map((a) => a.args.text), ['Second', 'First']);
  });

  test('reports that the suite cannot run when no runner is configured', async () => {
    const { body } = await withConsole.request('POST', '/dev/test-run', {});
    assert.equal(body.error.code, 'not_found');
  });

  test('the console does not change how tools behave', async () => {
    const result = await withConsole.call('list_students', 'P001', 'parent');
    assert.equal(result.data.students[0].student_id, 'ST001');
  });
});
