import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ids, startService } from './helpers.js';

let service;

before(async () => {
  service = await startService();
  await service.reset();
});
after(() => service.stop());

describe('sessions', () => {
  test('the duplicated S057 row is returned once', async () => {
    const result = await service.call('list_sessions', 'P012', 'parent', { student_id: 'ST012' });
    assert.equal(ids(result.data.sessions, 'session_id').filter((id) => id === 'S057').length, 1);
  });

  test('UTC start times are converted to IST and classified against now', async () => {
    const upcoming = await service.call('list_sessions', 'ST007', 'teen', { status: 'upcoming' });
    assert.equal(upcoming.data.sessions[0].session_id, 'S007');
    assert.equal(upcoming.data.sessions[0].start, '2026-12-21T11:30:00+05:30');
    const past = await service.call('list_sessions', 'ST010', 'teen', { status: 'past' });
    const s008 = past.data.sessions.find((session) => session.session_id === 'S008');
    assert.equal(s008.start, '2026-12-20T18:00:00+05:30');
  });

  test('a past session still marked scheduled is reported as unconfirmed, never as upcoming', async () => {
    const past = await service.call('list_sessions', 'ST002', 'teen', { status: 'past' });
    assert.equal(past.data.sessions.find((session) => session.session_id === 'S006').status, 'unconfirmed');
    const upcoming = await service.call('list_sessions', 'ST002', 'teen', { status: 'upcoming' });
    assert.deepEqual(ids(upcoming.data.sessions, 'session_id'), ['S020']);
  });

  test('a cancelled future session is not upcoming but is visible in the full list', async () => {
    const upcoming = await service.call('list_sessions', 'P005', 'parent', { status: 'upcoming' });
    assert.deepEqual(ids(upcoming.data.sessions, 'session_id'), ['S028']);
    const all = await service.call('list_sessions', 'P005', 'parent', {});
    assert.equal(all.data.sessions.find((session) => session.session_id === 'S009').status, 'cancelled');
  });

  test('sessions are sorted by start time and empty summaries become null', async () => {
    const result = await service.call('list_sessions', 'ST009', 'teen', {});
    const starts = result.data.sessions.map((session) => Date.parse(session.start));
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
    assert.equal(result.data.sessions.find((session) => session.session_id === 'S011').summary, null);
  });

  test('the family summary is returned but the mentor\'s internal note is not', async () => {
    const result = await service.call('list_sessions', 'P006', 'parent', { student_id: 'ST008', status: 'past' });
    const s012 = result.data.sessions.find((session) => session.session_id === 'S012');
    assert.equal(s012.summary, 'Worked on the peer workshop outline.');
    assert.equal(Object.hasOwn(s012, 'internal_note'), false);
  });

  test('an unknown status filter is rejected', async () => {
    const result = await service.call('list_sessions', 'ST001', 'teen', { status: 'next' });
    assert.equal(result.error.code, 'invalid_request');
  });
});

describe('progress logs', () => {
  test('a lowercase student id in the log still belongs to ST003', async () => {
    const result = await service.call('get_progress', 'P003', 'parent', {});
    assert.ok(ids(result.data.entries, 'log_id').includes('L010'));
    assert.ok(result.data.entries.every((entry) => entry.student_id === 'ST003'));
  });

  test('DD/MM/YYYY dates are normalised so range filters include them', async () => {
    const result = await service.call('get_progress', 'P002', 'parent', { from: '2026-12-17', to: '2026-12-17' });
    assert.deepEqual(result.data.entries, [{ log_id: 'L006', student_id: 'ST002', date: '2026-12-17', text: 'Updated the project board and closed two tasks.' }]);
  });

  test('entries are sorted by date and the range is inclusive', async () => {
    const result = await service.call('get_progress', 'C01', 'coach', { student_id: 'ST001', from: '2026-11-17', to: '2026-11-25' });
    assert.deepEqual(ids(result.data.entries, 'log_id'), ['L003', 'L002', 'L004']);
  });

  test('an empty range returns an empty list rather than a guess', async () => {
    const result = await service.call('get_progress', 'ST001', 'teen', { from: '2027-01-01' });
    assert.deepEqual(result.data.entries, []);
  });

  test('impossible dates and reversed ranges are rejected', async () => {
    assert.equal((await service.call('get_progress', 'ST001', 'teen', { from: '2026-02-30' })).error.code, 'invalid_request');
    assert.equal((await service.call('get_progress', 'ST001', 'teen', { from: '21/12/2026' })).error.code, 'invalid_request');
    assert.equal((await service.call('get_progress', 'ST001', 'teen', { from: '2026-12-10', to: '2026-12-01' })).error.code, 'invalid_request');
  });
});

describe('roadmaps', () => {
  test('a milestone contradicted by a newer progress log is flagged, not reported as done', async () => {
    const result = await service.call('get_roadmap', 'P002', 'parent', { student_id: 'ST002' });
    const milestone = result.data.goals[0].milestones.find((m) => m.milestone_id === 'ST002-G1-M2');
    assert.equal(milestone.status, 'disputed');
    assert.match(milestone.status_note, /L057/);
  });

  test('other students with the same milestone title are not affected', async () => {
    const result = await service.call('get_roadmap', 'ST003', 'teen', {});
    const milestone = result.data.goals[0].milestones.find((m) => m.milestone_id === 'ST003-G1-M2');
    assert.equal(milestone.status, 'done');
  });

  test('a student without a roadmap gets not_found instead of an empty plan', async () => {
    const result = await service.call('get_roadmap', 'ST015', 'teen', {});
    assert.equal(result.error.code, 'not_found');
  });
});

describe('students and FAQs', () => {
  test('a badly formatted name is cleaned up and still searchable', async () => {
    const result = await service.call('list_students', 'P011', 'parent', { name: 'khanna' });
    assert.equal(result.data.students[0].name, 'Aarav Khanna');
  });

  test('a paused student is reported with status paused', async () => {
    const result = await service.call('list_students', 'P013', 'parent');
    assert.equal(result.data.students[0].status, 'paused');
  });

  test('only the newest version of a superseded FAQ is returned', async () => {
    const reschedule = await service.call('search_faqs', 'P001', 'parent', { query: 'How do I reschedule a session?' });
    assert.equal(reschedule.data.results[0].faq_id, 'F017');
    assert.ok(!ids(reschedule.data.results, 'faq_id').includes('F002'));
    const refund = await service.call('search_faqs', 'P001', 'parent', { query: 'what is the refund policy' });
    assert.equal(refund.data.results[0].faq_id, 'F018');
    assert.ok(!ids(refund.data.results, 'faq_id').includes('F003'));
  });

  test('paraphrased questions find the right FAQ first', async () => {
    const cases = [
      ['can I move my session to another day', 'F017'],
      ['are there sessions over the christmas holidays', 'F016'],
      ['when are workshops held', 'F009'],
      ['who can see my child\'s data', 'F019'],
      ['is there a discount for siblings', 'F015'],
      ['can I change my mentor', 'F010'],
    ];
    for (const [query, expected] of cases) {
      const result = await service.call('search_faqs', 'P001', 'parent', { query });
      assert.equal(result.data.results[0]?.faq_id, expected, query);
    }
  });

  test('a question the FAQs do not cover returns no results', async () => {
    const result = await service.call('search_faqs', 'ST001', 'teen', { query: 'what is the weather tomorrow' });
    assert.deepEqual(result.data.results, []);
  });

  test('a blank query is rejected', async () => {
    const result = await service.call('search_faqs', 'ST001', 'teen', { query: '   ' });
    assert.equal(result.error.code, 'invalid_request');
  });
});
