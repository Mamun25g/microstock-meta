'use strict';
/* v0.5.8: Auto Backup + MP4/MOV support. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core');
const backup = require('../src/lib/backup');
const embed = require('../src/lib/embed');
const providers = require('../src/lib/providers');

/* Tiny synthetic H.264 MP4 (1s test pattern), generated with ffmpeg. */
const MP4_B64 = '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';

test.after(async () => { await embed.closeEmbed(); });

function tmpDir(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), tag)); }
function sampleProject(n) {
  return {
    version: '0.5.8',
    settings: { geminiModel: 'gemini-3.5-flash-lite', apiKey: 'SECRET-KEY-123' },
    items: Array.from({ length: n || 2 }, (_, i) => ({
      path: 'C:\\work\\clip' + i + '.mp4', filename: 'clip' + i + '.mp4',
      status: 'done', title: 'Title ' + i, description: 'Desc ' + i,
      keywords: ['alpha', 'beta'], category: 'Business',
      dataUrl: 'data:image/jpeg;base64,AAAA', frames: ['data:image/jpeg;base64,BBBB']
    }))
  };
}

test('v0.5.8 backup: save + read latest, API key and previews stripped', () => {
  const dir = tmpDir('mm-backup-');
  const r = backup.writeBackup(dir, sampleProject(2), new Date('2026-12-16T20:00:00Z'));
  assert.strictEqual(r.saved, true);
  const raw = fs.readFileSync(r.path, 'utf8');
  assert.ok(!raw.includes('SECRET-KEY-123'), 'api key never in backup');
  assert.ok(!raw.includes('data:image'), 'previews not stored');
  const latest = backup.readLatestBackup(dir);
  assert.strictEqual(latest.payload.items.length, 2);
  assert.strictEqual(latest.payload.items[0].title, 'Title 0');
  assert.strictEqual(latest.payload.settings.geminiModel, 'gemini-3.5-flash-lite');
  assert.strictEqual(latest.fingerprint, r.fingerprint);
});

test('v0.5.8 backup: rotation keeps last 5, empty project not saved', () => {
  const dir = tmpDir('mm-backup2-');
  for (let i = 0; i < 8; i++) {
    const p = sampleProject(1);
    p.items[0].title = 'Title ' + i;
    backup.writeBackup(dir, p, new Date(Date.UTC(2026, 11, 16, 20, i, 0)));
  }
  assert.strictEqual(backup.listBackups(dir).length, 5);
  assert.strictEqual(backup.readLatestBackup(dir).payload.items[0].title, 'Title 7');
  assert.strictEqual(backup.writeBackup(dir, { items: [] }).saved, false);
});

test('v0.5.8 backup: restore offered once, discard sticks until work changes', () => {
  const dir = tmpDir('mm-backup3-');
  backup.writeBackup(dir, sampleProject(1), new Date('2026-12-16T20:00:00Z'));
  const latest = backup.readLatestBackup(dir);
  assert.strictEqual(backup.shouldOfferRestore(latest, '', 0), true);
  assert.strictEqual(backup.shouldOfferRestore(latest, '', 3), false, 'never over open work');
  backup.dismissBackup(dir, latest.fingerprint);
  assert.strictEqual(backup.shouldOfferRestore(latest, backup.readDismissed(dir), 0), false);
  const changed = sampleProject(1);
  changed.items[0].title = 'Changed';
  backup.writeBackup(dir, changed, new Date('2026-12-16T20:05:00Z'));
  const latest2 = backup.readLatestBackup(dir);
  assert.strictEqual(backup.shouldOfferRestore(latest2, backup.readDismissed(dir), 0), true);
  // fingerprint ignores savedAt
  assert.strictEqual(
    backup.fingerprint(backup.buildBackupPayload(sampleProject(1), new Date(0))),
    backup.fingerprint(backup.buildBackupPayload(sampleProject(1), new Date(99999))));
});

