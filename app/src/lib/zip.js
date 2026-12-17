'use strict';
/* Minimal ZIP writer (store method, no compression) for One-Click Upload
 * Packs (v0.7.0). No extra dependency; embedded copies are already
 * compressed formats, so storing is fine and fast. */
const fs = require('fs');
const path = require('path');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function dosTime(date) {
  const d = date || new Date();
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
  const day = (((Math.max(1980, d.getFullYear()) - 1980) & 127) << 9) |
    (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, day };
}
/* entries: [{name, data(Buffer|string)}] -> Buffer of a valid .zip */
function createZipBuffer(entries, now) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const { time, day } = dosTime(now);
  for (const entry of entries || []) {
    const name = String(entry.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name) continue;
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data == null ? '' : entry.data), 'utf8');
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);          // version needed
    local.writeUInt16LE(0x0800, 6);      // UTF-8 filename flag
    local.writeUInt16LE(0, 8);           // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(day, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const count = (entries || []).filter(e => e && e.name).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat(chunks.concat([centralBuf, end]));
}

/* Build one marketplace upload pack: embedded copies (flat, unique names)
 * plus CSV/<agency>.csv. items: [{embedPath, extraPaths, epsPath, filename}]
 * Returns {path, files, missing:[filenames without an embedded copy]}. */
function buildUploadPack(opts) {
  const o = opts || {};
  const entries = [];
  const used = new Set();
  const missing = [];
  const addFile = filePath => {
    let base = path.basename(String(filePath));
    if (used.has(base.toLowerCase())) {
      const ext = path.extname(base);
      const stem = base.slice(0, base.length - ext.length);
      let n = 1;
      while (used.has((stem + ' (' + n + ')' + ext).toLowerCase())) n++;
      base = stem + ' (' + n + ')' + ext;
    }
    used.add(base.toLowerCase());
    entries.push({ name: base, data: fs.readFileSync(filePath) });
  };
  for (const item of o.items || []) {
    const outs = [...new Set([item.embedPath].concat(item.extraPaths || [],
      item.epsPath ? [item.epsPath] : []).filter(Boolean))];
    const existing = outs.filter(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
    if (!existing.length) { missing.push(item.filename || 'unknown'); continue; }
    for (const p of existing) addFile(p);
  }
  if (!entries.length) return { saved: false, files: 0, missing, error: 'No embedded copies yet — embed first, then make the upload pack.' };
  if (typeof o.csv === 'string') {
    entries.push({ name: 'CSV/' + String(o.agency || 'general') + '.csv', data: o.csv });
  }
  fs.mkdirSync(path.dirname(String(o.outPath)), { recursive: true });
  fs.writeFileSync(o.outPath, createZipBuffer(entries));
  return { saved: true, path: o.outPath, files: entries.length, missing };
}

/* Depositphotos vector ZIPs (v0.7.1): Depositphotos wants each vector
 * uploaded as ONE zip per design containing the EPS (or AI) + a JPG preview
 * with the same basename. Uses the embedded copies (metadata + 5-star
 * already written by Embed). Output: <outDir>/Depositphotos/<basename>.zip
 * per design, plus depositphotos.csv in that folder when csv is given.
 * items: [{filename, embedPath, extraPaths, epsPath}]
 * Returns {saved, folder, zips:[paths], files, missing:[{filename,reason}]}. */
function buildDepositphotosZips(opts) {
  const o = opts || {};
  const outDir = path.join(String(o.outDir || ''), 'Depositphotos');
  const zips = [];
  const missing = [];
  const usedStems = new Set();
  const isFile = p => { try { return !!p && fs.statSync(p).isFile(); } catch (_) { return false; } };
  for (const item of o.items || []) {
    const vectorPath = isFile(item.epsPath) ? item.epsPath : '';
    const jpgCandidates = [item.embedPath].concat(item.extraPaths || [])
      .filter(p => /\.jpe?g$/i.test(String(p || '')));
    const jpgPath = jpgCandidates.find(isFile) || '';
    if (!vectorPath || !jpgPath) {
      missing.push({ filename: item.filename || 'unknown',
        reason: !vectorPath ? 'no embedded EPS/AI copy' : 'no embedded JPG copy' });
      continue;
    }
    const vectorExt = path.extname(vectorPath).toLowerCase();
    let stem = path.basename(vectorPath, path.extname(vectorPath)) || 'design';
    if (usedStems.has(stem.toLowerCase())) {
      let n = 2;
      while (usedStems.has((stem + ' (' + n + ')').toLowerCase())) n++;
      stem = stem + ' (' + n + ')';
    }
    usedStems.add(stem.toLowerCase());
    const entries = [
      { name: stem + vectorExt, data: fs.readFileSync(vectorPath) },
      { name: stem + '.jpg', data: fs.readFileSync(jpgPath) }
    ];
    fs.mkdirSync(outDir, { recursive: true });
    const zipPath = path.join(outDir, stem + '.zip');
    fs.writeFileSync(zipPath, createZipBuffer(entries));
    zips.push(zipPath);
  }
  if (!zips.length) {
    return { saved: false, folder: outDir, zips, files: 0, missing,
      error: 'No EPS/AI + JPG pairs yet — embed your vector files first (Embed Metadata), then make the Depositphotos ZIPs.' };
  }
  if (typeof o.csv === 'string' && o.csv) {
    fs.writeFileSync(path.join(outDir, 'depositphotos.csv'), o.csv, 'utf8');
  }
  return { saved: true, folder: outDir, zips, files: zips.length, missing };
}

module.exports = { crc32, createZipBuffer, buildUploadPack, buildDepositphotosZips };
