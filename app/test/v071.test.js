'use strict';
/* v0.7.2 Depositphotos vector ZIP packs: one ZIP per EPS/AI design with
 * the embedded vector + JPG pair (same basename), Depositphotos/ subfolder,
 * depositphotos.csv, tickable marketplace (default off). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/lib/core.js');
const zip = require('../src/lib/zip.js');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src/preload.js'), 'utf8');

/* Read entry names + stored data back out of a store-method zip buffer. */
function readZipEntries(buf) {
  const entries = [];
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const size = buf.readUInt32LE(off + 18);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    entries.push({ name, data: buf.subarray(dataStart, dataStart + size) });
    off = dataStart + size;
  }
  return entries;
}

test('v0.7.2 Depositphotos marketplace: tickable, default off, CSV zip filename', () => {
  assert.strictEqual(core.DEFAULTS.csvMarketplaces.depositphotos, false);
  assert.ok(core.AGENCIES.depositphotos);
  assert.deepStrictEqual(core.AGENCIES.depositphotos.columns,
    ['Filename', 'Title', 'Description', 'Keywords']);
  // old settings without the key merge in the default (off)
  const s = core.sanitizeSettings({ csvMarketplaces: { adobe: true } });
  assert.strictEqual(s.csvMarketplaces.depositphotos, false);
  assert.ok(!core.selectedCsvMarkets(s.csvMarketplaces).includes('depositphotos'));
  assert.ok(core.selectedCsvMarkets({ depositphotos: true }).includes('depositphotos'));
  const csv = core.csvForAgency([
    { filename: 'lantern.jpg', epsPath: '/x/embedded/lantern.eps', title: 'Lantern',
      description: 'Red lantern', keywords: ['ramadan', 'lantern'] },
    { filename: 'photo.jpg', title: 'Photo', description: 'A photo', keywords: ['sky'] }
  ], 'depositphotos', {});
  assert.ok(csv.includes('Filename,Title,Description,Keywords'));
  assert.ok(csv.includes('lantern.zip,Lantern,Red lantern,"ramadan, lantern"'));
  assert.ok(csv.includes('photo.jpg,Photo,A photo,sky'));
});

test('v0.7.2 Depositphotos ZIPs: one zip per design, EPS/AI+JPG same basename', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-dep-'));
  const emb = path.join(dir, 'embedded');
  fs.mkdirSync(emb);
  fs.writeFileSync(path.join(emb, 'lantern.eps'), 'EPS-DATA');
  fs.writeFileSync(path.join(emb, 'lantern.jpg'), 'JPG-DATA');
  fs.writeFileSync(path.join(emb, 'moon.ai'), 'AI-DATA');
  // JPG copy with a different name: must be renamed inside the zip
  fs.writeFileSync(path.join(emb, 'moon-preview.jpg'), 'MOON-JPG');
  fs.writeFileSync(path.join(emb, 'orphan.eps'), 'EPS-ONLY');
  const out = path.join(dir, 'out');
  const r = zip.buildDepositphotosZips({
    outDir: out,
    csv: 'Filename,Title\r\nlantern.zip,Lantern\r\n',
    items: [
      { filename: 'lantern.eps', epsPath: path.join(emb, 'lantern.eps'),
        embedPath: path.join(emb, 'lantern.jpg'), extraPaths: [] },
      { filename: 'moon.ai', epsPath: path.join(emb, 'moon.ai'),
        embedPath: path.join(emb, 'moon.ai'), extraPaths: [path.join(emb, 'moon-preview.jpg')] },
      { filename: 'orphan.eps', epsPath: path.join(emb, 'orphan.eps'),
        embedPath: '', extraPaths: [] },
      { filename: 'photo.jpg', epsPath: '', embedPath: path.join(emb, 'lantern.jpg'), extraPaths: [] }
    ]
  });
  assert.strictEqual(r.saved, true);
  assert.strictEqual(r.folder, path.join(out, 'Depositphotos'));
  assert.deepStrictEqual(r.zips.map(p => path.basename(p)).sort(), ['lantern.zip', 'moon.zip']);
  const lantern = readZipEntries(fs.readFileSync(path.join(out, 'Depositphotos', 'lantern.zip')));
  assert.deepStrictEqual(lantern.map(e => e.name), ['lantern.eps', 'lantern.jpg']);
  assert.strictEqual(lantern[0].data.toString(), 'EPS-DATA');
  assert.strictEqual(lantern[1].data.toString(), 'JPG-DATA');
  const moon = readZipEntries(fs.readFileSync(path.join(out, 'Depositphotos', 'moon.zip')));
  assert.deepStrictEqual(moon.map(e => e.name), ['moon.ai', 'moon.jpg']);
  assert.strictEqual(moon[1].data.toString(), 'MOON-JPG');
  assert.ok(fs.readFileSync(path.join(out, 'Depositphotos', 'depositphotos.csv'), 'utf8')
    .includes('lantern.zip'));
  assert.deepStrictEqual(r.missing.map(m => m.filename), ['orphan.eps', 'photo.jpg']);
  assert.ok(/JPG/.test(r.missing[0].reason) && /EPS\/AI/.test(r.missing[1].reason));
});

test('v0.7.2 Depositphotos ZIPs: no pairs -> nothing written, clear error', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-dep2-'));
  const r = zip.buildDepositphotosZips({
    outDir: dir, csv: 'x',
    items: [{ filename: 'a.eps', epsPath: '', embedPath: '', extraPaths: [] }]
  });
  assert.strictEqual(r.saved, false);
  assert.ok(/embed/i.test(r.error));
  assert.ok(!fs.existsSync(path.join(dir, 'Depositphotos')));
});

test('v0.7.2 wiring: button, IPC, upload pack, help, version, whats new', () => {
  assert.strictEqual(core.APP_VERSION, '0.8.2');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.2');
  assert.ok(core.CHANGELOG.find(e => e.version === '0.7.1').items.some(i => /Depositphotos/.test(i)));
  assert.ok(html.includes('btnDepositphotosZips'));
  assert.ok(html.includes('Depositphotos ZIPs (EPS+JPG)'));
  assert.ok(/Verify the CSV format in your Depositphotos/.test(html));
  assert.ok(app.includes('createDepositphotosZips'));
  assert.ok(preload.includes('createDepositphotosZips'));
  assert.ok(main.includes("ipcMain.handle('pack:depositphotos'"));
  assert.ok(main.includes("agency === 'depositphotos'")); // upload pack path
  assert.ok(html.includes('v0.8.2'));
});