test('v0.5.8 backup: corrupt latest falls back to previous snapshot', () => {
  const dir = tmpDir('mm-backup4-');
  backup.writeBackup(dir, sampleProject(1), new Date('2026-12-16T20:00:00Z'));
  fs.writeFileSync(path.join(dir, 'backup-2999-01-01.json'), '{broken');
  const latest = backup.readLatestBackup(dir);
  assert.strictEqual(latest.payload.items.length, 1);
});

test('v0.5.8 video: file type, prompt uses video instructions + custom prompt', () => {
  assert.strictEqual(core.fileTypeOf('clip.mp4'), 'video');
  assert.strictEqual(core.fileTypeOf('clip.MOV'), 'video');
  const prompt = core.buildPrompt(
    Object.assign({}, core.DEFAULTS, { customPromptVideo: 'Mention slow motion' }), 'clip.mp4');
  assert.match(prompt, /attached file is a stock video clip/);
  assert.match(prompt, /Mention slow motion/);
  const imgPrompt = core.buildPrompt(core.DEFAULTS, 'photo.jpg');
  assert.doesNotMatch(imgPrompt, /stock video clip/);
});

test('v0.5.8 video: Gemini request carries all frames', async () => {
  let body = null;
  const fetchFn = async (_url, opts) => {
    body = JSON.parse(opts.body);
    return { ok: true, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"title":"t"}' }] } }] }) };
  };
  await providers.geminiGenerate({
    apiKey: 'k', model: 'm', prompt: 'p', fetchFn,
    images: [{ base64: 'AAA', mime: 'image/jpeg' }, { base64: 'BBB', mime: 'image/jpeg' },
             { base64: 'CCC', mime: 'image/jpeg' }]
  });
  const parts = body.contents[0].parts;
  assert.strictEqual(parts.length, 4); // prompt + 3 frames
  assert.deepStrictEqual(parts.slice(1).map(p => p.inline_data.data), ['AAA', 'BBB', 'CCC']);
});

