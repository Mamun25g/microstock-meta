'use strict';
/* v0.8.2 Sign Up + approval: Login/Sign Up tabs on the overlay,
 * POST /auth/signup {name,email,password,machineId,machineName}
 * (201 pending approval, or token+user when auto-approved, 409
 * email_exists), pending_approval login error, and the built-in
 * DEFAULT_SERVER_URL fallback (Settings URL wins; both empty = no
 * login, owner never locked out). Mock HTTP server + wiring checks. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const core = require('../src/lib/core.js');
const auth = require('../src/lib/auth.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('src/renderer/index.html');
const app = read('src/renderer/app.js');
const main = read('src/main.js');
const preload = read('src/preload.js');
const css = read('src/renderer/styles.css');
const coreSrc = read('src/lib/core.js');

test('v0.8.2 DEFAULT_SERVER_URL fallback: settings wins, default used, both empty = no login', () => {
  // Shipped empty until the server is deployed: no login required.
  assert.strictEqual(core.DEFAULT_SERVER_URL, '');
  assert.strictEqual(auth.DEFAULT_SERVER_URL, '');
  assert.strictEqual(core.effectiveServerUrl(''), '');
  assert.strictEqual(core.effectiveServerUrl(undefined), '');
  assert.strictEqual(core.effectiveServerUrl('', ''), '');
  // Settings URL wins over the built-in default.
  assert.strictEqual(
    core.effectiveServerUrl('https://custom.example.com/', 'https://microstock-meta.onrender.com'),
    'https://custom.example.com');
  // Empty/invalid Settings URL falls back to the built-in default.
  assert.strictEqual(
    core.effectiveServerUrl('', 'https://microstock-meta.onrender.com'),
    'https://microstock-meta.onrender.com');
  assert.strictEqual(
    core.effectiveServerUrl('not a url', 'microstock-meta.onrender.com'),
    'https://microstock-meta.onrender.com');
  // An unusable default can never half-lock the app.
  assert.strictEqual(core.effectiveServerUrl('', 'not a url'), '');
  // Single clearly-commented constant line, ready to fill after deploy.
  assert.strictEqual((coreSrc.match(/const DEFAULT_SERVER_URL/g) || []).length, 1);
  assert.ok(coreSrc.includes(
    '// Fill after deploy, e.g. "https://microstock-meta.onrender.com"'));
  // Main process resolves the effective URL everywhere it matters.
  assert.ok(main.includes('core.effectiveServerUrl(settings.accountServerUrl)'));
  assert.ok(main.includes('usingDefaultServer'));
  assert.ok(app.includes('MetaCore.effectiveServerUrl(state.settings.accountServerUrl)'));
});

test('v0.8.2 signup/login error message mapping', () => {
  const m = core.authErrorMessage;
  // Pending approval on login: exact clear message.
  assert.match(m({ code: 'pending_approval', status: 403 }, 'login'),
    /^Your account is waiting for approval\./);
  assert.match(m({ code: 'pending_approval', status: 401 }, 'login'),
    /waiting for approval/);
  assert.match(m({ message: 'Account pending approval' }, 'login'),
    /waiting for approval/);
  // Duplicate email on signup.
  assert.match(m({ code: 'email_exists', status: 409 }, 'signup'),
    /already exists\. Please sign in instead/);
  assert.match(m({ status: 409 }, 'signup'), /already exists/);
  assert.match(m({ message: 'Email already registered' }, 'signup'), /already exists/);
  // Weak / short password.
  assert.match(m({ code: 'weak_password', status: 400 }, 'signup'), /too weak or too short/);
  assert.match(m({ code: 'password_too_short', status: 400 }, 'signup'), /too weak or too short/);
  assert.match(m({ status: 400, message: 'Password must be at least 8 characters' }, 'signup'),
    /too weak or too short/);
  // Invalid email, unreachable server, generic signup failure.
  assert.match(m({ code: 'invalid_email', status: 400 }, 'signup'), /valid email/);
  assert.match(m({ code: 'network_error' }, 'signup'), /Cannot reach the account server/);
  assert.match(m({ status: 500 }, 'signup'), /Sign-up failed/);
  // Login mapping unchanged for the classic cases.
  assert.match(m({ code: 'invalid_credentials', status: 401 }, 'login'),
    /Wrong email or password/);
});

/* Mock account server implementing the v0.8.2 signup contract. */
function startMockServer() {
  const seen = { signups: [], logins: [] };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (status, obj) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url === '/auth/signup') {
        seen.signups.push(body);
        if (body.email === 'dup@example.com') return send(409, { error: 'email_exists' });
        if (String(body.password || '').length < 8) return send(400, { error: 'weak_password' });
        if (body.email === 'auto@example.com') {
          return send(201, {
            ok: true, token: 'tok-auto',
            user: { name: body.name, email: body.email, expires_at: '2027-01-31T00:00:00Z' }
          });
        }
        return send(201, { ok: true, pending: true });
      }
      if (req.url === '/auth/login') {
        seen.logins.push(body);
        if (body.email === 'pending@example.com') {
          return send(403, { error: 'pending_approval' });
        }
        return send(200, {
          token: 'tok-123',
          user: { name: 'Test Student', email: body.email, expires_at: '2027-01-31T00:00:00Z' }
        });
      }
      return send(404, { error: 'not_found' });
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, seen, url: 'http://127.0.0.1:' + server.address().port }));
  });
}

