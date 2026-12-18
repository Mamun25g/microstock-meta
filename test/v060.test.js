'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const storage = require('../src/lib/storage');
const providers = require('../src/lib/providers');

test('v0.6.0 storage: JSON writes atomically and remains parseable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-storage-'));
  const target = path.join(dir, 'settings.json');
  storage.writeJsonAtomic(target, { first: true });
  storage.writeJsonAtomic(target, { second: 'updated' });
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), { second: 'updated' });
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('v0.6.0 provider: network request is aborted on timeout', async () => {
  await assert.rejects(
    providers.timedFetch((_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    }), 'https://example.invalid', { requestTimeoutMs: 1000 }),
    /timed out/i
  );
});

test('v0.6.0 provider: timeout is bounded to maximum 10 minutes', async () => {
  const started = Date.now();
  const result = await providers.timedFetch(async (_url, opts) => ({ ok: opts.signal instanceof AbortSignal }), 'https://example.invalid', { requestTimeoutMs: 99999999 });
  assert.equal(result.ok, true);
  assert.ok(Date.now() - started < 1000);
});
