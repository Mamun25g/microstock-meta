'use strict';
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const core = require('./lib/core');
const providers = require('./lib/providers');
const embed = require('./lib/embed');
const epsLib = require('./lib/eps');
const renameLib = require('./lib/rename');
const csvLib = require('./lib/csv');
const updaterLib = require('./lib/updater');
const previewLib = require('./lib/preview');
const backupLib = require('./lib/backup');
const portableBackup = require('./lib/portable-backup');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const storage = require('./lib/storage');
const { ApiKeyManager } = require('./lib/api-key-manager');
const authLib = require('./lib/auth');
const apiKeyManager = new ApiKeyManager();

const MAX_SVG_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 512 * 1024 * 1024;

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.eps', '.ai', '.tif', '.tiff', '.mp4', '.mov'];
const VIDEO_EXTS = ['.mp4', '.mov'];
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.eps': 'image/jpeg', '.ai': 'image/jpeg', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

// Keep the Mamun edition's data separate from Muse AI's installation.
app.setName('Microstock Meta by Mamun');
app.setPath('userData', path.join(app.getPath('appData'), 'Microstock Meta by Mamun'));

let win = null;

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }

function loadSettingsRaw() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch (_) { return {}; }
}

function decryptKey(raw) {
  if (!raw || !raw.apiKeyEnc) return '';
  try {
    if (raw.keyEncrypted && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(raw.apiKeyEnc, 'base64'));
    }
    // Backward compatibility only: migrate this legacy Base64 value to
    // OS-backed encryption the next time keys are saved.
    return Buffer.from(raw.apiKeyEnc, 'base64').toString('utf8');
  } catch (_) { return ''; }
}

function decryptApiKeys(raw) {
  const rows = Array.isArray(raw && raw.apiKeysEnc) ? raw.apiKeysEnc : [];
  const keys = rows.map((row, index) => {
    try {
      if (!row || !row.keyEnc || !row.encrypted || !safeStorage.isEncryptionAvailable()) return null;
      const key = safeStorage.decryptString(Buffer.from(row.keyEnc, 'base64'));
      return key ? { id: String(row.id || index), name: String(row.name || ('Gemini Key ' + (index + 1))), project: String(row.project || 'default'), key, enabled: row.enabled !== false } : null;
    } catch (_) { return null; }
  }).filter(Boolean);
  // Migrate the original single-key setting into the new key ring in memory.
  if (!keys.length) {
    const legacy = decryptKey(raw);
    if (legacy) keys.push({ id: 'legacy-default', name: 'Default Gemini Key', key: legacy, enabled: true });
  }
  return keys;
}

function persistApiKeys(keys, raw) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure Windows credential encryption is unavailable. API keys were not saved. Restart Windows or check the system credential service, then try again.');
  }
  const seen = new Set();
  const clean = [];
  for (const entry of (Array.isArray(keys) ? keys : [])) {
    const key = String(entry && entry.key || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push({ id: String(entry.id || crypto.randomUUID()), name: String(entry.name || ('Gemini Key ' + (clean.length + 1))).slice(0, 80), project: String(entry.project || 'default').slice(0, 80),
      keyEnc: safeStorage.encryptString(key).toString('base64'), encrypted: true, enabled: entry.enabled !== false });
  }
  const out = Object.assign({}, raw || {});
  delete out.apiKeyEnc; delete out.keyEncrypted;
  out.apiKeysEnc = clean;
  storage.writeJsonAtomic(settingsPath(), out);
  apiKeyManager.setKeys(decryptApiKeys(out));
  return publicSettings();
}

function publicSettings() {
  const raw = loadSettingsRaw();
  const s = core.sanitizeSettings(raw.settings);
  apiKeyManager.setMode(s.apiKeyMode);
  const keys = decryptApiKeys(raw);
  apiKeyManager.setKeys(keys);
  const snapshot = apiKeyManager.snapshot();
  return { settings: s, hasApiKey: snapshot.length > 0, keyMasked: snapshot[0] ? snapshot[0].masked : '',
    apiKeys: snapshot, apiKeyCount: snapshot.length, encryptionAvailable: safeStorage.isEncryptionAvailable() };
}

