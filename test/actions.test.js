import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { startService } from './helpers.js';

let service;

before(async () => {
  service = await startService();
});
beforeEach(() => service.reset());
after(() => service.stop());

const escalation = { student_id: 'ST009', reason: 'mentor_change', summary: 'Parent wants a different mentor because sessions clash with football practice.' };

describe('escalate_to_coach', () => {
  test('creates a task for the student\'s own coach and logs it', async () => {
    const result = await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    assert.deepEqual(result.data.task, { task_id: 'T-0001', student_id: 'ST009', coach_id: 'C02', reason: 'mentor_change' });
    const [entry] = service.loggedActions();
    assert.equal(entry.tool, 'escalate_to_coach');
    assert.equal(entry.args.summary, escalation.summary);
  });

  test('a teen can escalate for themselves', async () => {
    const result = await service.call('escalate_to_coach', 'ST008', 'teen', { reason: 'wellbeing', summary: 'Tara asked to talk to her coach.' });
    assert.equal(result.data.task.coach_id, 'C01');
  });

  test('repeating the same escalation does not create a second task', async () => {
    const first = await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    const second = await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    assert.deepEqual(second.data, first.data);
    assert.equal(service.loggedActions().length, 1);
  });

  test('different escalations get different task ids', async () => {
    await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    const other = await service.call('escalate_to_coach', 'P009', 'parent', { ...escalation, reason: 'schedule_issue' });
    assert.equal(other.data.task.task_id, 'T-0002');
  });

  test('cannot escalate for another family\'s child', async () => {
    const result = await service.call('escalate_to_coach', 'P001', 'parent', escalation);
    assert.equal(result.error.code, 'forbidden');
    assert.deepEqual(service.loggedActions(), []);
  });

  test('coaches cannot create tasks for themselves', async () => {
    const result = await service.call('escalate_to_coach', 'C02', 'coach', escalation);
    assert.equal(result.error.code, 'forbidden');
  });

  test('a blank summary or missing reason is rejected', async () => {
    assert.equal((await service.call('escalate_to_coach', 'P009', 'parent', { ...escalation, summary: '  ' })).error.code, 'invalid_request');
    assert.equal((await service.call('escalate_to_coach', 'P009', 'parent', { student_id: 'ST009', summary: 'x' })).error.code, 'invalid_request');
    assert.deepEqual(service.loggedActions(), []);
  });

  test('a parent of two must say which child the escalation is about', async () => {
    const result = await service.call('escalate_to_coach', 'P004', 'parent', { reason: 'other', summary: 'Question about fees.' });
    assert.equal(result.error.code, 'needs_clarification');
  });
});

describe('log_feedback', () => {
  test('records feedback against the student and logs it', async () => {
    const result = await service.call('log_feedback', 'ST010', 'teen', { student_id: 'ST010', text: 'The workshop was too fast.' });
    assert.deepEqual(result.data.feedback, { feedback_id: 'FB-0001', student_id: 'ST010' });
    assert.equal(service.loggedActions()[0].args.text, 'The workshop was too fast.');
  });

  test('duplicate feedback is not logged twice', async () => {
    await service.call('log_feedback', 'P010', 'parent', { text: 'Sessions start late.' });
    await service.call('log_feedback', 'P010', 'parent', { text: 'Sessions start late.' });
    assert.equal(service.loggedActions().length, 1);
  });

  test('cannot log feedback against another family\'s child', async () => {
    const result = await service.call('log_feedback', 'ST001', 'teen', { student_id: 'ST002', text: 'Spam.' });
    assert.equal(result.error.code, 'forbidden');
  });

  test('over-long feedback is rejected', async () => {
    const result = await service.call('log_feedback', 'ST001', 'teen', { text: 'x'.repeat(2001) });
    assert.equal(result.error.code, 'invalid_request');
  });
});

describe('reset', () => {
  test('restores sessions, clears the log and restarts ids', async () => {
    await service.call('reschedule_session', 'P004', 'parent', { session_id: 'S003', new_datetime: '2026-12-27T17:00:00+05:30' });
    await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    await service.reset();
    assert.deepEqual(service.loggedActions(), []);
    const sessions = await service.call('list_sessions', 'P004', 'parent', { student_id: 'ST006' });
    assert.equal(sessions.data.sessions.find((s) => s.session_id === 'S003').start, '2026-12-23T17:00:00+05:30');
    const task = await service.call('escalate_to_coach', 'P009', 'parent', escalation);
    assert.equal(task.data.task.task_id, 'T-0001');
  });
});
