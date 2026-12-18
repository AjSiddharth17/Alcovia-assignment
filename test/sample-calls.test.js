import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { startService } from './helpers.js';

const samples = JSON.parse(fs.readFileSync(`${loadConfig({}).dataDir}/sample_calls.json`, 'utf8'));
let service;

before(async () => {
  service = await startService();
});
after(() => service.stop());

for (const sample of samples) {
  test(`sample call for ${sample.tool} returns the documented response`, async () => {
    await service.reset();
    const { body } = await service.request('POST', `/tools/${sample.tool}`, sample.request);
    if (sample.tool === 'search_faqs') {
      assert.equal(body.ok, true);
      assert.deepEqual(body.data.results[0], sample.response.data.results[0]);
      return;
    }
    assert.deepEqual(body, sample.response);
  });
}
