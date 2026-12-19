'use strict';
/* global MetaCore */
const $ = id => document.getElementById(id);
const state = {
  items: [],
  settings: Object.assign({}, MetaCore.DEFAULTS),
  hasApiKey: false,
  control: { paused: false, stopped: false },
  running: false,
  showFailedOnly: false, // v0.7.2 failed filter
  auth: { required: false, loggedIn: false, user: null, serverUrl: '', offline: false, usingDefaultServer: false }, // v0.8.0/v0.8.1
  nextId: 1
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

/* ---------- settings ---------- */
async function loadSettings() {
  let r;
  try { r = await window.api.getSettings(); }
  catch (_) { r = { settings: {}, hasApiKey: false, keyMasked: '', encryptionAvailable: false }; }
  state.settings = MetaCore.sanitizeSettings(r.settings);
  state.settingsLoaded = true;
  state.hasApiKey = r.hasApiKey;
  state.apiKeys = r.apiKeys || [];
  renderApiKeyList();
  $('setGeminiModel').value = state.settings.geminiModel;
  $('setConcurrency').value = MetaCore.clampConcurrency(state.settings.concurrency);
  $('setRpm').value = MetaCore.clampRequestsPerMinute(state.settings.requestsPerMinute);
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
  $('setCompletionSound').checked = st.completionSound !== false;
  applyTheme(); updateSliderLabels(); syncHomeControls(); renderExportButtons(); refreshEpsStatus();
  $('setPrefixTags').value = st.prefixTags || '';
  $('setSuffixTags').value = st.suffixTags || '';
  $('setColorPalette').checked = st.colorPaletteKeywords !== false;
  $('setSeasonalPreset').value = st.seasonalPreset || '';
  $('homeSeasonalPreset').value = st.seasonalPreset || '';
  $('setWatchEnabled').checked = !!st.watchFolderEnabled;
  $('setAccountServerUrl').value = st.accountServerUrl || '';
  $('watchFolderLabel').textContent = st.watchFolder ? st.watchFolder : 'No watch folder chosen.';
  $('setAutoEmbed').checked = !!state.settings.autoEmbed;
  $('setFiveStar').checked = state.settings.addFiveStarRating !== false;
  $('setEmbedBackup').checked = state.settings.embedBackup !== false;
  $('chkEmbedOverwrite').checked = !!state.settings.embedOverwrite;
  updateEmbedFolderLabel();
  $('keyState').textContent = r.hasApiKey ? ('(' + (state.apiKeys.length ? state.apiKeys.length + ' multi-key(s) saved' : 'legacy key saved') + (r.encryptionAvailable ? ', encrypted' : '') + ')') : '(no key saved yet)';
  updateGeminiPill();
}
function renderApiKeyList() {
  const el=$('apiKeyList');if(!el)return;
  const keys=state.apiKeys||[];
  el.innerHTML=keys.length?keys.map((k,i)=>'<div class="api-key-row"><span><strong>Key '+(i+1)+'</strong> '+esc(k.masked)+'<small>'+esc(k.status)+' · '+Number(k.successCount||0)+' successful / '+Number(k.failureCount||0)+' failed</small></span><span><button class="btn small ghost" data-key-edit="'+esc(k.id)+'">Edit</button> <button class="btn small ghost danger" data-key-remove="'+esc(k.id)+'">Remove</button></span></div>').join(''):'<p class="hint">No additional keys saved yet.</p>';
}
function collectSettings() {
  return {
    geminiModel: $('setGeminiModel').value.trim() || MetaCore.DEFAULTS.geminiModel,
    concurrency: MetaCore.clampConcurrency($('setConcurrency').value),
    requestsPerMinute: MetaCore.clampRequestsPerMinute($('setRpm').value),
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
    completionSound: $('setCompletionSound').checked,
    customInstructions: $('setCustom').value,
    bannedWords: $('setBanned').value,
    seededBannedV1: true,
    embedOutputFolder: state.settings.embedOutputFolder || '',
    embedOverwrite: $('chkEmbedOverwrite').checked,
    embedBackup: $('setEmbedBackup').checked,
    autoEmbed: $('setAutoEmbed').checked,
    addFiveStarRating: $('setFiveStar').checked,
    lastSeenVersion: state.settings.lastSeenVersion || '',
    prefixTags: $('setPrefixTags').value,
    suffixTags: $('setSuffixTags').value,
    colorPaletteKeywords: $('setColorPalette').checked,
    seasonalPreset: $('setSeasonalPreset').value,
    watchFolder: state.settings.watchFolder || '',
    watchFolderEnabled: $('setWatchEnabled').checked,
    accountServerUrl: state.settings.accountServerUrl || ''
  };
}
async function saveSettings(extra) {
  if (!state.settingsLoaded) return { settings: state.settings, hasApiKey: state.hasApiKey };
  const payload = Object.assign({ settings: collectSettings() }, extra || {});
  if (extra && extra.accountServerUrl !== undefined) {
    payload.settings.accountServerUrl = MetaCore.normalizeServerUrl(extra.accountServerUrl);
    delete payload.accountServerUrl;
  }
  const key = $('setApiKey').value.trim();
  if (key) payload.apiKey = key;
  const r = await window.api.saveSettings(payload);
  $('setApiKey').value = '';
  state.settings = MetaCore.sanitizeSettings(r.settings);
  state.hasApiKey = r.hasApiKey;
  state.apiKeys=r.apiKeys||state.apiKeys||[];renderApiKeyList();
  $('keyState').textContent = r.hasApiKey ? ('(saved: ' + (state.apiKeys.length+' multi-key(s)') + ')') : '(no key saved yet)';
  updateGeminiPill();
  return r;
}
function updateGeminiPill() {
  const bs = $('bottomStatus');
  if (bs) {
    bs.textContent = state.hasApiKey
      ? 'Status: Active \u00b7 Gemini key saved'
      : 'Status: No Gemini API key \u2014 add one in Settings';
    $('bottomDot').classList.toggle('ok', !!state.hasApiKey);
  }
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
/* ---------- home / start screen (v0.6.0) ---------- */
function syncHomeControls() {
  const st = state.settings;
  $('homeTitleLength').value = st.titleLength;
  $('homeDescLength').value = st.descriptionLength;
  $('homeKeywordCount').value = st.keywordCount;
  $('homeTitleLengthVal').textContent = st.titleLength;
  $('homeDescLengthVal').textContent = st.descriptionLength;
  $('homeKeywordCountVal').textContent = st.keywordCount;
  document.querySelectorAll('[data-title-mode]').forEach(b =>
    b.classList.toggle('active', b.dataset.titleMode === (st.titleLengthMode || 'fixed')));
  document.querySelectorAll('[data-kw-format]').forEach(b =>
    b.classList.toggle('active', b.dataset.kwFormat === (st.keywordFormat || 'auto')));
  $('homeTitleLength').disabled = (st.titleLengthMode === 'auto');
  const hp = $('homeSeasonalPreset'); if (hp) hp.value = st.seasonalPreset || '';
}
let homeSaveTimer = null;
function applyHomeSetting(key, value) {
  state.settings[key] = value;
  // mirror into Settings inputs so collectSettings()/generation see it
  $('setTitleMode').value = state.settings.titleLengthMode || 'fixed';
  $('setTitleLength').value = state.settings.titleLength;
  $('setDescLength').value = state.settings.descriptionLength;
  $('setKeywordCount').value = state.settings.keywordCount;
  $('setKeywordFormat').value = state.settings.keywordFormat || 'auto';
  updateSliderLabels(); syncHomeControls();
  clearTimeout(homeSaveTimer);
  homeSaveTimer = setTimeout(() => { saveSettings().catch(() => {}); }, 350);
}
function bindHome() {
  $('btnHomeSelectFiles').onclick = async () => addPaths(await window.api.pickFiles());
  $('btnHomeSelectFolder').onclick = async () => addPaths(await window.api.pickFolder());
  $('btnHomeGenerate').onclick = () => {
    if (!state.items.length) { toast('Select files or a folder first.'); return; }
    generateItems(state.items.filter(i => i.status === 'pending' || i.status === 'error'));
  };
  $('homeTitleLength').oninput = e => applyHomeSetting('titleLength', Number(e.target.value));
  $('homeDescLength').oninput = e => applyHomeSetting('descriptionLength', Number(e.target.value));
  $('homeKeywordCount').oninput = e => applyHomeSetting('keywordCount', MetaCore.clampKeywordCount(e.target.value));
  document.querySelectorAll('[data-title-mode]').forEach(b =>
    b.onclick = () => applyHomeSetting('titleLengthMode', b.dataset.titleMode));
  document.querySelectorAll('[data-kw-format]').forEach(b =>
    b.onclick = () => applyHomeSetting('keywordFormat', b.dataset.kwFormat));
  $('homeSeasonalPreset').onchange = e => {
    state.settings.seasonalPreset = e.target.value;
    $('setSeasonalPreset').value = e.target.value;
    saveSettings().catch(() => {});
  };
  $('btnHome').onclick = () => {
    if (!state.items.length) return;
    if (confirm('Back to the start screen? Current items will be removed (embedded files stay on disk).')) {
      state.items = []; render();
    }
  };
  const hv = $('homeView');
  ['dragenter', 'dragover'].forEach(ev => hv.addEventListener(ev, e => { e.preventDefault(); hv.classList.add('dragging'); }));
  ['dragleave', 'drop'].forEach(ev => hv.addEventListener(ev, e => { e.preventDefault(); hv.classList.remove('dragging'); }));
  hv.addEventListener('drop', e => {
    const paths = Array.from(e.dataTransfer.files).map(f => window.api.pathForFile(f)).filter(Boolean);
    addPaths(paths);
  });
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
/* Dominant colors from the preview, sampled locally on a canvas (v0.7.0). */
function extractPalette(dataUrl) {
  return new Promise(resolve => {
    if (!dataUrl || dataUrl.startsWith('data:image/svg')) return resolve([]);
    const img = new Image();
    img.onload = () => {
      try {
        const w = 48, h = Math.max(1, Math.round(48 * (img.naturalHeight || 48) / (img.naturalWidth || 48)));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = Math.min(48, h);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const pixels = [];
        for (let i = 0; i < data.length; i += 16) pixels.push([data[i], data[i + 1], data[i + 2], data[i + 3]]);
        resolve(MetaCore.dominantColors(pixels, 3));
      } catch (_) { resolve([]); }
    };
    img.onerror = () => resolve([]);
    img.src = dataUrl;
  });
}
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
      const palette = f.isVideo ? [] : await extractPalette(dataUrl);
      state.items.push({
        id: state.nextId++, path: f.path, filename: f.filename, mime: f.mime,
        dataUrl, frames, isVideo: !!f.isVideo, palette, reversePrompt: '',
        status: 'pending', title: '', description: '', category: '', shutterstockCategories: [], keywords: [],
        provider: '', error: '', aiGenerated: false, selected: true,
        embedStatus: '', embedPath: '', embedError: '', extraPaths: [], epsPath: '', embedWarning: '', previewPath: entry.previewPath || '', isEps: /\.eps$/i.test(p), isAi: /\.ai$/i.test(p)
      });
      added++;
    } catch (e) { toast(cleanErr(e.message), 9000); }
  }
  if (added) toast(added + ' file(s) added');
  render();
  return state.items.slice(-added);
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
  $('emptyState').style.display = 'none';
  const home = c.total === 0;
  $('homeView').classList.toggle('hidden', !home);
  $('toolbarCard').classList.toggle('hidden', home);
  $('statusCard').classList.toggle('hidden', home);
  $('dropZone').classList.toggle('hidden', home);
  $('btnHome').classList.toggle('hidden', home);
  $('topFileCount').textContent = c.total + (c.total === 1 ? ' File' : ' Files');
  const firstPath = state.items.find(i => i.path);
  $('topSelection').textContent = firstPath
    ? firstPath.path.replace(/[\\/][^\\/]*$/, '')
    : 'No Selection';
  $('homeFileCount').textContent = c.total + (c.total === 1 ? ' file selected' : ' files selected');
  // v0.7.2: Regenerate Failed (N) — enabled only with failures, not running
  const btnRF = $('btnRegenFailed');
  if (btnRF) {
    btnRF.textContent = '\u21bb Regenerate Failed (' + c.error + ')';
    btnRF.disabled = !(c.error > 0) || state.running;
  }
  const btnFF = $('btnFilterFailed');
  if (btnFF) {
    btnFF.textContent = state.showFailedOnly ? 'Show All Files' : 'Show Failed Only' + (c.error ? ' (' + c.error + ')' : '');
    btnFF.setAttribute('aria-pressed', state.showFailedOnly ? 'true' : 'false');
    btnFF.disabled = c.total === 0;
  }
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
  // While a failed-only retry runs, keep the working cards visible too.
  const visible = state.showFailedOnly && state.running
    ? state.items.filter(i => i.status === 'error' || i.status === 'working')
    : MetaCore.filterFailedItems(state.items, state.showFailedOnly);
  if (state.showFailedOnly && !visible.length && state.items.length) {
    list.innerHTML = '<div class="filter-empty">No failed files \u2014 every file in this batch succeeded. Click Show All Files to see the whole batch.</div>';
    return;
  }
  list.innerHTML = visible.map(item => `
  <article class="item ${item.status}" data-id="${item.id}">
    <div class="thumb-wrap">
      <img class="thumb" src="${item.dataUrl}" alt="">
      <div class="filename">${esc(item.filename)}${(item.isEps || item.isAi) ? ' <span class="provider-tag">' + (item.isAi ? 'AI' : 'EPS') + (item.previewPath ? ' + JPG preview' : ' (Ghostscript preview)') + '</span>' : ''}${item.isVideo ? ' <span class="provider-tag">VIDEO</span>' : ''}</div>
      <label class="check"><input type="checkbox" data-act="select" ${item.selected ? 'checked' : ''}> Include in export</label>
      <label class="check"><input type="checkbox" data-act="ai" ${item.aiGenerated ? 'checked' : ''}> AI-generated</label>
      ${(item.palette || []).length ? `<div class="palette" title="Dominant colors">${item.palette.map(c => `<span class="palette-dot" style="background:${esc(c.hex)}" title="${esc(c.name)}"></span>`).join('')}<span class="palette-names">${item.palette.map(c => esc(c.name)).join(', ')}</span></div>` : ''}
    </div>
    <div>
      <div class="card-head">
        <span class="fname">${esc(item.filename)}</span>
        <span class="tools">${badgeFor(item)}
          <button class="btn small" data-act="regen" title="Regenerate this file">↻ Regenerate</button>
          <button class="btn small" data-act="moreKw" title="Generate more keywords">+ Keywords</button>
          <button class="btn small" data-act="reversePrompt" title="Reverse-engineer an AI prompt for this design">Reverse Prompt</button>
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
      ${item.reversePrompt ? `<div class="field wide reverse-prompt"><label>Reverse Prompt (Midjourney / Flux / SD) <span class="counts-lbl">${MetaCore.wordCount(item.reversePrompt)} words</span>
        <button class="mini-btn" data-act="copyReverse">Copy</button></label>
        <textarea data-field="reversePrompt" rows="3">${esc(item.reversePrompt)}</textarea></div>` : ''}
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

async function generateItems(items, opts) {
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
  if ($('btnRegenFailed')) $('btnRegenFailed').disabled = true;
  $('btnPause').disabled = false;
  $('btnPause').textContent = 'Pause';
  $('btnStop').disabled = false;

  const prepared = new Map();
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
  const usageCounted = new Set();
  try {
    await MetaCore.processBatch(items, providers, settings, state.control, {
      onItem: item => {
        // v0.8.0 usage: one count per successful generation item,
        // aggregated and sent debounced (see queueUsage).
        if (item && item.status === 'done' && !usageCounted.has(item.id)) {
          usageCounted.add(item.id);
          queueUsage(1);
        }
        render();
      },
      onProgress: () => renderCounts()
    });
    flushUsage();
    // v0.7.0 post-processing: prefix/suffix tags, color keywords, AI disclosure
    for (const i of items) {
      if (i.status !== 'done') continue;
      if (settings.colorPaletteKeywords !== false && (i.palette || []).length) {
        i.keywords = MetaCore.addColorKeywords(i.keywords, i.palette);
      }
      i.keywords = MetaCore.applyPrefixSuffix(i.keywords, settings);
      if (i.aiGenerated) i.description = MetaCore.withAiDisclosure(i.description, true);
    }
    render();
    const c = counts();
    toast(state.control.stopped ? 'Batch stopped.' : `Batch finished. Done ${c.done}, failed ${c.error}.`);
    if (!state.control.stopped) {
      const folder = settings.embedOutputFolder ||
        (items[0] && items[0].path ? items[0].path.replace(/[\\/][^\\/]*$/, '') + '/embedded' : '');
      try { await window.api.addHistory({ count: items.length, done: c.done, failed: c.error, folder }); } catch (_) {}
    }
    if (!state.control.stopped && settings.autoEmbed) {
      await embedItems(items.filter(i => i.status === 'done'));
    }
    if (!state.control.stopped && !(opts && opts.quiet)) {
      const done = items.filter(i => i.status === 'done').length;
      const failed = items.filter(i => i.status === 'error').length;
      showBatchComplete(items.length, done, failed, settings);
    }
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
  const ready = items.filter(i => i.path && (i.title || i.description || (i.keywords || []).length));
  if (!ready.length) { toast('No metadata to embed yet — generate first.'); return; }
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
  if (r.saved && keys.includes('dreamstime')) {
    toast('Dreamstime CSV saved. Reminder: verify the format in your Dreamstime account, and keep the Illustrations & Clipart/Generative AI category for AI files.', 12000);
  }
  if (r.saved) {
    toast('CSV saved in ' + r.folder + ': ' +
      r.paths.map(p => p.split(/[\\/]/).pop()).join(', '), 9000);
  } else if (r.error) toast(r.error, 9000);
  return r;
}

function projectPayload() {
  return {
    app: 'microstock-meta', version: '0.7.0', savedAt: new Date().toISOString(),
    settings: collectSettings(),
    items: state.items.map(i => ({
      path: i.path, filename: i.filename, status: i.status === 'working' ? 'pending' : i.status,
      title: i.title, description: i.description, category: i.category,
      shutterstockCategories: i.shutterstockCategories || [], keywords: i.keywords,
      provider: i.provider, aiGenerated: i.aiGenerated, selected: i.selected,
      reversePrompt: i.reversePrompt || '', palette: i.palette || [],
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
    i.keywords, i.category, i.embedPath, i.selected, i.aiGenerated, i.reversePrompt]));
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

/* ---------- Reverse Prompt (v0.7.0) ---------- */
async function reversePromptFor(item) {
  await saveSettings();
  if (!state.hasApiKey) { toast('No Gemini API key. Add a free key in Settings.'); return false; }
  const img = await prepareImage(item);
  item.reversePrompt = await window.api.reversePrompt({
    imageBase64: img.base64, images: img.images, videoPath: img.videoPath,
    mimeType: img.mime, filename: item.filename
  });
  queueUsage(1); // v0.8.0 usage counting
  return true;
}
async function reversePromptBulk() {
  const items = state.items.filter(i => i.selected);
  if (!items.length) { toast('No files selected.'); return; }
  if (state.running) { toast('A batch is running — try again when it finishes.'); return; }
  $('btnReverseAll').disabled = true;
  let done = 0, failed = 0;
  for (const item of items) {
    try { if (await reversePromptFor(item)) done++; } catch (e) { failed++; toast('Reverse Prompt failed for ' + item.filename + ': ' + cleanErr(e.message), 8000); }
    render();
  }
  $('btnReverseAll').disabled = false;
  backupNow();
  toast(`Reverse Prompts finished: ${done} done${failed ? ', ' + failed + ' failed' : ''}.`, 8000);
}

/* ---------- One-Click Upload Pack (v0.7.0) ---------- */
async function createUploadPack() {
  const markets = MetaCore.selectedCsvMarkets(collectMarketplaces());
  if (!markets.length) {
    toast('No marketplace selected — tick at least one marketplace in Settings → CSV Export, then try again.', 9000);
    return;
  }
  const items = state.items.filter(i => i.selected && (i.title || i.description || (i.keywords || []).length));
  if (!items.length) { toast('No metadata yet — generate first.'); return; }
  if (!items.some(i => i.embedPath)) {
    toast('No embedded copies yet — click Embed Metadata first, then make the upload pack.', 9000);
    return;
  }
  const settings = collectSettings();
  const rows = items.map(i => Object.assign({}, i, {
    filename: i.embedPath ? i.embedPath.split(/[\\/]/).pop() : i.filename
  }));
  const packs = markets.map(k => ({
    agency: k,
    csv: MetaCore.csvForAgency(rows, k, settings),
    items: items.map(i => ({ filename: i.filename, embedPath: i.embedPath || '',
      extraPaths: i.extraPaths || [], epsPath: i.epsPath || '' }))
  }));
  const r = await window.api.createUploadPack({ packs, baseDir: outputFolder() });
  if (r.saved) {
    const ok = r.results.filter(x => x.saved);
    const missing = [...new Set(r.results.flatMap(x => x.missing || []))];
    toast('Upload pack(s) created in ' + r.folder + ': ' +
      ok.map(x => x.path.split(/[\\/]/).pop() + ' (' + x.files + ' files)').join(', ') +
      (missing.length ? '. Skipped (no embedded copy): ' + missing.join(', ') : ''), 12000);
  } else if (r.error) toast(r.error, 9000);
  else if ((r.results || []).length) {
    toast(r.results.map(x => x.agency + ': ' + (x.error || 'failed')).join(' '), 10000);
  }
}

/* ---------- Depositphotos ZIPs (v0.7.1) ----------
 * Depositphotos uploads each vector as one ZIP per design (EPS/AI + JPG
 * pair, same basename). Uses embedded copies; writes a Depositphotos/
 * subfolder with <basename>.zip per design + depositphotos.csv. */
async function createDepositphotosZips() {
  const items = state.items.filter(i => i.selected && (i.title || i.description || (i.keywords || []).length));
  if (!items.length) { toast('No metadata yet — generate first.'); return; }
  if (!items.some(i => i.epsPath)) {
    toast('No embedded EPS/AI copies yet — embed your vector files first (Embed Metadata), then make the Depositphotos ZIPs.', 9000);
    return;
  }
  const settings = collectSettings();
  const rows = items.map(i => Object.assign({}, i, {
    filename: i.embedPath ? i.embedPath.split(/[\\/]/).pop() : i.filename
  }));
  const r = await window.api.createDepositphotosZips({
    items: items.map(i => ({ filename: i.filename, embedPath: i.embedPath || '',
      extraPaths: i.extraPaths || [], epsPath: i.epsPath || '' })),
    csv: MetaCore.csvForAgency(rows, 'depositphotos', settings),
    baseDir: outputFolder()
  });
  if (r.saved) {
    const missing = (r.missing || []).map(m => m.filename + ' (' + m.reason + ')');
    toast('Depositphotos ZIPs created in ' + r.folder + ': ' + r.zips.length +
      ' ZIP file(s), one per design, plus depositphotos.csv. Upload each ZIP to Depositphotos.' +
      (missing.length ? ' Skipped: ' + missing.join(', ') : ''), 14000);
  } else if (r.error) {
    const missing = (r.missing || []).map(m => m.filename + ' (' + m.reason + ')');
    toast(r.error + (missing.length ? ' Skipped: ' + missing.join(', ') : ''), 12000);
  }
}

/* ---------- events ---------- */
function bind() {
  bindHome();
  $('btnAddFiles').onclick = async () => addPaths(await window.api.pickFiles());
  $('btnAddFolder').onclick = async () => addPaths(await window.api.pickFolder());
  $('btnClearDone').onclick = () => { state.items = state.items.filter(i => i.status !== 'done'); render(); };
  $('btnClearAll').onclick = () => { if (confirm('Remove all items?')) { state.items = []; state.showFailedOnly = false; render(); } };
  $('btnGenerate').onclick = () => generateItems(state.items.filter(i => i.status === 'pending' || i.status === 'error'));
  // v0.7.2: retry ONLY the failed files; success/pending untouched. Uses the
  // same batch engine, so parallel/RPM/429 backoff, auto-embed and the
  // batch-complete popup all apply exactly as for Generate All.
  $('btnRegenFailed').onclick = () => {
    if (state.running) { toast('A batch is already running'); return; }
    const failed = MetaCore.failedItems(state.items);
    if (!failed.length) { toast('No failed files to regenerate.'); return; }
    toast('Regenerating ' + failed.length + ' failed file(s) only\u2026');
    generateItems(failed);
  };
  $('btnFilterFailed').onclick = () => { state.showFailedOnly = !state.showFailedOnly; render(); };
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
  $('btnReverseAll').onclick = reversePromptBulk;
  $('btnUploadPack').onclick = createUploadPack;
  $('btnDepositphotosZips').onclick = createDepositphotosZips;
  $('btnPickWatchFolder').onclick = async () => {
    const folder = await window.api.pickWatchFolder();
    if (folder) {
      state.settings.watchFolder = folder;
      $('watchFolderLabel').textContent = folder;
      $('setWatchEnabled').checked = true;
      await saveSettings();
      toast('Watch Folder on: ' + folder + ' — new files dropped there will be added and generated automatically.', 9000);
    }
  };
  $('setSeasonalPreset').onchange = e => { $('homeSeasonalPreset').value = e.target.value; };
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
  $('btnCloseSettings').onclick = () => $('settingsModal').classList.add('hidden');
  $('btnSaveSettings').onclick = async () => {
    const rawUrl = $('setAccountServerUrl').value.trim();
    if (rawUrl && !MetaCore.normalizeServerUrl(rawUrl)) {
      $('settingsMsg').textContent = 'Account Server URL is not valid — use a full address like https://accounts.example.com, or leave it empty.';
      toast('Account Server URL is not valid. Settings were not saved.', 8000);
      return;
    }
    await saveSettings({ accountServerUrl: rawUrl });
    $('setAccountServerUrl').value = state.settings.accountServerUrl || '';
    syncHomeControls();
    $('settingsMsg').textContent = 'Saved ✓';
    toast('Settings saved');
    // v0.8.0: setting/clearing the server URL takes effect immediately.
    const authOk = await checkAuth();
    if (!authOk) $('settingsModal').classList.add('hidden');
  };
  $('btnClearKey').onclick = async () => { await saveSettings({ clearApiKey: true }); toast('Saved Gemini key removed'); };
  $('btnAddApiKeys').onclick = async () => {
    const text=$('setApiKeysBulk').value.trim();if(!text){toast('Paste one or more Gemini API keys first.');return;}
    try{const r=await window.api.addGeminiKeys(text);state.apiKeys=r.apiKeys||[];state.hasApiKey=r.hasApiKey;$('setApiKeysBulk').value='';renderApiKeyList();updateGeminiPill();toast('Added '+r.added+' key(s). Duplicates: '+r.duplicates+', invalid: '+r.invalid+'. Maximum 15 keys.');}
    catch(e){toast(e.message||'Could not save API keys.',7000);}
  };
  $('btnTestApiKeys').onclick = async () => {
    $('apiKeyTestStatus').textContent='Testing saved keys…';
    try{const r=await window.api.testGeminiKeys();state.apiKeys=r.apiKeys||[];renderApiKeyList();const ok=(r.results||[]).filter(x=>x.ok).length;$('apiKeyTestStatus').textContent=ok+' of '+r.results.length+' key(s) passed the test.';}
    catch(e){$('apiKeyTestStatus').textContent=e.message||'Key test failed.';}
  };
  $('apiKeyList').onclick = async e => {
    const remove=e.target.closest('[data-key-remove]');const edit=e.target.closest('[data-key-edit]');
    try{
      if(remove){if(!confirm('Remove this saved API key?'))return;const r=await window.api.removeGeminiKey(remove.dataset.keyRemove);state.apiKeys=r.apiKeys||[];state.hasApiKey=r.hasApiKey;renderApiKeyList();updateGeminiPill();}
      if(edit){const key=prompt('Enter the replacement Gemini API key. The saved key is never revealed.');if(!key)return;const r=await window.api.replaceGeminiKey({id:edit.dataset.keyEdit,apiKey:key});state.apiKeys=r.apiKeys||[];renderApiKeyList();toast('API key replaced.');}
    }catch(err){toast(err.message||'Could not update API key.',7000);}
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
    if (e.target.dataset.act === 'ai') {
      item.aiGenerated = e.target.checked;
      if (item.aiGenerated && item.description) {
        item.description = MetaCore.withAiDisclosure(item.description, true);
        render();
        toast('AI disclosure added to the description (Dreamstime requires it for AI files).', 7000);
      }
    }
    if (e.target.dataset.field) render();
  });
  $('itemList').addEventListener('click', async e => {
    const act = e.target.dataset && e.target.dataset.act;
    if (!act) return;
    const item = findItem(e.target);
    if (!item) return;
    if (act === 'remove') { state.items = state.items.filter(i => i.id !== item.id); render(); }
    if (act === 'regen') { item.status = 'pending'; generateItems([item], { quiet: true }); }
    if (act === 'moreKw') { generateMoreKeywords(item); }
    if (act === 'swap') {
      const tmp = item.title; item.title = item.description; item.description = tmp;
      render(); toast('Title and description swapped.');
    }
    if (act === 'embed') { embedItems([item]); }
    if (act === 'copyTitle') { await navigator.clipboard.writeText(item.title || ''); toast('Title copied'); }
    if (act === 'copyDesc') { await navigator.clipboard.writeText(item.description || ''); toast('Description copied'); }
    if (act === 'copyKw') { await navigator.clipboard.writeText(keywordsText(item)); toast('Keywords copied'); }
    if (act === 'copyReverse') { await navigator.clipboard.writeText(item.reversePrompt || ''); toast('Reverse Prompt copied'); }
    if (act === 'reversePrompt') {
      e.target.disabled = true; e.target.textContent = 'Working…';
      try {
        if (await reversePromptFor(item)) { render(); backupNow(); toast('Reverse Prompt ready for ' + item.filename); }
        else render();
      } catch (err) { render(); toast('Reverse Prompt failed: ' + cleanErr(err.message), 9000); }
    }
  });
}

/* ---------- auto-update ---------- */
let updateDismissed = false;
let updatePopupShownFor = '';
let updatePopupDismissedFor = '';
function maybeShowUpdatePopup(st) {
  if (!st || st.status !== 'available' || !st.newVersion) return;
  if (updatePopupShownFor === st.newVersion || updatePopupDismissedFor === st.newVersion) return;
  updatePopupShownFor = st.newVersion;
  $('updateModalTitle').textContent = 'New version available: v' + st.newVersion;
  $('updateModalIntro').textContent = 'Great news — a newer Microstock Meta is ready. Here is what you get:';
  $('updateModalBenefits').innerHTML = MetaCore.updatePopupItems(st.newVersion, st.releaseNotes)
    .map(i => '<li>' + esc(i) + '</li>').join('');
  $('updateModalStatus').textContent = '';
  $('btnUpdateModalDownload').textContent = 'Download update';
  $('updateModal').classList.remove('hidden');
}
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
  const up = $('btnUpgrade');
  if (up) {
    up.disabled = st.status === 'checking' || st.status === 'downloading';
    up.innerHTML = st.status === 'checking' ? 'Checking…' : '&#128081; Upgrade';
  }
  if (upgradeClicked && st.status === 'uptodate') {
    upgradeClicked = false;
    toast('You are on the latest version (v' + MetaCore.APP_VERSION + ').');
  }
  if (upgradeClicked && (st.status === 'available' || st.status === 'error' || st.status === 'unsupported')) {
    upgradeClicked = false;
    if (st.status !== 'available') toast(msg || 'Update check failed. Please try again later.', 7000);
  }
  $('btnCheckUpdatesHelp').disabled = st.status === 'checking' || st.status === 'downloading';
  maybeShowUpdatePopup(st);
  if (!$('updateModal').classList.contains('hidden')) {
    if (st.status === 'downloading') $('updateModalStatus').textContent = msg;
    if (st.status === 'downloaded') {
      $('updateModalStatus').textContent = msg;
      $('btnUpdateModalDownload').textContent = 'Restart to update';
    }
  }
}
let upgradeClicked = false;
async function checkUpdates() {
  updateDismissed = false;
  renderUpdate({ status: 'checking', message: 'Checking for updates…' });
  try { renderUpdate(await window.api.checkForUpdates()); }
  catch (_) { renderUpdate({ status: 'error', message: 'Update check failed. Please try again later.' }); }
}
async function upgradeToLatest() {
  upgradeClicked = true;
  toast('Checking for the latest version…');
  await checkUpdates();
}
function bindUpdates() {
  $('btnCheckUpdates').onclick = checkUpdates;
  $('btnUpgrade').onclick = upgradeToLatest;
  $('btnCheckUpdatesHelp').onclick = checkUpdates;
  const dl = async () => { updateDismissed = false; try { renderUpdate(await window.api.downloadUpdate()); } catch (_) {} };
  $('btnDownloadUpdate').onclick = dl;
  $('btnUpdateDownload').onclick = dl;
  const install = () => window.api.installUpdate();
  $('btnRestartUpdate').onclick = install;
  $('btnUpdateRestart').onclick = install;
  $('btnUpdateDismiss').onclick = () => { updateDismissed = true; $('updateBar').classList.add('hidden'); };
  const later = () => {
    updatePopupDismissedFor = updatePopupShownFor;
    $('updateModal').classList.add('hidden');
  };
  $('btnUpdateLater').onclick = later;
  $('btnCloseUpdateModal').onclick = later;
  $('btnUpdateModalDownload').onclick = () => {
    if ($('btnUpdateModalDownload').textContent === 'Restart to update') install();
    else dl();
  };
  if (window.api.onUpdateEvent) window.api.onUpdateEvent(renderUpdate);
  if (window.api.updateInfo) window.api.updateInfo().then(renderUpdate).catch(() => {});
}



/* ---------- Batch complete popup + sound (v0.5.9) ---------- */
function playChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1318.5].forEach((freq, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.45);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.5);
    });
  } catch (_) { /* sound is best-effort */ }
}
function showBatchComplete(total, done, failed, settings) {
  const msg = failed
    ? `Finished with some failures: ${done} of ${total} files completed, ${failed} failed.`
    : `All ${total} file(s) completed successfully.`;
  $('batchDoneBody').innerHTML = '<p><strong>' + esc(msg) + '</strong></p>' +
    '<p>Total: ' + total + ' &nbsp; Successful: ' + done + ' &nbsp; Failed: ' + failed + '</p>';
  $('batchDoneModal').classList.remove('hidden');
  const sound = !settings || settings.completionSound !== false;
  if (sound) playChime();
  if ((!settings || settings.desktopNotifications !== false) && window.api.notifyBatchComplete) {
    window.api.notifyBatchComplete({ title: 'Microstock Meta — Batch Complete', body: msg, sound }).catch(() => {});
  }
}
function bindBatchDone() {
  const close = () => $('batchDoneModal').classList.add('hidden');
  $('btnCloseBatchDone').onclick = close;
  $('btnOkBatchDone').onclick = close;
}

/* ---------- What's New (v0.5.9) ---------- */
function renderWhatsNew() {
  $('whatsNewTitle').textContent = "What's New in v" + MetaCore.APP_VERSION;
  $('whatsNewBody').innerHTML = MetaCore.CHANGELOG.map(e =>
    '<h4>v' + esc(e.version) + '</h4><ul>' + e.items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>').join('');
}
function showWhatsNew() { renderWhatsNew(); $('whatsNewModal').classList.remove('hidden'); }
async function closeWhatsNew() {
  $('whatsNewModal').classList.add('hidden');
  if (state.settings.lastSeenVersion !== MetaCore.APP_VERSION) {
    state.settings.lastSeenVersion = MetaCore.APP_VERSION;
    try { await saveSettings(); } catch (_) { /* shown again next launch */ }
  }
}
function maybeShowWhatsNew() {
  if (MetaCore.shouldShowWhatsNew(state.settings.lastSeenVersion)) showWhatsNew();
}
function bindWhatsNew() {
  $('btnCloseWhatsNew').onclick = closeWhatsNew;
  $('btnOkWhatsNew').onclick = closeWhatsNew;
  const b = $('btnWhatsNewHelp');
  if (b) b.onclick = () => { $('helpModal').classList.add('hidden'); showWhatsNew(); };
}

/* Keyboard shortcuts (v0.7.0): Ctrl+Enter generate, Ctrl+S save all,
 * Ctrl+O add files, Ctrl+E embed. */
document.addEventListener('keydown', e => {
  const action = MetaCore.shortcutAction(e);
  if (!action) return;
  e.preventDefault();
  if (action === 'generate') generateItems(state.items.filter(i => i.status === 'pending' || i.status === 'error'));
  else if (action === 'saveAll') saveAllChanges();
  else if (action === 'addFiles') window.api.pickFiles().then(addPaths);
  else if (action === 'embed') embedItems(state.items.filter(i => i.selected));
});
/* Watch Folder events (v0.7.0) */
function renderWatchStatus(st) {
  const el = $('watchStatus');
  if (!el) return;
  el.textContent = st && st.enabled && st.active
    ? ' · Watching: ' + st.folder
    : (st && st.enabled ? ' · Watch Folder set but not active (folder missing?)' : '');
}
if (window.api.onWatchStatus) window.api.onWatchStatus(renderWatchStatus);
if (window.api.watchStatus) window.api.watchStatus().then(renderWatchStatus).catch(() => {});
if (window.api.onWatchFiles) window.api.onWatchFiles(async paths => {
  const added = await addPaths(paths);
  const pending = (added || []).filter(i => i.status === 'pending');
  if (pending.length && !state.running) {
    toast('Watch Folder: ' + pending.length + ' new file(s) — generating automatically…', 7000);
    generateItems(pending);
  } else if (pending.length) {
    toast('Watch Folder: ' + pending.length + ' new file(s) added (a batch is running — generate them next).', 9000);
  }
});


/* ---------- Account login (v0.8.0, Sign Up v0.8.1) ----------
 * Effective server URL = Settings URL, else the built-in
 * DEFAULT_SERVER_URL; both empty = no login (default). With a URL,
 * launch verifies the stored token (heartbeat in main); definitive
 * rejections and first launch show the login overlay (Login / Sign
 * Up tabs), an unreachable server falls back to the 3-day offline
 * grace with a toast. */
let startupDeferred = false;
function renderAuth() {
  const a = state.auth;
  const user = a.user || {};
  const who = user.name || user.email || '';
  const bottom = $('bottomAccount');
  if (bottom) {
    bottom.classList.toggle('hidden', !(a.required && a.loggedIn));
    bottom.textContent = (a.required && a.loggedIn)
      ? who + ' · ' + MetaCore.formatAccountExpiry(user.expiresAt) + (a.offline ? ' · Offline' : '')
      : '';
  }
  const logoutBtn = $('btnLogout');
  if (logoutBtn) logoutBtn.classList.toggle('hidden', !(a.required && a.loggedIn));
  const status = $('accountStatus');
  if (status) {
    status.textContent = !a.required
      ? 'No account server set — login is off.'
      : a.loggedIn
        ? 'Signed in as ' + (who || 'your account') + ' · ' +
          MetaCore.formatAccountExpiry(user.expiresAt) +
          (a.offline ? ' · working offline (server unreachable)' : '') +
          ' · Server: ' + a.serverUrl + (a.usingDefaultServer ? ' (built-in default)' : '')
        : 'Login is required. Server: ' + a.serverUrl +
          (a.usingDefaultServer ? ' (built-in default; enter a URL above to override it)' : '');
  }
  const server = $('loginServer');
  if (server) server.textContent = a.serverUrl || '';
}
let authTab = 'login';
function setAuthTab(tab) {
  authTab = tab === 'signup' ? 'signup' : 'login';
  $('tabLogin').classList.toggle('active', authTab === 'login');
  $('tabSignup').classList.toggle('active', authTab === 'signup');
  $('tabLogin').setAttribute('aria-selected', authTab === 'login' ? 'true' : 'false');
  $('tabSignup').setAttribute('aria-selected', authTab === 'signup' ? 'true' : 'false');
  $('loginForm').classList.toggle('hidden', authTab !== 'login');
  $('signupForm').classList.toggle('hidden', authTab !== 'signup');
}
function showLogin(errorMsg, successMsg, tab) {
  renderAuth();
  setAuthTab(tab || 'login');
  const err = $('loginError');
  err.textContent = errorMsg || '';
  err.classList.toggle('hidden', !errorMsg);
  const ok = $('loginSuccess');
  ok.textContent = successMsg || '';
  ok.classList.toggle('hidden', !successMsg);
  const email = $('loginEmail');
  if (!email.value && state.auth.lastEmail) email.value = state.auth.lastEmail;
  if (!email.value && state.auth.user && state.auth.user.email) email.value = state.auth.user.email;
  $('loginOverlay').classList.remove('hidden');
  setTimeout(() => {
    if (authTab === 'signup') { ($('signupName').value ? $('signupEmail') : $('signupName')).focus(); }
    else (email.value ? $('loginPassword') : email).focus();
  }, 50);
}
function hideLogin() {
  $('loginOverlay').classList.add('hidden');
  $('loginPassword').value = '';
  $('signupPassword').value = '';
  $('signupPasswordConfirm').value = '';
  $('loginError').classList.add('hidden');
  $('loginSuccess').classList.add('hidden');
  setAuthTab('login');
}
function applyAuthState(r) {
  state.auth = {
    required: !!(r && r.required),
    loggedIn: !!(r && r.loggedIn),
    user: (r && r.user) || null,
    serverUrl: (r && r.serverUrl) || MetaCore.effectiveServerUrl(state.settings.accountServerUrl),
    usingDefaultServer: !!(r && r.usingDefaultServer),
    offline: !!(r && r.offline),
    lastEmail: (r && r.lastEmail) || ''
  };
  renderAuth();
  return !!(r && r.ok);
}
/* Returns true when the app may be used (no login needed, signed in,
 * or inside the offline grace); otherwise shows the login overlay. */
async function checkAuth() {
  let r;
  try { r = await window.api.authStatus(); }
  catch (_) {
    // IPC failure must never lock the owner out when login is off
    // (Settings URL and built-in default both empty); with an
    // effective server, fall through to the login screen.
    const effective = MetaCore.effectiveServerUrl(state.settings.accountServerUrl);
    r = { required: !!effective, ok: !effective,
      loggedIn: false, serverUrl: effective,
      usingDefaultServer: !!effective && !state.settings.accountServerUrl,
      error: 'Cannot reach the account server. Check your internet connection and the server URL, then try again.' };
  }
  const ok = applyAuthState(r);
  if (ok) {
    hideLogin();
    if (r.offline) toast(r.error || 'Working offline — account server unreachable.', 9000);
  } else {
    showLogin(r.error || '');
  }
  return ok;
}
function finishSignedIn(email) {
  hideLogin();
  const who = (state.auth.user && (state.auth.user.name || state.auth.user.email)) || email;
  toast('Welcome, ' + who + ' · ' +
    MetaCore.formatAccountExpiry(state.auth.user && state.auth.user.expiresAt));
  if (startupDeferred) {
    startupDeferred = false;
    offerRestore();
    maybeShowWhatsNew();
  }
}
async function doLogin() {
  const email = $('loginEmail').value.trim();
  const password = $('loginPassword').value;
  if (!email || !password) { showLogin('Please enter your email and password.'); return; }
  const btn = $('btnLogin');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  try {
    const r = await window.api.authLogin({ email, password });
    if (applyAuthState(r) && r.loggedIn) {
      finishSignedIn(email);
    } else {
      showLogin((r && r.error) || 'Sign-in failed. Please try again.');
      $('loginPassword').value = '';
      $('loginPassword').focus();
    }
  } catch (e) {
    showLogin(cleanErr(e.message) || 'Sign-in failed. Please try again.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
}
async function doSignup() {
  const name = $('signupName').value.trim();
  const email = $('signupEmail').value.trim();
  const password = $('signupPassword').value;
  const confirm = $('signupPasswordConfirm').value;
  const fail = msg => showLogin(msg, '', 'signup');
  if (!name) { fail('Please enter your name.'); $('signupName').focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Please enter a valid email address.'); $('signupEmail').focus(); return;
  }
  if (!password) { fail('Please choose a password.'); $('signupPassword').focus(); return; }
  if (password !== confirm) {
    fail('Passwords do not match. Please type the same password twice.');
    $('signupPasswordConfirm').value = '';
    $('signupPasswordConfirm').focus();
    return;
  }
  const btn = $('btnSignup');
  btn.disabled = true;
  btn.textContent = 'Creating account…';
  try {
    const r = await window.api.authSignup({ name, email, password });
    if (r && r.pending) {
      // Created, awaiting approval: back to Login tab, email prefilled.
      applyAuthState(r);
      $('loginEmail').value = email;
      $('loginPassword').value = '';
      $('signupPassword').value = '';
      $('signupPasswordConfirm').value = '';
      showLogin('', r.message ||
        'Account created, waiting for approval. You can sign in after the administrator approves your account.',
        'login');
    } else if (applyAuthState(r) && r.loggedIn) {
      finishSignedIn(email); // server auto-approved: signed in right away
    } else {
      fail((r && r.error) || 'Sign-up failed. Please try again.');
    }
  } catch (e) {
    fail(cleanErr(e.message) || 'Sign-up failed. Please try again.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create Account';
  }
}
async function doLogout() {
  try { applyAuthState(await window.api.authLogout()); }
  catch (_) { state.auth.loggedIn = false; state.auth.user = null; renderAuth(); }
  usagePending = 0;
  if (state.auth.required) showLogin('You have been signed out.');
  else { hideLogin(); toast('Signed out.'); }
}
function bindAuth() {
  $('btnLogin').onclick = doLogin;
  $('btnSignup').onclick = doSignup;
  $('btnLogout').onclick = doLogout;
  $('tabLogin').onclick = () => showLogin('', '', 'login');
  $('tabSignup').onclick = () => showLogin('', '', 'signup');
  ['loginEmail', 'loginPassword'].forEach(id => {
    $(id).addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  });
  ['signupName', 'signupEmail', 'signupPassword', 'signupPasswordConfirm'].forEach(id => {
    $(id).addEventListener('keydown', e => { if (e.key === 'Enter') doSignup(); });
  });
}

/* Usage counting (v0.8.0): successful generations are aggregated and
 * sent to POST /usage as one debounced batch count. Failures keep the
 * count for the next flush (never block or fail a generation batch);
 * with no login configured the count is simply dropped. */
let usagePending = 0;
let usageTimer = null;
let usageSending = false;
function queueUsage(n) {
  if (!state.auth.required || !state.auth.loggedIn) return;
  usagePending += Math.max(0, Math.round(Number(n) || 0));
  clearTimeout(usageTimer);
  usageTimer = setTimeout(flushUsage, 1500);
}
async function flushUsage() {
  clearTimeout(usageTimer);
  if (usageSending || !usagePending) return;
  if (!state.auth.required || !state.auth.loggedIn) { usagePending = 0; return; }
  const count = usagePending;
  usageSending = true;
  try {
    const r = await window.api.authUsage(count);
    if (r && r.ok) usagePending = Math.max(0, usagePending - count);
    // Not ok (offline/server): keep the count; the next successful
    // generation or batch end retries with the accumulated total.
  } catch (_) { /* keep pending for the next flush */ }
  finally { usageSending = false; }
}

bind();
bindWhatsNew();
bindBatchDone();
bindUpdates();
bindAuth();
loadSettings().then(async () => {
  // v0.8.0: login gate first (no-op when no server URL is set);
  // restore prompt + What's New wait until signed in.
  const authOk = await checkAuth();
  if (authOk) { offerRestore(); maybeShowWhatsNew(); }
  else startupDeferred = true;
});
render();
