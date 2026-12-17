'use strict';
/* v0.5.9: 5-star rating on embedded copies + What's New popup. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core');
const embed = require('../src/lib/embed');

const JPG_1PX = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAQABADAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64');
const META = { title: 'Five Star Test', description: 'Rating embed test.', keywords: ['rating', 'test'] };
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mm-v059-')); }
test.after(async () => { await embed.closeEmbed(); });

test('v0.5.9 rating tags: default on, toggle off removes them', () => {
  const on = embed.buildTags(META);
  assert.strictEqual(on['XMP-xmp:Rating'], 5);
  assert.strictEqual(on['EXIF:Rating'], 5);
  assert.strictEqual(on['EXIF:RatingPercent'], 100);
  const off = embed.buildTags(META, { fiveStarRating: false });
  assert.strictEqual(off['XMP-xmp:Rating'], undefined);
  assert.strictEqual(off['EXIF:Rating'], undefined);
  assert.strictEqual(core.DEFAULTS.addFiveStarRating, true);
  assert.strictEqual(core.sanitizeSettings({ addFiveStarRating: false }).addFiveStarRating, false);
});

test('v0.5.9 embed JPG copy: Rating=5 read back, original untouched', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'star.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const before = fs.readFileSync(src);
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'star.jpg' }, META), {});
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(fs.readFileSync(src).equals(before));
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(Number(t.Rating), 5);
  assert.strictEqual(Number(t.RatingPercent), 100);
});

test('v0.5.9 embed with rating off: no Rating tag', async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'nostar.jpg');
  fs.writeFileSync(src, JPG_1PX);
  const r = await embed.embedOne(Object.assign({ path: src, filename: 'nostar.jpg' }, META), { fiveStarRating: false });
  assert.strictEqual(r.ok, true, r.error);
  const t = await embed.readBack(r.destPath);
  assert.strictEqual(t.Rating, undefined);
});

test("v0.5.9 What's New: changelog + show-once logic + wiring", () => {
  assert.strictEqual(core.APP_VERSION, '0.8.1');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.1');
  assert.ok(core.CHANGELOG.some(e => e.version === '0.5.4'));
  assert.strictEqual(core.shouldShowWhatsNew(''), true);
  assert.strictEqual(core.shouldShowWhatsNew('0.5.8'), true);
  assert.strictEqual(core.shouldShowWhatsNew('0.8.1'), false);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');
  assert.ok(html.includes('whatsNewModal') && html.includes('setFiveStar') && html.includes('btnWhatsNewHelp'));
  assert.ok(html.includes('v0.8.1'));
  assert.ok(app.includes('maybeShowWhatsNew') && app.includes('lastSeenVersion'));
  assert.ok(main.includes('fiveStarRating: settings.addFiveStarRating'));
  assert.strictEqual(require('../package.json').version, '0.8.1');
});

test('v0.5.9 batch complete: popup, PC notification with sound, toggle default on', () => {
  assert.strictEqual(core.DEFAULTS.completionSound, true);
  assert.ok(core.CHANGELOG.find(e => e.version === '0.5.9').items.some(i => /notification with sound/i.test(i)));
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/preload.js'), 'utf8');
  assert.ok(html.includes('batchDoneModal') && html.includes('setCompletionSound'));
  assert.ok(app.includes('showBatchComplete') && app.includes('playChime') && app.includes('AudioContext'));
  assert.ok(app.includes('notifyBatchComplete'));
  assert.ok(main.includes("ipcMain.handle('notify:batchComplete'") && main.includes('silent: !(req && req.sound)'));
  assert.ok(preload.includes('notifyBatchComplete'));
});

test('v0.5.9 update popup: benefits from notes/changelog/generic + wiring', () => {
  assert.deepStrictEqual(
    core.updatePopupItems('0.7.2', 'Microstock Meta release\n- Faster batches\n- Bug fixes'),
    ['Faster batches', 'Bug fixes']);
  assert.ok(core.updatePopupItems('0.5.9', '').some(i => /5-star/.test(i)));
  assert.ok(core.updatePopupItems('9.9.9', '').length >= 2);
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.ok(html.includes('updateModal') && html.includes('btnUpdateLater'));
  assert.ok(app.includes('maybeShowUpdatePopup') && app.includes('updatePopupDismissedFor'));
  assert.ok(main.includes('releaseNotes: info.releaseNotes'));
});
