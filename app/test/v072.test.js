'use strict';
/* v0.7.2 Regenerate Failed: retry only failed items (Mamun screenshot:
 * 100 files, 87 successful, 12 failed, 1 remaining) + Show Failed Only. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/lib/core.js');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');

function batch() {
  const items = [];
  for (let i = 0; i < 87; i++) items.push({ id: i, filename: 'ok' + i + '.eps', status: 'done', title: 'T' + i });
  for (let i = 0; i < 12; i++) items.push({ id: 100 + i, filename: 'bad' + i + '.eps', status: 'error', error: 'quota' });
  items.push({ id: 999, filename: 'left.eps', status: 'pending' });
  return items;
}

test('v0.7.2 failedItems picks exactly the 12 failed of 100', () => {
  const items = batch();
  const failed = core.failedItems(items);
  assert.strictEqual(failed.length, 12);
  assert.ok(failed.every(i => i.status === 'error'));
  assert.deepStrictEqual(core.failedItems([]), []);
  assert.deepStrictEqual(core.failedItems(null), []);
  assert.deepStrictEqual(core.failedItems([{ status: 'done' }, null, {}]), []);
});

test('v0.7.2 filterFailedItems: failed-only view vs all', () => {
  const items = batch();
  assert.strictEqual(core.filterFailedItems(items, true).length, 12);
  assert.strictEqual(core.filterFailedItems(items, false).length, 100);
  assert.notStrictEqual(core.filterFailedItems(items, false), items); // copy
});

test('v0.7.2 retry through processBatch touches only failed items', async () => {
  const items = batch();
  const okTitles = items.filter(i => i.status === 'done').map(i => i.title);
  let calls = 0;
  const providers = { gemini: async item => {
    calls++;
    assert.strictEqual(item.status, 'working');
    return JSON.stringify({ title: 'Retried ' + item.filename, description: 'Now it worked fine.',
      keywords: ['retry', 'success'], category: 'Abstract', shutterstockCategories: ['Abstract'] });
  } };
  await core.processBatch(core.failedItems(items), providers,
    { concurrency: 3, requestsPerMinute: 1000, keywordCount: 2 },
    { paused: false, stopped: false }, {});
  assert.strictEqual(calls, 12); // successful + pending never re-sent
  assert.strictEqual(items.filter(i => i.status === 'done').length, 99);
  assert.strictEqual(items.filter(i => i.status === 'error').length, 0);
  assert.strictEqual(items.find(i => i.id === 999).status, 'pending');
  assert.deepStrictEqual(items.slice(0, 87).map(i => i.title), okTitles);
});

test('v0.7.2 wiring: prominent button, count, enable rule, filter chip', () => {
  assert.ok(html.includes('id="btnRegenFailed"'));
  assert.ok(html.includes('Regenerate Failed (0)'));
  assert.ok(/btnRegenFailed[^>]*disabled/.test(html)); // starts disabled
  // beside Generate All in the toolbar
  assert.ok(html.indexOf('btnGenerate') < html.indexOf('btnRegenFailed'));
  assert.ok(html.indexOf('btnRegenFailed') < html.indexOf('btnPause'));
  assert.ok(html.includes('id="btnFilterFailed"'));
  assert.ok(html.includes('Show Failed Only'));
  // label carries the live failed count; enabled only failed>0 && !running
  assert.ok(app.includes("'\\u21bb Regenerate Failed (' + c.error + ')'"));
  assert.ok(app.includes('btnRF.disabled = !(c.error > 0) || state.running'));
  // handler regenerates exactly the failed subset via the shared engine
  assert.ok(app.includes('const failed = MetaCore.failedItems(state.items)'));
  assert.ok(app.includes('generateItems(failed)'));
  assert.ok(app.includes('state.showFailedOnly = !state.showFailedOnly'));
  assert.ok(css.includes('.btn.warn'));
  assert.ok(css.includes('.btn.filter-chip'));
});

test('v0.7.2 version, whats new, help', () => {
  assert.strictEqual(core.APP_VERSION, '0.8.1');
  assert.strictEqual(require('../package.json').version, '0.8.1');
  const e072 = core.CHANGELOG.find(e => e.version === '0.7.2');
  assert.ok(e072.items.some(i => /Regenerate Failed/.test(i)));
  assert.ok(e072.items.some(i => /Show Failed Only/.test(i)));
  assert.ok(html.includes('v0.8.1'));
  assert.ok(html.includes('Version: v0.8.1'));
  assert.ok(/Regenerate Failed<\/strong> button beside Generate All retries only/.test(html));
  assert.strictEqual(core.shouldShowWhatsNew('0.7.2'), true);
  assert.strictEqual(core.shouldShowWhatsNew('0.8.1'), false);
});
