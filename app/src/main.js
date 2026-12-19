'use strict';
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, nativeImage, Notification } = require('electron');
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
const zipLib = require('./lib/zip');
const watchLib = require('./lib/watch');
const authLib = require('./lib/auth');
const os = require('os');
const { pathToFileURL } = require('url');
const crypto = require('crypto');

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.eps', '.ai', '.tif', '.tiff', '.mp4', '.mov'];
const VIDEO_EXTS = ['.mp4', '.mov'];
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.eps': 'image/jpeg', '.ai': 'image/jpeg', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

let win = null;

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }

function loadSettingsRaw() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch (_) { return {}; }
}

/* Secrets (Gemini key, account token) share one storage scheme:
 * safeStorage-encrypted when available, base64 otherwise (flagged). */
function encryptSecret(plain) {
  if (safeStorage.isEncryptionAvailable()) {
    return { enc: safeStorage.encryptString(plain).toString('base64'), encrypted: true };
  }
  return { enc: Buffer.from(plain, 'utf8').toString('base64'), encrypted: false };
}
function decryptSecret(enc, encrypted) {
  if (!enc) return '';
  try {
    if (encrypted && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    }
    return Buffer.from(enc, 'base64').toString('utf8');
  } catch (_) { return ''; }
}
function decryptKey(raw) {
  if (!raw || !raw.apiKeyEnc) return '';
  return decryptSecret(raw.apiKeyEnc, raw.keyEncrypted);
}

/* v0.8.2 Gemini multi-key vault. API keys are encrypted individually with
 * Electron safeStorage and never returned to the renderer. */
function decryptGeminiKeys(raw) {
  const list = Array.isArray(raw && raw.geminiApiKeys) ? raw.geminiApiKeys : [];
  return list.map(k => ({
    id: String(k.id || ''), key: decryptSecret(k.enc, k.encrypted),
    last4: String(k.last4 || ''), successCount: Number(k.successCount) || 0,
    failureCount: Number(k.failureCount) || 0, status: String(k.status || 'Ready'),
    lastError: String(k.lastError || '')
  })).filter(k => k.key);
}
function publicGeminiKeys(raw) {
  return decryptGeminiKeys(raw).map(k => ({ id:k.id, masked:'••••••••'+k.last4,
    successCount:k.successCount, failureCount:k.failureCount, status:k.status, lastError:k.lastError }));
}
function persistKeyStats(id, patch) {
  const raw=loadSettingsRaw();
  const list=Array.isArray(raw.geminiApiKeys)?raw.geminiApiKeys:[];
  const item=list.find(k=>k.id===id);
  if(item){
    if(patch.successDelta)item.successCount=(Number(item.successCount)||0)+patch.successDelta;
    if(patch.failureDelta)item.failureCount=(Number(item.failureCount)||0)+patch.failureDelta;
    const next=Object.assign({},patch);delete next.successDelta;delete next.failureDelta;
    Object.assign(item,next);raw.geminiApiKeys=list;writeSettingsRaw(raw);
  }
}
let geminiKeyCursor=0;
function geminiKeyPool(raw) {
  const list=decryptGeminiKeys(raw);
  const legacy=decryptKey(raw);
  if(legacy && !list.some(k=>k.key===legacy)) list.unshift({id:'legacy',key:legacy,last4:legacy.slice(-4),successCount:0,failureCount:0,status:'Legacy'});
  return list;
}
async function callGeminiWithRotation(prompt, req, settings, raw) {
  const keys=geminiKeyPool(raw);
  if(!keys.length) throw new Error('No Gemini API key saved. Add one or more keys in Settings.');
  const start=geminiKeyCursor++ % keys.length;
  let lastError=null;
  for(let offset=0;offset<keys.length;offset++){
    const entry=keys[(start+offset)%keys.length];
    try {
      const result=await callGemini(prompt,req,settings,entry.key);
      if(entry.id!=='legacy') persistKeyStats(entry.id,{successDelta:1,status:'Ready',lastError:''});
      return result;
    } catch(e) {
      lastError=e;
      const status=Number(e && e.status)||0;
      if(entry.id!=='legacy') persistKeyStats(entry.id,{failureDelta:1,
        status:status===429?'Quota limited':([400,403].includes(status)?'Check key / project':'Error'),
        lastError:String(e.message||e).slice(0,180)});
      if(![400,403,429].includes(status)) throw e;
    }
  }
  throw lastError || new Error('All Gemini API keys failed. Check key status and project quotas.');
}
function writeSettingsRaw(raw) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(raw, null, 2));
}

