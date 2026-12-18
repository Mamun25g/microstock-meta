'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core');
const embed = require('../src/lib/embed');

test('sanitizeFilenameBase strips Windows-invalid chars and trailing dots', () => {
  assert.strictEqual(core.sanitizeFilenameBase('Red <Apple>: "fresh" / fruit \\ | ? *'), 'Red Apple fresh fruit');
  assert.strictEqual(core.sanitizeFilenameBase('Title with period.'), 'Title with period');
  assert.strictEqual(core.sanitizeFilenameBase('   '), '');
  assert.strictEqual(core.sanitizeFilenameBase('CON'), 'CON file');
});

test('sanitizeFilenameBase caps length at a word boundary', () => {
  const long = 'word '.repeat(60).trim();
  const out = core.sanitizeFilenameBase(long, 100);
  assert.ok(out.length <= 100);
  assert.ok(!out.endsWith(' '));
});

test('planRenames: numeric prefix 01, 02 and title basis', () => {
  const items = [
    { id: 1, title: 'Red Apple', path: 'C:\\d\\a.jpg', embedPath: 'C:\\d\\embedded\\a.jpg' },
    { id: 2, title: 'Blue Sky', path: 'C:\\d\\b.jpg', embedPath: 'C:\\d\\embedded\\b.jpg' }
  ];
  const plans = core.planRenames(items, { basis: 'title', scope: 'output', prefix: true }, () => false);
  assert.strictEqual(plans[0].renames[0].to, 'C:\\d\\embedded\\01 - Red Apple.jpg');
  assert.strictEqual(plans[1].renames[0].to, 'C:\\d\\embedded\\02 - Blue Sky.jpg');
  // output scope must not touch originals
  assert.ok(plans.every(p => p.renames.every(r => r.kind === 'output')));
});

test('planRenames: collisions get (1) suffix, case-insensitive', () => {
  const items = [
    { id: 1, title: 'Same Name', path: '/d/a.jpg', embedPath: '/d/embedded/a.jpg' },
    { id: 2, title: 'same name', path: '/d/b.jpg', embedPath: '/d/embedded/b.jpg' }
  ];
  const plans = core.planRenames(items, { basis: 'title', scope: 'output', prefix: false },
    p => p.toLowerCase() === '/d/embedded/same name.jpg') // Windows fs is case-insensitive;
  assert.strictEqual(plans[0].renames[0].to, '/d/embedded/Same Name (1).jpg');
  assert.strictEqual(plans[1].renames[0].to, '/d/embedded/same name (2).jpg');
});

test('planRenames: EPS+JPG pair basenames stay in sync (original scope)', () => {
  const items = [{
    id: 1, title: 'Vector Tree', path: 'C:\\d\\tree.eps', previewPath: 'C:\\d\\tree.jpg',
    embedPath: 'C:\\d\\embedded\\tree.jpg', extraPaths: ['C:\\d\\embedded\\tree.eps']
  }];
  const plans = core.planRenames(items, { basis: 'title', scope: 'original', prefix: false }, () => false);
  const tos = plans[0].renames.map(r => r.to).sort();
  assert.deepStrictEqual(tos, [
    'C:\\d\\Vector Tree.eps', 'C:\\d\\Vector Tree.jpg',
    'C:\\d\\embedded\\Vector Tree.eps', 'C:\\d\\embedded\\Vector Tree.jpg'
  ]);
});

test('planRenames: description basis, output scope skips items without output', () => {
  const items = [
    { id: 1, title: 'T', description: 'Blue sky over green field', path: '/d/a.jpg' },
    { id: 2, title: 'T2', description: 'Red barn at sunset', path: '/d/b.jpg', embedPath: '/d/embedded/b.jpg' }
  ];
  const plans = core.planRenames(items, { basis: 'description', scope: 'output', prefix: false }, () => false);
  assert.strictEqual(plans[0].skipped, true);
  assert.strictEqual(plans[1].renames[0].to, '/d/embedded/Red barn at sunset.jpg');
});

test('cleanupItem dedupes keywords, drops banned, fixes period/capital', () => {
  const out = core.cleanupItem(
    { title: '  red apple on white ', description: 'a red apple', keywords: ['Apple', 'apple', 'nike shoes', 'red apple'] },
    { bannedWords: 'nike', periodTitle: true, periodDescription: true });
  assert.strictEqual(out.title, 'Red apple on white.');
  assert.strictEqual(out.description, 'A red apple.');
  assert.deepStrictEqual(out.keywords, ['apple', 'red apple']);
});

test('bulkEditItems find/replace + add/remove keyword across items', () => {
  const items = [
    { title: 'Red cat', description: 'A red cat', keywords: ['cat', 'red'] },
    { title: 'Dog', description: 'A dog', keywords: ['dog'] }
  ];
  const changed = core.bulkEditItems(items,
    { find: 'red', replace: 'blue', addKeyword: 'Cute Animal', removeKeyword: 'cat' });
  assert.strictEqual(changed, 2);
  assert.strictEqual(items[0].title, 'blue cat');
  assert.deepStrictEqual(items[0].keywords, ['blue', 'cute animal']);
  assert.deepStrictEqual(items[1].keywords, ['dog', 'cute animal']);
});

test('in-place re-embed (Save All Changes) rewrites metadata in output file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-saveall-'));
  const jpg = Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
    'base64');
  const out = path.join(dir, 'design.jpg');
  fs.writeFileSync(out, jpg);
  const r = await embed.embedOne(
    { path: out, filename: 'design.jpg', title: 'Edited Title.', description: 'Edited description.', keywords: ['edited', 'title'] },
    { inPlace: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.destPath, out);
  const back = await embed.readBack(out);
  assert.strictEqual(back.Title, 'Edited Title.');
  assert.deepStrictEqual([].concat(back.Subject), ['edited', 'title']);
  fs.rmSync(dir, { recursive: true, force: true });
});
