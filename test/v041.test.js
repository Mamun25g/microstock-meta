'use strict';
/* v0.4.1 cleanup guards (Mamun, 2026-12-16):
 * - no Privacy/AI warning banner in the main UI
 * - no category fields on result cards (category is CSV-only)
 * - no Bengali text anywhere in the software UI/source strings */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function sourceFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(js|html|css)$/.test(e.name)) out.push(rel);
  }
  return out;
}

test('no Bengali text in app source (UI is English only)', () => {
  for (const rel of [...sourceFiles('src'), ...sourceFiles('test')]) {
    const text = read(rel);
    assert.ok(!/[\u0980-\u09FF]/.test(text), 'Bengali text found in ' + rel);
  }
});

test('privacy/AI warning banner removed from main UI', () => {
  const html = read('src/renderer/index.html');
  assert.ok(!/class="notice"/.test(html), 'notice banner still present');
  assert.ok(!/Privacy/.test(html), 'privacy banner text still present');
});

test('no category fields on result cards; category stays in CSV', () => {
  const app = read('src/renderer/app.js');
  assert.ok(!/Category \(Adobe\)/.test(app), 'Adobe category field still on card');
  assert.ok(!/Shutterstock Category/.test(app), 'Shutterstock category field still on card');
  assert.ok(!/data-field="category"|data-field="ssCat/.test(app), 'category inputs still rendered');
  // ...but category data still flows to embed/CSV payloads internally
  assert.match(app, /shutterstockCategories: i\.shutterstockCategories/);
  const core = require('../src/lib/core.js');
  const csv = core.csvForAgency([{ filename: 'a.jpg', title: 'T', description: 'D',
    category: 'Business', shutterstockCategories: ['Business/Finance'], keywords: ['team'] }],
    'shutterstock', {});
  assert.match(csv, /Business\/Finance/);
});

test('version in package matches UI', () => {
  const v = JSON.parse(read('package.json')).version;
  assert.ok(read('src/renderer/index.html').includes('v' + v));
});