function saveSettings(payload) {
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(payload.settings);
  delete settings.apiKey;
  const out = Object.assign({}, raw, { settings });
  if (payload.clearApiKey) {
    out.apiKeysEnc = [];
    delete out.apiKeyEnc; delete out.keyEncrypted;
  } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
    const existing = decryptApiKeys(raw);
    existing.push({ id: crypto.randomUUID(), name: 'Gemini Key ' + (existing.length + 1), key: payload.apiKey.trim(), enabled: true });
    return persistApiKeys(existing, out);
  }
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  storage.writeJsonAtomic(settingsPath(), out);
  apiKeyManager.setKeys(decryptApiKeys(out));
  return publicSettings();
}

function addApiKeys(entries) {
  const raw = loadSettingsRaw();
  const existing = decryptApiKeys(raw);
  const known = new Set(existing.map(k => k.key));
  let added = 0;
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    const key = String(entry && entry.key || '').trim();
    if (!key || known.has(key)) continue;
    known.add(key);
    existing.push({ id: crypto.randomUUID(), name: String(entry.name || ('Gemini Key ' + (existing.length + 1))), project: String(entry.project || 'default'), key, enabled: true });
    added++;
  }
  const result = persistApiKeys(existing, raw);
  return Object.assign({}, result, { added, duplicates: (Array.isArray(entries) ? entries.length : 0) - added });
}

function removeApiKey(id) {
  const raw = loadSettingsRaw();
  const remaining = decryptApiKeys(raw).filter(k => k.id !== String(id));
  return persistApiKeys(remaining, raw);
}

async function testApiKey(id) {
  const raw = loadSettingsRaw();
  const key = decryptApiKeys(raw).find(k => k.id === String(id));
  if (!key) throw new Error('API key not found.');
  await providers.geminiGenerate({ apiKey: key.key, model: core.sanitizeSettings(raw.settings).geminiModel,
    prompt: 'Reply with the single word OK. This is a connection test.' });
  return { ok: true, id: key.id };
}

function scanFolder(dir, out, depth) {
  if (depth > 6 || out.length >= 2000) return;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) scanFolder(full, out, depth + 1);
    else if (IMAGE_EXTS.includes(path.extname(e.name).toLowerCase())) out.push(full);
    if (out.length >= 2000) return;
  }
}