test('v0.5.8 video: Files API resumable upload + poll until ACTIVE (mocked)', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith('/upload/v1beta/files')) {
      return { ok: true, headers: { get: h => h === 'x-goog-upload-url' ? 'https://upload.example/session' : null },
        text: async () => '' };
    }
    if (url === 'https://upload.example/session') {
      return { ok: true, headers: { get: () => null },
        text: async () => JSON.stringify({ file: { name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4', state: 'PROCESSING' } }) };
    }
    return { ok: true, headers: { get: () => null },
      text: async () => JSON.stringify({ name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4', state: 'ACTIVE' }) };
  };
  const up = await providers.uploadToFilesApi({
    apiKey: 'k', bytes: Buffer.from('fake-video'), mime: 'video/mp4',
    displayName: 'clip.mp4', fetchFn, sleepFn: async () => {}
  });
  assert.strictEqual(up.uri, 'https://generativelanguage.googleapis.com/v1beta/files/abc');
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[0].opts.headers['X-Goog-Upload-Command'], 'start');
  assert.strictEqual(calls[1].opts.headers['X-Goog-Upload-Command'], 'upload, finalize');
  // generate with file_data part
  let body = null;
  await providers.geminiGenerate({
    apiKey: 'k', model: 'm', prompt: 'p', fileUri: up.uri, fileMime: 'video/mp4',
    fetchFn: async (_u, opts) => { body = JSON.parse(opts.body);
      return { ok: true, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) }; }
  });
  assert.deepStrictEqual(body.contents[0].parts[1],
    { file_data: { mime_type: 'video/mp4', file_uri: up.uri } });
});

test('v0.5.8 video embed: MP4 copy gets XMP/QuickTime metadata, original untouched, no category', async () => {
  const dir = tmpDir('mm-video-');
  const src = path.join(dir, 'clip.mp4');
  fs.writeFileSync(src, Buffer.from(MP4_B64, 'base64'));
  const before = fs.readFileSync(src);
  const r = await embed.embedOne({
    path: src, filename: 'clip.mp4', title: 'Sunset Over Sea',
    description: 'Waves at sunset.', keywords: ['sunset sea', 'ocean waves'],
    category: 'Landscapes', shutterstockCategories: ['Nature']
  }, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.destPath, path.join(dir, 'embedded', 'clip.mp4'));
  assert.ok(fs.readFileSync(src).equals(before), 'original MP4 untouched');
  const tags = await embed.readBack(r.destPath);
  assert.strictEqual(tags.Title, 'Sunset Over Sea');
  assert.strictEqual(tags.Description, 'Waves at sunset.');
  assert.deepStrictEqual([].concat(tags.Subject), ['sunset sea', 'ocean waves']);
  assert.deepStrictEqual([].concat(tags.Keywords), ['sunset sea', 'ocean waves']);
  assert.strictEqual(tags.Category, undefined);
});

test('v0.5.8 video: Files API resumable upload + poll until ACTIVE (mocked)', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith('/upload/v1beta/files')) {
      return { ok: true, headers: { get: h => h === 'x-goog-upload-url' ? 'https://upload.example/session' : null },
        text: async () => '' };
    }
    if (url === 'https://upload.example/session') {
      return { ok: true, headers: { get: () => null },
        text: async () => JSON.stringify({ file: { name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4', state: 'PROCESSING' } }) };
    }
    return { ok: true, headers: { get: () => null },
      text: async () => JSON.stringify({ name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4', state: 'ACTIVE' }) };
  };
  const up = await providers.uploadToFilesApi({
    apiKey: 'k', bytes: Buffer.from('fake-video'), mime: 'video/mp4',
    displayName: 'clip.mp4', fetchFn, sleepFn: async () => {}
  });
  assert.strictEqual(up.uri, 'https://generativelanguage.googleapis.com/v1beta/files/abc');
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[0].opts.headers['X-Goog-Upload-Command'], 'start');
  assert.strictEqual(calls[1].opts.headers['X-Goog-Upload-Command'], 'upload, finalize');
  // generate with file_data part
  let body = null;
  await providers.geminiGenerate({
    apiKey: 'k', model: 'm', prompt: 'p', fileUri: up.uri, fileMime: 'video/mp4',
    fetchFn: async (_u, opts) => { body = JSON.parse(opts.body);
      return { ok: true, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) }; }
  });
  assert.deepStrictEqual(body.contents[0].parts[1],
    { file_data: { mime_type: 'video/mp4', file_uri: up.uri } });
});

test('v0.5.8 video embed: MOV copy + in-place Save All Changes path', async () => {
  const dir = tmpDir('mm-video2-');
  const src = path.join(dir, 'clip.mov');
  fs.writeFileSync(src, Buffer.from(MP4_B64, 'base64'));
  const item = { path: src, filename: 'clip.mov', title: 'City Traffic',
    description: 'Cars in the city.', keywords: ['city traffic'] };
  const r = await embed.embedOne(item, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.destPath, path.join(dir, 'embedded', 'clip.mov'));
  // Save All Changes re-embeds into the existing output in place
  const r2 = await embed.embedOne(
    Object.assign({}, item, { path: r.destPath, title: 'City Traffic at Night' }),
    { inPlace: true });
  assert.strictEqual(r2.ok, true, JSON.stringify(r2));
  assert.strictEqual(r2.destPath, r.destPath);
  assert.strictEqual((await embed.readBack(r.destPath)).Title, 'City Traffic at Night');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'embedded')), ['clip.mov']);
});

test('v0.5.8 wiring: version, video exts, backup IPC, restore banner, video prompt enabled', () => {
  const pkg = require('../package.json');
  assert.strictEqual(pkg.version, '0.6.1');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /'\.mp4', '\.mov'/);
  assert.match(main, /backup:saveSync/);
  assert.match(main, /isVideo: true/);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(app, /captureVideoFrames/);
  assert.match(app, /setInterval\(backupNow, 30000\)/);
  assert.match(app, /offerRestore/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  assert.match(html, /v0\.(?:5\.8|6\.0)/);
  assert.match(html, /id="restoreBar"/);
  assert.match(html, /id="btnRestoreBackup"/);
  assert.doesNotMatch(html, /id="setPromptVideo"[^>]*disabled/);
  assert.match(html, /media-src 'self' file:/);
});
