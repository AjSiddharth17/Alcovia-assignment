import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { startService } from './helpers.js';

let service;

before(async () => {
  service = await startService();
});
beforeEach(() => service.reset());
after(() => service.stop());

const reschedule = (caller, role, sessionId, newDatetime) => service.call('reschedule_session', caller, role, { session_id: sessionId, new_datetime: newDatetime });

async function startOf(caller, role, studentId, sessionId) {
  const result = await service.call('list_sessions', caller, role, { student_id: studentId });
  return result.data.sessions.find((session) => session.session_id === sessionId).start;
}

describe('successful reschedules', () => {
  test('the new time is visible to later reads by any authorised caller', async () => {
    const result = await reschedule('P004', 'parent', 'S003', '2026-12-27T17:00:00+05:30');
    assert.equal(result.ok, true);
    assert.equal(result.data.session.start, '2026-12-27T17:00:00+05:30');
    assert.equal(await startOf('ST006', 'teen', 'ST006', 'S003'), '2026-12-27T17:00:00+05:30');
    assert.equal(await startOf('C02', 'coach', 'ST006', 'S003'), '2026-12-27T17:00:00+05:30');
  });

  test('a UTC new time is accepted and returned in IST', async () => {
    const result = await reschedule('ST014', 'teen', 'S005', '2026-12-28T12:00:00Z');
    assert.equal(result.data.session.start, '2026-12-28T17:30:00+05:30');
  });

  test('the assigned coach can reschedule for their student', async () => {
    const result = await reschedule('C01', 'coach', 'S001', '2026-12-23T18:00:00+05:30');
    assert.equal(result.ok, true);
  });

  test('a session booked inside the winter break can be moved out of it', async () => {
    const result = await reschedule('P015', 'parent', 'S068', '2027-01-06T18:30:00+05:30');
    assert.equal(result.ok, true);
  });

  test('each success is appended to the action log with the previous time', async () => {
    await reschedule('P004', 'parent', 'S003', '2026-12-27T17:00:00+05:30');
    const [entry] = service.loggedActions();
    assert.equal(entry.tool, 'reschedule_session');
    assert.equal(entry.caller_id, 'P004');
    assert.equal(entry.args.previous_start, '2026-12-23T17:00:00+05:30');
    assert.equal(entry.result.session.start, '2026-12-27T17:00:00+05:30');
  });

  test('reschedules survive a restart because state is rebuilt from the action log', async () => {
    await reschedule('P004', 'parent', 'S003', '2026-12-27T17:00:00+05:30');
    const restarted = await startService({ actionsLogPath: service.logPath });
    try {
      const result = await restarted.call('list_sessions', 'P004', 'parent', { student_id: 'ST006', status: 'upcoming' });
      assert.equal(result.data.sessions.find((session) => session.session_id === 'S003').start, '2026-12-27T17:00:00+05:30');
    } finally {
      await restarted.stop();
    }
  });
});

describe('refused reschedules change nothing', () => {
  const refusals = [
    ['another family\'s session', 'P001', 'parent', 'S003', '2026-12-27T17:00:00+05:30', 'forbidden'],
    ['a sibling\'s session', 'ST005', 'teen', 'S003', '2026-12-27T17:00:00+05:30', 'forbidden'],
    ['another coach\'s student', 'C01', 'coach', 'S003', '2026-12-27T17:00:00+05:30', 'forbidden'],
    ['a session that does not exist', 'P004', 'parent', 'S999', '2026-12-27T17:00:00+05:30', 'not_found'],
    ['a session starting in 90 minutes', 'ST007', 'teen', 'S007', '2026-12-28T17:00:00+05:30', 'invalid_request'],
    ['a completed session', 'P003', 'parent', 'S010', '2026-12-27T17:00:00+05:30', 'invalid_request'],
    ['a cancelled session', 'P005', 'parent', 'S009', '2026-12-27T17:00:00+05:30', 'invalid_request'],
    ['a past session never marked complete', 'P002', 'parent', 'S006', '2026-12-27T17:00:00+05:30', 'invalid_request'],
    ['a paused student', 'P013', 'parent', 'S061', '2026-12-27T17:00:00+05:30', 'invalid_request'],
    ['a new time in the past', 'P004', 'parent', 'S003', '2026-12-01T17:00:00+05:30', 'invalid_request'],
    ['a new time under 12 hours away', 'P004', 'parent', 'S003', '2026-12-21T20:00:00+05:30', 'invalid_request'],
    ['a new time in the winter break', 'P004', 'parent', 'S003', '2026-12-31T17:00:00+05:30', 'invalid_request'],
    ['a new time that runs into the winter break', 'P004', 'parent', 'S003', '2026-12-29T23:30:00+05:30', 'invalid_request'],
    ['a clash with the student\'s own session', 'P004', 'parent', 'S003', '2026-12-24T17:20:00+05:30', 'invalid_request'],
    ['a clash with the mentor\'s other booking', 'P004', 'parent', 'S003', '2026-12-29T17:15:00+05:30', 'invalid_request'],
    ['the same time it already has', 'P004', 'parent', 'S003', '2026-12-23T17:00:00+05:30', 'invalid_request'],
    ['an impossible date', 'P004', 'parent', 'S003', '2026-02-30T17:00:00+05:30', 'invalid_request'],
    ['free text instead of a date', 'P004', 'parent', 'S003', 'next Friday at 5', 'invalid_request'],
    ['a time with no timezone', 'P004', 'parent', 'S003', '2026-12-27T17:00:00', 'needs_clarification'],
  ];

  for (const [label, caller, role, sessionId, newDatetime, code] of refusals) {
    test(`refuses ${label}`, async () => {
      const result = await reschedule(caller, role, sessionId, newDatetime);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, code);
      assert.deepEqual(service.loggedActions(), []);
    });
  }

  test('a refused reschedule leaves the session where it was', async () => {
    await reschedule('P004', 'parent', 'S003', '2026-12-31T17:00:00+05:30');
    assert.equal(await startOf('P004', 'parent', 'ST006', 'S003'), '2026-12-23T17:00:00+05:30');
  });

  test('missing arguments are rejected', async () => {
    const result = await service.call('reschedule_session', 'P004', 'parent', { session_id: 'S003' });
    assert.equal(result.error.code, 'invalid_request');
  });
});

describe('monthly limit', () => {
  test('the fourth reschedule for one student in a month is refused', async () => {
    assert.equal((await reschedule('P004', 'parent', 'S003', '2026-12-27T17:00:00+05:30')).ok, true);
    assert.equal((await reschedule('P004', 'parent', 'S003', '2026-12-27T19:00:00+05:30')).ok, true);
    assert.equal((await reschedule('ST006', 'teen', 'S004', '2026-12-28T19:00:00+05:30')).ok, true);
    const fourth = await reschedule('C02', 'coach', 'S036', '2026-12-28T16:00:00+05:30');
    assert.equal(fourth.error.code, 'invalid_request');
    assert.match(fourth.error.message, /3/);
    assert.equal(service.loggedActions().length, 3);
  });

  test('the limit is per student, so a sibling is unaffected', async () => {
    await reschedule('P004', 'parent', 'S003', '2026-12-27T17:00:00+05:30');
    await reschedule('P004', 'parent', 'S003', '2026-12-27T19:00:00+05:30');
    await reschedule('P004', 'parent', 'S004', '2026-12-28T19:00:00+05:30');
    const sibling = await reschedule('P004', 'parent', 'S002', '2026-12-27T15:00:00+05:30');
    assert.equal(sibling.ok, true);
  });
});