function encryptAuthToken(token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable. Sign-in token was not saved.');
  return safeStorage.encryptString(String(token)).toString('base64');
}
function decryptAuthToken(raw) {
  if (!raw || !raw.authTokenEnc || !raw.authTokenEncrypted) return '';
  try {
    if (!safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(Buffer.from(raw.authTokenEnc, 'base64'));
  } catch (_) { return ''; }
}
function writeAuthRaw(raw) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  storage.writeJsonAtomic(settingsPath(), raw);
}
function ensureMachineId() {
  const raw = loadSettingsRaw();
  const id = core.ensureMachineId(raw.machineId, () => crypto.randomUUID());
  if (id !== raw.machineId) { raw.machineId = id; writeAuthRaw(raw); }
  return id;
}
function authContext() {
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(raw.settings);
  const serverUrl = core.effectiveServerUrl(settings.accountServerUrl);
  return { raw, serverUrl, required: !!serverUrl,
    token: decryptAuthToken(raw),
    user: raw.authUser ? core.sanitizeAuthUser(raw.authUser) : null,
    lastHeartbeatAt: raw.lastHeartbeatAt || '', lastEmail: raw.lastEmail || '' };
}
function publicAuthState(ctx, extra) {
  return Object.assign({ required: ctx.required, serverUrl: ctx.serverUrl,
    pending: false, loggedIn: !!ctx.token, user: ctx.user, lastEmail: ctx.lastEmail,
    ok: !ctx.required || !!ctx.token, offline: false, error: '' }, extra || {});
}
function clearAuth() {
  const raw = loadSettingsRaw();
  if (raw.authUser && raw.authUser.email) raw.lastEmail = raw.authUser.email;
  raw.authTokenEnc = ''; raw.authTokenEncrypted = false;
  raw.authUser = null; raw.lastHeartbeatAt = '';
  writeAuthRaw(raw);
}
function storeAuth(token, user, email) {
  const raw = loadSettingsRaw();
  raw.authTokenEnc = encryptAuthToken(token); raw.authTokenEncrypted = true;
  raw.authUser = core.sanitizeAuthUser(user || { email });
  if (raw.authUser.email) raw.lastEmail = raw.authUser.email;
  raw.lastHeartbeatAt = new Date().toISOString();
  writeAuthRaw(raw);
}
async function verifyAuth() {
  const ctx = authContext();
  if (!ctx.required) return publicAuthState(ctx, { ok: true, loggedIn: false });
  if (!ctx.token) return publicAuthState(ctx, { ok: false, loggedIn: false });
  try {
    const r = await authLib.heartbeat({ serverUrl: ctx.serverUrl, token: ctx.token, machineId: ensureMachineId() });
    const raw = loadSettingsRaw();
    if (r.user) raw.authUser = Object.assign({}, ctx.user, r.user);
    raw.lastHeartbeatAt = new Date().toISOString(); writeAuthRaw(raw);
    const fresh = authContext();
    if (core.isAccountExpired(fresh.user && fresh.user.expiresAt)) {
      clearAuth(); return publicAuthState(authContext(), { ok: false, loggedIn: false,
        error: core.authErrorMessage({ code: 'account_expired' }, 'heartbeat') });
    }
    return publicAuthState(fresh, { ok: true, loggedIn: true });
  } catch (e) {
    if (e && e.code === 'network_error' && core.offlineGraceAllowed({
      hasToken: true, lastHeartbeatAt: ctx.lastHeartbeatAt, expiresAt: ctx.user && ctx.user.expiresAt
    })) return publicAuthState(ctx, { ok: true, loggedIn: true, offline: true,
      error: 'Account server unavailable. Working within the 3-day offline grace period.' });
    if (!e || e.code !== 'network_error') clearAuth();
    return publicAuthState(authContext(), { ok: false, loggedIn: false,
      error: core.authErrorMessage(e, 'heartbeat'), code: e && e.code || '' });
  }
}
function assertCanGenerate() {
  const ctx = authContext();
  if (!ctx.required) return;
  if (!ctx.token) throw new Error('Please sign in to continue.');
  if (core.isAccountExpired(ctx.user && ctx.user.expiresAt) ||
      !core.offlineGraceAllowed({ hasToken: true, lastHeartbeatAt: ctx.lastHeartbeatAt,
        expiresAt: ctx.user && ctx.user.expiresAt })) {
    throw new Error('Please sign in again to verify your account.');
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1380, height: 900, minWidth: 980, minHeight: 640,
    title: 'Microstock Meta by Mamun',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#0f1420',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  // Silent update check shortly after startup: only surface something in
  // the UI if a newer version is actually available.
  setTimeout(() => { checkForUpdates(true).catch(() => {}); }, 4000);
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { embed.closeEmbed(); });

ipcMain.handle('settings:get', () => publicSettings());

ipcMain.handle('auth:status', () => verifyAuth());
ipcMain.handle('auth:login', async (_e, req) => {
  const ctx = authContext(); if (!ctx.required) return publicAuthState(ctx, { ok: true });
  const email = String(req && req.email || '').trim(), password = String(req && req.password || '');
  if (!email || !password) return publicAuthState(ctx, { ok: false, error: 'Enter email and password.' });
  try {
    const r = await authLib.login({ serverUrl: ctx.serverUrl, email, password,
      machineId: ensureMachineId(), deviceName: require('os').hostname() });
    storeAuth(r.token, r.user, email); return publicAuthState(authContext(), { ok: true, loggedIn: true });
  } catch (e) { return publicAuthState(authContext(), { ok: false, error: core.authErrorMessage(e, 'login'), code: e.code || '' }); }
});
ipcMain.handle('auth:signup', async (_e, req) => {
  const ctx = authContext(); if (!ctx.required) return publicAuthState(ctx, { ok: true });
  const name = String(req && req.name || '').trim(), email = String(req && req.email || '').trim();
  const password = String(req && req.password || '');
  if (!name || !email || !password) return publicAuthState(ctx, { ok: false, error: 'Enter name, email and password.' });
  try {
    const r = await authLib.signup({ serverUrl: ctx.serverUrl, name, email, password,
      machineId: ensureMachineId(), machineName: require('os').hostname() });
    if (r.pending) { const raw = loadSettingsRaw(); raw.lastEmail = email; writeAuthRaw(raw);
      return publicAuthState(authContext(), { ok: false, pending: true, message: 'Account created; waiting for administrator approval.' }); }
    storeAuth(r.token, r.user, email); return publicAuthState(authContext(), { ok: true, loggedIn: true });
  } catch (e) { return publicAuthState(authContext(), { ok: false, error: core.authErrorMessage(e, 'signup'), code: e.code || '' }); }
});
ipcMain.handle('auth:logout', async () => {
  const ctx = authContext();
  if (ctx.required && ctx.token) { try { await authLib.logout({ serverUrl: ctx.serverUrl, token: ctx.token, machineId: ensureMachineId() }); } catch (_) {} }
  clearAuth(); return publicAuthState(authContext(), { ok: !authContext().required, loggedIn: false });
});
ipcMain.handle('auth:usage', async (_e, req) => {
  const ctx = authContext(), count = Math.max(0, Math.min(100000, Math.round(Number(req && req.count) || 0)));
  if (!ctx.required || !ctx.token || !count) return { ok: true, skipped: true };
  try { return await authLib.reportUsage({ serverUrl: ctx.serverUrl, token: ctx.token, count }); }
  catch (e) { return { ok: false, error: core.authErrorMessage(e, 'heartbeat') }; }
});

ipcMain.handle('settings:save', (_e, payload) => saveSettings(payload || {}));
ipcMain.handle('api-keys:add', (_e, entries) => addApiKeys(entries));
ipcMain.handle('api-keys:remove', (_e, id) => removeApiKey(id));
ipcMain.handle('api-keys:test', (_e, id) => testApiKey(id));
ipcMain.handle('api-keys:status', () => publicSettings().apiKeys);
ipcMain.handle('portable-backup:export', async (_e, password) => {
  if (typeof password !== 'string' || password.length < 10) throw new Error('Backup password must be at least 10 characters.');
  const raw = loadSettingsRaw();
  const keys = decryptApiKeys(raw);
  const payload = { app: portableBackup.APP, version: portableBackup.VERSION,
    exportedAt: new Date().toISOString(), settings: core.sanitizeSettings(raw.settings),
    apiKeys: keys.map(k => ({ id: k.id, name: k.name, project: k.project, key: k.key, enabled: k.enabled !== false })) };
  const result = await dialog.showSaveDialog(win, { title: 'Export encrypted Microstock Meta backup',
    defaultPath: 'Microstock-Meta-by-Mamun-backup.mmbak',
    filters: [{ name: 'Encrypted Microstock Meta Backup', extensions: ['mmbak'] }] });
  if (result.canceled || !result.filePath) return { saved: false };
  portableBackup.writeEncrypted(result.filePath, payload, password);
  return { saved: true, path: result.filePath, keyCount: keys.length };
});
ipcMain.handle('portable-backup:import', async (_e, password) => {
  if (typeof password !== 'string' || password.length < 10) throw new Error('Backup password must be at least 10 characters.');
  const result = await dialog.showOpenDialog(win, { title: 'Import encrypted Microstock Meta backup',
    properties: ['openFile'], filters: [{ name: 'Encrypted Microstock Meta Backup', extensions: ['mmbak'] }] });
  if (result.canceled || !result.filePaths.length) return { restored: false };
  const backupPath = result.filePaths[0];
  const stat = fs.statSync(backupPath);
  if (!stat.isFile() || stat.size > portableBackup.MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the supported size limit or is not a regular file. Existing data was not changed.');
  }
  const bytes = fs.readFileSync(backupPath);
  const payload = portableBackup.decrypt(bytes, password);
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable. Restore was cancelled; existing data was not changed.');
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(payload.settings);
  const updated = Object.assign({}, raw, { settings });
  persistApiKeys(payload.apiKeys, updated);
  return { restored: true, keyCount: payload.apiKeys.length };
});

ipcMain.handle('files:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Select design previews',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images & Videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'svg', 'eps', 'ai', 'tif', 'tiff', 'mp4', 'mov'] }]
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('files:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Select folder of design previews', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return [];
  const out = [];
  scanFolder(r.filePaths[0], out, 0);
  return out.sort();
});

