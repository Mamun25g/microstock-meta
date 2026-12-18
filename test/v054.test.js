'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/lib/core.js');

const KW50 = ['ramadan lantern', 'red lantern', 'eid mubarak', 'islamic greeting', 'lantern',
  ...Array.from({ length: 45 }, (_, i) => 'keyword ' + (i + 1))];
const GOOD = {
  title: 'Red Ramadan Lantern with Eid Mubarak Greeting',
  description: 'A red Ramadan lantern with crescent moon and stars for Eid Mubarak greeting designs.',
  keywords: KW50
};
const S = core.sanitizeSettings({});

test('v0.5.7 quality: good metadata passes', () => {
  const q = core.qualityCheck(GOOD, S);
  assert.deepStrictEqual(q.warnings, []);
  assert.strictEqual(q.ok, true);
});

test('quality: low keyword count, over 50, short title/description', () => {
  let q = core.qualityCheck({ ...GOOD, keywords: KW50.slice(0, 20) }, S);
  assert.ok(q.warnings.some(w => /Only 20 of 50/.test(w)), q.warnings.join('|'));
  q = core.qualityCheck({ ...GOOD, keywords: KW50.concat(['extra one']) }, S);
  assert.ok(q.warnings.some(w => /over the 50 limit/.test(w)), q.warnings.join('|'));
  q = core.qualityCheck({ ...GOOD, title: 'Lantern' }, S);
  assert.ok(q.warnings.some(w => /Title is very short/.test(w)));
  q = core.qualityCheck({ ...GOOD, title: 'x'.repeat(120) }, S);
  assert.ok(q.warnings.some(w => /over the 96 limit/.test(w)));
  q = core.qualityCheck({ ...GOOD, description: '' }, S);
  assert.ok(q.warnings.some(w => /Description is missing/.test(w)));
  q = core.qualityCheck({ ...GOOD, description: 'Short.' }, S);
  assert.ok(q.warnings.some(w => /Description is very short/.test(w)));
});

test('quality: duplicates, banned word, first-10 core terms, single format', () => {
  let q = core.qualityCheck({ ...GOOD, keywords: KW50.slice(0, 49).concat(['Lantern']) }, S);
  assert.ok(q.warnings.some(w => /Duplicate keywords: lantern/.test(w)), q.warnings.join('|'));
  q = core.qualityCheck({ ...GOOD, keywords: KW50.slice(0, 49).concat(['shutterstock']) }, S);
  assert.ok(q.warnings.some(w => /Banned word: shutterstock/.test(w)), q.warnings.join('|'));
  const offTopic = Array.from({ length: 50 }, (_, i) => 'topic ' + i);
  q = core.qualityCheck({ ...GOOD, keywords: offTopic }, S);
  assert.ok(q.warnings.some(w => /First 10 keywords miss/.test(w)), q.warnings.join('|'));
  const single = core.sanitizeSettings({ keywordFormat: 'single' });
  q = core.qualityCheck(GOOD, single);
  assert.ok(q.warnings.some(w => /multi-word keyword/.test(w)), q.warnings.join('|'));
});

test('similar: near-identical pair flagged on both, varied batch not flagged', () => {
  const a = { id: 1, filename: 'lantern-a.jpg', ...GOOD };
  const b = { id: 2, filename: 'lantern-b.jpg', title: GOOD.title + ' Card',
    description: GOOD.description, keywords: KW50.slice(0, 48).concat(['new one', 'new two']) };
  const c = { id: 3, filename: 'office.jpg', title: 'Modern Office Workspace with Laptop and Desk',
    description: 'Workspace scene.', keywords: Array.from({ length: 50 }, (_, i) => 'office ' + i) };
  const d = { id: 4, filename: 'pending.jpg', title: '', keywords: [] };
  const sim = core.findSimilarItems([a, b, c, d]);
  assert.ok(sim[1] && sim[1][0].filename === 'lantern-b.jpg', JSON.stringify(sim));
  assert.ok(sim[2] && sim[2][0].filename === 'lantern-a.jpg');
  assert.ok(sim[1][0].keywordOverlap >= 0.8);
  assert.strictEqual(sim[3], undefined);
  assert.strictEqual(sim[4], undefined);
  // normal varied batch: shared generic words only -> no flags
  const varied = [0, 1, 2].map(i => ({ id: 10 + i, filename: 'v' + i + '.jpg',
    title: ['Ramadan Lantern Greeting', 'Christmas Tree Decoration', 'Summer Beach Vacation'][i],
    keywords: ['vector', 'illustration', 'background', ...Array.from({ length: 20 }, (_, k) => 'theme' + i + ' word' + k)] }));
  assert.deepStrictEqual(core.findSimilarItems(varied), {});
});

test('similar: near-identical title alone flags even with different keywords', () => {
  const a = { id: 1, filename: 'a.jpg', title: 'Real Estate Flyer Design with Modern House Photo',
    keywords: Array.from({ length: 20 }, (_, i) => 'alpha ' + i) };
  const b = { id: 2, filename: 'b.jpg', title: 'Real Estate Flyer Design with Modern House',
    keywords: Array.from({ length: 20 }, (_, i) => 'beta ' + i) };
  const sim = core.findSimilarItems([a, b]);
  assert.ok(sim[1] && sim[2], JSON.stringify(sim));
});
