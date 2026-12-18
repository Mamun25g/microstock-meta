'use strict';
/* Gemini provider call (main process / Node). fetchFn injectable for tests. Never log the API key. */

function httpError(status, bodyText) {
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = (j.error && (j.error.message || j.error.status)) || j.message || '';
  } catch (_) { detail = String(bodyText || '').slice(0, 300); }
  const err = new Error('HTTP ' + status + (detail ? ': ' + detail : ''));
  err.status = status;
  return err;
}

function requestOptions(opts, extra) {
  const controller = new AbortController();
  const timeoutMs = Math.max(1000, Math.min(Number(opts.requestTimeoutMs) || 120000, 600000));
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);
  return { options: Object.assign({}, extra || {}, { signal: controller.signal }), cleanup: () => clearTimeout(timer) };
}

async function timedFetch(fetchFn, url, opts, extra) {
  const req = requestOptions(opts, extra);
  try { return await fetchFn(url, req.options); }
  catch (err) {
    if (err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err.message || '')))) {
      const timeout = new Error('Gemini request timed out. Check your connection and try again.');
      timeout.code = 'ETIMEDOUT'; throw timeout;
    }
    throw err;
  } finally { req.cleanup(); }
}

async function geminiGenerate(opts) {
  const { apiKey, model, prompt, imageBase64, mimeType } = opts;
  const fetchFn = opts.fetchFn || fetch;
  if (!apiKey) { const e = new Error('No Gemini API key saved. Add your free key in Settings.'); e.status = 401; throw e; }
  // One image normally; video sends several extracted frames (v0.5.8).
  const images = Array.isArray(opts.images) && opts.images.length
    ? opts.images
    : (imageBase64 ? [{ base64: imageBase64, mime: mimeType }] : []);
  const mediaParts = images.map(img => ({
    inline_data: { mime_type: img.mime || img.mimeType || 'image/jpeg', data: img.base64 }
  }));
  if (opts.fileUri) {
    mediaParts.push({ file_data: { mime_type: opts.fileMime || 'video/mp4', file_uri: opts.fileUri } });
  }
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const res = await timedFetch(fetchFn, url, opts, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }].concat(mediaParts) }],
      generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
    })
  });
  const text = await res.text();
  if (!res.ok) throw httpError(res.status, text);
  const j = JSON.parse(text);
  const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
  const out = parts.map(p => p.text || '').join('').trim();
  if (!out) throw new Error('Gemini returned an empty response');
  return out;
}

/* Gemini Files API resumable upload (for videos over the inline limit).
 * Returns {uri, mimeType, name}. fetchFn/sleepFn/readBytes injectable. */
async function uploadToFilesApi(opts) {
  const fetchFn = opts.fetchFn || fetch;
  const sleep = opts.sleepFn || (ms => new Promise(r => setTimeout(r, ms)));
  const bytes = opts.bytes;
  const mime = opts.mime || 'video/mp4';
  const start = await timedFetch(fetchFn, 'https://generativelanguage.googleapis.com/upload/v1beta/files', opts, {
    method: 'POST',
    headers: {
      'x-goog-api-key': opts.apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.length),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: opts.displayName || 'video' } })
  });
  if (!start.ok) throw httpError(start.status, await start.text());
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!uploadUrl) throw new Error('Gemini Files API did not return an upload URL');
  const up = await timedFetch(fetchFn, uploadUrl, opts, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize'
    },
    body: bytes
  });
  if (!up.ok) throw httpError(up.status, await up.text());
  let file = (JSON.parse(await up.text()) || {}).file || {};
  // Videos process asynchronously: poll until ACTIVE (max ~2 minutes).
  for (let i = 0; i < 60 && file.state === 'PROCESSING'; i++) {
    await sleep(opts.pollMs || 2000);
    const res = await timedFetch(fetchFn, 'https://generativelanguage.googleapis.com/v1beta/' + file.name, opts, {
      headers: { 'x-goog-api-key': opts.apiKey }
    });
    if (!res.ok) throw httpError(res.status, await res.text());
    file = JSON.parse(await res.text()) || file;
  }
  if (file.state === 'FAILED') throw new Error('Gemini could not process this video file.');
  if (!file.uri) throw new Error('Gemini Files API upload did not return a file URI');
  return { uri: file.uri, mimeType: file.mimeType || mime, name: file.name };
}

module.exports = { geminiGenerate, httpError, uploadToFilesApi, timedFetch };