ipcMain.handle('files:read', async (_e, filePath) => {
  const ext = path.extname(String(filePath)).toLowerCase();
  if (!IMAGE_EXTS.includes(ext)) throw new Error('Unsupported file type: ' + ext);
  const stat = fs.statSync(filePath);
  if (ext === '.svg' && stat.size > MAX_SVG_BYTES) throw new Error('SVG file is too large. Maximum supported size is 10 MB.');
  if (VIDEO_EXTS.includes(ext) && stat.size > MAX_VIDEO_BYTES) throw new Error('Video is too large. Maximum supported size is 512 MB.');
  if (ext === '.eps' || ext === '.ai') {
    const kind = ext === '.ai' ? 'AI' : 'EPS';
    if (ext === '.ai' && !epsLib.isPdfCompatibleAi(filePath)) {
      throw new Error(epsLib.AI_NOT_PDF_MSG);
    }
    const gsPath = epsLib.findGhostscript();
    if (!gsPath) {
      throw new Error('Ghostscript is needed to render the ' + kind + ' preview, but it was not found on this PC. Download/install it from Settings → EPS / Embed, or place a JPG preview with the same name beside the ' + kind + ' file.');
    }
    const hash = crypto.createHash('md5').update(filePath + stat.mtimeMs + stat.size).digest('hex');
    const previewPath = path.join(app.getPath('userData'), 'eps-previews', hash + '.jpg');
    if (!fs.existsSync(previewPath)) await epsLib.renderEps(gsPath, filePath, previewPath, 'jpg', 1);
    const prev = previewLib.makePreviewJpeg(nativeImage, previewPath);
    if (!prev) throw new Error('Could not render a preview for ' + path.basename(filePath) + '. The ' + kind + ' file may be damaged.');
    return { path: filePath, filename: path.basename(filePath), mime: 'image/jpeg',
      size: stat.size, base64: prev.base64, isEps: ext === '.eps', isAi: ext === '.ai' };
  }
  if (VIDEO_EXTS.includes(ext)) {
    // Frames are captured in the renderer with a <video> element (Chromium
    // decodes MP4/MOV); main only hands over a file URL, never the bytes.
    return { path: filePath, filename: path.basename(filePath), mime: MIME[ext],
      size: stat.size, base64: '', isVideo: true, fileUrl: pathToFileURL(filePath).href };
  }
  if (ext === '.svg') {
    const buf = fs.readFileSync(filePath);
    return { path: filePath, filename: path.basename(filePath), mime: MIME[ext],
      size: stat.size, base64: buf.toString('base64') };
  }
  /* Raster (JPG/PNG/WebP/TIFF): never load the whole original into the
   * renderer — return a downscaled JPEG preview only, any file size. */
  const prev = previewLib.makePreviewJpeg(nativeImage, filePath);
  if (!prev) throw new Error('Could not read ' + path.basename(filePath) + ' as an image. The file may be damaged or in an unsupported format.');
  return { path: filePath, filename: path.basename(filePath), mime: 'image/jpeg',
    size: stat.size, base64: prev.base64 };
});

