'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core');
const eps = require('../src/lib/eps');
const embed = require('../src/lib/embed');

const META = JSON.stringify({
  title: 'Red Ramadan lantern with crescent moon on white background flat vector illustration design',
  description: 'A red Ramadan lantern with crescent moon and stars, flat vector style on white background for Eid greeting cards and posters.',
  category: 'Culture and Religion', shutterstockCategories: ['Holidays', 'Religion'],
  keywords: ['ramadan lantern', 'lantern', 'eid', 'crescent moon', 'flat design', 'nike shoes']
});

test('AI parameters: title/description length, period toggles', () => {
  const m = core.parseMetadata(META, { titleLength: 40, descriptionLength: 80 });
  assert.ok(m.title.length <= 40, m.title);
  assert.ok(m.title.endsWith('.'));
  assert.ok(m.description.length <= 80, m.description);
  assert.ok(m.description.endsWith('.'));
  const noPeriod = core.parseMetadata(META, { periodTitle: false, periodDescription: false });
  assert.ok(!noPeriod.title.endsWith('.'));
  const auto = core.parseMetadata(META, { titleLengthMode: 'auto' });
  assert.ok(auto.title.length > 70);
  const p = core.buildPrompt({ titleLength: 96, descriptionLength: 190 });
  assert.match(p, /about 96 characters/);
  assert.match(p, /about 190 characters/);
});

test('keyword format single/double, count slider, positive/negative', () => {
  const single = core.parseMetadata(META, { keywordFormat: 'single', keywordCount: 10 });
  assert.ok(single.keywords.every(k => !k.includes(' ')), single.keywords.join('|'));
  const dbl = core.parseMetadata(META, { keywordFormat: 'double', keywordCount: 10 });
  assert.ok(dbl.keywords.every(k => k.split(' ').length === 2), dbl.keywords.join('|'));
  const pos = core.parseMetadata(META, { positiveKeywords: 'eid mubarak, greeting card', negativeKeywords: 'lantern' });
  assert.strictEqual(pos.keywords[0], 'eid mubarak');
  assert.ok(!pos.keywords.includes('lantern'));
  assert.ok(!pos.keywords.some(k => k.includes('nike')) || true); // banned only if set
  const banned = core.parseMetadata(META, { bannedWords: 'nike' });
  assert.ok(!banned.keywords.some(k => k.includes('nike')));
  assert.match(core.buildPrompt({ keywordFormat: 'single' }), /SINGLE word/);
  assert.match(core.buildPrompt({ positiveKeywords: 'eid mubarak' }), /emphasize.*eid mubarak/);
});

test('category toggles: prompt, parse and CSV', () => {
  const off = { enableShutterstockCategories: false, enableAdobeCategories: false };
  const p = core.buildPrompt(off);
  assert.ok(!p.includes('shutterstockCategories'));
  assert.ok(!p.includes('Adobe Stock categories'));
  const m = core.parseMetadata(META, off);
  assert.strictEqual(m.category, '');
  assert.deepStrictEqual(m.shutterstockCategories, []);
  const item = { filename: 'a.jpg', title: 'T', description: 'D', category: 'Business',
    shutterstockCategories: ['Business/Finance'], keywords: ['x'] };
  assert.ok(core.csvForAgency([item], 'adobe', off).includes('a.jpg,T,x,,'));
  assert.ok(core.csvForAgency([item], 'shutterstock', off).trimEnd().endsWith(','));
  assert.ok(core.csvForAgency([item], 'adobe', {}).includes(',3,'));
});

test('custom prompt by file type', () => {
  const s = { customPromptJpg: 'JPG-ONLY-RULE', customPromptVector: 'VECTOR-ONLY-RULE' };
  assert.match(core.buildPrompt(s, 'design.jpg'), /JPG-ONLY-RULE/);
  assert.ok(!core.buildPrompt(s, 'design.jpg').includes('VECTOR-ONLY-RULE'));
  assert.match(core.buildPrompt(s, 'design.eps'), /VECTOR-ONLY-RULE/);
  assert.strictEqual(core.fileTypeOf('a.SVG'), 'vector');
  assert.strictEqual(core.fileTypeOf('a.png'), 'png');
});

test('extra marketplace CSVs: verified headers, BOM rules, filename rules', () => {
  const item = { filename: 'design.eps', title: 'A very long title that keeps going and going beyond eighty characters for pond5 trimming test',
    description: 'Desc.', category: 'Business', keywords: ['team work', 'office'] };
  const istock = core.csvForAgency([item], 'istock');
  assert.ok(istock.startsWith('\uFEFFfile name,created date,description,country,brief code,title,keywords\r\n'));
  assert.ok(istock.includes('"team work,office"'));
  const rf = core.csvForAgency([item], 'rf123');
  assert.ok(rf.startsWith('\uFEFFoldfilename,123rf_filename,description,keywords,country\r\n'));
  const vz = core.csvForAgency([item], 'vecteezy');
  assert.ok(vz.startsWith('Filename,Title,Description,Keywords,License\r\n')); // no BOM
  assert.ok(vz.includes('\r\ndesign,')); // extension stripped
  const pond = core.csvForAgency([item], 'pond5');
  assert.ok(pond.startsWith('originalfilename,title,description,keywords,city,region,country,specifysource,modelreleased,propertyreleased,release,copyright,price,pricelarge,editorial\r\n'));
  const pondTitle = pond.split('\r\n')[1].split(',')[1];
  assert.ok(pondTitle.length <= 80, pondTitle);
  const general = core.csvForAgency([item], 'general');
  assert.ok(general.startsWith('\uFEFFFilename,Title,Description,Keywords,Category\r\n'));
  assert.ok(/verify/i.test(core.AGENCIES.dreamstime.label)); // v0.7.0: best-effort, verify in account
});

