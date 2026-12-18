'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const backup = require('../src/lib/portable-backup');

const payload = {
  app: backup.APP, version: backup.VERSION,
  settings: { geminiModel: 'gemini-3.5-flash-lite', concurrency: 10 },
  apiKeys: [{ id: 'one', name: 'Test key', project: 'test-project', key: 'AIza-EXAMPLE-SECRET-KEY', enabled: true }]
};

test('portable backup round-trips settings and API keys with password', () => {
  const encrypted = backup.encrypt(payload, 'correct horse battery');
  const restored = backup.decrypt(encrypted, 'correct horse battery');
  assert.deepEqual(restored, payload);
});
test('portable backup rejects a wrong password', () => {
  const encrypted = backup.encrypt(payload, 'correct horse battery');
  assert.throws(() => backup.decrypt(encrypted, 'incorrect password'), /Wrong password/);
});
test('portable backup rejects tampered ciphertext', () => {
  const env = JSON.parse(backup.encrypt(payload, 'correct horse battery').toString('utf8'));
  const data = Buffer.from(env.data, 'base64');
  data[0] ^= 1;
  env.data = data.toString('base64');
  assert.throws(() => backup.decrypt(Buffer.from(JSON.stringify(env)), 'correct horse battery'), /Wrong password/);
});
test('portable backup does not store API keys in plaintext', () => {
  const encrypted = backup.encrypt(payload, 'correct horse battery');
  assert.equal(encrypted.toString('utf8').includes('AIza-EXAMPLE-SECRET-KEY'), false);
});
test('portable backup rejects unsupported versions', () => {
  const env = JSON.parse(backup.encrypt(payload, 'correct horse battery').toString('utf8'));
  env.version = 99;
  assert.throws(() => backup.decrypt(Buffer.from(JSON.stringify(env)), 'correct horse battery'), /Unsupported/);
});
test('portable backup requires a strong password', () => {
  assert.throws(() => backup.encrypt(payload, 'short'), /at least 10/);
});

test('portable backup rejects oversized input before parsing', () => {
  const oversized = Buffer.alloc(backup.MAX_BACKUP_BYTES + 1);
  assert.throws(() => backup.decrypt(oversized, 'correct horse battery'), /supported size limit/);
});