ipcMain.handle('eps:status', () => {
  const gsPath = epsLib.findGhostscript();
  return { found: !!gsPath, path: gsPath, downloadUrl: epsLib.GS_DOWNLOAD_URL };
});

/* Local batch history (date, count, output folder) in userData. */
function historyPath() { return path.join(app.getPath('userData'), 'history.json'); }
function loadHistory() {
  try { const h = JSON.parse(fs.readFileSync(historyPath(), 'utf8')); return Array.isArray(h) ? h : []; }
  catch (_) { return []; }
}
ipcMain.handle('history:get', () => loadHistory());
ipcMain.handle('history:add', (_e, entry) => {
  const list = core.addHistoryEntry(loadHistory(), {
    date: new Date().toISOString(),
    count: Number(entry && entry.count) || 0,
    done: Number(entry && entry.done) || 0,
    failed: Number(entry && entry.failed) || 0,
    folder: String((entry && entry.folder) || '')
  }, 50);
  fs.mkdirSync(path.dirname(historyPath()), { recursive: true });
  storage.writeJsonAtomic(historyPath(), list);
  return list;
});
ipcMain.handle('app:openFolder', (_e, folder) => {
  if (folder && fs.existsSync(folder)) return shell.openPath(folder);
});

ipcMain.handle('ai:generate', async (_e, req) => {
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(Object.assign({}, raw.settings || {}, (req && req.settings) || {}));
  apiKeyManager.setMode(settings.apiKeyMode);
  const prompt = core.buildPrompt(settings, (req && (req.filename || req.fileType)) || '');
  const maxOverloadRetries = 2;
  let lastError;
  for (let attempt = 0; attempt <= maxOverloadRetries; attempt++) {
    const leasedKey = await apiKeyManager.acquire();
    const base = { apiKey: leasedKey.key, model: settings.geminiModel, prompt };
    try {
      /* Video (v0.5.8): Chromium in Electron cannot decode H.264, so frames
       * cannot be captured reliably — the clip itself goes to Gemini, which
       * supports video/mp4 and video/mov. Small clips inline (<15 MB keeps the
       * whole request under Google's 20 MB inline guidance); larger clips go
       * through the Files API. */
      let result;
      if (req && req.videoPath) {
        const ext = path.extname(String(req.videoPath)).toLowerCase();
        const mime = ext === '.mov' ? 'video/mov' : 'video/mp4';
        const videoStat = fs.statSync(req.videoPath);
        if (videoStat.size > MAX_VIDEO_BYTES) throw new Error('Video is too large. Maximum supported size is 512 MB.');
        const bytes = fs.readFileSync(req.videoPath);
        if (bytes.length <= 15 * 1024 * 1024) {
          result = await providers.geminiGenerate(Object.assign({}, base, {
            images: [{ base64: bytes.toString('base64'), mime }]
          }));
        } else {
          const uploaded = await providers.uploadToFilesApi({
            apiKey: leasedKey.key, bytes, mime, displayName: path.basename(String(req.videoPath)), requestTimeoutMs: 120000
          });
          result = await providers.geminiGenerate(Object.assign({}, base, {
            fileUri: uploaded.uri, fileMime: uploaded.mimeType
          }));
        }
      } else {
        result = await providers.geminiGenerate(Object.assign({}, base, {
          imageBase64: req.imageBase64,
          images: Array.isArray(req.images) ? req.images : undefined,
          mimeType: req.mimeType || 'image/jpeg'
        }));
      }
      apiKeyManager.release(leasedKey, null, true);
      return result;
    } catch (error) {
      lastError = error;
      apiKeyManager.release(leasedKey, error, false);
      const isTemporaryOverload = Number(error && error.status) === 503 ||
        /high demand|overloaded|temporarily unavailable|service unavailable/i.test(String(error && error.message || ''));
      if (!isTemporaryOverload || attempt >= maxOverloadRetries) throw error;
      // The failed project's keys are now cooling down. The next acquire()
      // selects another healthy project when available; at most two retries.
      await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  throw lastError || new Error('Gemini generation failed.');
});

/* CSV export (v0.5.3): only ticked marketplaces, only when Export is run,
 * written into a "CSV" subfolder of the output (or chosen) folder.
 * No marketplace ticked -> error message, and no folder is created. */
ipcMain.handle('export:csv', async (_e, req) => {
  const files = (req && req.files) || [];
  if (!files.length) return { saved: false, error: csvLib.NO_MARKET_MSG, paths: [] };
  let baseDir = (req && req.baseDir) || '';
  if (!req || req.askWhere !== false) {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose folder — CSV files go into a CSV subfolder inside it',
      defaultPath: baseDir || undefined,
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths.length) return { saved: false, paths: [] };
    baseDir = r.filePaths[0];
  }
  return csvLib.writeCsvExports(baseDir, files);
});

ipcMain.handle('project:save', async (_e, req) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save project',
    defaultPath: 'microstock-meta-project.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { saved: false };
  fs.writeFileSync(r.filePath, JSON.stringify(req.project, null, 2), 'utf8');
  return { saved: true, path: r.filePath };
});

