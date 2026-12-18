'use strict';
/* global MetaCore */
const $ = id => document.getElementById(id);
const state = {
  items: [],
  settings: Object.assign({}, MetaCore.DEFAULTS),
  hasApiKey: false,
  control: { paused: false, stopped: false },
  running: false,
  nextId: 1,
  auth: null,
  authBusy: false,
  lastBatchReport: null
};

function toast(msg, ms) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), ms || 4200);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function cleanErr(m) { return String(m == null ? '' : m).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''); }
function keywordsText(item) { return Array.isArray(item.keywords) ? item.keywords.join(', ') : (item.keywords || ''); }
function setKeywordsFromText(item, text) {
  item.keywords = String(text || '').split(',').map(s => s.trim()).filter(Boolean);
}

/* ---------- account / student license ---------- */
function authMessage(message, isError) {
  const el = $('authMessage'); if (!el) return;
  el.textContent = message || ''; el.className = isError ? 'auth-message error-text' : 'auth-message hint';
}
function renderAccountState(auth) {
  state.auth = auth || null;
  const status = $('accountStatus'), logout = $('btnAccountLogout');
  if (status) { status.textContent = auth && auth.required ? (auth.loggedIn ? 'Account: ' + ((auth.user && auth.user.email) || 'Signed in') + (auth.offline ? ' · Offline' : '') : 'Account: Sign in required') : 'Account: Local mode'; status.className = 'account-status ' + (auth && auth.loggedIn ? 'ok' : ''); }
  if (logout) logout.classList.toggle('hidden', !(auth && auth.required && auth.loggedIn));
}
function showAuthGate(message, isError) { $('authGate').classList.remove('hidden'); authMessage(message || 'Sign in or create a student account. Admin approval is required before use.', !!isError); }
function hideAuthGate() { $('authGate').classList.add('hidden'); }
function setAuthMode(mode) {
  const signup = mode === 'signup'; $('authNameWrap').classList.toggle('hidden', !signup);
  $('authSubmit').textContent = signup ? 'Create Account' : 'Sign In';
  $('authModeLogin').classList.toggle('active', !signup); $('authModeSignup').classList.toggle('active', signup);
  $('authPassword').autocomplete = signup ? 'new-password' : 'current-password';
  authMessage(signup ? 'Create your account. It will remain pending until the administrator approves it.' : 'Sign in with your approved student account.');
}
async function refreshAuthStatus() {
  try { const auth = await window.api.authStatus(); renderAccountState(auth);
    if (auth.required && !auth.ok) showAuthGate(auth.error || 'Your account needs approval or sign-in.'); else hideAuthGate(); return auth;
  } catch (e) { const auth = { required: true, ok: false, loggedIn: false, error: cleanErr(e.message) }; renderAccountState(auth); showAuthGate('Could not verify account status: ' + auth.error, true); return auth; }
}
async function submitAuth() {
  if (state.authBusy) return;
  const signup = !$('authNameWrap').classList.contains('hidden');
  const req = { email: $('authEmail').value.trim(), password: $('authPassword').value };
  if (signup) req.name = $('authName').value.trim();
  if (!req.email || !req.password || (signup && !req.name)) { authMessage(signup ? 'Enter your name, email and password.' : 'Enter your email and password.', true); return; }
  state.authBusy = true; $('authSubmit').disabled = true; authMessage(signup ? 'Creating account…' : 'Signing in…');
  try { const result = signup ? await window.api.authSignup(req) : await window.api.authLogin(req); renderAccountState(result);
    if (result.pending) authMessage(result.message || 'Registration submitted. Wait for administrator approval, then sign in.', false);
    else if (result.ok && result.loggedIn) { hideAuthGate(); toast('Account verified'); }
    else authMessage(result.error || 'Account could not be verified.', true);
  } catch (e) { authMessage(cleanErr(e.message), true); }
  finally { state.authBusy = false; $('authSubmit').disabled = false; }
}
async function logoutAccount() {
  if (!confirm('Sign out of this student account on this device?')) return;
  try { const r = await window.api.authLogout(); renderAccountState(r); showAuthGate('You have signed out. Sign in again to continue.'); }
  catch (e) { toast('Sign out failed: ' + cleanErr(e.message), 7000); }
}

/* ---------- settings ---------- */
async function loadSettings() {
  let r;
  try { r = await window.api.getSettings(); }
  catch (_) { r = { settings: {}, hasApiKey: false, keyMasked: '', encryptionAvailable: false }; }
  state.settings = MetaCore.sanitizeSettings(r.settings);
  state.hasApiKey = r.hasApiKey;
  $('setAccountServerUrl').value = state.settings.accountServerUrl || '';
  $('setGeminiModel').value = state.settings.geminiModel;
  $('setConcurrency').value = MetaCore.clampConcurrency(state.settings.concurrency);
  $('setRpm').value = MetaCore.clampRequestsPerMinute(state.settings.requestsPerMinute);
  $('setApiKeyMode').value = state.settings.apiKeyMode || 'balanced';
  $('setFreeTierSafeMode').checked = state.settings.freeTierSafeMode !== false;
  await renderApiKeys(r.apiKeys || []);
  const st = state.settings;
  $('setTitleMode').value = st.titleLengthMode || 'fixed';
  $('setTitleLength').value = st.titleLength;
  $('setDescLength').value = st.descriptionLength;
  $('setKeywordCount').value = st.keywordCount;
  $('setKeywordFormat').value = st.keywordFormat || 'auto';
  $('setPeriodTitle').checked = st.periodTitle !== false;
  $('setPeriodDesc').checked = st.periodDescription !== false;
  $('setEnableSsCat').checked = st.enableShutterstockCategories !== false;
  $('setEnableAdobeCat').checked = st.enableAdobeCategories !== false;
  $('setPositive').value = st.positiveKeywords || '';
  $('setPositiveScope').value = st.positiveScope || 'keywords';
  $('setNegative').value = st.negativeKeywords || '';
  $('setCustom').value = st.customInstructions || '';
  $('setBanned').value = st.bannedWords || '';
  $('setPromptJpg').value = st.customPromptJpg || '';
  $('setPromptPng').value = st.customPromptPng || '';
  $('setPromptVector').value = st.customPromptVector || '';
  $('setPromptVideo').value = st.customPromptVideo || '';
  $('setCsvAskWhere').checked = st.csvAskWhere !== false;
  renderMarketplaceToggles();
  $('setEpsJpg').checked = st.epsCreateJpg !== false;
  $('setEpsJpgScale').value = String(st.epsJpgScale || 1);
  $('setEpsPng').checked = !!st.epsCreatePng;
  $('setEpsPngScale').value = String(st.epsPngScale || 1);
  $('setDarkMode').checked = st.darkMode !== false;
  $('setNotifications').checked = st.desktopNotifications !== false;
  applyTheme(); updateSliderLabels(); renderExportButtons(); refreshEpsStatus();
  $('setAutoEmbed').checked = !!state.settings.autoEmbed;
  $('setEmbedBackup').checked = state.settings.embedBackup !== false;
  $('chkEmbedOverwrite').checked = !!state.settings.embedOverwrite;
  updateEmbedFolderLabel();
  $('keyState').textContent = (r.apiKeyCount || 0) + ' key(s) saved' + (r.encryptionAvailable ? ' · encrypted' : ' · secure encryption unavailable');
  updateGeminiPill();
}
function collectSettings() {
  return {
    accountServerUrl: $('setAccountServerUrl').value.trim(),
    geminiModel: $('setGeminiModel').value.trim() || MetaCore.DEFAULTS.geminiModel,
    concurrency: MetaCore.clampConcurrency($('setConcurrency').value),
    requestsPerMinute: MetaCore.clampRequestsPerMinute($('setRpm').value),
    apiKeyMode: $('setApiKeyMode').value,
    freeTierSafeMode: $('setFreeTierSafeMode').checked,
    keywordCount: MetaCore.clampKeywordCount($('setKeywordCount').value),
    titleLengthMode: $('setTitleMode').value,
    titleLength: Number($('setTitleLength').value),
    descriptionLength: Number($('setDescLength').value),
    keywordFormat: $('setKeywordFormat').value,
    periodTitle: $('setPeriodTitle').checked,
    periodDescription: $('setPeriodDesc').checked,
    enableShutterstockCategories: $('setEnableSsCat').checked,
    enableAdobeCategories: $('setEnableAdobeCat').checked,
    positiveKeywords: $('setPositive').value,
    positiveScope: $('setPositiveScope').value,
    negativeKeywords: $('setNegative').value,
    customPromptJpg: $('setPromptJpg').value,
    customPromptPng: $('setPromptPng').value,
    customPromptVector: $('setPromptVector').value,
    customPromptVideo: $('setPromptVideo').value,
    csvAskWhere: $('setCsvAskWhere').checked,
    csvMarketplaces: collectMarketplaces(),
    epsCreateJpg: $('setEpsJpg').checked,
    epsJpgScale: Number($('setEpsJpgScale').value),
    epsCreatePng: $('setEpsPng').checked,
    epsPngScale: Number($('setEpsPngScale').value),
    darkMode: $('setDarkMode').checked,
    desktopNotifications: $('setNotifications').checked,
    customInstructions: $('setCustom').value,
    bannedWords: $('setBanned').value,
    seededBannedV1: true,
    embedOutputFolder: state.settings.embedOutputFolder || '',
    embedOverwrite: $('chkEmbedOverwrite').checked,
    embedBackup: $('setEmbedBackup').checked,
    autoEmbed: $('setAutoEmbed').checked
  };
}
async function saveSettings(extra) {
  const payload = Object.assign({ settings: collectSettings() }, extra || {});
  const r = await window.api.saveSettings(payload);
  state.settings = MetaCore.sanitizeSettings(r.settings);
  state.hasApiKey = r.hasApiKey;
  $('keyState').textContent = (r.apiKeyCount || 0) + ' key(s) saved';
  await renderApiKeys(r.apiKeys || []);
  updateGeminiPill();
  return r;
}