function publicSettings() {
  const raw = loadSettingsRaw();
  const s = core.sanitizeSettings(raw.settings);
  const key = decryptKey(raw);
  const apiKeys = publicGeminiKeys(raw);
  return { settings: s, hasApiKey: !!key || apiKeys.length>0, keyMasked: key ? '••••••••' + key.slice(-4) : '', apiKeys, encryptionAvailable: safeStorage.isEncryptionAvailable() };
}

function saveSettings(payload) {
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(payload.settings);
  delete settings.apiKey;
  const oldServerUrl = core.effectiveServerUrl(core.sanitizeSettings(raw.settings).accountServerUrl);
  // Preserve account state (machine ID, encrypted token, user) across
  // ordinary settings saves; it lives beside settings in settings.json.
  const out = Object.assign({}, raw, {
    settings, apiKeyEnc: raw.apiKeyEnc || '', keyEncrypted: !!raw.keyEncrypted
  });
  if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
    const stored = encryptSecret(payload.apiKey.trim());
    out.apiKeyEnc = stored.enc;
    out.keyEncrypted = stored.encrypted;
  }
  if (payload.clearApiKey) { out.apiKeyEnc = ''; out.keyEncrypted = false; }
  if (core.effectiveServerUrl(settings.accountServerUrl) !== oldServerUrl) {
    // A token belongs to one server: changing the effective URL signs
    // this PC out (clearing Settings falls back to the built-in
    // default; with no default that removes the login requirement).
    out.authTokenEnc = ''; out.authTokenEncrypted = false;
    out.authUser = null; out.lastHeartbeatAt = '';
  }
  writeSettingsRaw(out);
  return publicSettings();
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

