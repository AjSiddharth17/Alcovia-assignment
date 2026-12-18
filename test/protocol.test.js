import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startService } from './helpers.js';

const EXPECTED_TOOLS = ['list_students', 'get_roadmap', 'list_sessions', 'get_progress', 'search_faqs', 'reschedule_session', 'escalate_to_coach', 'log_feedback'];
let service;

before(async () => {
  service = await startService();
  await service.reset();
});
after(() => service.stop());

describe('GET /tools', () => {
  test('lists all eight tools with a description and an object schema', async () => {
    const { status, body } = await service.request('GET', '/tools');
    assert.equal(status, 200);
    assert.deepEqual(body.tools.map((tool) => tool.name), EXPECTED_TOOLS);
    for (const tool of body.tools) {
      assert.ok(tool.description.length > 100, `${tool.name} description is too thin`);
      assert.equal(tool.input_schema.type, 'object');
      assert.equal(tool.input_schema.additionalProperties, false);
      for (const [field, schema] of Object.entries(tool.input_schema.properties)) {
        assert.ok(schema.description, `${tool.name}.${field} has no description`);
      }
    }
  });

  test('action tools tell the model to confirm or explain consequences', async () => {
    const { body } = await service.request('GET', '/tools');
    const reschedule = body.tools.find((tool) => tool.name === 'reschedule_session');
    assert.match(reschedule.description, /confirmed/);
    assert.match(reschedule.description, /12 hours/);
  });
});

describe('envelope and errors', () => {
  test('an unknown tool is not_found in the standard envelope', async () => {
    const { status, body } = await service.request('POST', '/tools/delete_student', { caller_id: 'C01', role: 'coach', args: {} });
    assert.equal(status, 404);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'not_found');
  });

  test('malformed JSON is invalid_request, not a crash', async () => {
    const { status, body } = await service.request('POST', '/tools/list_students', '{"caller_id": ');
    assert.equal(status, 400);
    assert.equal(body.error.code, 'invalid_request');
  });

  test('a non-object body or args is invalid_request', async () => {
    assert.equal((await service.request('POST', '/tools/list_students', '[]')).body.error.code, 'invalid_request');
    const { body } = await service.request('POST', '/tools/list_students', { caller_id: 'P001', role: 'parent', args: 'ST001' });
    assert.equal(body.error.code, 'invalid_request');
  });

  test('omitted args are treated as empty', async () => {
    const { body } = await service.request('POST', '/tools/list_students', { caller_id: 'P001', role: 'parent' });
    assert.equal(body.ok, true);
  });

  test('wrong argument types are invalid_request', async () => {
    const result = await service.call('get_roadmap', 'ST001', 'teen', { student_id: 1 });
    assert.equal(result.error.code, 'invalid_request');
  });

  test('every error has a code from the agreed set and a message', async () => {
    const results = [
      await service.call('get_roadmap', 'P001', 'parent', { student_id: 'ST002' }),
      await service.call('get_roadmap', 'P015', 'parent', {}),
      await service.call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001', extra: true }),
      await service.call('list_sessions', 'P004', 'parent', {}),
    ];
    assert.deepEqual(results.map((r) => r.error.code), ['forbidden', 'not_found', 'invalid_request', 'needs_clarification']);
    for (const result of results) assert.ok(result.error.message.length > 10);
  });

  test('health check reports the configured now', async () => {
    const { body } = await service.request('GET', '/health');
    assert.equal(body.data.now, '2026-12-21T10:00:00+05:30');
  });
});
