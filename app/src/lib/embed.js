'use strict';
/* Metadata embedding via ExifTool (main process only).
 * Writes XMP (dc:title/description/subject) + IPTC (ObjectName/Caption/Keywords)
 * + EXIF XP fields so Windows Explorer Properties > Details and microstock
 * agencies (Adobe/Shutterstock/Freepik/Alamy) read title/description/keywords
 * from inside the image file. Default: write to COPIES, originals untouched. */
const fs = require('fs');
const path = require('path');
const core = require('./core');
const eps = require('./eps');

const EMBED_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];
const VIDEO_EXTS = ['.mp4', '.mov'];

let exiftoolInstance = null;
function getExiftool() {
  if (!exiftoolInstance) {
    // Lazy: only loaded when embedding, so app start never depends on it.
    exiftoolInstance = require('exiftool-vendored').exiftool;
  }
  return exiftoolInstance;
}
async function closeEmbed() {
  if (exiftoolInstance) {
    const et = exiftoolInstance;
    exiftoolInstance = null;
    try { await et.end(); } catch (_) { /* already closed */ }
  }
}

function isSupported(filePath) {
  return EMBED_EXTS.includes(path.extname(String(filePath || '')).toLowerCase());
}

function keywordList(item) {
  const list = Array.isArray(item.keywords)
    ? item.keywords
    : String(item.keywords || '').split(',');
  const seen = new Set();
  const out = [];
  for (const k of list) {
    const v = String(k == null ? '' : k).trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v); // relevance order preserved
  }
  return out;
}

/* Category is NEVER embedded (Mamun's decision 2026-12-16): it lives only
 * in the CSV exports (Adobe numeric / Shutterstock Categories column).
 * These deletion markers clear any category tags a source file already
 * carries, so embedded copies contain title/description/keywords only. */
const CLEAR_CATEGORY_TAGS = {
  'IPTC:Category': null,
  'IPTC:SupplementalCategories': null,
  'XMP-photoshop:Category': null,
  'XMP-photoshop:SupplementalCategories': null
};

/* Standard tag set read by Windows Explorer + stock agencies.
 * PNG/WebP silently ignore the IPTC/EXIF groups they cannot hold;
 * XMP is written everywhere and is what Windows/Alamy primarily read. */
/* 5-star rating (v0.5.9): XMP xmp:Rating + EXIF Rating/RatingPercent so
 * Windows Explorer shows five stars. On by default; Settings toggle off. */
const FIVE_STAR_TAGS = { 'XMP-xmp:Rating': 5, 'EXIF:Rating': 5, 'EXIF:RatingPercent': 100 };
function ratingTags(opts) { return (!opts || opts.fiveStarRating !== false) ? FIVE_STAR_TAGS : {}; }

function buildTags(item, opts) {
  const title = String(item.title || '').trim();
  const description = String(item.description || '').trim() || title;
  const keywords = keywordList(item);
  const tags = {};
  if (title) {
    tags['XMP-dc:Title'] = title;
    tags['XMP-photoshop:Headline'] = title;
    tags['IPTC:ObjectName'] = title;
    tags['IPTC:Headline'] = title;
    tags['EXIF:XPTitle'] = title;
    tags['EXIF:XPSubject'] = title;
  }
  if (description) {
    tags['XMP-dc:Description'] = description;
    tags['IPTC:Caption-Abstract'] = description;
    tags['EXIF:ImageDescription'] = description;
    tags['EXIF:XPComment'] = description;
  }
  if (keywords.length) {
    tags['XMP-dc:Subject'] = keywords;
    tags['IPTC:Keywords'] = keywords;
    tags['EXIF:XPKeywords'] = keywords.join('; ');
  }
  if (Object.keys(tags).length) Object.assign(tags, ratingTags(opts));
  return tags;
}

function uniqueDest(dir, filename) {
  const ext = path.extname(filename);
  const base = filename.slice(0, filename.length - ext.length);
  let dest = path.join(dir, filename);
  let n = 1;
  while (fs.existsSync(dest)) {
    dest = path.join(dir, base + ' (' + n + ')' + ext);
    n++;
  }
  return dest;
}

/**
 * Embed one item.
 * opts: { outDir, overwrite, backup }
 *  - default: copy to outDir (or <srcDir>/embedded), embed into the copy.
 *  - overwrite: embed into the original; if backup, first copy the untouched
 *    original to <srcDir>/backup-originals/.
 * Returns { ok, skipped?, destPath?, backupPath?, error? } — never throws.
 */