function createWindow() {
  win = new BrowserWindow({
    width: 1380, height: 900, minWidth: 980, minHeight: 640,
    title: 'Microstock Meta',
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
  applyWatchSettings();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { embed.closeEmbed(); stopWatcher(); });

ipcMain.handle('settings:get', () => publicSettings());
ipcMain.handle('settings:save', (_e, payload) => {
  const r = saveSettings(payload || {});
  applyWatchSettings();
  return r;
});

ipcMain.handle('keys:addBulk', (_e, text) => {
  const raw=loadSettingsRaw();
  const list=Array.isArray(raw.geminiApiKeys)?raw.geminiApiKeys:[];
  const existing=new Set(decryptGeminiKeys(raw).map(k=>k.key));
  const incoming=String(text||'').split(/[\r\n,;]+/).map(s=>s.trim()).filter(Boolean);
  let added=0, duplicates=0, invalid=0;
  for(const key of incoming){
    if(!/^AIza[\w-]{20,}$/.test(key)){invalid++;continue;}
    if(existing.has(key)){duplicates++;continue;}
    if(list.length + (decryptKey(raw) ? 1 : 0) >= 15) break;
    const stored=encryptSecret(key);
    list.push({id:crypto.randomUUID(),enc:stored.enc,encrypted:stored.encrypted,last4:key.slice(-4),successCount:0,failureCount:0,status:'Ready',lastError:''});
    existing.add(key);added++;
  }
  raw.geminiApiKeys=list;writeSettingsRaw(raw);
  return Object.assign(publicSettings(),{added,duplicates,invalid,limit:15});
});
ipcMain.handle('keys:remove', (_e,id) => {
  const raw=loadSettingsRaw();raw.geminiApiKeys=(Array.isArray(raw.geminiApiKeys)?raw.geminiApiKeys:[]).filter(k=>k.id!==String(id));writeSettingsRaw(raw);return publicSettings();
});
ipcMain.handle('keys:replace', (_e,req) => {
  const key=String(req&&req.apiKey||'').trim();
  if(!/^AIza[\w-]{20,}$/.test(key)) throw new Error('This does not look like a valid Gemini API key.');
  const raw=loadSettingsRaw();const list=Array.isArray(raw.geminiApiKeys)?raw.geminiApiKeys:[];
  const item=list.find(k=>k.id===String(req.id));if(!item)throw new Error('API key not found.');
  const stored=encryptSecret(key);Object.assign(item,{enc:stored.enc,encrypted:stored.encrypted,last4:key.slice(-4),successCount:0,failureCount:0,status:'Ready',lastError:''});
  raw.geminiApiKeys=list;writeSettingsRaw(raw);return publicSettings();
});
ipcMain.handle('keys:testAll', async () => {
  const raw=loadSettingsRaw();const list=decryptGeminiKeys(raw);const results=[];
  for(const entry of list){
    try{await providers.geminiGenerate({apiKey:entry.key,model:core.sanitizeSettings(raw.settings).geminiModel,prompt:'Return a JSON object with {"ok":true}. No other text.'});
      persistKeyStats(entry.id,{successDelta:1,status:'Ready',lastError:''});results.push({id:entry.id,ok:true});
    }catch(e){const status=Number(e&&e.status)||0;persistKeyStats(entry.id,{failureDelta:1,status:status===429?'Quota limited':'Error',lastError:String(e.message||e).slice(0,180)});results.push({id:entry.id,ok:false,error:String(e.message||e).slice(0,160)});}
  }
  return {results,apiKeys:publicGeminiKeys(loadSettingsRaw())};
});

/* ---------- Account login (v0.8.0, Sign Up v0.8.1) ----------
 * Optional: effective server URL = Settings -> Account / Login
 * "Account Server URL" when set, else core.DEFAULT_SERVER_URL.
 * While both are empty (shipped state) = no login, app works
 * exactly as before. Once a URL is effective, launch requires
 * sign-in (Login / Sign Up tabs; new sign-ups wait for approval
 * unless the server auto-approves); the token is stored encrypted with
 * safeStorage (same scheme as the Gemini key) and never sent to the
 * renderer. Machine ID is a UUID generated once and persisted in
 * settings.json so this PC stays one device on the server.
 * Offline grace: server unreachable at launch + stored token ->
 * allowed for 3 days from the last successful heartbeat/login,
 * unless the account expiry has passed (see Help). */
function ensureMachineId() {
  const raw = loadSettingsRaw();
  const id = core.ensureMachineId(raw.machineId, () => crypto.randomUUID());
  if (id !== raw.machineId) {
    raw.machineId = id;
    writeSettingsRaw(raw);
  }
  return id;
}
function authContext() {
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(raw.settings);
  const serverUrl = core.effectiveServerUrl(settings.accountServerUrl);
  return {
    raw,
    serverUrl,
    settingsServerUrl: settings.accountServerUrl,
    usingDefaultServer: !!serverUrl && !settings.accountServerUrl,
    required: !!serverUrl,
    token: decryptSecret(raw.authTokenEnc, raw.authTokenEncrypted),
    user: raw.authUser ? core.sanitizeAuthUser(raw.authUser) : null,
    lastHeartbeatAt: raw.lastHeartbeatAt || '',
    lastEmail: raw.lastEmail || ''
  };
}
function publicAuthState(ctx, extra) {
  return Object.assign({
    required: ctx.required,
    serverUrl: ctx.serverUrl,
    usingDefaultServer: !!ctx.usingDefaultServer,
    pending: false,
    loggedIn: !!ctx.token,
    user: ctx.user,
    lastEmail: ctx.lastEmail,
    ok: !ctx.required || !!ctx.token,
    offline: false,
    error: ''
  }, extra || {});
}
function storeAuth(token, user, email) {
  const raw = loadSettingsRaw();
  const stored = encryptSecret(token);
  raw.authTokenEnc = stored.enc;
  raw.authTokenEncrypted = stored.encrypted;
  raw.authUser = core.sanitizeAuthUser(user || { email });
  if (raw.authUser.email) raw.lastEmail = raw.authUser.email;
  raw.lastHeartbeatAt = new Date().toISOString();
  writeSettingsRaw(raw);
}
function clearAuth() {
  const raw = loadSettingsRaw();
  if (raw.authUser && raw.authUser.email) raw.lastEmail = raw.authUser.email;
  raw.authTokenEnc = ''; raw.authTokenEncrypted = false;
  raw.authUser = null; raw.lastHeartbeatAt = '';
  writeSettingsRaw(raw);
}

/* Launch verification: heartbeat when a token exists. Definitive
 * server rejections (disabled/expired/device limit/invalid token)
 * clear the token and require a fresh sign-in with a clear message;
 * an unreachable server falls back to the 3-day offline grace. */
async function verifyAuth() {
  const ctx = authContext();
  if (!ctx.required) return publicAuthState(ctx, { ok: true, loggedIn: false });
  if (!ctx.token) return publicAuthState(ctx, { ok: false, loggedIn: false });
  try {
    const r = await authLib.heartbeat({
      serverUrl: ctx.serverUrl, token: ctx.token, machineId: ensureMachineId()
    });
    const raw = loadSettingsRaw();
    if (r.user && (r.user.email || r.user.name || r.user.expiresAt)) {
      raw.authUser = Object.assign({}, ctx.user, r.user);
      if (!raw.authUser.email && ctx.user) raw.authUser.email = ctx.user.email;
      if (!raw.authUser.name && ctx.user) raw.authUser.name = ctx.user.name;
    }
    raw.lastHeartbeatAt = new Date().toISOString();
    writeSettingsRaw(raw);
    const fresh = authContext();
    if (core.isAccountExpired(fresh.user && fresh.user.expiresAt)) {
      clearAuth();
      return publicAuthState(authContext(), {
        ok: false, loggedIn: false,
        error: core.authErrorMessage({ code: 'account_expired' }, 'heartbeat')
      });
    }
    return publicAuthState(fresh, { ok: true, loggedIn: true });
  } catch (e) {
    if (e && e.code === 'network_error') {
      const grace = core.offlineGraceAllowed({
        hasToken: true,
        lastHeartbeatAt: ctx.lastHeartbeatAt,
        expiresAt: ctx.user && ctx.user.expiresAt
      });
      if (grace) {
        return publicAuthState(ctx, {
          ok: true, loggedIn: true, offline: true,
          error: 'Cannot reach the account server. You are working offline ' +
            '(allowed for up to 3 days from the last successful check).'
        });
      }
      return publicAuthState(ctx, {
        ok: false, loggedIn: true,
        error: core.authErrorMessage(e, 'heartbeat')
      });
    }
    const message = core.authErrorMessage(e, 'heartbeat');
    clearAuth();
    return publicAuthState(authContext(), {
      ok: false, loggedIn: false, error: message, code: (e && e.code) || ''
    });
  }
}
ipcMain.handle('auth:status', () => verifyAuth());
ipcMain.handle('auth:heartbeat', () => verifyAuth());
/* Store a fresh token (login or auto-approved sign-up) and return the
 * signed-in state; an already-expired account is signed back out. */
function completeAuth(token, user, email, context) {
  storeAuth(token, user, email);
  const fresh = authContext();
  if (core.isAccountExpired(fresh.user && fresh.user.expiresAt)) {
    clearAuth();
    return publicAuthState(authContext(), {
      ok: false, loggedIn: false,
      error: core.authErrorMessage({ code: 'account_expired' }, context)
    });
  }
  return publicAuthState(fresh, { ok: true, loggedIn: true });
}
ipcMain.handle('auth:login', async (_e, req) => {
  const ctx = authContext();
  if (!ctx.required) return publicAuthState(ctx, { ok: true, loggedIn: false });
  const email = String((req && req.email) || '').trim();
  const password = String((req && req.password) || '');
  if (!email || !password) {
    return publicAuthState(ctx, {
      ok: false, loggedIn: false, error: 'Please enter your email and password.'
    });
  }
  try {
    const r = await authLib.login({
      serverUrl: ctx.serverUrl, email, password,
      machineId: ensureMachineId(), deviceName: os.hostname()
    });
    return completeAuth(r.token, r.user, email, 'login');
  } catch (e) {
    return publicAuthState(authContext(), {
      ok: false, loggedIn: false,
      error: core.authErrorMessage(e, 'login'), code: (e && e.code) || ''
    });
  }
});
/* Sign Up (v0.8.1): pending approval -> {pending:true} and the
 * overlay switches to the Login tab with a success message;
 * auto-approved (token returned) -> signed in immediately. */
ipcMain.handle('auth:signup', async (_e, req) => {
  const ctx = authContext();
  if (!ctx.required) return publicAuthState(ctx, { ok: true, loggedIn: false });
  const name = String((req && req.name) || '').trim();
  const email = String((req && req.email) || '').trim();
  const password = String((req && req.password) || '');
  if (!name || !email || !password) {
    return publicAuthState(ctx, {
      ok: false, loggedIn: false,
      error: 'Please enter your name, email and password.'
    });
  }
  try {
    const r = await authLib.signup({
      serverUrl: ctx.serverUrl, name, email, password,
      machineId: ensureMachineId(), machineName: os.hostname()
    });
    if (r.pending) {
      const raw = loadSettingsRaw();
      raw.lastEmail = email;
      writeSettingsRaw(raw);
      return publicAuthState(authContext(), {
        ok: false, loggedIn: false, pending: true,
        message: 'Account created, waiting for approval. ' +
          'You can sign in after the administrator approves your account.'
      });
    }
    return completeAuth(r.token, r.user, email, 'signup');
  } catch (e) {
    return publicAuthState(authContext(), {
      ok: false, loggedIn: false,
      error: core.authErrorMessage(e, 'signup'), code: (e && e.code) || ''
    });
  }
});
ipcMain.handle('auth:logout', async () => {
  const ctx = authContext();
  if (ctx.required && ctx.token) {
    // Best effort: local sign-out always happens, even offline.
    try {
      await authLib.logout({
        serverUrl: ctx.serverUrl, token: ctx.token, machineId: ensureMachineId()
      });
    } catch (_) { /* server unreachable: token is still cleared locally */ }
  }
  clearAuth();
  const fresh = authContext();
  return publicAuthState(fresh, { ok: !fresh.required, loggedIn: false });
});
/* Usage counting: renderer aggregates successful generations per
 * batch (debounced) and sends one count; main forwards it. No login
 * configured / not signed in -> silently skipped. */
ipcMain.handle('auth:usage', async (_e, req) => {
  const ctx = authContext();
  const count = Math.max(0, Math.min(100000, Math.round(Number(req && req.count) || 0)));
  if (!ctx.required || !ctx.token || !count) return { ok: true, skipped: true };
  try {
    return await authLib.reportUsage({ serverUrl: ctx.serverUrl, token: ctx.token, count });
  } catch (e) {
    return {
      ok: false,
      code: (e && e.code) || '',
      error: core.authErrorMessage(e, 'heartbeat')
    };
  }
});
/* Generation guard (defence in depth behind the login overlay):
 * when login is required, generation needs a stored token that is
 * unexpired and was verified within the offline-grace window
 * (launch heartbeat / login refresh that timestamp). */
function assertCanGenerate() {
  const ctx = authContext();
  if (!ctx.required) return;
  if (!ctx.token) throw new Error('Please sign in to continue.');
  if (core.isAccountExpired(ctx.user && ctx.user.expiresAt)) {
    throw new Error(core.authErrorMessage({ code: 'account_expired' }, 'heartbeat'));
  }
  if (!core.offlineGraceAllowed({
    hasToken: true, lastHeartbeatAt: ctx.lastHeartbeatAt,
    expiresAt: ctx.user && ctx.user.expiresAt
  })) {
    throw new Error('Please sign in to continue. Your account could not be verified.');
  }
}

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
  fs.writeFileSync(historyPath(), JSON.stringify(list, null, 2));
  return list;
});
ipcMain.handle('app:openFolder', (_e, folder) => {
  if (folder && fs.existsSync(folder)) return shell.openPath(folder);
});