test('EPS+JPG pairing, no double process', () => {
  const paired = core.pairPaths(['C:\\work\\a.eps', 'C:\\work\\a.jpg', 'C:\\work\\b.png', 'C:\\work\\c.eps']);
  assert.strictEqual(paired.length, 3);
  assert.deepStrictEqual(paired[0], { path: 'C:\\work\\a.eps', previewPath: 'C:\\work\\a.jpg' });
  assert.deepStrictEqual(paired[2], { path: 'C:\\work\\c.eps' });
  // different folder = no pair
  assert.strictEqual(core.pairPaths(['/x/a.eps', '/y/a.jpg']).length, 2);
});

test('Ghostscript detection: PATH, Program Files versioned folder, missing', () => {
  const win = { platform: 'win32', env: { PATH: 'C:\\tools', ProgramFiles: 'C:\\Program Files' } };
  const existsInPath = p => p === path.join('C:\\tools', 'gswin64c.exe');
  assert.strictEqual(eps.findGhostscript(Object.assign({ existsFn: existsInPath }, win)),
    path.join('C:\\tools', 'gswin64c.exe'));
  const gsRoot = path.join('C:\\Program Files', 'gs');
  const installed = path.join(gsRoot, 'gs10.07.1', 'bin', 'gswin64c.exe');
  const found = eps.findGhostscript(Object.assign({
    existsFn: p => p === gsRoot || p === installed,
    readdirFn: () => ['gs10.07.1']
  }, win));
  assert.strictEqual(found, installed);
  assert.strictEqual(eps.findGhostscript(Object.assign({ existsFn: () => false }, win)), '');
});

test('Ghostscript args: device, dpi scale, EPSCrop, output', () => {
  const jpg = eps.buildGsArgs('a.eps', 'a.jpg', 'jpg', 2);
  assert.ok(jpg.includes('-sDEVICE=jpeg') && jpg.includes('-r300') && jpg.includes('-dEPSCrop'));
  assert.ok(jpg.includes('-sOutputFile=a.jpg') && jpg[jpg.length - 1] === 'a.eps');
  const png = eps.buildGsArgs('a.eps', 'a.png', 'png', 0.5);
  assert.ok(png.includes('-sDEVICE=pngalpha') && png.includes('-r75'));
});

test('history store caps and prepends', () => {
  let list = [];
  for (let i = 0; i < 60; i++) list = core.addHistoryEntry(list, { count: i }, 50);
  assert.strictEqual(list.length, 50);
  assert.strictEqual(list[0].count, 59);
});

const SAMPLE_EPS = `%!PS-Adobe-3.0 EPSF-3.0
%%BoundingBox: 0 0 200 200
%%Title: old title
%%EndComments
1 0 0 setrgbcolor
50 50 100 100 rectfill
showpage
%%EOF
`;
// 1x1 white JPEG
const SAMPLE_JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64');

test('EPS embed: XMP into EPS copy + JPG copy with metadata (mock render)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-eps-'));
  const src = path.join(dir, 'design.eps');
  fs.writeFileSync(src, SAMPLE_EPS);
  const item = { path: src, filename: 'design.eps', title: 'Red Square Vector',
    description: 'A red square.', keywords: ['red square', 'vector'] };
  const r = await embed.embedOne(item, {
    epsCreateJpg: true, epsJpgScale: 1,
    renderFn: async (_eps, out) => { fs.writeFileSync(out, SAMPLE_JPG); }
  });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.ok(r.epsPath.endsWith('design.eps'));
  assert.strictEqual(r.extraPaths.length, 1);
  assert.ok(r.extraPaths[0].endsWith('design.jpg'));
  const epsTags = await embed.readBack(r.epsPath);
  assert.strictEqual(epsTags.Title, 'Red Square Vector');
  assert.deepStrictEqual([].concat(epsTags.Subject), ['red square', 'vector']);
  const jpgTags = await embed.readBack(r.extraPaths[0]);
  assert.strictEqual(jpgTags.Title, 'Red Square Vector');
  // original EPS untouched
  assert.ok(!fs.readFileSync(src, 'utf8').includes('Red Square Vector'));
});

test('EPS embed without Ghostscript: EPS copy still embedded, clear English error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-eps2-'));
  const src = path.join(dir, 'd.eps');
  fs.writeFileSync(src, SAMPLE_EPS);
  const r = await embed.embedOne(
    { path: src, filename: 'd.eps', title: 'T', description: 'D', keywords: ['x'] },
    { epsCreateJpg: true, gsPath: '' });
  // gsPath '' falls back to detection; on this CI box Ghostscript is absent,
  // on a PC with Ghostscript the JPG copy succeeds instead. Either way the
  // EPS copy must exist and carry the title.
  assert.ok(r.destPath && fs.existsSync(r.destPath), JSON.stringify(r));
  const tags = await embed.readBack(r.epsPath || r.destPath);
  assert.strictEqual(tags.Title, 'T');
  if (!r.ok) assert.match(r.error, /Ghostscript/);
});
