'use strict';
/* v0.8.0 optional account login: Account Server URL setting (empty =
 * no login), login overlay, encrypted token, machine ID, heartbeat
 * with 3-day offline grace, bottom-bar user/expiry/logout, usage
 * counting. Server contract exercised against a local mock server. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const core = require('../src/lib/core.js');
const auth = require('../src/lib/auth.js');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src/preload.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');

test('v0.8.0 settings sanitize: accountServerUrl default empty = no login', () => {
  assert.strictEqual(core.DEFAULTS.accountServerUrl, '');
  assert.strictEqual(core.sanitizeSettings({}).accountServerUrl, '');
  assert.strictEqual(core.sanitizeSettings(null).accountServerUrl, '');
  assert.strictEqual(core.sanitizeSettings({ accountServerUrl: '  ' }).accountServerUrl, '');
  // trailing slashes / whitespace trimmed
  assert.strictEqual(
    core.sanitizeSettings({ accountServerUrl: ' https://accounts.example.com/// ' }).accountServerUrl,
    'https://accounts.example.com');
  // missing scheme assumed https; localhost dev server assumed http
  assert.strictEqual(core.normalizeServerUrl('accounts.example.com'), 'https://accounts.example.com');
  assert.strictEqual(core.normalizeServerUrl('localhost:3000'), 'http://localhost:3000');
  assert.strictEqual(core.normalizeServerUrl('127.0.0.1:8080/'), 'http://127.0.0.1:8080');
  // sub-path kept, query/hash dropped
  assert.strictEqual(
    core.normalizeServerUrl('https://example.com/api/?x=1#y'), 'https://example.com/api');
  // unusable values become empty so a typo cannot half-lock the app
  for (const bad of ['not a url', 'ftp://example.com', 'https://', 42, {}, []]) {
    assert.strictEqual(core.normalizeServerUrl(bad), '', String(bad));
  }
});

test('v0.8.0 login error message mapping', () => {
  const m = core.authErrorMessage;
  assert.match(m({ code: 'invalid_credentials', status: 401 }, 'login'), /Wrong email or password/);
  assert.match(m({ status: 401 }, 'login'), /Wrong email or password/);
  assert.match(m({ code: 'account_disabled', status: 403 }, 'login'), /account has been disabled/);
  assert.match(m({ code: 'account_expired', status: 403 }, 'login'), /account has expired/);
  assert.match(m({ code: 'device_limit_reached', status: 403 }, 'login'), /Device limit reached/);
  assert.match(m({ code: 'network_error' }, 'login'), /Cannot reach the account server/);
  assert.match(m({ status: 404 }, 'login'), /Cannot reach the account server/);
  // heartbeat context: 401/invalid token = session expired, not wrong password
  assert.match(m({ code: 'invalid_token', status: 401 }, 'heartbeat'), /session has expired/);
  assert.match(m({ status: 401 }, 'heartbeat'), /session has expired/);
  assert.match(m({ code: 'token_expired' }, 'heartbeat'), /session has expired/);
  assert.match(m({ code: 'account_disabled' }, 'heartbeat'), /disabled/);
  assert.match(m({ code: 'account_expired' }, 'heartbeat'), /account has expired/);
  // human server message passes through; bare codes do not leak
  assert.strictEqual(
    m({ code: 'custom', message: 'Please verify your email first.' }, 'login'),
    'Please verify your email first.');
  assert.match(m({ code: 'weird_code' }, 'login'), /Sign-in failed/);
});

test('v0.8.0 machine id: generated once, then persisted and reused', () => {
  let generated = 0;
  const gen = () => { generated++; return '11111111-2222-4333-8444-555555555555'; };
  // first launch: nothing stored -> generate
  const stored = {};
  stored.machineId = core.ensureMachineId(stored.machineId, gen);
  assert.strictEqual(generated, 1);
  // later launches: stored UUID is reused, generator never called again
  for (let i = 0; i < 3; i++) {
    assert.strictEqual(core.ensureMachineId(stored.machineId, gen), stored.machineId);
  }
  assert.strictEqual(generated, 1);
  // corrupt stored value is replaced
  assert.strictEqual(core.ensureMachineId('not-a-uuid', gen),
    '11111111-2222-4333-8444-555555555555');
  assert.strictEqual(generated, 2);
  // main persists it in settings.json via crypto.randomUUID
  assert.ok(main.includes('core.ensureMachineId(raw.machineId, () => crypto.randomUUID())'));
  assert.ok(main.includes('raw.machineId = id'));
});

test('v0.8.0 offline grace: 3 days from last heartbeat, expiry still wins', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const base = { hasToken: true, now, expiresAt: '2027-01-31T00:00:00Z' };
  assert.strictEqual(core.OFFLINE_GRACE_MS, 3 * 24 * 60 * 60 * 1000);
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, lastHeartbeatAt: '2026-12-18T11:00:00Z' }), true);
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, lastHeartbeatAt: '2026-12-15T12:00:01Z' }), true); // just inside 3 days
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, lastHeartbeatAt: '2026-12-15T11:59:59Z' }), false); // just past 3 days
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, lastHeartbeatAt: '' }), false);
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, hasToken: false, lastHeartbeatAt: '2026-12-18T11:00:00Z' }), false);
  // account itself expired -> no grace even with a fresh heartbeat
  assert.strictEqual(core.offlineGraceAllowed(
    { ...base, expiresAt: '2026-12-01T00:00:00Z', lastHeartbeatAt: '2026-12-18T11:00:00Z' }), false);
  // no expiry on the account -> grace still applies
  assert.strictEqual(core.offlineGraceAllowed(
    { hasToken: true, now, expiresAt: '', lastHeartbeatAt: '2026-12-17T12:00:00Z' }), true);
});

test('v0.8.0 auth user sanitize + expiry label', () => {
  assert.deepStrictEqual(
    core.sanitizeAuthUser({ name: ' Test Student ', email: 'a@b.com', expires_at: '2027-01-31' }),
    { name: 'Test Student', email: 'a@b.com', expiresAt: '2027-01-31T00:00:00.000Z' });
  assert.deepStrictEqual(core.sanitizeAuthUser(null), { name: '', email: '', expiresAt: '' });
  assert.strictEqual(core.sanitizeAuthUser({ email: 'a@b.com', expiry: 'junk' }).expiresAt, '');
  assert.strictEqual(core.formatAccountExpiry('2027-01-31T00:00:00.000Z'), 'Expires 2027-01-31');
  assert.strictEqual(core.formatAccountExpiry(''), 'No expiry');
  assert.strictEqual(core.formatAccountExpiry(null), 'No expiry');
});

/* Mock account server implementing the documented contract. */
function startMockServer() {
  const seen = { logins: [], heartbeats: [], usage: [], logouts: 0 };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (status, obj) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url === '/auth/login') {
        seen.logins.push(body);
        if (body.email === 'disabled@example.com') return send(403, { error: 'account_disabled' });
        if (body.email === 'expired@example.com') return send(403, { error: 'account_expired' });
        if (body.email === 'device@example.com') return send(403, { error: 'device_limit_reached' });
        if (body.password !== 'correct-horse') return send(401, { error: 'invalid_credentials' });
        return send(200, {
          token: 'tok-123',
          user: { name: 'Test Student', email: body.email, expires_at: '2027-01-31T00:00:00Z' }
        });
      }
      if (req.headers.authorization !== 'Bearer tok-123') {
        return send(401, { error: 'invalid_token' });
      }
      if (req.url === '/auth/heartbeat') {
        seen.heartbeats.push(body);
        return send(200, { user: { name: 'Test Student', email: 'student@example.com', expires_at: '2027-02-28T00:00:00Z' } });
      }
      if (req.url === '/auth/logout') { seen.logouts++; return send(200, { ok: true }); }
      if (req.url === '/usage') { seen.usage.push(body); return send(200, { ok: true }); }
      return send(404, { error: 'not_found' });
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, seen, url: 'http://127.0.0.1:' + server.address().port }));
  });
}

