'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core.js');
const csvLib = require('../src/lib/csv.js');

const META = {
  title: 'Real Estate Flyer Design', description: 'Modern real estate flyer.',
  keywords: ['real estate', 'flyer'], category: 'Business',
  shutterstockCategories: ['Business/Finance']
};
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mm-csv-')); }

test('v0.5.7: only ticked marketplaces are selected for export', () => {
  assert.deepStrictEqual(
    core.selectedCsvMarkets({ shutterstock: true, adobe: false, freepik: true }),
    ['shutterstock', 'freepik']); // AGENCIES order
  assert.deepStrictEqual(core.selectedCsvMarkets({}), []);
  assert.deepStrictEqual(core.selectedCsvMarkets(null), []);
  assert.strictEqual(core.csvFileName('shutterstock'), 'shutterstock.csv');
});

test('export writes only ticked markets into CSV/ subfolder', () => {
  const dir = tmpDir();
  const out = path.join(dir, 'embedded');
  fs.mkdirSync(out);
  const settings = core.sanitizeSettings({});
  const rows = [Object.assign({ filename: '35 REAL ESTATE FLAYER DESIGN.jpg' }, META)];
  const keys = core.selectedCsvMarkets({ shutterstock: true, adobe: true, freepik: false });
  const r = csvLib.writeCsvExports(out,
    keys.map(k => ({ agency: k, csv: core.csvForAgency(rows, k, settings) })));
  assert.strictEqual(r.saved, true);
  assert.strictEqual(r.folder, path.join(out, 'CSV'));
  assert.deepStrictEqual(fs.readdirSync(path.join(out, 'CSV')).sort(),
    ['adobe.csv', 'shutterstock.csv']); // freepik not ticked -> no file
  assert.ok(!fs.existsSync(path.join(out, 'shutterstock.csv')), 'nothing beside the copies');
  const ss = fs.readFileSync(path.join(out, 'CSV', 'shutterstock.csv'), 'utf8');
  assert.ok(ss.includes('35 REAL ESTATE FLAYER DESIGN.jpg'), ss);
  assert.ok(ss.includes('Business/Finance'), 'category stays in CSV: ' + ss);
});

test('none ticked: clear message, no CSV folder created', () => {
  const dir = tmpDir();
  const r = csvLib.writeCsvExports(dir, []);
  assert.strictEqual(r.saved, false);
  assert.match(r.error, /No marketplace selected/);
  assert.ok(!fs.existsSync(path.join(dir, 'CSV')));
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('rename refresh updates existing CSV/ files only, never creates', () => {
  const dir = tmpDir();
  const out = path.join(dir, 'embedded');
  fs.mkdirSync(out);
  const item = Object.assign({
    filename: 'old.jpg', embedPath: path.join(out, 'new name.jpg'), extraPaths: []
  }, META);
  // No CSV exported yet -> rename refresh creates nothing.
  assert.deepStrictEqual(csvLib.updateExistingCsvs([out], [item], core.sanitizeSettings({})), []);
  assert.ok(!fs.existsSync(path.join(out, 'CSV')));
  // After an Export, the existing CSV gets the new filename.
  csvLib.writeCsvExports(out, [{ agency: 'shutterstock', csv: 'stale' }]);
  const updated = csvLib.updateExistingCsvs([out], [item], core.sanitizeSettings({}));
  assert.strictEqual(updated.length, 1);
  const text = fs.readFileSync(path.join(out, 'CSV', 'shutterstock.csv'), 'utf8');
  assert.ok(text.includes('new name.jpg'), text);
  assert.ok(text.includes('Business/Finance'), text);
});

test('old auto-CSV setting migrates away; UI has no embed-CSV toggle', () => {
  const s = core.sanitizeSettings({ embedShutterstockCsv: true });
  assert.strictEqual(s.embedShutterstockCsv, undefined);
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  assert.ok(!html.includes('setEmbedSsCsv'));
  assert.match(html, /v0\.(?:5\.8|6\.0)/);
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  assert.ok(!/embedShutterstockCsv|writeShutterstockCsv|shutterstockCsvs/.test(app));
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.ok(!/writeShutterstockCsv|shutterstockCsvs/.test(main));
  // English UI only (no Bengali in renderer/main/lib)
  for (const f of ['src/renderer/app.js', 'src/renderer/index.html', 'src/main.js', 'src/lib/csv.js']) {
    assert.ok(!/[\u0980-\u09FF]/.test(fs.readFileSync(path.join(root, f), 'utf8')), f);
  }
});