async function renderApiKeys(rows) {
  const list = $('apiKeyList');
  if (!list) return;
  const keys = rows || await window.api.getApiKeys();
  $('keyState').textContent = keys.length + ' key(s) saved';
  if (!keys.length) { list.innerHTML = '<span class="hint">No API keys saved yet.</span>'; return; }
  list.innerHTML = keys.map(k => `<div class="api-key-row" data-key-row="${esc(k.id)}"><span class="key-name">${esc(k.name || 'Gemini API Key')} <small class="hint">${esc(k.project || 'default project')}</small></span><span class="key-mask">${esc(k.masked)}</span><span class="api-key-status ${esc(k.status)}">${esc(k.status)} · ${Number(k.successes || 0)}/${Number(k.requests || 0)} ok</span><span class="row"><button class="mini-btn" data-test-key="${esc(k.id)}">Test</button><button class="mini-btn" data-remove-key="${esc(k.id)}">Remove</button></span></div>`).join('');
  list.querySelectorAll('[data-test-key]').forEach(btn => { btn.onclick = async () => {
    btn.disabled = true; btn.textContent = 'Testing…';
    try { await window.api.testApiKey(btn.dataset.testKey); toast('API key connection successful'); }
    catch (e) { toast('API key test failed: ' + cleanErr(e.message), 7000); }
    finally { await refreshApiKeys(); }
  }; });
  list.querySelectorAll('[data-remove-key]').forEach(btn => { btn.onclick = async () => {
    if (!confirm('Remove this saved API key?')) return;
    try { const r = await window.api.removeApiKey(btn.dataset.removeKey); await renderApiKeys(r.apiKeys || []); toast('API key removed'); }
    catch (e) { toast('Could not remove key: ' + cleanErr(e.message)); }
  }; });
}
async function refreshApiKeys() { await renderApiKeys(await window.api.getApiKeys()); }
async function importApiKeys() {
  const raw = $('bulkApiKeys').value;
  const entries = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((line, i) => {
    const sep = line.indexOf('|');
    const parts = line.split('|').map(x => x.trim());
    if (parts.length >= 3) return { project: parts[0] || 'default', name: parts[1] || ('Gemini Key ' + (i + 1)), key: parts.slice(2).join('|').trim() };
    return parts.length === 2 ? { name: parts[0], key: parts[1] } : { name: 'Gemini Key ' + (i + 1), key: line };
  }).filter(x => x.key);
  if (!entries.length) { toast('Paste at least one API key.'); return; }
  try {
    const r = await window.api.addApiKeys(entries);
    $('bulkApiKeys').value = '';
    $('apiKeyMessage').textContent = `${r.added} added · ${r.duplicates} duplicate/empty skipped`;
    await renderApiKeys(r.apiKeys || []);
    state.hasApiKey = !!r.hasApiKey; updateGeminiPill();
    toast(`${r.added} API key(s) imported`);
  } catch (e) { $('apiKeyMessage').textContent = cleanErr(e.message); toast('Import failed: ' + cleanErr(e.message), 8000); }
}
function updateGeminiPill() {
  const el = $('geminiStatus');
  if (state.hasApiKey) { el.textContent = 'Gemini: key saved ✓ (' + state.settings.geminiModel + ')'; el.className = 'pill ok'; }
  else { el.textContent = 'Gemini: no API key — add a free key in Settings'; el.className = 'pill warn'; }
}
function applyTheme() { document.body.classList.toggle('light', state.settings.darkMode === false); }
function updateSliderLabels() {
  $('titleLengthVal').textContent = $('setTitleLength').value;
  $('descLengthVal').textContent = $('setDescLength').value;
  $('keywordCountVal').textContent = $('setKeywordCount').value;
}
function renderMarketplaceToggles() {
  const m = state.settings.csvMarketplaces || {};
  $('marketplaceToggles').innerHTML = Object.keys(MetaCore.AGENCIES).map(k =>
    `<label class="check"><input type="checkbox" data-market="${k}" ${m[k] ? 'checked' : ''}> ${esc(MetaCore.AGENCIES[k].label)}</label>`).join('');
}
function collectMarketplaces() {
  const out = Object.assign({}, state.settings.csvMarketplaces);
  document.querySelectorAll('[data-market]').forEach(el => { out[el.dataset.market] = el.checked; });
  return out;
}
function renderExportButtons() {
  const m = state.settings.csvMarketplaces || {};
  $('exportButtons').innerHTML = Object.keys(MetaCore.AGENCIES)
    .filter(k => m[k])
    .map(k => `<button class="btn small" data-export="${k}">${esc(MetaCore.AGENCIES[k].label)}</button>`).join(' ');
  document.querySelectorAll('[data-export]').forEach(b => {
    b.onclick = () => exportMarkets([b.dataset.export]);
  });
  $('btnExportAll').onclick = () => exportMarkets(MetaCore.selectedCsvMarkets(collectMarketplaces()));
  document.querySelectorAll('.settings-nav button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.settings-nav button').forEach(x => x.classList.toggle('active', x === b));
      document.querySelectorAll('[data-panel]').forEach(p => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
      if (b.dataset.tab === 'eps') refreshEpsStatus();
    };
  });
  ['setTitleLength', 'setDescLength', 'setKeywordCount'].forEach(id => { $(id).oninput = updateSliderLabels; });
  $('setDarkMode').onchange = () => { state.settings.darkMode = $('setDarkMode').checked; applyTheme(); };
  $('linkGhostscript').onclick = e => { e.preventDefault(); window.api.openExternal('https://ghostscript.com/releases/gsdnld.html'); };
  $('btnHistory').onclick = async () => {
    $('historyModal').classList.remove('hidden');
    const list = await window.api.getHistory();
    $('historyList').innerHTML = list.length ? list.map(h => `
      <div class="history-row"><span>${esc(new Date(h.date).toLocaleString())} — ${h.count} file(s), done ${h.done}, failed ${h.failed}<br><span class="hint">${esc(h.folder || '')}</span></span>
      ${h.folder ? `<button class="btn small" data-open-folder="${esc(h.folder)}">Open folder</button>` : ''}</div>`).join('')
      : 'No batches yet.';
    document.querySelectorAll('[data-open-folder]').forEach(b => { b.onclick = () => window.api.openFolder(b.dataset.openFolder); });
  };
  $('btnCloseHistory').onclick = () => $('historyModal').classList.add('hidden');
}
async function refreshEpsStatus() {
  try {
    const r = await window.api.epsStatus();
    $('epsStatus').innerHTML = r.found
      ? '✓ Ghostscript found: ' + esc(r.path) + ' — EPS/AI previews and copies are ready.'
      : '✕ Ghostscript not found — EPS/AI files will not work. Install it from the link below (free), then restart the app.';
  } catch (_) { $('epsStatus').textContent = 'Could not check Ghostscript status.'; }
}
/* ---------- items ---------- */
async function addPaths(paths) {
  const existing = new Set(state.items.map(i => i.path));
  let added = 0;
  for (const entry of MetaCore.pairPaths(paths || [])) {
    const p = entry.path;
    if (!p || existing.has(p)) continue;
    try {
      // EPS/AI with same-name JPG/PNG preview: use the preview image directly
      // (no Ghostscript needed); EPS/AI alone renders via Ghostscript in main.
      const f = await window.api.readFile(entry.previewPath || p);
      f.path = p; f.filename = p.split(/[\\/]/).pop();
      let dataUrl = 'data:' + f.mime + ';base64,' + f.base64;
      let frames = [];
      if (f.isVideo) {
        // Thumbnail only: Electron's Chromium cannot decode H.264, so frame
        // capture may fail — the clip itself is sent to Gemini instead.
        try {
          frames = await captureVideoFrames(f.fileUrl, f.filename);
          dataUrl = frames[Math.floor(frames.length / 2)] || frames[0];
        } catch (_) { frames = []; dataUrl = videoPlaceholder(); }
      }
      state.items.push({
        id: state.nextId++, path: f.path, filename: f.filename, mime: f.mime,
        dataUrl, frames, isVideo: !!f.isVideo,
        status: 'pending', title: '', description: '', category: '', shutterstockCategories: [], keywords: [],
        provider: '', error: '', aiGenerated: false, selected: true,
        embedStatus: '', embedPath: '', embedError: '', extraPaths: [], epsPath: '', embedWarning: '', previewPath: entry.previewPath || '', isEps: /\.eps$/i.test(p), isAi: /\.ai$/i.test(p)
      });
      added++;
    } catch (e) { toast(cleanErr(e.message), 9000); }
  }
  if (added) toast(added + ' file(s) added');
  render();
}

