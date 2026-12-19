'use strict';
/* v0.5.7: Adobe Illustrator .ai support (PDF-compatible, no EPS conversion). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/lib/core');
const eps = require('../src/lib/eps');
const embed = require('../src/lib/embed');

const JPG_1PX = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAQABADAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==', 'base64');

/* Minimal valid 1-page PDF — what a PDF-compatible .ai file is based on. */
function minimalPdf() {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
    '<< /Length 44 >>\nstream\n1 0 0 rg 20 20 160 160 re f\nendstream'
  ];
  let out = '%PDF-1.5\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
  });
  const xref = Buffer.byteLength(out);
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (const o of offsets) out += String(o).padStart(10, '0') + ' 00000 n \n';
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

test.after(async () => { await embed.closeEmbed(); });

test('v0.5.7 pairing: AI + same-name JPG is one item, AI alone stays', () => {
  const paired = core.pairPaths(['C:\\w\\a.ai', 'C:\\w\\a.jpg', 'C:\\w\\b.png', 'C:\\w\\c.ai', 'C:\\w\\d.eps', 'C:\\w\\d.png']);
  assert.strictEqual(paired.length, 4);
  assert.deepStrictEqual(paired[0], { path: 'C:\\w\\a.ai', previewPath: 'C:\\w\\a.jpg' });
  assert.deepStrictEqual(paired[2], { path: 'C:\\w\\c.ai' });
  assert.deepStrictEqual(paired[3], { path: 'C:\\w\\d.eps', previewPath: 'C:\\w\\d.png' });
  assert.strictEqual(core.fileTypeOf('design.ai'), 'vector');
});

test('v0.5.7 PDF-compatibility check + Ghostscript args for AI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-ai-'));
  const good = path.join(dir, 'good.ai');
  const bad = path.join(dir, 'bad.ai');
  fs.writeFileSync(good, minimalPdf());
  fs.writeFileSync(bad, '%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator\n%%EOF\n');
  assert.strictEqual(eps.isPdfCompatibleAi(good), true);
  assert.strictEqual(eps.isPdfCompatibleAi(bad), false);
  assert.strictEqual(eps.isPdfCompatibleAi(path.join(dir, 'missing.ai')), false);
  const aiArgs = eps.buildGsArgs('a.ai', 'a.jpg', 'jpg', 1);
  assert.ok(!aiArgs.includes('-dEPSCrop'), 'AI is PDF: no EPSCrop');
  assert.ok(aiArgs.includes('-dFirstPage=1'));
  assert.ok(eps.buildGsArgs('a.eps', 'a.jpg', 'jpg', 1).includes('-dEPSCrop'));
});

test('v0.5.7 AI embed: XMP into AI copy + JPG copy, original untouched, no category', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-ai2-'));
  const src = path.join(dir, 'flyer.ai');
  fs.writeFileSync(src, minimalPdf());
  const before = fs.readFileSync(src);
  const item = { path: src, filename: 'flyer.ai', title: 'Red Square Flyer',
    description: 'A red square flyer design.', keywords: ['red square', 'flyer design'],
    category: 'Graphic Resources', shutterstockCategories: ['Abstract'] };
  const r = await embed.embedOne(item, {
    epsCreateJpg: true, epsJpgScale: 1,
    renderFn: async (_src, out) => { fs.writeFileSync(out, JPG_1PX); }
  });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.epsPath, path.join(dir, 'embedded', 'flyer.ai'));
  assert.strictEqual(r.destPath, path.join(dir, 'embedded', 'flyer.jpg')); // CSV filename source
  assert.ok(fs.readFileSync(src).equals(before), 'original AI untouched');
  const aiTags = await embed.readBack(r.epsPath);
  assert.strictEqual(aiTags.Title, 'Red Square Flyer');
  assert.deepStrictEqual([].concat(aiTags.Subject), ['red square', 'flyer design']);
  assert.strictEqual(aiTags.Category, undefined);
  assert.strictEqual(aiTags.SupplementalCategories, undefined);
  const jpgTags = await embed.readBack(r.destPath);
  assert.strictEqual(jpgTags.Title, 'Red Square Flyer');
});

test('v0.5.7 non-PDF AI: clear English error, nothing written', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-ai3-'));
  const src = path.join(dir, 'old.ai');
  fs.writeFileSync(src, '%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator\n%%EOF\n');
  const r = await embed.embedOne(
    { path: src, filename: 'old.ai', title: 'T', description: 'D', keywords: ['x'] },
    { renderFn: async (_s, out) => { fs.writeFileSync(out, JPG_1PX); } });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /Create PDF Compatible File/);
  assert.match(r.error, /JPG preview/);
  assert.ok(!fs.existsSync(path.join(dir, 'embedded')), 'no output folder for unreadable AI');
});

test('v0.5.7 rename pair sync: AI + JPG outputs share new basename', () => {
  const items = [{ id: 1, title: 'Vector Tree', filename: 'tree.ai',
    path: 'C:\\d\\tree.ai', previewPath: 'C:\\d\\tree.jpg',
    embedPath: 'C:\\d\\embedded\\tree.jpg', extraPaths: ['C:\\d\\embedded\\tree.ai'],
    epsPath: 'C:\\d\\embedded\\tree.ai' }];
  const plans = core.planRenames(items, { basis: 'title', scope: 'original', prefix: false }, () => false);
  const tos = plans[0].renames.map(r => r.to).sort();
  assert.deepStrictEqual(tos, [
    'C:\\d\\Vector Tree.ai', 'C:\\d\\Vector Tree.jpg',
    'C:\\d\\embedded\\Vector Tree.ai', 'C:\\d\\embedded\\Vector Tree.jpg'
  ]);
});

test('version is 0.5.7 and AI accepted in main/renderer', () => {
  const pkg = require('../package.json');
  assert.strictEqual(pkg.version, '0.6.1');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /'\.ai'/);
  assert.match(main, /isPdfCompatibleAi/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  assert.match(html, /v0\.(?:5\.8|6\.0)/);
  assert.match(html, /EPS \/ AI/);
});