async function embedOne(item, opts) {
  const o = opts || {};
  const srcPath = item && item.path;
  try {
    if (!srcPath || !fs.existsSync(srcPath)) {
      return { ok: false, error: 'Original file not found: ' + (srcPath || item.filename || '?') };
    }
    if (['.eps', '.ai'].includes(path.extname(srcPath).toLowerCase())) {
      return embedVector(item, o);
    }
    if (VIDEO_EXTS.includes(path.extname(srcPath).toLowerCase())) {
      return embedVideo(item, o);
    }
    if (!isSupported(srcPath)) {
      return {
        ok: false, skipped: true,
        error: 'Embed not supported for ' + path.extname(srcPath).toUpperCase() +
          ' files — embed into the JPG/PNG preview instead.'
      };
    }
    const tags = buildTags(item, o);
    if (!Object.keys(tags).length) {
      return { ok: false, error: 'No metadata yet — generate first, then embed.' };
    }
    const srcDir = path.dirname(srcPath);
    let destPath = srcPath;
    let backupPath = '';
    if (o.inPlace) {
      // Save All Changes: rewrite metadata inside this existing output file.
    } else if (o.overwrite) {
      if (o.backup !== false) {
        const backupDir = path.join(srcDir, 'backup-originals');
        fs.mkdirSync(backupDir, { recursive: true });
        backupPath = uniqueDest(backupDir, path.basename(srcPath));
        fs.copyFileSync(srcPath, backupPath);
      }
    } else {
      const outDir = o.outDir ? String(o.outDir) : path.join(srcDir, 'embedded');
      fs.mkdirSync(outDir, { recursive: true });
      destPath = uniqueDest(outDir, path.basename(srcPath));
      fs.copyFileSync(srcPath, destPath);
    }
    const et = getExiftool();
    await et.write(destPath, Object.assign({}, tags, CLEAR_CATEGORY_TAGS), {
      writeArgs: ['-overwrite_original', '-codedcharacterset=utf8']
    });
    return { ok: true, destPath, backupPath: backupPath || undefined };
  } catch (e) {
    return { ok: false, error: 'Embed failed: ' + String((e && e.message) || e) };
  }
}

async function readBack(filePath) {
  const et = getExiftool();
  return et.read(filePath);
}

/* Video tags (v0.5.8): XMP dc + QuickTime title/description/keywords.
 * Verified writable/readable on MP4 (and MOV containers) via ExifTool.
 * Category is never embedded — CSV only, same as images. */
function buildVideoTags(item, opts) {
  const title = String(item.title || '').trim();
  const description = String(item.description || '').trim() || title;
  const keywords = keywordList(item);
  const tags = {};
  if (title) { tags['XMP-dc:Title'] = title; tags['QuickTime:Title'] = title; }
  if (description) { tags['XMP-dc:Description'] = description; tags['QuickTime:Description'] = description; }
  if (keywords.length) { tags['XMP-dc:Subject'] = keywords; tags['QuickTime:Keywords'] = keywords; }
  if (Object.keys(tags).length && (!opts || opts.fiveStarRating !== false)) tags['XMP-xmp:Rating'] = 5;
  return tags;
}

/**
 * MP4/MOV embed: copy to embedded/ (or chosen output), write XMP/QuickTime
 * title/description/keywords into the copy. Originals untouched unless
 * overwrite/inPlace (Save All Changes). Never throws.
 */
async function embedVideo(item, opts) {
  const o = opts || {};
  const srcPath = item.path;
  const tags = buildVideoTags(item, o);
  if (!Object.keys(tags).length) {
    return { ok: false, error: 'No metadata yet — generate first, then embed.' };
  }
  const srcDir = path.dirname(srcPath);
  let destPath = srcPath;
  let backupPath = '';
  if (o.inPlace) {
    // Save All Changes: rewrite metadata inside the existing output file.
  } else if (o.overwrite) {
    if (o.backup !== false) {
      const backupDir = path.join(srcDir, 'backup-originals');
      fs.mkdirSync(backupDir, { recursive: true });
      backupPath = uniqueDest(backupDir, path.basename(srcPath));
      fs.copyFileSync(srcPath, backupPath);
    }
  } else {
    const outDir = o.outDir ? String(o.outDir) : path.join(srcDir, 'embedded');
    fs.mkdirSync(outDir, { recursive: true });
    destPath = uniqueDest(outDir, path.basename(srcPath));
    fs.copyFileSync(srcPath, destPath);
  }
  const et = getExiftool();
  await et.write(destPath, tags, { writeArgs: ['-overwrite_original', '-codedcharacterset=utf8'] });
  return { ok: true, destPath, extraPaths: [], backupPath: backupPath || undefined };
}

module.exports = { EMBED_EXTS, VIDEO_EXTS, FIVE_STAR_TAGS, isSupported, buildTags, buildVideoTags, keywordList, CLEAR_CATEGORY_TAGS, uniqueDest, embedOne, embedEps, embedVector, embedVideo, readBack, closeEmbed };