function counts() {
  const c = { total: state.items.length, done: 0, error: 0, working: 0, pending: 0 };
  for (const i of state.items) c[i.status] = (c[i.status] || 0) + 1;
  return c;
}
function outputFolder() {
  if (state.settings.embedOutputFolder) return state.settings.embedOutputFolder;
  const withEmbed = state.items.find(i => i.embedPath);
  if (withEmbed) return withEmbed.embedPath.replace(/[\\/][^\\/]*$/, '');
  const first = state.items.find(i => i.path);
  return first ? first.path.replace(/[\\/][^\\/]*$/, '') + '/embedded' : '';
}
function renderCounts() {
  const c = counts();
  $('counts').textContent = c.total === 0
    ? 'No files yet — drag & drop JPG/PNG/WebP/EPS/AI/MP4/MOV files here, or use Add Files.'
    : `${c.total} file(s)`;
  $('stats').innerHTML = c.total
    ? `<span class="stat">Total <b>${c.total}</b></span>` +
      `<span class="stat ok">Successful <b>${c.done}</b></span>` +
      `<span class="stat bad">Failed <b>${c.error}</b></span>` +
      (c.working ? `<span class="stat">Working <b>${c.working}</b></span>` : '') +
      (c.pending ? `<span class="stat">Remaining <b>${c.pending}</b></span>` : '')
    : '';
  const folder = outputFolder();
  $('folderLine').textContent = c.total && folder ? '📁 Output folder: ' + folder : '';
  $('progressBar').style.width = c.total ? Math.round(((c.done + c.error) / c.total) * 100) + '%' : '0%';
  $('emptyState').style.display = c.total ? 'none' : 'block';
}
function badgeFor(item) {
  if (item.status === 'done') return '<span class="badge done">✓ Success</span>';
  if (item.status === 'error') return '<span class="badge error">✕ Failed</span>';
  if (item.status === 'working') return '<span class="badge working">Working…</span>';
  return '<span class="badge pending">Pending</span>';
}
function countLabel(text, max) {
  return MetaCore.wordCount(text) + ' words • ' + String(text || '').length + (max ? '/' + max : '') + ' chars';
}
/* Quality check + similar-design warnings (v0.5.4), shown on done cards. */
function qualityHtml(item, similar) {
  const hasMeta = item.title || item.description || (item.keywords || []).length;
  if (item.status !== 'done' && !hasMeta) return '';
  if (item.status === 'working') return '';
  const q = MetaCore.qualityCheck(item, state.settings);
  const sim = similar || [];
  if (q.ok && !sim.length) return '<div class="quality ok">✓ Quality check passed</div>';
  let html = '<div class="quality warn"><span class="quality-head">⚠ ' +
    (q.warnings.length ? q.warnings.length + ' quality warning' + (q.warnings.length > 1 ? 's' : '') : 'Check this design') + '</span><ul>';
  for (const w of q.warnings) html += '<li>' + esc(w) + '</li>';
  for (const s of sim) html += '<li>Similar to ' + esc(s.filename) + ' — sites may flag near-duplicates</li>';
  return html + '</ul></div>';
}
function refreshQuality() {
  const similar = MetaCore.findSimilarItems(state.items);
  document.querySelectorAll('#itemList .item').forEach(card => {
    const item = state.items.find(i => i.id === Number(card.dataset.id));
    const box = card.querySelector('[data-quality]');
    if (item && box) box.innerHTML = qualityHtml(item, similar[item.id]);
  });
}

function render() {
  renderCounts();
  const similar = MetaCore.findSimilarItems(state.items);
  const list = $('itemList');
  list.innerHTML = state.items.map(item => `
  <article class="item ${item.status}" data-id="${item.id}">
    <div class="thumb-wrap">
      <img class="thumb" src="${item.dataUrl}" alt="">
      <div class="filename">${esc(item.filename)}${(item.isEps || item.isAi) ? ' <span class="provider-tag">' + (item.isAi ? 'AI' : 'EPS') + (item.previewPath ? ' + JPG preview' : ' (Ghostscript preview)') + '</span>' : ''}${item.isVideo ? ' <span class="provider-tag">VIDEO</span>' : ''}</div>
      <label class="check"><input type="checkbox" data-act="select" ${item.selected ? 'checked' : ''}> Include in export</label>
      <label class="check"><input type="checkbox" data-act="ai" ${item.aiGenerated ? 'checked' : ''}> AI-generated</label>
    </div>
    <div>
      <div class="card-head">
        <span class="fname">${esc(item.filename)}</span>
        <span class="tools">${badgeFor(item)}
          <button class="btn small" data-act="regen" title="Regenerate this file">↻ Regenerate</button>
          <button class="btn small" data-act="moreKw" title="Generate more keywords">+ Keywords</button>
        </span>
      </div>
      <div class="fields">
        <div class="field"><label>Title <span class="counts-lbl" data-count="title">${countLabel(item.title, state.settings.titleLengthMode === 'auto' ? 200 : state.settings.titleLength)}</span>
          <span><button class="mini-btn" data-act="swap" title="Swap Title ↔ Description">⇄ Swap</button>
          <button class="mini-btn" data-act="copyTitle">Copy</button></span></label>
          <textarea data-field="title" rows="1" placeholder="Title">${esc(item.title)}</textarea></div>
        <div class="field wide"><label>Description <span class="counts-lbl" data-count="description">${countLabel(item.description, state.settings.descriptionLength)}</span>
          <button class="mini-btn" data-act="copyDesc">Copy</button></label>
          <textarea data-field="description" rows="2" placeholder="Description">${esc(item.description)}</textarea></div>
        <div class="field wide"><label>Keywords <span class="kw-count" data-count="keywords">${Array.isArray(item.keywords) ? item.keywords.length : 0} keywords</span>
          <button class="mini-btn" data-act="copyKw">Copy</button></label>
          <textarea data-field="keywords" rows="3" placeholder="keyword one, keyword two, …">${esc(keywordsText(item))}</textarea></div>
      </div>
      <div class="item-actions">
        ${item.provider ? `<span class="provider-tag">via ${esc(item.provider)}</span>` : ''}
        <button class="btn small" data-act="embed">💾 Embed</button>
        <button class="btn small ghost danger" data-act="remove">Remove</button>
      </div>
      <div data-quality>${qualityHtml(item, similar[item.id])}</div>
      ${item.error ? `<div class="error-text">${esc(item.error)}</div>` : ''}
      ${item.embedStatus === 'ok' ? `<div class="embed-status ok">✓ Embedded into file: ${esc(item.embedPath)}${item.embedWarning ? '<br>⚠ ' + esc(item.embedWarning) : ''}</div>` : ''}
      ${item.embedStatus === 'working' ? `<div class="embed-status">Embedding…</div>` : ''}
      ${item.embedStatus === 'error' ? `<div class="embed-status bad">✕ ${esc(item.embedError)}</div>` : ''}
    </div>
  </article>`).join('');
}