ipcMain.handle('project:load', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Load project',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePaths.length) return null;
  return JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
});

/* Auto Backup (v0.5.8): renderer sends project state every 30s when dirty,
 * after batches, and on close. Snapshots live in userData/backups, rotated.
 * The API key is never part of a backup (stripped in lib/backup). */
function backupDir() { return path.join(app.getPath('userData'), 'backups'); }
ipcMain.handle('backup:save', (_e, project) => {
  try { return backupLib.writeBackup(backupDir(), project); }
  catch (e) { return { saved: false, error: String((e && e.message) || e) }; }
});
ipcMain.on('backup:saveSync', (e, project) => {
  try { e.returnValue = backupLib.writeBackup(backupDir(), project); }
  catch (_) { e.returnValue = { saved: false }; }
});
ipcMain.handle('backup:get', () => {
  const latest = backupLib.readLatestBackup(backupDir());
  if (!latest) return null;
  if (!backupLib.shouldOfferRestore(latest, backupLib.readDismissed(backupDir()), 0)) return null;
  return { payload: latest.payload, fingerprint: latest.fingerprint };
});
ipcMain.handle('backup:discard', (_e, fp) => {
  backupLib.dismissBackup(backupDir(), fp);
  return { discarded: true };
});

ipcMain.handle('embed:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose output folder for embedded copies',
    properties: ['openDirectory', 'createDirectory']
  });
  return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
});