async function callGemini(prompt, req, settings, apiKey) {
  const base = { apiKey, model: settings.geminiModel, prompt };
  /* Video (v0.5.8): Chromium in Electron cannot decode H.264, so frames
   * cannot be captured reliably — the clip itself goes to Gemini, which
   * supports video/mp4 and video/mov. Small clips inline (<15 MB keeps the
   * whole request under Google's 20 MB inline guidance); larger clips go
   * through the Files API. */
  if (req && req.videoPath) {
    const ext = path.extname(String(req.videoPath)).toLowerCase();
    const mime = ext === '.mov' ? 'video/mov' : 'video/mp4';
    const bytes = fs.readFileSync(req.videoPath);
    if (bytes.length <= 15 * 1024 * 1024) {
      return providers.geminiGenerate(Object.assign({}, base, {
        images: [{ base64: bytes.toString('base64'), mime }]
      }));
    }
    const uploaded = await providers.uploadToFilesApi({
      apiKey, bytes, mime, displayName: path.basename(String(req.videoPath))
    });
    return providers.geminiGenerate(Object.assign({}, base, {
      fileUri: uploaded.uri, fileMime: uploaded.mimeType
    }));
  }
  return providers.geminiGenerate(Object.assign({}, base, {
    imageBase64: req.imageBase64,
    images: Array.isArray(req.images) ? req.images : undefined,
    mimeType: req.mimeType || 'image/jpeg'
  }));
}

