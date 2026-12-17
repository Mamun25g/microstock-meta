'use strict';
/* v0.7.2: clean start/home screen with sliders bound to AI parameters. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/lib/core.js');
const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/styles.css'), 'utf8');

test('v0.7.2 home screen: select/generate/sliders/formats, no account UI', () => {
  for (const id of ['homeView', 'btnHomeSelectFiles', 'btnHomeSelectFolder', 'btnHomeGenerate',
    'homeTitleLength', 'homeDescLength', 'homeKeywordCount', 'homeFileCount',
    'topFileCount', 'topSelection', 'btnHome']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('data-title-mode="fixed"') && html.includes('data-title-mode="auto"'));
  for (const f of ['single', 'double', 'mixed', 'auto']) assert.ok(html.includes('data-kw-format="' + f + '"'), f);
  assert.ok(/Supported formats: JPG, PNG, WebP, SVG, EPS, AI \(images\) and MP4, MOV/.test(html));
  for (const banned of ['>Account<', '>Notice<', '>Refer<', 'Credits:']) {
    assert.ok(!html.includes(banned), banned);
  }
  // existing results features still present
  for (const id of ['btnEmbedAll', 'btnExportAll', 'btnRename', 'btnBulkEdit', 'btnGenerate', 'itemList']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
});

test('v0.7.2 sliders bound to existing AI parameter settings and persist', () => {
  assert.ok(app.includes("applyHomeSetting('titleLength'"));
  assert.ok(app.includes("applyHomeSetting('descriptionLength'"));
  assert.ok(app.includes("applyHomeSetting('keywordCount'"));
  assert.ok(app.includes("applyHomeSetting('titleLengthMode'"));
  assert.ok(app.includes("applyHomeSetting('keywordFormat'"));
  // mirrored into Settings inputs so collectSettings/generation use them
  assert.ok(app.includes("$('setTitleLength').value = state.settings.titleLength"));
  assert.ok(app.includes("$('setKeywordFormat').value = state.settings.keywordFormat"));
  // persisted (debounced save) and restored on load
  assert.ok(/homeSaveTimer = setTimeout\(\(\) => \{ saveSettings\(\)/.test(app));
  assert.ok(app.includes('syncHomeControls(); renderExportButtons()'));
  // defaults match screenshot values
  assert.strictEqual(core.DEFAULTS.titleLength, 96);
  assert.strictEqual(core.DEFAULTS.descriptionLength, 190);
  assert.strictEqual(core.DEFAULTS.keywordCount, 50);
  assert.strictEqual(core.DEFAULTS.keywordFormat, 'auto');
  const s = core.sanitizeSettings({ titleLength: 120, descriptionLength: 250, keywordCount: 40, keywordFormat: 'double', titleLengthMode: 'auto' });
  assert.strictEqual(s.titleLength, 120);
  assert.strictEqual(s.keywordFormat, 'double');
});

test('v0.7.2 view switching: home when empty, results when files added', () => {
  assert.ok(app.includes("$('homeView').classList.toggle('hidden', !home)"));
  assert.ok(app.includes("$('toolbarCard').classList.toggle('hidden', home)"));
  assert.ok(app.includes("$('dropZone').classList.toggle('hidden', home)"));
  assert.ok(app.includes('bindHome();'));
  assert.ok(css.includes('.home-grid') && css.includes('.segmented'));
});

test("v0.7.2 version + What's New entry", () => {
  assert.strictEqual(core.APP_VERSION, '0.8.1');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.1');
  assert.ok(core.CHANGELOG.find(e=>e.version==='0.6.0').items.some(i => /start screen/i.test(i)));
  assert.strictEqual(require('../package.json').version, '0.8.1');
  assert.ok(html.includes('v0.8.1'));
});

test('v0.7.2 bottom bar: status left, version + Upgrade right, Upgrade checks updates', () => {
  for (const id of ['bottomBar', 'bottomStatus', 'bottomDot', 'btnUpgrade']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('Version: v0.8.1'));
  assert.ok(app.includes("$('btnUpgrade').onclick = upgradeToLatest"));
  assert.ok(app.includes('You are on the latest version'));
  assert.ok(app.includes('Gemini key saved'));
  assert.ok(css.includes('.bottom-bar'));
});