function findItem(el) {
  const card = el.closest('.item');
  return state.items.find(i => i.id === Number(card && card.dataset.id));
}

/* Video frames (v0.5.8): Chromium <video> decodes MP4/MOV; capture frames
 * at 25/50/75% as JPEGs for Gemini. No ffmpeg dependency. Some codecs
 * (e.g. HEVC in MOV) may not decode — then a clear error is shown. */
function captureVideoFrames(fileUrl, filename) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    const frames = [];
    let times = [];
    let idx = 0;
    const timer = setTimeout(() => fail(new Error('Could not read frames from ' + filename + ' — the video codec may not be supported. Try an H.264 MP4.')), 20000);
    function fail(e) { clearTimeout(timer); video.removeAttribute('src'); reject(e); }
    function grab() {
      try {
        const max = 1024;
        const scale = Math.min(1, max / Math.max(video.videoWidth || max, video.videoHeight || max));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((video.videoWidth || max) * scale));
        canvas.height = Math.max(1, Math.round((video.videoHeight || max) * scale));
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL('image/jpeg', 0.85));
      } catch (e) { return fail(e); }
      idx++;
      if (idx >= times.length) { clearTimeout(timer); video.removeAttribute('src'); resolve(frames); }
      else video.currentTime = times[idx];
    }
    video.addEventListener('error', () => fail(new Error('Could not open ' + filename + ' — the video codec may not be supported. Try an H.264 MP4.')), { once: true });
    video.addEventListener('loadedmetadata', () => {
      const d = video.duration;
      times = (Number.isFinite(d) && d > 0.4) ? [d * 0.25, d * 0.5, d * 0.75] : [0.1];
      video.currentTime = times[0];
    }, { once: true });
    video.addEventListener('seeked', grab);
    video.src = fileUrl;
  });
}

/* Resize/compress preview before sending to AI: max 1024px JPEG (saves quota, handles SVG/WebP). */
function videoPlaceholder() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">' +
    '<rect width="100%" height="100%" fill="#1b2440"/>' +
    '<text x="50%" y="46%" fill="#8ab4ff" font-size="44" text-anchor="middle">&#9654;</text>' +
    '<text x="50%" y="66%" fill="#c7d2fe" font-size="20" font-family="sans-serif" text-anchor="middle">VIDEO</text></svg>';
  return 'data:image/svg+xml;base64,' + btoa(svg);
}
function prepareImage(item) {
  if (item.isVideo) {
    // Main process reads the clip and sends it to Gemini (inline or Files API).
    return Promise.resolve({ videoPath: item.path, mime: item.mime, base64: '' });
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const max = 1024;
        const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
        const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        resolve({ base64: dataUrl.split(',')[1], mime: 'image/jpeg' });
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('Could not load image preview for ' + item.filename));
    img.src = item.dataUrl;
  });
}

async function generateItems(items) {
  if (state.running) { toast('A batch is already running'); return; }
  if (!items.length) { toast('No pending files. Add files first (or Regenerate a single item).'); return; }
  await saveSettings();
  const settings = collectSettings();
  if (!state.hasApiKey) {
    toast('No Gemini API key. Add a free key in Settings.');
    $('settingsModal').classList.remove('hidden');
    return;
  }
  state.running = true;
  state.control = { paused: false, stopped: false };
  $('btnGenerate').disabled = true;
  $('btnPause').disabled = false;
  $('btnPause').textContent = 'Pause';
  $('btnStop').disabled = false;

  const batchStartedAt = Date.now();
  const itemTiming = new Map();
  const prepared = new Map();
  // Serialize automatic embeds so concurrent generation workers never write
  // multiple files into the embedded folder at the same time.
  let autoEmbedQueue = Promise.resolve();
  async function providerCall(item) {
    if (!prepared.has(item.id)) prepared.set(item.id, await prepareImage(item));
    const img = prepared.get(item.id);
    try {
      return await window.api.generate({ settings, imageBase64: img.base64, images: img.images, videoPath: img.videoPath, mimeType: img.mime, filename: item.filename });
    } catch (e) {
      // IPC wraps errors; recover HTTP status (e.g. 429) from the message
      const m = /HTTP (\d{3})/.exec(String(e.message || ''));
      if (m) e.status = Number(m[1]);
      throw e;
    }
  }
  const providers = { gemini: item => providerCall(item) };
  try {
    await MetaCore.processBatch(items, providers, settings, state.control, {
      onItem: async item => {
        const timing = itemTiming.get(item.id) || {};
        if (item.status === 'working' && !timing.startedAt) timing.startedAt = Date.now();
        if ((item.status === 'done' || item.status === 'error') && !timing.finishedAt) timing.finishedAt = Date.now();
        itemTiming.set(item.id, timing);
        render();
        // Save each successful file as soon as its metadata generation ends.
        // The queue prevents concurrent workers from creating duplicate copies.
        if (item.status === 'done' && settings.autoEmbed) {
          autoEmbedQueue = autoEmbedQueue.then(() => embedItems([item]));
          await autoEmbedQueue;
        }
      },
      onProgress: () => renderCounts()
    });
    const batchFinishedAt = Date.now();
    state.lastBatchReport = {
      startedAt: batchStartedAt,
      finishedAt: batchFinishedAt,
      durationMs: batchFinishedAt - batchStartedAt,
      stopped: !!state.control.stopped,
      items: items.map(item => {
        const timing = itemTiming.get(item.id) || {};
        return {
          filename: item.filename,
          status: item.status === 'done' ? 'Success' : item.status === 'error' ? 'Failed' : 'Not completed',
          error: item.error || '',
          startedAt: timing.startedAt || null,
          finishedAt: timing.finishedAt || null,
          durationMs: timing.startedAt && timing.finishedAt ? timing.finishedAt - timing.startedAt : null
        };
      })
    };
    $('btnBatchReport').disabled = false;
    const c = counts();
    const batchDone = items.filter(i => i.status === 'done').length;
    if (batchDone && state.auth && state.auth.required && state.auth.loggedIn) {
      try { await window.api.authUsage(batchDone); } catch (_) { /* usage reporting must not interrupt generation */ }
    }
    toast(state.control.stopped ? 'Batch stopped.' : `Batch finished. Done ${c.done}, failed ${c.error}.`);
    if (!state.control.stopped) {
      const folder = settings.embedOutputFolder ||
        (items[0] && items[0].path ? items[0].path.replace(/[\\/][^\\/]*$/, '') + '/embedded' : '');
      try { await window.api.addHistory({ count: items.length, done: c.done, failed: c.error, folder }); } catch (_) {}
      if (settings.desktopNotifications !== false && document.hidden && 'Notification' in window) {
        try { new Notification('Microstock Meta', { body: `Batch finished. Done ${c.done}, failed ${c.error}.` }); } catch (_) {}
      }
    }
    if (settings.autoEmbed) await autoEmbedQueue;
    backupNow();
  } finally {
    state.running = false;
    $('btnGenerate').disabled = false;
    $('btnPause').disabled = true;
    $('btnStop').disabled = true;
    render();
  }
}

/* ---------- embed metadata into image files ---------- */
function updateEmbedFolderLabel() {
  const folder = state.settings.embedOutputFolder;
  $('embedFolderLabel').textContent = $('chkEmbedOverwrite').checked
    ? '⚠ Overwrite ON — metadata will be written into the original files' + (state.settings.embedBackup !== false ? ' (copies are kept in backup-originals first)' : ' (no backup!)')
    : folder
      ? 'Embedded copies go to: ' + folder + ' (originals untouched)'
      : 'Copies go to an “embedded” folder beside each file (originals untouched)';
}