test('v0.8.0 mock server: login, heartbeat, usage, logout, error codes', async () => {
  const { server, seen, url } = await startMockServer();
  try {
    const r = await auth.login({
      serverUrl: url + '/', email: 'student@example.com', password: 'correct-horse',
      machineId: '11111111-2222-4333-8444-555555555555', deviceName: 'TEST-PC'
    });
    assert.strictEqual(r.token, 'tok-123');
    assert.deepStrictEqual(r.user, {
      name: 'Test Student', email: 'student@example.com',
      expiresAt: '2027-01-31T00:00:00.000Z'
    });
    // exact login payload contract
    assert.deepStrictEqual(seen.logins[0], {
      email: 'student@example.com', password: 'correct-horse',
      machine_id: '11111111-2222-4333-8444-555555555555', device_name: 'TEST-PC'
    });

    const hb = await auth.heartbeat({
      serverUrl: url, token: r.token,
      machineId: '11111111-2222-4333-8444-555555555555'
    });
    assert.strictEqual(hb.user.expiresAt, '2027-02-28T00:00:00.000Z');
    assert.deepStrictEqual(seen.heartbeats[0],
      { machine_id: '11111111-2222-4333-8444-555555555555' });

    await auth.reportUsage({ serverUrl: url, token: r.token, count: 12 });
    assert.deepStrictEqual(seen.usage, [{ count: 12 }]);
    await auth.logout({ serverUrl: url, token: r.token, machineId: 'x' });
    assert.strictEqual(seen.logouts, 1);

    // every documented rejection maps to its clear English message
    const cases = [
      [{ email: 'student@example.com', password: 'wrong' }, /Wrong email or password/],
      [{ email: 'disabled@example.com', password: 'correct-horse' }, /disabled/],
      [{ email: 'expired@example.com', password: 'correct-horse' }, /account has expired/],
      [{ email: 'device@example.com', password: 'correct-horse' }, /Device limit reached/]
    ];
    for (const [creds, pattern] of cases) {
      await assert.rejects(
        auth.login({ serverUrl: url, machineId: 'm', deviceName: 'PC', ...creds }),
        e => pattern.test(core.authErrorMessage(e, 'login')));
    }
    // bad token on heartbeat -> session expired
    await assert.rejects(
      auth.heartbeat({ serverUrl: url, token: 'nope', machineId: 'm' }),
      e => /session has expired/.test(core.authErrorMessage(e, 'heartbeat')));
  } finally {
    server.close();
  }
});

