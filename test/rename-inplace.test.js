'use strict';
/* Rename must be in place only (Mamun, 2026-12-16): existing output files
 * are renamed where they are — no re-save, no copies, no new folders. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../src/lib/core.js');
const { executeRenamePlans } = require('../src/lib/rename.js');

function tree(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...tree(p));
    else out.push(p);
  }
  return out.sort();
}
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('rename output: same files, same inode/content, only names change', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-rename-'));
  const embedded = path.join(dir, 'embedded');
  fs.mkdirSync(embedded);
  const origEps = path.join(dir, 'design1.eps');
  const outJpg = path.join(embedded, 'design1.jpg');
  const outEps = path.join(embedded, 'design1.eps');
  fs.writeFileSync(origEps, 'ORIGINAL EPS BYTES');
  fs.writeFileSync(outJpg, 'EMBEDDED JPG BYTES WITH METADATA');
  fs.writeFileSync(outEps, 'EMBEDDED EPS BYTES WITH XMP');
  const before = tree(dir);
  const inodes = new Map(before.map(p => [p, fs.statSync(p).ino]));
  const hashes = new Map(before.map(p => [p, hash(p)]));

  const items = [{ id: 1, title: 'Red Ramadan Lantern on White Background.',
    filename: 'design1.eps', path: origEps, previewPath: '',
    embedPath: outJpg, extraPaths: [outEps], epsPath: outEps }];
  const plans = core.planRenames(items, { basis: 'title', scope: 'output', prefix: false },
    p => fs.existsSync(p));
  const { results } = executeRenamePlans(plans);

  assert.strictEqual(results[0].error, '');
  assert.strictEqual(results[0].renames.length, 2);
  const after = tree(dir);
  assert.strictEqual(after.length, before.length, 'file count must not change');
  assert.ok(fs.existsSync(origEps), 'original untouched in output scope');
  const newJpg = path.join(embedded, 'Red Ramadan Lantern on White Background.jpg');
  const newEps = path.join(embedded, 'Red Ramadan Lantern on White Background.eps');
  assert.ok(fs.existsSync(newJpg) && fs.existsSync(newEps), 'renamed in the same folder');
  assert.ok(!fs.existsSync(outJpg) && !fs.existsSync(outEps), 'old names gone (renamed, not copied)');
  // Same inode + same content: the file itself was renamed, not re-saved.
  assert.strictEqual(fs.statSync(newJpg).ino, inodes.get(outJpg));
  assert.strictEqual(fs.statSync(newEps).ino, inodes.get(outEps));
  assert.strictEqual(hash(newJpg), hashes.get(outJpg));
  assert.strictEqual(hash(newEps), hashes.get(outEps));
  // No new folders anywhere.
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['design1.eps', 'embedded']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rename with no output yet: skipped with embed/save-first message, nothing created', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-rename-'));
  const orig = path.join(dir, 'a.jpg');
  fs.writeFileSync(orig, 'ORIGINAL');
  const items = [{ id: 1, title: 'Some Title.', filename: 'a.jpg', path: orig,
    previewPath: '', embedPath: '', extraPaths: [], epsPath: '' }];
  const plans = core.planRenames(items, { basis: 'title', scope: 'output' },
    p => fs.existsSync(p));
  const { results } = executeRenamePlans(plans);
  assert.strictEqual(results[0].skipped, true);
  assert.match(results[0].reason, /embed\/save first/i);
  assert.deepStrictEqual(fs.readdirSync(dir), ['a.jpg'], 'no embedded/ folder, no copies');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rename refuses to move a file to another folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-rename-'));
  const src = path.join(dir, 'a.jpg');
  fs.writeFileSync(src, 'BYTES');
  const plans = [{ id: 1, base: 'b', skipped: false,
    renames: [{ from: src, to: path.join(dir, 'embedded', 'b.jpg'), kind: 'output' }] }];
  const { results } = executeRenamePlans(plans);
  assert.match(results[0].error, /same folder/);
  assert.ok(fs.existsSync(src));
  assert.ok(!fs.existsSync(path.join(dir, 'embedded')), 'no folder created');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rename original scope also renames in place (same inode)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-rename-'));
  const orig = path.join(dir, 'IMG_001.jpg');
  fs.writeFileSync(orig, 'ORIGINAL BYTES');
  const ino = fs.statSync(orig).ino;
  const items = [{ id: 1, title: 'Golden Sunset Over the River.',
    filename: 'IMG_001.jpg', path: orig, previewPath: '',
    embedPath: '', extraPaths: [], epsPath: '' }];
  const plans = core.planRenames(items, { basis: 'title', scope: 'original' },
    p => fs.existsSync(p));
  const { results } = executeRenamePlans(plans);
  assert.strictEqual(results[0].error, '');
  const renamed = path.join(dir, 'Golden Sunset Over the River.jpg');
  assert.ok(fs.existsSync(renamed));
  assert.strictEqual(fs.statSync(renamed).ino, ino);
  assert.strictEqual(fs.readdirSync(dir).length, 1, 'still exactly one file');
  fs.rmSync(dir, { recursive: true, force: true });
});