async function embedItems(items) {
  // Do not create another embedded copy when the same item was already
  // embedded successfully in this session. Failed items remain retryable.
  const alreadyEmbedded = items.filter(i => i.embedStatus === 'ok' && i.embedPath).length;
  const ready = items.filter(i => i.path && i.embedStatus !== 'ok' &&
    (i.title || i.description || (i.keywords || []).length));
  if (!ready.length) {
    if (alreadyEmbedded) toast('These files are already embedded. No duplicate copies were created.');
    else toast('No metadata to embed yet — generate first.');
    return;
  }
  if (alreadyEmbedded) toast(alreadyEmbedded + ' already embedded file(s) will be skipped.');
  if (state.embedding) { toast('Embedding is already running…'); return; }
  await saveSettings();
  const settings = collectSettings();
  if (settings.embedOverwrite) {
    const ok = confirm('Warning: Overwrite is ON — metadata will be written directly into the ORIGINAL files.' +
      (settings.embedBackup ? '\nA copy of each original is kept in the “backup-originals” folder first.' : '\nNo backup will be kept!') +
      '\n\nContinue? (Safer: keep Overwrite off and embed into copies.)');
    if (!ok) return;
  }
  state.embedding = true;
  $('btnEmbedAll').disabled = true;
  for (const i of ready) { i.embedStatus = 'working'; i.embedError = ''; }
  render();
  try {
    const summary = await window.api.embedRun({
      items: ready.map(i => ({
        id: i.id, path: i.path, filename: i.filename,
        title: i.title, description: i.description, keywords: i.keywords,
        category: i.category, shutterstockCategories: i.shutterstockCategories || []
      })),
      outDir: settings.embedOutputFolder || '',
      overwrite: settings.embedOverwrite,
      backup: settings.embedBackup
    });
    for (const r of summary.results) {
      const item = state.items.find(i => i.id === r.id);
      if (!item) continue;
      if (r.ok) {
        item.embedStatus = 'ok'; item.embedPath = r.destPath; item.embedError = '';
        item.extraPaths = r.extraPaths || []; item.epsPath = r.epsPath || '';
        item.embedWarning = r.warning || r.error || '';
      } else { item.embedStatus = 'error'; item.embedError = r.error || 'Embed failed'; }
    }
    toast(`Embed finished: ${summary.ok} succeeded` +
      (summary.skipped ? `, ${summary.skipped} skipped (unsupported format)` : '') +
      (summary.failed ? `, ${summary.failed} failed` : '') + '.', 8000);
  } catch (e) {
    toast('Embed failed: ' + e.message);
    for (const i of ready) if (i.embedStatus === 'working') { i.embedStatus = 'error'; i.embedError = cleanErr(e.message); }
  } finally {
    state.embedding = false;
    $('btnEmbedAll').disabled = false;
    render();
    backupNow();
  }
}

/* ---------- export / project ---------- */
/* CSV export (v0.5.3): only ticked marketplaces, only when Export is run,
 * into a CSV subfolder of the output folder. No auto CSV anywhere else. */
async function exportMarkets(markets) {
  const keys = (markets || []).filter(k => MetaCore.AGENCIES[k]);
  if (!keys.length) {
    toast('No marketplace selected — tick at least one marketplace in Settings → CSV Export, then export again.', 9000);
    return;
  }
  const items = state.items.filter(i => i.selected && (i.title || i.description || (i.keywords || []).length));
  if (!items.length) { toast('No metadata to export yet — generate first.'); return; }
  if (keys.some(k => k === 'shutterstock' || k === 'alamy') && items.some(i => i.aiGenerated)) {
    const ok = confirm('Warning: this export includes files marked AI-generated. Shutterstock and Alamy do not accept AI content — send AI files only to Adobe Stock and Freepik/Magnific. Export anyway?');
    if (!ok) return;
  }
  const settings = collectSettings();
  // Filename rows must match the embedded copies that get uploaded.
  const rows = items.map(i => Object.assign({}, i, {
    filename: i.embedPath ? i.embedPath.split(/[\\/]/).pop() : i.filename
  }));
  const files = keys.map(k => ({ agency: k, csv: MetaCore.csvForAgency(rows, k, settings) }));
  const r = await window.api.exportCsv({
    files, askWhere: settings.csvAskWhere !== false, baseDir: outputFolder()
  });
  if (r.saved) {
    toast('CSV saved in ' + r.folder + ': ' +
      r.paths.map(p => p.split(/[\\/]/).pop()).join(', '), 9000);
  } else if (r.error) toast(r.error, 9000);
  return r;
}

function projectPayload() {
  return {
    app: 'microstock-meta', version: '0.6.0', savedAt: new Date().toISOString(),
    settings: collectSettings(),
    items: state.items.map(i => ({
      path: i.path, filename: i.filename, status: i.status === 'working' ? 'pending' : i.status,
      title: i.title, description: i.description, category: i.category,
      shutterstockCategories: i.shutterstockCategories || [], keywords: i.keywords,
      provider: i.provider, aiGenerated: i.aiGenerated, selected: i.selected,
      embedStatus: i.embedStatus === 'working' ? '' : (i.embedStatus || ''),
      embedPath: i.embedPath || '', embedError: i.embedError || '', extraPaths: i.extraPaths || [], epsPath: i.epsPath || '', previewPath: i.previewPath || '', isEps: !!i.isEps, isAi: !!i.isAi, isVideo: !!i.isVideo
    }))
  };
}
async function saveProject() {
  const r = await window.api.saveProject(projectPayload());
  if (r.saved) toast('Project saved: ' + r.path);
}

/* ---------- Auto Backup (v0.5.8) ----------
 * Snapshot every 30s when the work changed, after batches, and on close.
 * On startup a found backup is offered with Restore / Discard. The backup
 * never contains the API key. */
let lastBackupFingerprint = '';
function backupFingerprint() {
  return JSON.stringify(state.items.map(i => [i.path, i.status, i.title, i.description,
    i.keywords, i.category, i.embedPath, i.selected, i.aiGenerated]));
}
async function backupNow() {
  if (!state.items.length || !window.api.backupSave) return;
  const fp = backupFingerprint();
  if (fp === lastBackupFingerprint) return;
  try {
    const r = await window.api.backupSave(projectPayload());
    if (r && r.saved) lastBackupFingerprint = fp;
  } catch (_) { /* backup must never break the work */ }
}
async function offerRestore() {
  if (!window.api.backupGet) return;
  let found = null;
  try { found = await window.api.backupGet(); } catch (_) {}
  if (!found || !found.payload || !(found.payload.items || []).length) return;
  if (state.items.length) return; // never over work already open
  const when = found.payload.savedAt ? new Date(found.payload.savedAt).toLocaleString() : '';
  $('restoreBarText').textContent = 'Auto-backup found' + (when ? ' from ' + when : '') +
    ' with ' + found.payload.items.length + ' file(s). Restore your previous work?';
  $('restoreBar').classList.remove('hidden');
  $('btnRestoreBackup').onclick = async () => {
    $('restoreBar').classList.add('hidden');
    await restoreItems(found.payload.items);
    lastBackupFingerprint = backupFingerprint();
    toast('Auto-backup restored: ' + state.items.length + ' item(s)');
  };
  $('btnDiscardBackup').onclick = async () => {
    $('restoreBar').classList.add('hidden');
    try { await window.api.backupDiscard(found.fingerprint); } catch (_) {}
    toast('Auto-backup discarded.');
  };
}
setInterval(backupNow, 30000);
window.addEventListener('beforeunload', () => {
  if (state.items.length && window.api.backupSaveSync &&
      backupFingerprint() !== lastBackupFingerprint) {
    window.api.backupSaveSync(projectPayload());
  }
});
async function loadProject() {
  const project = await window.api.loadProject();
  if (!project || !Array.isArray(project.items)) return;
  await restoreItems(project.items);
  toast('Project loaded: ' + state.items.length + ' item(s)');
}
async function restoreItems(savedItems) {
  state.items = [];
  for (const p of savedItems) {
    let dataUrl = '';
    let mime = 'image/jpeg';
    let frames = [];
    try {
      const f = await window.api.readFile(p.previewPath || p.path);
      mime = f.mime;
      if (f.isVideo) {
        p.isVideo = true;
        try {
          frames = await captureVideoFrames(f.fileUrl, f.filename);
          dataUrl = frames[Math.floor(frames.length / 2)] || frames[0] || videoPlaceholder();
        } catch (_) { frames = []; dataUrl = videoPlaceholder(); }
      } else dataUrl = 'data:' + f.mime + ';base64,' + f.base64;
    } catch (_) { /* file moved */ }
    if (!Array.isArray(p.shutterstockCategories) || !p.shutterstockCategories.length) {
      p.shutterstockCategories = MetaCore.normalizeShutterstockCategories(p.shutterstockCategories, p.category);
    }
    if (p.provider === 'Local AI') p.provider = ''; // pre-v0.3.0 project
    state.items.push(Object.assign({
      id: state.nextId++, mime, dataUrl, frames, error: dataUrl ? '' : 'Original file not found at saved path — metadata kept, re-add the file to regenerate.'
    }, p, { frames }));
  }
  render();
}


