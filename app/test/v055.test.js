'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const pkg = require('../package.json');

test('v0.5.7 icon wired into builder, window and header', () => {
  assert.strictEqual(pkg.build.win.icon, 'build/icon.ico');
  assert.strictEqual(pkg.build.nsis.installerIcon, 'build/icon.ico');
  assert.strictEqual(pkg.build.nsis.uninstallerIcon, 'build/icon.ico');
  for (const f of ['build/icon.svg', 'build/icon.ico', 'build/icon.png',
    'build/icons/icon-16.png', 'build/icons/icon-512.png', 'src/assets/icon.png']) {
    assert.ok(fs.statSync(path.join(root, f)).size > 0, f);
  }
  // ICO header: reserved 0, type 1, 7 images (16..256)
  const ico = fs.readFileSync(path.join(root, 'build/icon.ico'));
  assert.strictEqual(ico.readUInt16LE(0), 0);
  assert.strictEqual(ico.readUInt16LE(2), 1);
  assert.strictEqual(ico.readUInt16LE(4), 7);
  assert.match(fs.readFileSync(path.join(root, 'src/main.js'), 'utf8'),
    /icon: path\.join\(__dirname, 'assets', 'icon\.png'\)/);
  assert.match(fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8'),
    /<img class="logo" src="\.\.\/assets\/icon\.png"/);
});
