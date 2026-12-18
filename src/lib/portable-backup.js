'use strict';
// Portable, password-encrypted backup for settings and Gemini API keys.
// Format v1: scrypt + AES-256-GCM. No plaintext secrets are written to disk.
const crypto = require('crypto');
const fs = require('fs');

const APP = 'microstock-meta-mamun-backup';
const VERSION = 1;
// Bound the encrypted envelope before JSON parsing and scrypt work.
const MAX_BACKUP_BYTES = 14 * 1024 * 1024;
const N = 32768, r = 8, p = 1, KEY_BYTES = 32;

function derive(password, salt) {
  return crypto.scryptSync(String(password), salt, KEY_BYTES, { N, r, p, maxmem: 64 * 1024 * 1024 });
}
function encrypt(payload, password) {
  if (typeof password !== 'string' || password.length < 10) {
    throw new Error('Backup password must be at least 10 characters.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = derive(password, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const envelope = {
    app: APP, version: VERSION, kdf: 'scrypt', N, r, p,
    cipher: 'aes-256-gcm',
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64')
  };
  return Buffer.from(JSON.stringify(envelope, null, 2), 'utf8');
}
function decrypt(buffer, password) {
  // Reject oversized input before JSON parsing or expensive key derivation.
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer || '');
  if (buffer.length > MAX_BACKUP_BYTES) throw new Error('Backup file exceeds the supported size limit.');
  if (typeof password !== 'string' || password.length < 10) throw new Error('Enter the backup password (at least 10 characters).');
  let env;
  try { env = JSON.parse(Buffer.from(buffer).toString('utf8')); }
  catch (_) { throw new Error('This is not a valid backup file.'); }
  if (!env || env.app !== APP || env.version !== VERSION || env.kdf !== 'scrypt' ||
      env.cipher !== 'aes-256-gcm' || env.N !== N || env.r !== r || env.p !== p) {
    throw new Error('Unsupported or invalid backup format.');
  }
  let salt, iv, tag, data;
  try {
    salt = Buffer.from(env.salt, 'base64'); iv = Buffer.from(env.iv, 'base64');
    tag = Buffer.from(env.tag, 'base64'); data = Buffer.from(env.data, 'base64');
  } catch (_) { throw new Error('Backup file is damaged.'); }
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || !data.length || data.length > 10 * 1024 * 1024) {
    throw new Error('Backup file is damaged or exceeds the supported size.');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', derive(password, salt), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]);
    const payload = JSON.parse(plain.toString('utf8'));
    if (!payload || payload.app !== APP || payload.version !== VERSION ||
        !payload.settings || typeof payload.settings !== 'object' ||
        !Array.isArray(payload.apiKeys) || payload.apiKeys.length > 500) {
      throw new Error('Backup contents failed validation.');
    }
    for (const k of payload.apiKeys) {
      if (!k || typeof k.key !== 'string' || !k.key.trim()) throw new Error('Backup contains an invalid API key entry.');
    }
    return payload;
  } catch (e) {
    if (e && /Backup contents|invalid API key/.test(e.message)) throw e;
    throw new Error('Wrong password or the backup file has been changed/corrupted.');
  }
}
function writeEncrypted(filePath, payload, password) {
  const bytes = encrypt(payload, password);
  const temp = filePath + '.tmp-' + crypto.randomBytes(6).toString('hex');
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, filePath);
  } catch (e) {
    try { fs.unlinkSync(temp); } catch (_) {}
    throw e;
  }
}
module.exports = { APP, VERSION, encrypt, decrypt, writeEncrypted, MAX_BACKUP_BYTES };