/* ---------- results actions: save all / bulk / cleanup / rename ---------- */
async function saveAllChanges() {
  const ready = state.items.filter(i => i.selected && i.embedPath &&
    (i.title || i.description || (i.keywords || []).length));
  const noOutput = state.items.filter(i => i.selected && !i.embedPath &&
    (i.title || i.description || (i.keywords || []).length)).length;
  if (!ready.length) {
    toast('No output files to save yet — embed first, then edit and use Save All Changes.', 7000);
    return;
  }
  if (state.embedding) { toast('Embedding is already running…'); return; }
  await saveSettings();
  // Re-embed edited metadata into each existing output file in place
  // (EPS/AI output gets XMP, JPG/PNG output gets the full tag set).
  const pseudo = [];
  for (const i of ready) {
    const outs = [...new Set([i.embedPath].concat(i.extraPaths || [], i.epsPath ? [i.epsPath] : []))];
    for (const out of outs) {
      pseudo.push({ id: i.id, path: out, filename: out.split(/[\\/]/).pop(),
        title: i.title, description: i.description, keywords: i.keywords,
        category: i.category, shutterstockCategories: i.shutterstockCategories || [] });
    }
  }
  state.embedding = true; state.savingAll = true;
  $('btnSaveAll').disabled = true;
  try {
    const summary = await window.api.embedRun({ items: pseudo, inPlace: true,
      overwrite: false, backup: false, outDir: '' });
    toast(`Save All Changes finished: new metadata written to ${summary.ok} output file(s)` +
      (summary.failed ? `, ${summary.failed} failed` : '') +
      (noOutput ? `. ${noOutput} file(s) have no output yet (embed first)` : '') + '.', 9000);
  } catch (e) { toast('Save All Changes failed: ' + cleanErr(e.message), 9000); }
  finally { state.embedding = false; state.savingAll = false; $('btnSaveAll').disabled = false; render(); }
}

function applyCleanup() {
  const items = state.items.filter(i => i.selected && (i.title || i.description || (i.keywords || []).length));
  if (!items.length) { toast('No metadata to clean up yet — generate first.'); return; }
  const settings = collectSettings();
  for (const i of items) Object.assign(i, MetaCore.cleanupItem(i, settings));
  render();
  toast(`Cleanup finished: duplicate/banned keywords removed and spacing/periods fixed on ${items.length} file(s). Use Save All Changes to write to the output files.`, 8000);
}

function applyBulkEdit() {
  const items = state.items.filter(i => i.selected);
  if (!items.length) { toast('No files selected.'); return; }
  const changed = MetaCore.bulkEditItems(items, {
    find: $('bulkFind').value, replace: $('bulkReplace').value,
    addKeyword: $('bulkAddKw').value, removeKeyword: $('bulkRemoveKw').value
  });
  $('bulkModal').classList.add('hidden');
  render();
  toast(`Bulk Edit finished: ${changed} file(s) changed. Use Save All Changes to write to the output files.`, 8000);
}

async function applyRename() {
  const items = state.items.filter(i => i.selected);
  if (!items.length) { toast('No files selected.'); return; }
  const options = {
    basis: $('renameBasis').value,
    scope: $('renameScope').value,
    prefix: $('renamePrefix').checked
  };
  if (options.scope === 'output' && !items.some(i => i.embedPath || (i.extraPaths || []).length || i.epsPath)) {
    toast('No output files yet — embed/save first, then rename. Rename only renames the existing output files in place; it does not create new copies.', 9000);
    return;
  }
  if (options.scope === 'original') {
    const ok = confirm('Warning: the ORIGINAL files will also be renamed (including EPS/AI + JPG pairs).\n' +
      'This cannot be undone. Rename anyway?');
    if (!ok) return;
  }
  $('btnDoRename').disabled = true;
  try {
    const { results, updatedCsvs } = await window.api.renameFiles({
      options,
      items: items.map(i => ({ id: i.id, title: i.title, description: i.description,
        filename: i.filename, path: i.path, previewPath: i.previewPath || '',
        embedPath: i.embedPath || '', extraPaths: i.extraPaths || [], epsPath: i.epsPath || '',
        category: i.category, shutterstockCategories: i.shutterstockCategories || [],
        keywords: i.keywords }))
    });
    let renamed = 0, skipped = 0, failed = 0;
    for (const r of results) {
      const item = state.items.find(i => i.id === r.id);
      if (r.skipped) skipped++;
      if (r.error) failed++;
      if (!item) continue;
      for (const rn of r.renames) {
        renamed++;
        if (rn.kind === 'original') { item.path = rn.to; item.filename = rn.to.split(/[\\/]/).pop(); }
        if (rn.kind === 'preview') item.previewPath = rn.to;
        if (rn.kind === 'output') {
          if (item.embedPath === rn.from) item.embedPath = rn.to;
          if (item.epsPath === rn.from) item.epsPath = rn.to;
          item.extraPaths = (item.extraPaths || []).map(p => (p === rn.from ? rn.to : p));
        }
      }
    }
    $('renameModal').classList.add('hidden');
    render();
    const firstProblem = results.find(r => r.error) || results.find(r => r.skipped && r.reason);
    toast(`Rename finished: ${renamed} file(s) renamed in place` +
      (skipped ? `, ${skipped} skipped (no output yet — embed/save first)` : '') +
      (failed ? `, ${failed} with problems` : '') +
      (firstProblem && (failed || skipped) ? ' — ' + (firstProblem.error || firstProblem.reason) : '') +
      ((updatedCsvs || []).length ? '. Existing CSV file(s) were updated with the new names' : '') +
      '. CSV exports will now use the new names.', 10000);
  } catch (e) { toast('Rename failed: ' + cleanErr(e.message), 9000); }
  finally { $('btnDoRename').disabled = false; }
}

/* "+" on a card: ask Gemini for additional keywords not already present. */
async function generateMoreKeywords(item) {
  if (state.running) { toast('A batch is running — try again when it finishes.'); return; }
  await saveSettings();
  if (!state.hasApiKey) { toast('No Gemini API key. Add a free key in Settings.'); return; }
  const settings = collectSettings();
  settings.keywordCount = 50;
  settings.customInstructions = (settings.customInstructions || '') +
    '\nIMPORTANT: These keywords are already used, do NOT repeat any of them: ' +
    keywordsText(item) + '. Return ONLY brand-new additional keywords for this image.';
  const prevStatus = item.status;
  item.status = 'working'; render();
  try {
    const img = await prepareImage(item);
    const raw = await window.api.generate({ settings, imageBase64: img.base64, images: img.images,
      videoPath: img.videoPath, mimeType: img.mime, filename: item.filename });
    const meta = MetaCore.parseMetadata(raw, settings);
    const seen = new Set((item.keywords || []).map(k => k.toLowerCase()));
    const fresh = meta.keywords.filter(k => !seen.has(k.toLowerCase()));
    item.keywords = (item.keywords || []).concat(fresh).slice(0, 50);
    item.status = 'done'; item.error = '';
    toast(fresh.length ? `+${fresh.length} new keyword(s) added (total ${item.keywords.length}).` +
      (item.keywords.length >= 50 ? ' Reached the 50 keyword cap.' : '')
      : 'No new keywords found — they all matched the existing ones.', 7000);
  } catch (e) {
    item.status = prevStatus === 'working' ? 'pending' : prevStatus;
    toast('Could not fetch more keywords: ' + cleanErr(e.message), 9000);
  }
  render();
}

