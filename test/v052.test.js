'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/lib/core.js');

test('v0.5.7 default banned list seeded for new installs', () => {
  const s = core.sanitizeSettings({});
  assert.ok(core.parseBanned(s.bannedWords).includes('shutterstock'));
  assert.ok(core.DEFAULT_BANNED_WORDS.length >= 80 && core.DEFAULT_BANNED_WORDS.length <= 220);
});
test('existing settings seeded once, user clearing sticks', () => {
  const old = core.sanitizeSettings({ bannedWords: 'myword' });
  assert.ok(core.parseBanned(old.bannedWords).includes('nike'));
  assert.ok(core.parseBanned(old.bannedWords).includes('myword'));
  const cleared = core.sanitizeSettings({ bannedWords: '', seededBannedV1: true });
  assert.strictEqual(cleared.bannedWords, '');
});
test('banned stripped from title/description/keywords, legit kept', () => {
  const m = core.parseMetadata(JSON.stringify({
    title: 'Nike Ramadan Lantern Stock Photo Vector Illustration',
    description: 'A royalty free flat design lantern isolated on white background, eps10 file.',
    category: 'Culture and Religion', shutterstockCategories: ['Religion'],
    keywords: ['ramadan lantern','nike','stock photo','vector illustration','isolated on white','flat design','background','eps','adobe stock']
  }), core.sanitizeSettings({}));
  assert.ok(!/nike|stock photo/i.test(m.title), m.title);
  assert.ok(/vector illustration/i.test(m.title));
  assert.ok(!/royalty free|eps10/i.test(m.description), m.description);
  assert.ok(m.keywords.includes('vector illustration'));
  assert.ok(m.keywords.includes('isolated on white'));
  assert.ok(!m.keywords.includes('nike') && !m.keywords.includes('eps'));
});
test('prompt contains banned list', () => {
  assert.ok(core.buildPrompt({}, 'jpg').includes('shutterstock'));
});