ipcMain.handle('ai:generate', async (_e, req) => {
  assertCanGenerate();
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(Object.assign({}, raw.settings || {}, (req && req.settings) || {}));
  const prompt = core.buildPrompt(settings, (req && (req.filename || req.fileType)) || '');
  return callGeminiWithRotation(prompt, req || {}, settings, raw);
});

/* Reverse Prompt Generator (v0.7.0): image -> 60-70 word AI prompt. */
ipcMain.handle('ai:reversePrompt', async (_e, req) => {
  assertCanGenerate();
  const raw = loadSettingsRaw();
  const settings = core.sanitizeSettings(raw.settings);
  const text = await callGeminiWithRotation(core.buildReversePrompt(), req || {}, settings, raw);
  return core.cleanReversePrompt(text);
});

/* Watch Folder (v0.7.0) */
let watcher = null;
let watchState = { enabled: false, folder: '', active: false };
function sendWatchStatus() {
  if (win && !win.isDestroyed()) win.webContents.send('watch:status', watchState);
  return watchState;
}
function stopWatcher() {
  if (watcher) { watcher.close(); watcher = null; }
}
function applyWatchSettings() {
  const settings = core.sanitizeSettings(loadSettingsRaw().settings);
  const folder = String(settings.watchFolder || '');
  const enabled = !!settings.watchFolderEnabled && !!folder;
  if (watcher && watcher.folder === folder && enabled) {
    watchState = { enabled, folder, active: watcher.active };
    return sendWatchStatus();
  }
  stopWatcher();
  if (enabled && fs.existsSync(folder)) {
    watcher = watchLib.createWatcher(folder, paths => {
      if (win && !win.isDestroyed()) win.webContents.send('watch:files', paths);
    });
    watchState = { enabled, folder, active: watcher.active };
  } else {
    watchState = { enabled, folder, active: false };
  }
  return sendWatchStatus();
}
ipcMain.handle('watch:status', () => watchState);
ipcMain.handle('watch:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose Watch Folder — new files here are added and generated automatically',
    properties: ['openDirectory', 'createDirectory']
  });
  return r.canceled || !r.filePaths.length ? '' : r.filePaths[0];
});