function batchReportText(report) {
  const rows = report.items || [];
  const success = rows.filter(x => x.status === 'Success').length;
  const failed = rows.filter(x => x.status === 'Failed').length;
  const lines = [
    'Microstock Meta — Batch Report',
    'Started: ' + new Date(report.startedAt).toLocaleString(),
    'Finished: ' + new Date(report.finishedAt).toLocaleString(),
    'Duration: ' + formatDuration(report.durationMs),
    'Total: ' + rows.length + ' | Success: ' + success + ' | Failed: ' + failed,
    '',
    'Status | File | Duration | Finished | Error'
  ];
  rows.forEach(x => lines.push([
    x.status, x.filename, x.durationMs == null ? '—' : formatDuration(x.durationMs),
    x.finishedAt ? new Date(x.finishedAt).toLocaleString() : '—', x.error
  ].join(' | ')));
  return lines.join('\\n');
}
function formatDuration(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '—';
  const total = Math.max(0, Math.round(Number(ms) / 1000));
  return total >= 60 ? Math.floor(total / 60) + 'm ' + (total % 60) + 's' : total + 's';
}
function exportBatchReport(format) {
  if (!state.lastBatchReport) return;
  const r = state.lastBatchReport;
  let content, mime, ext;
  if (format === 'csv') {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['Status','Filename','Duration (seconds)','Finished At','Error']];
    (r.items || []).forEach(x => rows.push([
      x.status, x.filename, x.durationMs == null ? '' : (x.durationMs / 1000).toFixed(2),
      x.finishedAt ? new Date(x.finishedAt).toISOString() : '', x.error
    ]));
    content = rows.map(row => row.map(q).join(',')).join('\\r\\n');
    mime = 'text/csv;charset=utf-8'; ext = 'csv';
  } else {
    content = batchReportText(r); mime = 'text/plain;charset=utf-8'; ext = 'txt';
  }
  const blob = new Blob(['\\ufeff', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'microstock-batch-report-' + new Date(r.finishedAt).toISOString().replace(/[:.]/g, '-') + '.' + ext;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
function showBatchReport() {
  const r = state.lastBatchReport;
  if (!r) { toast('No batch report yet.'); return; }
  const rows = r.items || [];
  const success = rows.filter(x => x.status === 'Success').length;
  const failed = rows.filter(x => x.status === 'Failed').length;
  $('batchReportSummary').textContent = rows.length + ' files · ' + success + ' success · ' + failed + ' failed · ' + formatDuration(r.durationMs);
  $('batchReportRows').innerHTML = rows.map(x => '<tr><td><span class="badge ' + (x.status === 'Success' ? 'done' : x.status === 'Failed' ? 'error' : 'pending') + '">' + esc(x.status) + '</span></td><td>' + esc(x.filename) + '</td><td>' + formatDuration(x.durationMs) + '</td><td>' + esc(x.finishedAt ? new Date(x.finishedAt).toLocaleTimeString() : '—') + '</td><td>' + esc(x.error) + '</td></tr>').join('');
  $('batchReportModal').classList.remove('hidden');
}

/* ---------- events ---------- */
function bind() {
  $('btnAddFiles').onclick = async () => addPaths(await window.api.pickFiles());
  $('btnAddFolder').onclick = async () => addPaths(await window.api.pickFolder());
  $('btnBatchReport').onclick = showBatchReport;
  $('btnCloseBatchReport').onclick = () => $('batchReportModal').classList.add('hidden');
  $('btnCopyBatchReport').onclick = async () => {
    if (!state.lastBatchReport) return;
    try { await navigator.clipboard.writeText(batchReportText(state.lastBatchReport)); toast('Batch report copied'); }
    catch (_) { toast('Could not copy report.'); }
  };
  $('btnExportBatchTxt').onclick = () => exportBatchReport('txt');
  $('btnExportBatchCsv').onclick = () => exportBatchReport('csv');
  $('btnClearDone').onclick = () => { state.items = state.items.filter(i => i.status !== 'done'); render(); };
  $('btnClearAll').onclick = () => { if (confirm('Remove all items?')) { state.items = []; render(); } };
  $('btnGenerate').onclick = () => generateItems(state.items.filter(i => i.status === 'pending' || i.status === 'error'));
  $('btnPause').onclick = () => {
    state.control.paused = !state.control.paused;
    $('btnPause').textContent = state.control.paused ? 'Resume' : 'Pause';
  };
  $('btnStop').onclick = () => { state.control.stopped = true; state.control.paused = false; };
  document.querySelectorAll('[data-export]').forEach(b => {
    b.onclick = () => exportMarkets([b.dataset.export]);
  });
  $('btnExportAll').onclick = () => exportMarkets(MetaCore.selectedCsvMarkets(collectMarketplaces()));
  document.querySelectorAll('.settings-nav button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.settings-nav button').forEach(x => x.classList.toggle('active', x === b));
      document.querySelectorAll('[data-panel]').forEach(p => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
      if (b.dataset.tab === 'eps') refreshEpsStatus();
    };
  });
  ['setTitleLength', 'setDescLength', 'setKeywordCount'].forEach(id => { $(id).oninput = updateSliderLabels; });
  $('setDarkMode').onchange = () => { state.settings.darkMode = $('setDarkMode').checked; applyTheme(); };
  $('linkGhostscript').onclick = e => { e.preventDefault(); window.api.openExternal('https://ghostscript.com/releases/gsdnld.html'); };
  $('btnHistory').onclick = async () => {
    $('historyModal').classList.remove('hidden');
    const list = await window.api.getHistory();
    $('historyList').innerHTML = list.length ? list.map(h => `
      <div class="history-row"><span>${esc(new Date(h.date).toLocaleString())} — ${h.count} file(s), done ${h.done}, failed ${h.failed}<br><span class="hint">${esc(h.folder || '')}</span></span>
      ${h.folder ? `<button class="btn small" data-open-folder="${esc(h.folder)}">Open folder</button>` : ''}</div>`).join('')
      : 'No batches yet.';
    document.querySelectorAll('[data-open-folder]').forEach(b => { b.onclick = () => window.api.openFolder(b.dataset.openFolder); });
  };
  $('btnCloseHistory').onclick = () => $('historyModal').classList.add('hidden');
  $('btnEmbedAll').onclick = () => embedItems(state.items.filter(i => i.selected));
  $('btnEmbedFolder').onclick = async () => {
    const folder = await window.api.pickEmbedFolder();
    if (folder) {
      state.settings.embedOutputFolder = folder;
      await saveSettings();
      updateEmbedFolderLabel();
      toast('Embedded copies will go to: ' + folder);
    }
  };
  $('chkEmbedOverwrite').onchange = () => {
    if ($('chkEmbedOverwrite').checked) {
      toast('⚠ Overwrite ON: metadata will be written into the original files. You will be asked to confirm when embedding.', 6000);
    }
    updateEmbedFolderLabel();
    saveSettings();
  };
  window.api.onEmbedProgress(r => {
    if (state.savingAll) return; // in-place re-embed: paths must not change
    const item = state.items.find(i => i.id === r.id);
    if (!item) return;
    if (r.ok) {
      item.embedStatus = 'ok'; item.embedPath = r.destPath;
      item.extraPaths = r.extraPaths || []; item.epsPath = r.epsPath || '';
      item.embedWarning = r.warning || r.error || '';
    } else { item.embedStatus = 'error'; item.embedError = r.error || 'Embed failed'; }
    render();
  });
  $('btnRegenAll').onclick = () => {
    if (!state.items.length) { toast('No files yet — add files first.'); return; }
    if (!confirm('Metadata for all files will be regenerated (your edits will be lost). Continue?')) return;
    state.items.forEach(i => { i.status = 'pending'; });
    generateItems(state.items.slice());
  };
  $('btnSaveAll').onclick = saveAllChanges;
  $('btnCleanup').onclick = applyCleanup;
  $('btnBulkEdit').onclick = () => $('bulkModal').classList.remove('hidden');
  $('btnCloseBulk').onclick = () => $('bulkModal').classList.add('hidden');
  $('btnDoBulk').onclick = applyBulkEdit;
  $('btnRename').onclick = () => {
    const n = state.items.filter(i => i.selected).length;
    const withOutput = state.items.filter(i => i.selected && i.embedPath).length;
    $('renameHint').textContent = n
      ? `${n} selected file(s) will be renamed (${withOutput} have an output/embedded copy). Files with an empty title/description keep their current name.`
      : 'No files selected.';
    $('renameModal').classList.remove('hidden');
  };
  $('btnCloseRename').onclick = () => $('renameModal').classList.add('hidden');
  $('btnDoRename').onclick = applyRename;
  $('btnViewResult').onclick = async () => {
    const folder = outputFolder();
    if (!folder) { toast('Add files first.'); return; }
    const r = await window.api.openFolder(folder);
    if (r) toast('Could not open the folder (it may not exist yet — embed first): ' + folder, 8000);
  };
  $('btnHelp').onclick = () => $('helpModal').classList.remove('hidden');
  $('btnCloseHelp').onclick = () => $('helpModal').classList.add('hidden');
  $('btnSaveProject').onclick = saveProject;
  $('btnLoadProject').onclick = loadProject;
  $('btnSettings').onclick = () => $('settingsModal').classList.remove('hidden');
  $('authModeLogin').onclick = () => setAuthMode('login');
  $('authModeSignup').onclick = () => setAuthMode('signup');
  $('authSubmit').onclick = submitAuth;
  $('authPassword').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); });
  $('authEmail').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); });
  $('btnAccountLogout').onclick = logoutAccount;
  $('btnCloseSettings').onclick = () => $('settingsModal').classList.add('hidden');
  $('btnSaveSettings').onclick = async () => {
    await saveSettings();
    $('settingsMsg').textContent = 'Saved ✓';
    await refreshAuthStatus();
    toast('Settings saved');
  };
  $('btnClearKey').onclick = async () => { if (!confirm('Remove ALL saved Gemini API keys?')) return; await saveSettings({ clearApiKey: true }); await refreshApiKeys(); toast('All Gemini keys removed'); };
  $('btnImportKeys').onclick = importApiKeys;
  $('btnExportPortableBackup').onclick = async () => {
    const password = window.prompt('Set a backup password (at least 10 characters). Keep it safe; it cannot be recovered.');
    if (password === null) return;
    const confirmPassword = window.prompt('Enter the backup password again to confirm.');
    if (confirmPassword === null) return;
    if (password !== confirmPassword) { toast('Passwords do not match. No backup was created.'); return; }
    try {
      const result = await window.api.exportPortableBackup(password);
      if (result.saved) toast('Encrypted backup exported. API keys included: ' + result.keyCount, 7000);
    } catch (e) { toast('Backup export failed: ' + cleanErr(e.message), 8000); }
  };
  $('btnImportPortableBackup').onclick = async () => {
    if (!confirm('Restore will replace the current settings and Gemini API key list. Continue?')) return;
    const password = window.prompt('Enter the password for this encrypted backup.');
    if (password === null) return;
    try {
      const result = await window.api.importPortableBackup(password);
      if (result.restored) {
        toast('Backup restored. API keys: ' + result.keyCount + '. Reloading settings…', 5000);
        setTimeout(() => window.location.reload(), 900);
      }
    } catch (e) { toast('Backup restore failed: ' + cleanErr(e.message), 9000); }
  };
  $('linkAiStudio').onclick = e => { e.preventDefault(); window.api.openExternal('https://aistudio.google.com/apikey'); };

  const dz = $('dropZone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('dragging'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('dragging'); }));
  dz.addEventListener('drop', e => {
    const paths = Array.from(e.dataTransfer.files).map(f => window.api.pathForFile(f)).filter(Boolean);
    addPaths(paths);
  });

  $('itemList').addEventListener('input', e => {
    const item = findItem(e.target);
    if (!item || !e.target.dataset.field) return;
    const field = e.target.dataset.field;
    if (field === 'keywords') setKeywordsFromText(item, e.target.value);
    else item[field] = e.target.value;
    const card = e.target.closest('.item');
    if (card) {
      const t = card.querySelector('[data-count="title"]');
      if (t) t.textContent = countLabel(item.title, state.settings.titleLengthMode === 'auto' ? 200 : state.settings.titleLength);
      const d = card.querySelector('[data-count="description"]');
      if (d) d.textContent = countLabel(item.description, state.settings.descriptionLength);
      const k = card.querySelector('[data-count="keywords"]');
      if (k) k.textContent = (item.keywords || []).length + ' keywords';
    }
    refreshQuality();
    renderCounts();
  });
  $('itemList').addEventListener('change', e => {
    const item = findItem(e.target);
    if (!item) return;
    if (e.target.dataset.act === 'select') item.selected = e.target.checked;
    if (e.target.dataset.act === 'ai') item.aiGenerated = e.target.checked;
    if (e.target.dataset.field) render();
  });
  $('itemList').addEventListener('click', async e => {
    const act = e.target.dataset && e.target.dataset.act;
    if (!act) return;
    const item = findItem(e.target);
    if (!item) return;
    if (act === 'remove') { state.items = state.items.filter(i => i.id !== item.id); render(); }
    if (act === 'regen') { item.status = 'pending'; generateItems([item]); }
    if (act === 'moreKw') { generateMoreKeywords(item); }
    if (act === 'swap') {
      const tmp = item.title; item.title = item.description; item.description = tmp;
      render(); toast('Title and description swapped.');
    }
    if (act === 'embed') { embedItems([item]); }
    if (act === 'copyTitle') { await navigator.clipboard.writeText(item.title || ''); toast('Title copied'); }
    if (act === 'copyDesc') { await navigator.clipboard.writeText(item.description || ''); toast('Description copied'); }
    if (act === 'copyKw') { await navigator.clipboard.writeText(keywordsText(item)); toast('Keywords copied'); }
  });
}