test('v0.8.2 mock server: signup pending, auto-approve, duplicate, weak, pending login', async () => {
  const { server, seen, url } = await startMockServer();
  const machine = {
    machineId: '11111111-2222-4333-8444-555555555555', machineName: 'TEST-PC'
  };
  try {
    // Pending approval: account created, no token.
    const pending = await auth.signup({
      serverUrl: url + '/', name: ' New Student ', email: 'pending@example.com',
      password: 'correct-horse', ...machine
    });
    assert.strictEqual(pending.pending, true);
    assert.strictEqual(pending.token, '');
    // Exact signup payload contract (camelCase machine fields).
    assert.deepStrictEqual(seen.signups[0], {
      name: 'New Student', email: 'pending@example.com',
      password: 'correct-horse',
      machineId: '11111111-2222-4333-8444-555555555555', machineName: 'TEST-PC'
    });

    // Auto-approve: token + user, same shape as login (auto-login).
    const auto = await auth.signup({
      serverUrl: url, name: 'Auto Student', email: 'auto@example.com',
      password: 'correct-horse', ...machine
    });
    assert.strictEqual(auto.pending, false);
    assert.strictEqual(auto.token, 'tok-auto');
    assert.deepStrictEqual(auto.user, {
      name: 'Auto Student', email: 'auto@example.com',
      expiresAt: '2027-01-31T00:00:00.000Z'
    });

    // Duplicate email -> 409 email_exists -> clear message.
    await assert.rejects(
      auth.signup({
        serverUrl: url, name: 'Dup', email: 'dup@example.com',
        password: 'correct-horse', ...machine
      }),
      e => e.status === 409 && e.code === 'email_exists' &&
        /already exists/.test(core.authErrorMessage(e, 'signup')));

    // Weak/short password -> clear message.
    await assert.rejects(
      auth.signup({
        serverUrl: url, name: 'Weak', email: 'weak@example.com',
        password: 'short', ...machine
      }),
      e => /too weak or too short/.test(core.authErrorMessage(e, 'signup')));

    // Login before approval -> pending_approval -> waiting message.
    await assert.rejects(
      auth.login({
        serverUrl: url, email: 'pending@example.com', password: 'correct-horse',
        machineId: machine.machineId, deviceName: 'TEST-PC'
      }),
      e => e.code === 'pending_approval' &&
        /^Your account is waiting for approval\./.test(
          core.authErrorMessage(e, 'login')));
  } finally {
    server.close();
  }
});

test('v0.8.2 signup unreachable server -> network_error -> cannot-reach message', async () => {
  await assert.rejects(
    auth.signup({
      serverUrl: 'http://127.0.0.1:1', name: 'A', email: 'a@b.com',
      password: 'correct-horse', machineId: 'm', machineName: 'PC', timeoutMs: 3000
    }),
    e => e.code === 'network_error' &&
      /Cannot reach the account server/.test(core.authErrorMessage(e, 'signup')));
});

test('v0.8.2 wiring: tabs, signup form, IPC, settings note, help', () => {
  for (const id of ['tabLogin', 'tabSignup', 'loginForm', 'signupForm',
    'signupName', 'signupEmail', 'signupPassword', 'signupPasswordConfirm',
    'btnSignup', 'loginSuccess', 'loginError', 'btnLogin']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('>Sign Up</button>'));
  assert.ok(html.includes('>Create Account</button>'));
  assert.ok(html.includes('Confirm password'));
  assert.ok(html.includes('built-in default')); // Settings note
  assert.ok(html.includes('<strong>Sign Up:</strong>')); // Help section
  assert.ok(html.includes('Account created, waiting for approval')); // Help
  assert.ok(html.includes('Your account is waiting for approval')); // Help
  // Renderer flow
  for (const fn of ['setAuthTab', 'doSignup', 'finishSignedIn']) {
    assert.ok(app.includes('function ' + fn) || app.includes('async function ' + fn), fn);
  }
  assert.ok(app.includes('window.api.authSignup({ name, email, password })'));
  assert.ok(app.includes('r.pending'));
  assert.ok(app.includes('Account created, waiting for approval'));
  assert.ok(app.includes('Passwords do not match'));
  assert.ok(app.includes("$('tabSignup').onclick"));
  // Main IPC + machine info + pending/auto-approve handling
  assert.ok(main.includes("ipcMain.handle('auth:signup'"));
  assert.ok(main.includes('authLib.signup({'));
  assert.ok(main.includes('machineName: os.hostname()'));
  assert.ok(main.includes('pending: true'));
  assert.ok(main.includes('Account created, waiting for approval'));
  assert.ok(main.includes('completeAuth(r.token, r.user, email,'));
  assert.ok(preload.includes('authSignup'));
  assert.ok(!preload.includes('authToken')); // token still never exposed
  assert.ok(css.includes('.auth-tabs'));
  assert.ok(css.includes('.auth-tab.active'));
  assert.ok(css.includes('.login-success'));
});

test('v0.8.2 version, whats new, help', () => {
  assert.strictEqual(core.APP_VERSION, '0.8.2');
  assert.strictEqual(require('../package.json').version, '0.8.2');
  assert.strictEqual(core.CHANGELOG[0].version, '0.8.2');
  assert.ok(core.CHANGELOG[1].items.some(i => /Sign Up/.test(i)));
  assert.ok(core.CHANGELOG[1].items.some(i => /waiting for approval/.test(i)));
  assert.ok(core.CHANGELOG[1].items.some(i => /already has an account/.test(i)));
  assert.ok(core.CHANGELOG[0].items.some(i => /Gemini Multi-API/.test(i)));
  assert.strictEqual(core.CHANGELOG[1].version, '0.8.1');
  assert.strictEqual(core.CHANGELOG[2].version, '0.8.0');
  assert.ok(html.includes('v0.8.2'));
  assert.ok(html.includes('Version: v0.8.2'));
  assert.strictEqual(core.shouldShowWhatsNew('0.8.0'), true);
  assert.strictEqual(core.shouldShowWhatsNew('0.8.2'), false);
});
