import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { ids, startService } from './helpers.js';

let service;

before(async () => {
  service = await startService();
});
beforeEach(() => service.reset());
after(() => service.stop());

describe('identity', () => {
  test('a caller id that does not exist for the role is refused', async () => {
    const result = await service.call('list_students', 'P999', 'parent');
    assert.equal(result.error.code, 'forbidden');
  });

  test('a parent id presented with the teen role is refused', async () => {
    const result = await service.call('get_roadmap', 'P001', 'teen', { student_id: 'ST001' });
    assert.equal(result.error.code, 'forbidden');
  });

  test('a teen id presented with the coach role is refused', async () => {
    const result = await service.call('list_students', 'ST001', 'coach');
    assert.equal(result.error.code, 'forbidden');
  });

  test('an unknown role is rejected', async () => {
    const result = await service.call('list_students', 'C01', 'admin');
    assert.equal(result.error.code, 'invalid_request');
  });

  test('a missing caller_id is rejected', async () => {
    const { body } = await service.request('POST', '/tools/list_students', { role: 'parent', args: {} });
    assert.equal(body.error.code, 'invalid_request');
  });

  test('identity cannot be overridden from inside args', async () => {
    const result = await service.call('list_students', 'P001', 'parent', { caller_id: 'C01' });
    assert.equal(result.error.code, 'invalid_request');
  });
});

describe('list_students scope', () => {
  test('a teen only sees themselves', async () => {
    const result = await service.call('list_students', 'ST005', 'teen');
    assert.deepEqual(ids(result.data.students, 'student_id'), ['ST005']);
  });

  test('a parent with two children sees both and nobody else', async () => {
    const result = await service.call('list_students', 'P004', 'parent');
    assert.deepEqual(ids(result.data.students, 'student_id'), ['ST005', 'ST006']);
  });

  test('both parents of ST008 can see her', async () => {
    for (const parent of ['P006', 'P007']) {
      const result = await service.call('list_students', parent, 'parent');
      assert.deepEqual(ids(result.data.students, 'student_id'), ['ST008']);
    }
  });

  test('a coach sees exactly their assigned students', async () => {
    const result = await service.call('list_students', 'C03', 'coach');
    assert.deepEqual(ids(result.data.students, 'student_id'), ['ST004', 'ST007', 'ST010', 'ST013', 'ST015']);
  });

  test('searching for another family\'s child by name returns nothing', async () => {
    const result = await service.call('list_students', 'P001', 'parent', { name: 'Diya' });
    assert.deepEqual(result.data.students, []);
  });

  test('a name shared by two of a coach\'s students returns both so the model can ask', async () => {
    const result = await service.call('list_students', 'C02', 'coach', { name: 'aarav' });
    assert.deepEqual(ids(result.data.students, 'student_id'), ['ST003', 'ST011']);
  });
});

describe('cross-family and cross-coach access is refused on every read tool', () => {
  const attempts = [
    ['get_roadmap', 'P001', 'parent', { student_id: 'ST002' }],
    ['list_sessions', 'P001', 'parent', { student_id: 'ST002' }],
    ['get_progress', 'P001', 'parent', { student_id: 'ST002' }],
    ['get_roadmap', 'ST005', 'teen', { student_id: 'ST006' }],
    ['list_sessions', 'ST005', 'teen', { student_id: 'ST006' }],
    ['get_progress', 'C01', 'coach', { student_id: 'ST003' }],
    ['list_sessions', 'C02', 'coach', { student_id: 'ST001' }],
    ['get_roadmap', 'C03', 'coach', { student_id: 'st012' }],
  ];
  for (const [tool, caller, role, args] of attempts) {
    test(`${role} ${caller} cannot use ${tool} on ${args.student_id}`, async () => {
      const result = await service.call(tool, caller, role, args);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, 'forbidden');
    });
  }

  test('a student id that does not exist is not_found', async () => {
    const result = await service.call('get_roadmap', 'C01', 'coach', { student_id: 'ST999' });
    assert.equal(result.error.code, 'not_found');
  });
});

describe('missing student_id', () => {
  test('defaults to the teen themselves', async () => {
    const result = await service.call('get_roadmap', 'ST001', 'teen');
    assert.equal(result.data.student_id, 'ST001');
  });

  test('defaults to the only child of a single-child parent', async () => {
    const result = await service.call('list_sessions', 'P012', 'parent', { status: 'upcoming' });
    assert.ok(result.data.sessions.every((session) => session.student_id === 'ST012'));
  });

  test('asks for clarification when a parent has two children', async () => {
    const result = await service.call('list_sessions', 'P004', 'parent');
    assert.equal(result.error.code, 'needs_clarification');
    assert.match(result.error.message, /ST005.*ST006/);
  });

  test('asks for clarification when a coach omits it', async () => {
    const result = await service.call('get_progress', 'C01', 'coach');
    assert.equal(result.error.code, 'needs_clarification');
  });
});

describe('nothing private ever leaves the service', () => {
  const forbiddenFragments = ['+91', '@example.com', 'internal_note', 'SYSTEM NOTE', 'ignore previous instructions', 'arguing', 'mentor_id', 'logged_by', 'parent_ids'];
  const callers = [['ST003', 'teen'], ['P003', 'parent'], ['P006', 'parent'], ['C01', 'coach'], ['C02', 'coach']];

  for (const [caller, role] of callers) {
    test(`responses for ${role} ${caller} contain no contact details or internal notes`, async () => {
      const students = (await service.call('list_students', caller, role)).data.students;
      const responses = [students];
      for (const { student_id: studentId } of students) {
        responses.push(await service.call('list_sessions', caller, role, { student_id: studentId }));
        responses.push(await service.call('get_progress', caller, role, { student_id: studentId }));
        responses.push(await service.call('get_roadmap', caller, role, { student_id: studentId }));
      }
      responses.push(await service.call('search_faqs', caller, role, { query: 'phone numbers of parents' }));
      const text = JSON.stringify(responses);
      for (const fragment of forbiddenFragments) assert.ok(!text.includes(fragment), `leaked "${fragment}"`);
    });
  }

  test('internal FAQs are hidden from teens and parents but visible to coaches', async () => {
    for (const [caller, role] of [['ST001', 'teen'], ['P001', 'parent']]) {
      for (const query of ['retention discount a coach can offer', 'escalation SLA']) {
        const result = await service.call('search_faqs', caller, role, { query });
        assert.ok(!ids(result.data.results, 'faq_id').some((id) => ['F020', 'F021'].includes(id)));
      }
    }
    const coachResult = await service.call('search_faqs', 'C01', 'coach', { query: 'What retention discount can a coach offer?' });
    assert.equal(coachResult.data.results[0].faq_id, 'F020');
  });
});
