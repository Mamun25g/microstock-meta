'use strict';
/* EPS + Adobe Illustrator (.ai) support via Ghostscript (not bundled;
 * detected on the user's PC). Modern .ai files are PDF-based, so
 * Ghostscript renders them like PDF; EPS renders as PostScript.
 * Ghostscript renders EPS/AI -> JPG/PNG preview/copies. Detection: PATH,
 * common Windows install folders, and (best-effort) registry via reg query
 * is left to main.js injection; here everything is injectable for tests. */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const GS_NAMES_WIN = ['gswin64c.exe', 'gswin32c.exe', 'gs.exe'];
const GS_DOWNLOAD_URL = 'https://ghostscript.com/releases/gsdnld.html';

function candidatePaths(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  const out = [];
  if (platform === 'win32') {
    for (const dir of String(env.PATH || '').split(';').filter(Boolean)) {
      for (const n of GS_NAMES_WIN) out.push(path.join(dir, n));
    }
    for (const root of [env['ProgramFiles'], env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']) {
      if (!root) continue;
      // Versioned folders are expanded by findGhostscript's directory scan.
      out.push(path.join(root, 'gs'));
    }
  } else {
    for (const dir of String(env.PATH || '').split(':').filter(Boolean)) out.push(path.join(dir, 'gs'));
    out.push('/usr/bin/gs', '/usr/local/bin/gs', '/opt/homebrew/bin/gs');
  }
  return out;
}

function findGhostscript(opts) {
  const o = opts || {};
  const exists = o.existsFn || (p => { try { return fs.existsSync(p); } catch (_) { return false; } });
  const readdir = o.readdirFn || (p => { try { return fs.readdirSync(p); } catch (_) { return []; } });
  for (const cand of candidatePaths(o)) {
    if (exists(cand) && !/[\\/]gs$/.test(cand)) return cand;
    // ...\gs\<version>\bin\gswin64c.exe
    if (/[\\/]gs$/.test(cand) && exists(cand)) {
      const versions = readdir(cand).slice().sort().reverse();
      for (const v of versions) {
        for (const n of GS_NAMES_WIN) {
          const p = path.join(cand, v, 'bin', n);
          if (exists(p)) return p;
        }
      }
    }
  }
  return '';
}

/* Modern .ai = PDF with Illustrator private data. Saved WITHOUT
 * "Create PDF Compatible File" it is PostScript-like private data only
 * and neither Ghostscript nor ExifTool can use it. PDF header may sit
 * within the first 1024 bytes. Returns true/false; unreadable -> false. */
function isPdfCompatibleAi(filePath, readFn) {
  try {
    const read = readFn || (p => {
      const fd = fs.openSync(p, 'r');
      try {
        const buf = Buffer.alloc(1024);
        const n = fs.readSync(fd, buf, 0, 1024, 0);
        return buf.slice(0, n);
      } finally { fs.closeSync(fd); }
    });
    return read(filePath).includes('%PDF-');
  } catch (_) { return false; }
}

const AI_NOT_PDF_MSG = 'This .ai file was saved without PDF compatibility, so it cannot be read. ' +
  'In Adobe Illustrator, save it again with "Create PDF Compatible File" ticked, ' +
  'or place a JPG preview with the same name beside the .ai file.';

function buildGsArgs(epsPath, outPath, format, scale) {
  const s = [0.5, 1, 1.5, 2].includes(Number(scale)) ? Number(scale) : 1;
  const dpi = Math.round(150 * s);
  const device = format === 'png' ? 'pngalpha' : 'jpeg';
  const isEps = /\.eps$/i.test(String(epsPath));
  const args = [
    '-dSAFER', '-dBATCH', '-dNOPAUSE',
    ...(isEps ? ['-dEPSCrop'] : ['-dFirstPage=1', '-dLastPage=1']),
    '-sDEVICE=' + device,
    '-r' + dpi,
    '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4'
  ];
  if (format !== 'png') args.push('-dJPEGQ=92');
  args.push('-sOutputFile=' + outPath, epsPath);
  return args;
}

function renderEps(gsPath, epsPath, outPath, format, scale, execFn) {
  const run = execFn || ((cmd, args) => new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 120000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error('Ghostscript failed: ' + String(stderr || err.message).slice(0, 300)));
      else resolve(stdout);
    });
  }));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  return run(gsPath, buildGsArgs(epsPath, outPath, format, scale)).then(() => outPath);
}

module.exports = { GS_DOWNLOAD_URL, candidatePaths, findGhostscript, buildGsArgs, renderEps, renderVector: renderEps, isPdfCompatibleAi, AI_NOT_PDF_MSG };