test('v0.8.0 unreachable server -> network_error -> cannot-reach message', async () => {
  await assert.rejects(
    auth.login({
      serverUrl: 'http://127.0.0.1:1', email: 'a@b.com', password: 'x',
      machineId: 'm', deviceName: 'PC', timeoutMs: 3000
    }),
    e => e.code === 'network_error' &&
      /Cannot reach the account server/.test(core.authErrorMessage(e, 'login')));
});

test('v0.8.0 wiring: login screen, settings field, bottom bar, IPC', () => {
  for (const id of ['loginOverlay', 'loginEmail', 'loginPassword', 'btnLogin',
    'loginError', 'loginServer', 'setAccountServerUrl', 'accountStatus',
    'bottomAccount', 'btnLogout']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('Account Server URL'));
  assert.ok(html.includes('Empty (default) = no login'));
  assert.ok(html.includes('Sign In'));
  assert.ok(html.includes('src="../assets/icon.png"')); // app icon on login screen
  assert.ok(/Account \/ Login \(optional\)/.test(html)); // Help section
  assert.ok(html.includes('up to <strong>3 days</strong>')); // offline grace in Help
  // renderer flow
  for (const fn of ['checkAuth', 'doLogin', 'doLogout', 'showLogin', 'hideLogin',
    'renderAuth', 'bindAuth', 'queueUsage', 'flushUsage']) {
    assert.ok(app.includes('function ' + fn) || app.includes('async function ' + fn), fn);
  }
  assert.ok(app.includes('window.api.authStatus()'));
  assert.ok(app.includes('window.api.authLogin({ email, password })'));
  assert.ok(app.includes('window.api.authUsage(count)'));
  assert.ok(app.includes('usageCounted')); // one count per successful item per batch
  assert.ok(app.includes("item.status === 'done' && !usageCounted.has(item.id)"));
  assert.ok(app.includes('payload.settings.accountServerUrl = MetaCore.normalizeServerUrl'));
  assert.ok(app.includes('formatAccountExpiry')); // bottom bar expiry / No expiry
  // main IPC + encrypted token + generation guard
  for (const ch of ['auth:login', 'auth:heartbeat', 'auth:logout', 'auth:status', 'auth:usage']) {
    assert.ok(main.includes("ipcMain.handle('" + ch + "'"), ch);
  }
  assert.ok(main.includes('authTokenEnc'));
  assert.ok(main.includes('encryptSecret(token)')); // same safeStorage scheme as Gemini key
  assert.ok(main.includes('safeStorage.encryptString'));
  assert.ok(main.includes('deviceName: os.hostname()'));
  assert.strictEqual((main.match(/assertCanGenerate\(\);/g) || []).length, 2);
  // token never exposed to renderer state
  assert.ok(!preload.includes('authToken'));
  for (const fn of ['authLogin', 'authLogout', 'authStatus', 'authHeartbeat', 'authUsage']) {
    assert.ok(preload.includes(fn), fn);
  }
  assert.ok(css.includes('.login-overlay'));
  assert.ok(css.includes('.login-card'));
});

test('v0.8.0 version, whats new, help', () => {
  assert.strictEqual(core.APP_VERSION, '0.8.2');
  assert.strictEqual(require('../package.json').version, '0.8.2');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.2');
  assert.ok(core.CHANGELOG[1].items.some(i => /account login/i.test(i)));
  assert.ok(core.CHANGELOG[1].items.some(i => /3 days/.test(i)));
  assert.ok(core.CHANGELOG[1].items.some(i => /Logout/.test(i)));
  assert.ok(html.includes('v0.8.2'));
  assert.ok(html.includes('Version: v0.8.2'));
  assert.strictEqual(core.CHANGELOG[1].version, '0.8.0');
  assert.strictEqual(core.shouldShowWhatsNew('0.8.0'), true);
  assert.strictEqual(core.shouldShowWhatsNew('0.8.2'), false);
});