ipcMain.handle('embed:run', async (e, req) => {
  const items = Array.isArray(req && req.items) ? req.items : [];
  const settings = core.sanitizeSettings(loadSettingsRaw().settings);
  const opts = {
    outDir: req.outDir || '',
    overwrite: !!req.overwrite,
    inPlace: !!req.inPlace,
    backup: req.backup !== false,
    gsPath: epsLib.findGhostscript(),
    epsCreateJpg: settings.epsCreateJpg !== false,
    epsJpgScale: settings.epsJpgScale,
    epsCreatePng: !!settings.epsCreatePng,
    epsPngScale: settings.epsPngScale
  };
  const summary = { total: items.length, ok: 0, failed: 0, skipped: 0, results: [] };
  for (const item of items) {
    const r = await embed.embedOne(item, opts);
    if (r.ok) summary.ok++;
    else if (r.skipped) summary.skipped++;
    else summary.failed++;
    const result = Object.assign({ id: item.id, filename: item.filename }, r);
    summary.results.push(result);
    if (!e.sender.isDestroyed()) e.sender.send('embed:progress', result);
  }
  // v0.5.3: Embed creates NO csv file. Category lives only in CSV, and
  // CSVs are written only on Export (ticked marketplaces, CSV/ folder).
  return summary;
});