/**
 * EPS/AI embed: copy the vector master to the output folder, write XMP
 * title/description/keywords into the copy via ExifTool (EPS verified;
 * PDF-compatible .ai is PDF-based and ExifTool writes XMP into it), and
 * optionally render JPG/PNG copies with Ghostscript and embed the same
 * metadata there. Category is never embedded. Originals untouched
 * unless overwrite/inPlace. Result epsPath = vector copy path (EPS or AI),
 * destPath = JPG copy if made, else the vector copy (CSV filename source).
 * opts: { outDir, overwrite, backup, gsPath, epsCreateJpg, epsJpgScale,
 *         epsCreatePng, epsPngScale, renderFn (tests) }
 */
async function embedEps(item, opts) { return embedVector(item, opts); } // back-compat alias
async function embedVector(item, opts) {
  const o = opts || {};
  const srcPath = item.path;
  const kind = path.extname(srcPath).toLowerCase() === '.ai' ? 'AI' : 'EPS';
  if (kind === 'AI' && !eps.isPdfCompatibleAi(srcPath)) {
    return { ok: false, error: eps.AI_NOT_PDF_MSG };
  }
  const tags = buildTags(item, o);
  if (!Object.keys(tags).length) {
    return { ok: false, error: 'No metadata yet — generate first, then embed.' };
  }
  const srcDir = path.dirname(srcPath);
  const outDir = o.overwrite ? srcDir : (o.outDir ? String(o.outDir) : path.join(srcDir, 'embedded'));
  fs.mkdirSync(outDir, { recursive: true });
  let backupPath = '';
  let destEps = srcPath;
  if (o.inPlace) {
    // write into the existing EPS/AI output file itself
  } else if (o.overwrite) {
    if (o.backup !== false) {
      const backupDir = path.join(srcDir, 'backup-originals');
      fs.mkdirSync(backupDir, { recursive: true });
      backupPath = uniqueDest(backupDir, path.basename(srcPath));
      fs.copyFileSync(srcPath, backupPath);
    }
  } else {
    destEps = uniqueDest(outDir, path.basename(srcPath));
    fs.copyFileSync(srcPath, destEps);
  }
  const et = getExiftool();
  const xmpTags = {};
  if (tags['XMP-dc:Title']) xmpTags['XMP-dc:Title'] = tags['XMP-dc:Title'];
  if (tags['XMP-dc:Description']) xmpTags['XMP-dc:Description'] = tags['XMP-dc:Description'];
  if (tags['XMP-dc:Subject']) xmpTags['XMP-dc:Subject'] = tags['XMP-dc:Subject'];
  if (tags['XMP-xmp:Rating']) xmpTags['XMP-xmp:Rating'] = tags['XMP-xmp:Rating'];
  let epsEmbedError = '';
  try {
    await et.write(destEps, xmpTags, { writeArgs: ['-overwrite_original', '-codedcharacterset=utf8'] });
  } catch (e) { epsEmbedError = String((e && e.message) || e); }
  if (o.inPlace) {
    // Re-embedding an existing EPS/AI output: XMP only, no new JPG/PNG copies.
    return epsEmbedError
      ? { ok: false, error: kind + ' embed failed: ' + epsEmbedError }
      : { ok: true, destPath: destEps, epsPath: destEps, extraPaths: [] };
  }

  const extraPaths = [];
  const base = path.basename(srcPath).replace(/\.(eps|ai)$/i, '');
  const copies = [];
  if (o.epsCreateJpg !== false) copies.push({ format: 'jpg', scale: o.epsJpgScale || 1 });
  if (o.epsCreatePng) copies.push({ format: 'png', scale: o.epsPngScale || 1 });
  if (copies.length) {
    const gsPath = o.gsPath || eps.findGhostscript();
    if (!gsPath && !o.renderFn) {
      return { ok: !epsEmbedError, destPath: destEps, backupPath: backupPath || undefined, extraPaths,
        error: epsEmbedError || 'Metadata was written to the ' + kind + ' copy, but Ghostscript was not found to create the JPG/PNG copy — install Ghostscript from Settings.' };
    }
    for (const c of copies) {
      const out = uniqueDest(outDir, base + '.' + c.format);
      try {
        if (o.renderFn) await o.renderFn(srcPath, out, c.format, c.scale);
        else await eps.renderEps(gsPath, srcPath, out, c.format, c.scale);
        await et.write(out, Object.assign({}, tags, CLEAR_CATEGORY_TAGS),
          { writeArgs: ['-overwrite_original', '-codedcharacterset=utf8'] });
        extraPaths.push(out);
      } catch (e) {
        return { ok: false, destPath: destEps, extraPaths,
          error: kind + ' ' + c.format.toUpperCase() + ' copy failed: ' + String((e && e.message) || e) };
      }
    }
  }
  if (epsEmbedError && !extraPaths.length) return { ok: false, error: kind + ' embed failed: ' + epsEmbedError };
  return { ok: true, destPath: extraPaths[0] || destEps, epsPath: destEps, extraPaths,
    backupPath: backupPath || undefined,
    warning: epsEmbedError ? 'Could not write XMP into the ' + kind + ' (' + epsEmbedError + '); it was written to the JPG/PNG copy.' : undefined };
}