/* One-Click Upload Pack (v0.7.0): one ZIP per ticked marketplace with the
 * embedded copies + that site's CSV in a CSV/ folder inside the ZIP. */
ipcMain.handle('pack:create', async (_e, req) => {
  const packs = Array.isArray(req && req.packs) ? req.packs : [];
  if (!packs.length) return { saved: false, error: 'No marketplace selected — tick at least one in Settings → CSV Export.', results: [] };
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose folder for upload pack ZIP file(s)',
    defaultPath: (req && req.baseDir) || undefined,
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths.length) return { saved: false, results: [] };
  const dir = r.filePaths[0];
  const results = [];
  for (const pack of packs) {
    const agency = String(pack.agency || 'general');
    try {
      if (agency === 'depositphotos') {
        // Depositphotos vectors: one ZIP per design (EPS/AI + JPG pair)
        // in a Depositphotos/ subfolder, not one big pack ZIP (v0.7.1).
        const r = zipLib.buildDepositphotosZips({ items: pack.items || [], outDir: dir, csv: pack.csv });
        results.push(Object.assign({ agency, path: r.folder }, r,
          { missing: (r.missing || []).map(m => m.filename + ' (' + m.reason + ')') }));
      } else {
        const outPath = path.join(dir, 'microstock-' + agency + '-pack.zip');
        results.push(Object.assign({ agency }, zipLib.buildUploadPack({
          agency, csv: pack.csv, items: pack.items || [], outPath
        })));
      }
    } catch (e) {
      results.push({ agency, saved: false, error: String((e && e.message) || e), missing: [] });
    }
  }
  return { saved: results.some(x => x.saved), folder: dir, results };
});

