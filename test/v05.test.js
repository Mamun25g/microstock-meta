'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const updater = require('../src/lib/updater');
const pkg = require('../package.json');

test('v0.6.1 publish config targets the dedicated Mamun by Mamun GitHub releases', () => {
  assert.match(pkg.version, /^0\.(?:5\.\d+|6\.0)$/);
  const pub = pkg.build.publish[0];
  assert.strictEqual(pub.provider, 'github');
  assert.strictEqual(pub.owner, 'Mamun25g');
  assert.strictEqual(pub.repo, 'microstock-meta-by-mamun');
  assert.strictEqual(updater.UPDATE_OWNER, 'Mamun25g');
  assert.strictEqual(updater.UPDATE_REPO, 'microstock-meta-by-mamun');
});

test('NSIS installer is per-user assisted with desktop shortcut; zip kept', () => {
  assert.ok(pkg.build.win.target.includes('nsis'));
  assert.ok(pkg.build.win.target.includes('zip'));
  assert.strictEqual(pkg.build.nsis.perMachine, false);
  assert.strictEqual(pkg.build.nsis.oneClick, false);
  assert.strictEqual(pkg.build.nsis.createDesktopShortcut, true);
  assert.strictEqual(pkg.build.nsis.deleteAppDataOnUninstall, false);
});

test('Mamun edition uses its own appId for isolated settings, API keys and history', () => {
  assert.strictEqual(pkg.build.appId, 'com.mamun.microstockmeta.by.mamun');
  assert.strictEqual(pkg.build.productName, 'Microstock Meta by Mamun');
});

test('electron-updater is a runtime dependency and packaged', () => {
  assert.ok(pkg.dependencies['electron-updater']);
  assert.ok(pkg.build.files.some(f => f.includes('electron-updater')));
});

test('friendly update errors: 404, offline, checksum, generic — no stack traces', () => {
  assert.match(updater.friendlyUpdateError(new Error('HttpError: 404 Not Found')), /No update release found/);
  assert.match(updater.friendlyUpdateError(new Error('getaddrinfo ENOTFOUND github.com')), /internet connection/);
  assert.match(updater.friendlyUpdateError(new Error('sha512 checksum mismatch')), /safety check/);
  const generic = updater.friendlyUpdateError(new Error('boom\n at foo (bar.js:1:1)'));
  assert.strictEqual(generic, 'Update check failed. Please try again later.');
});

test('update support guard: installed Windows only, portable explained', () => {
  assert.strictEqual(updater.updateSupport({ isPackaged: true, platform: 'win32' }).supported, true);
  assert.strictEqual(updater.updateSupport({ isPackaged: true, platform: 'win32' }).reason, '');
  assert.strictEqual(updater.updateSupport({ isPackaged: false, platform: 'win32' }).supported, false);
  assert.match(updater.updateSupport({ isPackaged: true, platform: 'win32', isPortable: true }).reason, /portable/);
  assert.strictEqual(updater.updateSupport({ isPackaged: true, platform: 'linux' }).supported, false);
});

test('UI has Check for Updates in Settings and Help, restart prompt, English only', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  assert.ok(html.includes('btnCheckUpdates'));
  assert.ok(html.includes('btnCheckUpdatesHelp'));
  assert.ok(html.includes('Restart to update'));
  assert.ok(html.includes('v' + pkg.version));
  assert.ok(!/[\u0980-\u09FF]/.test(html));
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /function updateSupport\(\)[\s\S]*?updaterLib\.updateSupport\(/, 'main process must use the dedicated updater support guard');
  assert.ok(!/[\u0980-\u09FF]/.test(main));
});
