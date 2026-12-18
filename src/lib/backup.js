'use strict';
/* Auto Backup (v0.5.8): periodic project-state snapshots in userData so a
 * crash / accidental close does not lose a batch. Snapshots hold items +
 * metadata + settings — NEVER the API key (stripped here, main-process side,
 * even if a caller passes one). Last few snapshots are rotated. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP = 5;
const SECRET_KEYS = ['apiKey', 'apiKeyEnc', 'keyEncrypted', 'geminiApiKey', 'token', 'password'];

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) {
      if (SECRET_KEYS.includes(k)) continue;
      if (k === 'dataUrl' || k === 'frames') continue; // previews are re-read from disk
      out[k] = stripSecrets(value[k]);
    }
    return out;
  }
  return value;
}

function buildBackupPayload(project, now) {
  const p = stripSecrets(project || {});
  return {
    app: 'microstock-meta-backup',
    version: p.version || '',
    savedAt: (now || new Date()).toISOString(),
    items: Array.isArray(p.items) ? p.items : [],
    settings: (p.settings && typeof p.settings === 'object') ? p.settings : {}
  };
}

/* Content fingerprint (ignores savedAt) so identical state is not re-saved
 * and a discarded backup is not offered again until the work changes. */
function fingerprint(payload) {
  const p = payload || {};
  return crypto.createHash('sha256')
    .update(JSON.stringify({ items: p.items || [], settings: p.settings || {} }))
    .digest('hex');
}

function listBackups(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return []; }
  return names.filter(n => /^backup-.*\.json$/.test(n)).sort()
    .map(n => path.join(dir, n));
}

function pruneBackups(dir, keep) {
  const files = listBackups(dir);
  const excess = files.slice(0, Math.max(0, files.length - (keep || KEEP)));
  for (const f of excess) { try { fs.unlinkSync(f); } catch (_) {} }
  return excess.length;
}

/* Write a snapshot. Returns {saved, path?, fingerprint, reason?}.
 * Empty projects are not backed up (nothing to restore). */
function writeBackup(dir, project, now) {
  const payload = buildBackupPayload(project, now);
  if (!payload.items.length) return { saved: false, reason: 'empty', fingerprint: fingerprint(payload) };
  fs.mkdirSync(dir, { recursive: true });
  const stamp = payload.savedAt.replace(/[:.]/g, '-');
  const file = path.join(dir, 'backup-' + stamp + '.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, file); // atomic-ish: a crash mid-write keeps old backups
  pruneBackups(dir, KEEP);
  return { saved: true, path: file, fingerprint: fingerprint(payload), savedAt: payload.savedAt };
}

function readLatestBackup(dir) {
  const files = listBackups(dir);
  for (let i = files.length - 1; i >= 0; i--) {
    try {
      const payload = JSON.parse(fs.readFileSync(files[i], 'utf8'));
      if (payload && Array.isArray(payload.items) && payload.items.length) {
        return { payload, path: files[i], fingerprint: fingerprint(payload) };
      }
    } catch (_) { /* corrupt snapshot: fall back to the previous one */ }
  }
  return null;
}

function dismissedPath(dir) { return path.join(dir, 'dismissed.json'); }
function readDismissed(dir) {
  try { return String(JSON.parse(fs.readFileSync(dismissedPath(dir), 'utf8')).fingerprint || ''); }
  catch (_) { return ''; }
}
function dismissBackup(dir, fp) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dismissedPath(dir), JSON.stringify({ fingerprint: String(fp || '') }), 'utf8');
}

/* Offer restore only when a non-empty backup exists that the user has not
 * already discarded (same fingerprint) — and never over work already open. */
function shouldOfferRestore(latest, dismissedFingerprint, currentItemCount) {
  if (!latest || !latest.payload || !latest.payload.items.length) return false;
  if (currentItemCount > 0) return false;
  if (dismissedFingerprint && dismissedFingerprint === latest.fingerprint) return false;
  return true;
}

module.exports = {
  KEEP, stripSecrets, buildBackupPayload, fingerprint,
  listBackups, pruneBackups, writeBackup, readLatestBackup,
  readDismissed, dismissBackup, shouldOfferRestore
};
