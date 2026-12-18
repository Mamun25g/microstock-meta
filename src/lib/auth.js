'use strict';
/* Account server client (v0.8.0, Sign Up v0.8.1, main process / Node).
 * Talks to the effective account server URL (Settings -> Account /
 * Login, else core.DEFAULT_SERVER_URL; both empty = no login, never
 * called):
 *   POST {server}/auth/signup    {name, email, password, machineId, machineName}
 *                                -> 201 {ok:true, pending:true} awaiting
 *                                   approval, or {token, user} auto-approved;
 *                                   duplicate email = 409 email_exists
 *   POST {server}/auth/login     {email, password, machine_id, device_name}
 *                                (pending account = pending_approval)
 *                                -> {token, user:{name, email, expires_at}}
 *   POST {server}/auth/heartbeat {machine_id}  Authorization: Bearer <token>
 *                                -> {user:{...}} (user optional)
 *   POST {server}/auth/logout    {machine_id}  Authorization: Bearer <token>
 *   POST {server}/usage          {count}       Authorization: Bearer <token>
 * Errors carry {status, code, serverMessage} for core.authErrorMessage;
 * network failures get code 'network_error'. fetchFn is injectable for
 * tests. The token/password are never logged. */
const core = require('./core');

const DEFAULT_TIMEOUT_MS = 15000;

async function requestJson(serverUrl, pathName, opts) {
  const o = opts || {};
  const fetchFn = o.fetchFn || fetch;
  const url = core.normalizeServerUrl(serverUrl) + pathName;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (o.token) headers.Authorization = 'Bearer ' + o.token;
  let res;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), o.timeoutMs || DEFAULT_TIMEOUT_MS)
    : null;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(o.body || {}),
      signal: controller ? controller.signal : undefined
    });
  } catch (e) {
    const err = new Error('Cannot reach the account server (' + String((e && e.message) || e) + ')');
    err.code = 'network_error';
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await res.text().catch(() => '');
  let body = {};
  if (text) { try { body = JSON.parse(text); } catch (_) { body = {}; } }
  if (!res.ok) {
    const err = new Error(
      String(body.message || body.error || ('Account server error (HTTP ' + res.status + ')')));
    err.status = res.status;
    err.code = String(body.code || body.error || '');
    err.serverMessage = String(body.message || '');
    throw err;
  }
  return body;
}

function extractToken(body) {
  const b = body || {};
  const data = (b.data && typeof b.data === 'object') ? b.data : {};
  return String(b.token || b.access_token || b.accessToken ||
    data.token || data.access_token || data.accessToken || '');
}
function extractUser(body) {
  const b = body || {};
  const data = (b.data && typeof b.data === 'object') ? b.data : {};
  const user = b.user || data.user || null;
  if (user) return core.sanitizeAuthUser(user);
  // Flat response: {token, name, email, expires_at}
  if (b.email || b.name || b.expires_at || b.expiresAt) return core.sanitizeAuthUser(b);
  return null;
}

async function login(opts) {
  const o = opts || {};
  const body = await requestJson(o.serverUrl, '/auth/login', {
    fetchFn: o.fetchFn,
    timeoutMs: o.timeoutMs,
    body: {
      email: String(o.email || '').trim(),
      password: String(o.password || ''),
      machine_id: String(o.machineId || ''),
      device_name: String(o.deviceName || '')
    }
  });
  const token = extractToken(body);
  if (!token) {
    const err = new Error('The account server did not return a sign-in token. Please try again.');
    err.code = 'no_token';
    throw err;
  }
  return { token, user: extractUser(body) || core.sanitizeAuthUser({ email: o.email }) };
}

/* Sign up (v0.8.1): resolves {pending:true} when the account was
 * created but waits for administrator approval, or {pending:false,
 * token, user} when the server auto-approves (same shape as login,
 * so the caller can sign the user in immediately). */
async function signup(opts) {
  const o = opts || {};
  const body = await requestJson(o.serverUrl, '/auth/signup', {
    fetchFn: o.fetchFn,
    timeoutMs: o.timeoutMs,
    body: {
      name: String(o.name || '').trim(),
      email: String(o.email || '').trim(),
      password: String(o.password || ''),
      machineId: String(o.machineId || ''),
      machineName: String(o.machineName || o.deviceName || '')
    }
  });
  const token = extractToken(body);
  if (token) {
    return {
      pending: false, token,
      user: extractUser(body) || core.sanitizeAuthUser({ name: o.name, email: o.email })
    };
  }
  if (body && (body.pending || body.ok || extractUser(body))) {
    return { pending: true, token: '', user: extractUser(body) };
  }
  const err = new Error('The account server did not confirm the sign-up. Please try again.');
  err.code = 'signup_failed';
  throw err;
}

async function heartbeat(opts) {
  const o = opts || {};
  const body = await requestJson(o.serverUrl, '/auth/heartbeat', {
    fetchFn: o.fetchFn,
    timeoutMs: o.timeoutMs,
    token: o.token,
    body: { machine_id: String(o.machineId || '') }
  });
  return { user: extractUser(body) };
}

async function logout(opts) {
  const o = opts || {};
  await requestJson(o.serverUrl, '/auth/logout', {
    fetchFn: o.fetchFn,
    timeoutMs: o.timeoutMs,
    token: o.token,
    body: { machine_id: String(o.machineId || '') }
  });
  return { ok: true };
}

async function reportUsage(opts) {
  const o = opts || {};
  const count = Math.max(0, Math.min(100000, Math.round(Number(o.count) || 0)));
  if (!count) return { ok: true, skipped: true };
  await requestJson(o.serverUrl, '/usage', {
    fetchFn: o.fetchFn,
    timeoutMs: o.timeoutMs,
    token: o.token,
    body: { count }
  });
  return { ok: true, count };
}

module.exports = { login, signup, heartbeat, logout, reportUsage, requestJson, extractToken, extractUser, DEFAULT_SERVER_URL: core.DEFAULT_SERVER_URL };