/* Depositphotos ZIPs (v0.7.1): dedicated action — one ZIP per EPS/AI design
 * containing the embedded vector + JPG pair, in a Depositphotos/ subfolder
 * of the chosen folder, plus depositphotos.csv. */
ipcMain.handle('pack:depositphotos', async (_e, req) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose folder — Depositphotos ZIPs go into a Depositphotos subfolder inside it',
    defaultPath: (req && req.baseDir) || undefined,
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths.length) return { saved: false, zips: [], missing: [] };
  try {
    return zipLib.buildDepositphotosZips({
      items: (req && req.items) || [], outDir: r.filePaths[0], csv: req && req.csv
    });
  } catch (e) {
    return { saved: false, zips: [], missing: [], error: String((e && e.message) || e) };
  }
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

/* Batch-complete PC notification with sound (v0.5.9). */
ipcMain.handle('notify:batchComplete', (_e, req) => {
  try {
    if (!Notification.isSupported()) return { shown: false };
    const n = new Notification({
      title: String((req && req.title) || 'Microstock Meta'),
      body: String((req && req.body) || ''),
      silent: !(req && req.sound)
    });
    n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
    n.show();
    return { shown: true };
  } catch (_) { return { shown: false }; }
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
    epsPngScale: settings.epsPngScale,
    fiveStarRating: settings.addFiveStarRating !== false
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
    releaseNotes: info.releaseNotes || '',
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
