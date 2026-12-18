'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const preview = require('../src/lib/preview');
const embed = require('../src/lib/embed');

const JPG_1PX = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAQABADAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64');
test.after(async () => { await embed.closeEmbed(); });

test('fitDimensions caps longest side at 1280, keeps aspect, never upscales', () => {
  assert.deepStrictEqual(preview.fitDimensions(6000, 4000), { width: 1280, height: 853, scaled: true });
  assert.deepStrictEqual(preview.fitDimensions(800, 600), { width: 800, height: 600, scaled: false });
  assert.deepStrictEqual(preview.fitDimensions(1000, 5000), { width: 256, height: 1280, scaled: true });
});

test('makePreviewJpeg downscales via nativeImage and returns small JPEG', () => {
  let resized = null;
  const fake = { createFromPath: () => ({
    isEmpty: () => false, getSize: () => ({ width: 8000, height: 8000 }),
    resize: (o) => { resized = o; return { toJPEG: () => Buffer.from('jpeg-bytes') }; },
    toJPEG: () => Buffer.from('jpeg-bytes') }) };
  const r = preview.makePreviewJpeg(fake, '/x/big.jpg');
  assert.deepStrictEqual(resized, { width: 1280, height: 1280, quality: 'best' });
  assert.strictEqual(r.mime, 'image/jpeg');
  assert.ok(r.previewBytes < 1024);
  const empty = { createFromPath: () => ({ isEmpty: () => true }) };
  assert.strictEqual(preview.makePreviewJpeg(empty, '/x/bad.jpg'), null);
});

test('no 30 MB skip remains in renderer or main', () => {
  for (const f of ['src/renderer/app.js', 'src/main.js']) {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(!/30 \* 1024 \* 1024|over 30 MB/.test(s), f + ' still guards size');
  }
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');
  assert.ok(main.includes('makePreviewJpeg'), 'main must preview-downscale raster files');
});

test('embed works on a >30 MB JPG (padded), original untouched', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-big-'));
  const src = path.join(dir, 'big-flyer.jpg');
  const big = Buffer.concat([JPG_1PX, Buffer.alloc(45 * 1024 * 1024, 0x20)]);
  fs.writeFileSync(src, big);
  assert.ok(fs.statSync(src).size > 30 * 1024 * 1024);
  const r = await embed.embedOne({ path: src, filename: 'big-flyer.jpg',
    title: 'Real Estate Flyer Design', description: 'Modern real estate flyer template.',
    keywords: ['real estate', 'flyer design'] }, {});
  assert.strictEqual(r.ok, true, r.error);
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(t.Title, 'Real Estate Flyer Design');
  assert.strictEqual(fs.statSync(src).size, big.length);
});
