'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const embed = require('../src/lib/embed');

const JPG_1PX = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAQABADAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64');
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

const META = {
  title: 'Red Ramadan Lantern on White Background',
  description: 'A glowing red Ramadan lantern isolated on white background, flat vector illustration.',
  keywords: ['ramadan lantern', 'red lantern', 'isolated on white', 'flat design', 'eid mubarak'],
  category: 'Culture and Religion',
  shutterstockCategories: ['Holidays', 'Religion']
};

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mm-embed-')); }

test.after(async () => { await embed.closeEmbed(); });

test('buildTags writes XMP + IPTC + EXIF XP set, keyword order preserved', () => {
  const tags = embed.buildTags(META);
  assert.strictEqual(tags['XMP-dc:Title'], META.title);
  assert.strictEqual(tags['XMP-dc:Description'], META.description);
  assert.deepStrictEqual(tags['XMP-dc:Subject'], META.keywords);
  assert.strictEqual(tags['IPTC:ObjectName'], META.title);
  assert.strictEqual(tags['IPTC:Caption-Abstract'], META.description);
  assert.deepStrictEqual(tags['IPTC:Keywords'], META.keywords);
  // Category is CSV-only: no category tags are ever built for embedding,
  // even though META carries Adobe + Shutterstock categories.
  for (const k of Object.keys(tags)) assert.ok(!/categor/i.test(k), 'unexpected category tag: ' + k);
  assert.strictEqual(tags['EXIF:XPTitle'], META.title);
  assert.strictEqual(tags['EXIF:XPKeywords'], META.keywords.join('; '));
});

test('embed JPG copy: tags readable back, original untouched', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'lantern.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const before = fs.readFileSync(src);
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'lantern.jpg' }, META), {});
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.destPath, path.join(dir, 'embedded', 'lantern.jpg'));
  assert.ok(fs.readFileSync(src).equals(before), 'original must be untouched');
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(t.Title, META.title);
  assert.strictEqual(t.Description, META.description);
  assert.deepStrictEqual([].concat(t.Subject), META.keywords);
  assert.strictEqual(t.ObjectName, META.title);
  assert.strictEqual(t['Caption-Abstract'], META.description);
  assert.deepStrictEqual([].concat(t.Keywords), META.keywords);
  assert.strictEqual(t.XPTitle, META.title);
  assert.strictEqual(t.XPKeywords, META.keywords.join('; '));
  // No category inside the embedded copy — category lives only in CSV.
  assert.strictEqual(t.Category, undefined);
  assert.strictEqual(t.SupplementalCategories, undefined);
});

test('embed PNG copy: XMP/IPTC readable back', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'lantern.png');
  fs.writeFileSync(src, PNG_1PX);
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'lantern.png' }, META), {});
  assert.strictEqual(r.ok, true, r.error);
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(t.Title, META.title);
  assert.deepStrictEqual([].concat(t.Subject), META.keywords);
  assert.deepStrictEqual([].concat(t.Keywords), META.keywords);
});

test('name collision gets (1) suffix, never overwrites existing copy', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'a.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const item = Object.assign({ path: src, filename: 'a.jpg' }, META);
  const r1 = await embed.embedOne(item, {});
  const r2 = await embed.embedOne(item, {});
  assert.strictEqual(r1.ok, true, r1.error);
  assert.strictEqual(r2.ok, true, r2.error);
  assert.ok(r2.destPath.endsWith('a (1).jpg'), r2.destPath);
});

test('custom output folder is used', async () => {
  const dir = tmpDir();
  const out = path.join(dir, 'chosen');
  const src = path.join(dir, 'b.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'b.jpg' }, META), { outDir: out });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.destPath, path.join(out, 'b.jpg'));
});

test('overwrite mode embeds into original and keeps backup copy', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'c.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const r = await embed.embedOne(
    Object.assign({ path: src, filename: 'c.jpg' }, META),
    { overwrite: true, backup: true }
  );
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.destPath, src);
  assert.ok(r.backupPath && fs.existsSync(r.backupPath), 'backup must exist');
  assert.ok(fs.readFileSync(r.backupPath).equals(JPG_1PX), 'backup is the untouched original');
  const t = await embed.readBack(src);
  assert.strictEqual(t.Title, META.title);
});

test('unsupported format (SVG) is skipped with a clear message', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'd.svg');
  fs.writeFileSync(src, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'd.svg' }, META), {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.skipped, true);
  assert.match(r.error, /not supported/i);
});

test('missing metadata and missing file fail cleanly', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'e.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const r1 = await embed.embedOne({ path: src, filename: 'e.jpg', title: '', description: '', keywords: [] }, {});
  assert.strictEqual(r1.ok, false);
  assert.match(r1.error, /generate first/);
  const r2 = await embed.embedOne(Object.assign({ path: path.join(dir, 'nope.jpg'), filename: 'nope.jpg' }, META), {});
  assert.strictEqual(r2.ok, false);
  assert.match(r2.error, /not found/i);
});

test('buildTags never includes category, whatever the item carries', () => {
  const tags = embed.buildTags({ title: 'T', description: 'D', keywords: ['x'],
    category: 'Business', shutterstockCategories: ['Business/Finance'] });
  for (const k of Object.keys(tags)) assert.ok(!/categor/i.test(k), 'unexpected category tag: ' + k);
  assert.strictEqual(tags['XMP-dc:Title'], 'T');
  assert.deepStrictEqual(tags['IPTC:Keywords'], ['x']);
});

test('embed clears pre-existing category tags from the copy', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'seeded.jpg');
  fs.writeFileSync(src, JPG_1PX);
  // Seed the source with category tags, as an older version / Bridge would.
  const { exiftool } = require('exiftool-vendored');
  await exiftool.write(src, {
    'IPTC:Category': 'Holidays',
    'IPTC:SupplementalCategories': ['Holidays', 'Religion'],
    'XMP-photoshop:Category': 'Holidays',
    'XMP-photoshop:SupplementalCategories': ['Holidays', 'Religion']
  }, { writeArgs: ['-overwrite_original'] });
  const seeded = await embed.readBack(src);
  assert.strictEqual(seeded.Category, 'Holidays');
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'seeded.jpg' }, META), {});
  assert.strictEqual(r.ok, true, r.error);
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(t.Title, META.title);
  assert.deepStrictEqual([].concat(t.Subject), META.keywords);
  assert.strictEqual(t.Category, undefined, 'category must be cleared from embedded copy');
  assert.strictEqual(t.SupplementalCategories, undefined, 'supplemental categories must be cleared');
});

test('embed creates NO csv file (v0.5.7: CSV only on Export)', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'lantern.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const item = Object.assign({ path: src, filename: 'lantern.jpg' }, META);
  const r = await embed.embedOne(item, {});
  assert.strictEqual(r.ok, true, r.error);
  const outDir = path.join(dir, 'embedded');
  const names = fs.readdirSync(outDir);
  assert.deepStrictEqual(names, ['lantern.jpg'], 'embedded folder holds only the copy: ' + names);
  assert.ok(!fs.existsSync(path.join(outDir, 'shutterstock.csv')));
  assert.ok(!fs.existsSync(path.join(outDir, 'CSV')));
  assert.strictEqual(embed.writeShutterstockCsvs, undefined);
});
