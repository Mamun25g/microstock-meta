'use strict';
/* v0.7.2 bundle: reverse prompt, prefix/suffix, colors, Dreamstime,
 * watch folder, upload pack ZIP, shortcuts + seasonal presets. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/lib/core.js');
const zip = require('../src/lib/zip.js');
const watch = require('../src/lib/watch.js');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src/preload.js'), 'utf8');

test('v0.7.2 reverse prompt: prompt builder, cleaner, wiring, stored', () => {
  assert.ok(/60 to 70 words/.test(core.buildReversePrompt()));
  assert.ok(/Midjourney, Flux/.test(core.buildReversePrompt()));
  assert.strictEqual(core.cleanReversePrompt('{"prompt":"a red lantern, flat design"}'),
    'a red lantern, flat design');
  assert.strictEqual(core.cleanReversePrompt('plain prompt text'), 'plain prompt text');
  assert.ok(main.includes("ipcMain.handle('ai:reversePrompt'"));
  assert.ok(preload.includes('reversePrompt'));
  assert.ok(app.includes('reversePromptBulk') && app.includes('data-act="reversePrompt"') ||
    app.includes('reversePrompt'));
  assert.ok(html.includes('btnReverseAll'));
  assert.ok(app.includes('reversePrompt: i.reversePrompt')); // project/backup payload
});

test('v0.7.2 prefix/suffix tags: order, dedupe, cap 50', () => {
  const s = { prefixTags: 'ramadan kareem, lantern', suffixTags: 'flat design, lantern' };
  assert.deepStrictEqual(core.applyPrefixSuffix(['lantern', 'moon'], s),
    ['ramadan kareem', 'lantern', 'moon', 'flat design']);
  const many = Array.from({ length: 60 }, (_, i) => 'kw' + i);
  assert.strictEqual(core.applyPrefixSuffix(many, { prefixTags: 'first' }).length, 50);
  assert.strictEqual(core.applyPrefixSuffix(many, { prefixTags: 'first' })[0], 'first');
  assert.ok(html.includes('setPrefixTags') && html.includes('setSuffixTags'));
  assert.ok(app.includes('applyPrefixSuffix(i.keywords, settings)'));
});

test('v0.7.2 color palette: local dominant colors + keyword add + dots', () => {
  const px = [];
  for (let i = 0; i < 60; i++) px.push([220, 30, 30, 255]);
  for (let i = 0; i < 30; i++) px.push([30, 80, 220, 255]);
  for (let i = 0; i < 10; i++) px.push([250, 250, 250, 255]);
  px.push([0, 255, 0, 0]); // transparent ignored
  const palette = core.dominantColors(px, 3);
  assert.deepStrictEqual(palette.map(c => c.name), ['red', 'blue', 'white']);
  assert.ok(/^#[0-9a-f]{6}$/.test(palette[0].hex));
  assert.strictEqual(core.DEFAULTS.colorPaletteKeywords, true);
  assert.deepStrictEqual(core.addColorKeywords(['red', 'lantern'], palette),
    ['red', 'lantern', 'blue', 'white']);
  assert.ok(app.includes('extractPalette') && app.includes('palette-dot'));
  assert.ok(html.includes('setColorPalette'));
});

test('v0.7.2 Dreamstime AI mode: disclosure, category, CSV, honest note', () => {
  assert.strictEqual(core.withAiDisclosure('A lantern.', true),
    'A lantern. This image was generated using AI.');
  assert.strictEqual(core.withAiDisclosure('A lantern. This image was generated using AI.', true),
    'A lantern. This image was generated using AI.');
  assert.strictEqual(core.withAiDisclosure('A lantern.', false), 'A lantern.');
  const csv = core.csvForAgency([{ filename: 'a.jpg', title: 'T', description: 'D',
    keywords: ['k'], category: 'Culture and Religion', aiGenerated: true }], 'dreamstime', {});
  assert.ok(csv.includes('Filename,Title,Description,Keywords,Category'));
  assert.ok(csv.includes('Illustrations & Clipart/Generative AI'));
  assert.ok(csv.includes('generated using AI'));
  assert.strictEqual(core.DEFAULTS.csvMarketplaces.dreamstime, false); // opt-in tick
  assert.ok(/verify/i.test(core.AGENCIES.dreamstime.label));
  assert.ok(/verify it in your Dreamstime/i.test(html));
  assert.ok(app.includes('withAiDisclosure(i.description, true)'));
});

test('v0.7.2 watch folder: filter, debounce watcher, wiring, bottom status', async () => {
  assert.strictEqual(core.isWatchablePath('/w/design.jpg'), true);
  assert.strictEqual(core.isWatchablePath('/w/embedded/design.jpg'), false);
  assert.strictEqual(core.isWatchablePath('/w/CSV/adobe.csv'), false);
  assert.strictEqual(core.isWatchablePath('/w/backup-originals/a.png'), false);
  assert.strictEqual(core.isWatchablePath('/w/notes.txt'), false);
  assert.strictEqual(core.DEFAULTS.watchFolderEnabled, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-watch-'));
  const got = [];
  const w = watch.createWatcher(dir, paths => got.push(...paths), { debounceMs: 60 });
  try {
    fs.writeFileSync(path.join(dir, 'new-design.jpg'), Buffer.alloc(2048, 1));
    w.notify(path.join(dir, 'new-design.jpg'));
    w.notify(path.join(dir, 'embedded', 'copy.jpg'));
    await new Promise(r => setTimeout(r, 700));
    assert.deepStrictEqual(got.map(p => path.basename(p)), ['new-design.jpg']);
  } finally { w.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  assert.ok(main.includes('applyWatchSettings') && main.includes("'watch:files'"));
  assert.ok(preload.includes('onWatchFiles'));
  assert.ok(html.includes('setWatchEnabled') && html.includes('watchStatus'));
  assert.ok(app.includes('generating automatically'));
});

test('v0.7.2 upload pack: valid ZIP with embedded copies + CSV/ inside', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-pack-'));
  try {
    const emb = path.join(dir, 'embedded'); fs.mkdirSync(emb);
    const a = path.join(emb, 'design.jpg'); fs.writeFileSync(a, Buffer.alloc(1000, 7));
    const b = path.join(emb, 'design.eps'); fs.writeFileSync(b, 'eps-bytes');
    const out = path.join(dir, 'pack.zip');
    const r = zip.buildUploadPack({ agency: 'adobe', csv: 'Filename,Title\r\ndesign.jpg,T\r\n',
      items: [{ filename: 'design.eps', embedPath: a, epsPath: b },
              { filename: 'missing.jpg', embedPath: '' }], outPath: out });
    assert.strictEqual(r.saved, true);
    assert.deepStrictEqual(r.missing, ['missing.jpg']);
    const buf = fs.readFileSync(out);
    assert.strictEqual(buf.readUInt32LE(0), 0x04034b50); // local header
    assert.strictEqual(buf.readUInt32LE(buf.length - 22), 0x06054b50); // end record
    const text = buf.toString('latin1');
    for (const name of ['design.jpg', 'design.eps', 'CSV/adobe.csv']) assert.ok(text.includes(name), name);
    assert.strictEqual(zip.crc32(Buffer.from('123456789')), 0xCBF43926);
    const none = zip.buildUploadPack({ agency: 'adobe', csv: 'x', items: [], outPath: path.join(dir, 'n.zip') });
    assert.strictEqual(none.saved, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.ok(html.includes('btnUploadPack'));
  assert.ok(main.includes("ipcMain.handle('pack:create'"));
  assert.ok(app.includes('createUploadPack'));
});

test('v0.7.2 shortcuts + seasonal presets', () => {
  assert.strictEqual(core.shortcutAction({ key: 'Enter', ctrlKey: true }), 'generate');
  assert.strictEqual(core.shortcutAction({ key: 's', ctrlKey: true }), 'saveAll');
  assert.strictEqual(core.shortcutAction({ key: 'o', metaKey: true }), 'addFiles');
  assert.strictEqual(core.shortcutAction({ key: 'e', ctrlKey: true }), 'embed');
  assert.strictEqual(core.shortcutAction({ key: 's' }), '');
  for (const k of ['ramadan', 'eid', 'christmas', 'valentine', 'newyear', 'halloween']) {
    assert.ok(core.seasonalPresetText(k).length > 20, k);
    assert.ok(html.includes('value="' + k + '"'), k);
  }
  assert.ok(/Seasonal focus/.test(core.buildPrompt({ seasonalPreset: 'ramadan' }, 'jpg')));
  assert.ok(app.includes("document.addEventListener('keydown'"));
  assert.ok(html.includes('homeSeasonalPreset') && html.includes('setSeasonalPreset'));
});

test("v0.7.2 version + What's New entry", () => {
  assert.strictEqual(core.APP_VERSION, '0.8.2');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.2');
  const e070 = core.CHANGELOG.find(e => e.version === '0.7.0');
  assert.ok(e070.items.some(i => /Reverse Prompt/.test(i)));
  assert.ok(e070.items.some(i => /Watch Folder/.test(i)));
  assert.strictEqual(require('../package.json').version, '0.8.2');
  assert.ok(html.includes('v0.8.2'));
});