ipcMain.handle('app:openExternal', (_e, url) => {
  if (/^https:\/\//.test(String(url))) return shell.openExternal(url);
});

/* Rename Files: plan in core (sanitize/collision/pair-sync), execute in
 * lib/rename.js — in place only, same folder, never overwrites, never
 * re-saves/re-embeds/copies a file.
 * After renaming output files, CSV files that already exist from a
 * previous Export (<output>/CSV/<agency>.csv, or a legacy shutterstock.csv)
 * are refreshed so Filename rows match; rename never creates a CSV. */
ipcMain.handle('files:rename', async (_e, req) => {
  const items = Array.isArray(req && req.items) ? req.items : [];
  const options = (req && req.options) || {};
  const plans = core.planRenames(items, options, p => fs.existsSync(p));
  // In place only: existing files are renamed where they are (fs.renameSync).
  // No re-embed, no copies, no new folders are created by rename.
  const { results, renamedOutputDirs } = renameLib.executeRenamePlans(plans);
  for (const result of results) {
    const item = items.find(i => i.id === result.id) || {};
    // keep the item copy in sync for CSV regeneration below
    for (const r of result.renames) {
      if (r.kind === 'original') { item.path = r.to; item.filename = path.basename(r.to); }
      if (r.kind === 'preview') item.previewPath = r.to;
      if (r.kind === 'output') {
        if (item.embedPath === r.from) item.embedPath = r.to;
        if (item.epsPath === r.from) item.epsPath = r.to;
        item.extraPaths = (item.extraPaths || []).map(p => (p === r.from ? r.to : p));
      }
    }
  }
  const csvs = csvLib.updateExistingCsvs(renamedOutputDirs, items,
    core.sanitizeSettings(loadSettingsRaw().settings));
  return { results, updatedCsvs: csvs };
});

/* ---------- Auto-update via GitHub Releases ----------
 * electron-updater + NSIS installer. Settings, API key and history live in
 * userData (appId/productName unchanged), so they survive every update.
 * The renderer only ever sees friendly English status events. */
let autoUpdater = null;
let updateState = { status: 'idle', version: app.getVersion(), newVersion: '', percent: 0, message: '' };

function sendUpdate(patch) {
  updateState = Object.assign({}, updateState, patch);
  updateState.ui = updaterLib.updateBannerState(updateState.status, false);
  if (win && !win.isDestroyed()) win.webContents.send('update:event', updateState);
  return updateState;
}

function getAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
  } catch (_) { return null; }
  autoUpdater.autoDownload = false;          // user clicks Download
  autoUpdater.autoInstallOnAppQuit = true;   // downloaded update installs on quit too
  autoUpdater.allowDowngrade = false;
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking', message: 'Checking for updates…' }));
  autoUpdater.on('update-available', info => sendUpdate({
    status: 'available', newVersion: info.version, percent: 0,
    message: 'Version ' + info.version + ' is available.'
  }));
  autoUpdater.on('update-not-available', () => sendUpdate({
    status: 'uptodate', message: 'You are using the latest version (v' + app.getVersion() + ').'
  }));
  autoUpdater.on('download-progress', p => sendUpdate({
    status: 'downloading', percent: Math.round(p.percent || 0),
    message: 'Downloading update… ' + Math.round(p.percent || 0) + '% (' +
      updaterLib.formatBytes(p.transferred) + ' of ' + updaterLib.formatBytes(p.total) + ')'
  }));
  autoUpdater.on('update-downloaded', info => sendUpdate({
    status: 'downloaded', newVersion: info.version, percent: 100,
    message: 'Version ' + info.version + ' is ready. Restart to update.'
  }));
  autoUpdater.on('error', err => sendUpdate({ status: 'error', message: updaterLib.friendlyUpdateError(err) }));
  return autoUpdater;
}

function updateSupport() {
  // Only the installed Windows build uses the dedicated Mamun update feed.
  // electron-builder writes the matching GitHub provider into app-update.yml.
  return updaterLib.updateSupport({
    isPackaged: app.isPackaged,
    platform: process.platform,
    isPortable: !!process.env.PORTABLE_EXECUTABLE_DIR
  });
}

async function checkForUpdates(silent) {
  const support = updateSupport();
  if (!support.supported) {
    if (!silent) sendUpdate({ status: 'unsupported', message: support.reason });
    return updateState;
  }
  const updater = getAutoUpdater();
  if (!updater) {
    if (!silent) sendUpdate({ status: 'error', message: 'Update check failed. Please try again later.' });
    return updateState;
  }
  try {
    await updater.checkForUpdates();
  } catch (err) {
    // Silent startup check: stay quiet unless an update was found.
    if (!silent) sendUpdate({ status: 'error', message: updaterLib.friendlyUpdateError(err) });
    else if (updateState.status === 'checking') updateState = Object.assign({}, updateState, { status: 'idle', message: '' });
  }
  return updateState;
}

ipcMain.handle('update:info', () => Object.assign({}, updateState, { supported: updateSupport().supported }));
ipcMain.handle('update:check', () => checkForUpdates(false));
ipcMain.handle('update:download', async () => {
  const updater = getAutoUpdater();
  if (!updater || updateState.status !== 'available') return updateState;
  sendUpdate({ status: 'downloading', percent: 0, message: 'Downloading update…' });
  try { await updater.downloadUpdate(); }
  catch (err) { sendUpdate({ status: 'error', message: updaterLib.friendlyUpdateError(err) }); }
  return updateState;
});
ipcMain.handle('update:install', () => {
  const updater = getAutoUpdater();
  if (updater && updateState.status === 'downloaded') {
    // isSilent=false shows the installer; forceRunAfter restarts the app.
    setImmediate(() => updater.quitAndInstall(false, true));
  }
  return updateState;
});