/* ---------- auto-update ---------- */
let updateDismissed = false;
function renderUpdate(st) {
  if (!st) return;
  const msg = st.message || '';
  $('updateStatus').textContent = msg;
  $('updateStatusHelp').textContent = msg;
  const show = (id, on) => $(id).classList.toggle('hidden', !on);
  const ui = st.ui || { banner: ['available','downloading','downloaded'].includes(st.status), download: st.status === 'available', restart: st.status === 'downloaded', progress: st.status === 'downloading' };
  show('btnDownloadUpdate', ui.download);
  show('btnUpdateDownload', ui.download);
  show('btnRestartUpdate', ui.restart);
  show('btnUpdateRestart', ui.restart);
  show('updateProgressWrap', ui.progress);
  if (st.status === 'downloading') $('updateProgressBar').style.width = (st.percent || 0) + '%';
  const banner = ui.banner && !updateDismissed;
  show('updateBar', banner);
  if (banner) $('updateBarText').textContent = msg;
  $('btnCheckUpdates').disabled = st.status === 'checking' || st.status === 'downloading';
  $('btnCheckUpdatesHelp').disabled = st.status === 'checking' || st.status === 'downloading';
}
async function checkUpdates() {
  updateDismissed = false;
  renderUpdate({ status: 'checking', message: 'Checking for updates…' });
  try { renderUpdate(await window.api.checkForUpdates()); }
  catch (_) { renderUpdate({ status: 'error', message: 'Update check failed. Please try again later.' }); }
}
function bindUpdates() {
  $('btnCheckUpdates').onclick = checkUpdates;
  $('btnCheckUpdatesHelp').onclick = checkUpdates;
  const dl = async () => { updateDismissed = false; try { renderUpdate(await window.api.downloadUpdate()); } catch (_) {} };
  $('btnDownloadUpdate').onclick = dl;
  $('btnUpdateDownload').onclick = dl;
  const install = () => window.api.installUpdate();
  $('btnRestartUpdate').onclick = install;
  $('btnUpdateRestart').onclick = install;
  $('btnUpdateDismiss').onclick = () => { updateDismissed = true; $('updateBar').classList.add('hidden'); };
  if (window.api.onUpdateEvent) window.api.onUpdateEvent(renderUpdate);
  if (window.api.updateInfo) window.api.updateInfo().then(renderUpdate).catch(() => {});
}

bind();
bindUpdates();
loadSettings().then(async () => { await refreshAuthStatus(); await offerRestore(); })
  .catch(e => toast('Settings could not be loaded: ' + cleanErr(e.message), 8000));
render();
