'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const updater = require('../src/lib/updater');
const root = path.join(__dirname, '..');

test('update banner hidden until update available (v0.5.7 regression)', () => {
  for (const st of ['idle', 'checking', 'uptodate', 'error', 'unsupported', '', undefined]) {
    const ui = updater.updateBannerState(st, false);
    assert.strictEqual(ui.banner, false, st);
    assert.strictEqual(ui.download, false, st);
    assert.strictEqual(ui.restart, false, st);
  }
  assert.deepStrictEqual(updater.updateBannerState('available', false),
    { banner: true, download: true, restart: false, progress: false });
  assert.deepStrictEqual(updater.updateBannerState('downloading', false),
    { banner: true, download: false, restart: false, progress: true });
  assert.deepStrictEqual(updater.updateBannerState('downloaded', false),
    { banner: true, download: false, restart: true, progress: false });
  // Later dismisses banner in every state
  for (const st of ['available', 'downloading', 'downloaded']) {
    assert.strictEqual(updater.updateBannerState(st, true).banner, false, st);
  }
});

test('global .hidden rule exists so banner/buttons actually hide', () => {
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  assert.match(css, /\.hidden\{display:none!important\}/);
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  assert.match(html, /id="updateBar" class="update-bar hidden"/);
  assert.match(html, /id="btnUpdateDownload" class="btn small primary hidden"/);
  assert.match(html, /id="btnUpdateRestart" class="btn small success hidden"/);
});

test('version is 0.6.0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '0.8.2');
});
