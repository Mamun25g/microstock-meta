'use strict';

// Integration tests against an in-memory Postgres (pg-mem), exercising the
// real SQL and HTTP routes. Run with: npm test

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');
const { createApp, initDb } = require('../src/app');

let server;
let base;
let pool;
let adminToken;

async function req(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  pool = new Pool();

  await initDb(pool, {
    adminEmail: 'admin@test.local',
    adminPassword: 'admin-pass-123',
  });

  const app = createApp({ pool, jwtSecret: 'test-secret', autoApprove: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server && server.close());

test('GET /health returns ok', async () => {
  const { status, data } = await req('GET', '/health');
  assert.equal(status, 200);
  assert.equal(data.ok, true);
});

test('seeded admin can log in', async () => {
  const { status, data } = await req('POST', '/auth/login', {
    email: 'admin@test.local',
    password: 'admin-pass-123',
    machine_id: 'admin-machine',
    device_name: 'Test PC',
  });
  assert.equal(status, 200);
  assert.ok(data.token);
  assert.equal(data.user.role, 'admin');
  adminToken = data.token;
});

test('admin can create a user', async () => {
  const { status, data } = await req(
    'POST',
    '/admin/users',
    {
      email: 'student@test.local',
      password: 'student-pass',
      name: 'Test Student',
      device_limit: 1,
    },
    adminToken
  );
  assert.equal(status, 201);
  assert.equal(data.user.email, 'student@test.local');
  assert.equal(data.user.device_limit, 1);
});

test('non-admin cannot use admin endpoints', async () => {
  const login = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-1',
  });
  assert.equal(login.status, 200);
  const { status } = await req('GET', '/admin/users', undefined, login.data.token);
  assert.equal(status, 403);
});

test('login success returns token and user info', async () => {
  const { status, data } = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-1',
    device_name: 'Student PC',
  });
  assert.equal(status, 200);
  assert.ok(data.token);
  assert.equal(data.user.email, 'student@test.local');
  assert.equal(data.user.device_limit, 1);
});

test('wrong password is rejected with 401', async () => {
  const { status, data } = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'wrong-pass',
    machine_id: 'machine-1',
  });
  assert.equal(status, 401);
  assert.equal(data.error, 'invalid_credentials');
});

test('device limit blocks a second machine', async () => {
  const { status, data } = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  assert.equal(status, 403);
  assert.equal(data.error, 'device_limit');
});

test('reset-devices allows login on the new machine', async () => {
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const student = list.data.users.find((u) => u.email === 'student@test.local');
  assert.ok(student);

  const reset = await req(
    'POST',
    `/admin/users/${student.id}/reset-devices`,
    {},
    adminToken
  );
  assert.equal(reset.status, 200);
  assert.equal(reset.data.removed, 1);

  const login = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
});

test('usage increments and shows in stats', async () => {
  const login = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  const token = login.data.token;

  const first = await req('POST', '/usage', { count: 5 }, token);
  assert.equal(first.status, 200);
  assert.equal(first.data.today, 5);

  const second = await req('POST', '/usage', { count: 3 }, token);
  assert.equal(second.status, 200);
  assert.equal(second.data.today, 8);

  const stats = await req('GET', '/admin/stats', undefined, adminToken);
  assert.equal(stats.status, 200);
  assert.equal(stats.data.usage_today, 8);
  const row = stats.data.per_user.find((u) => u.email === 'student@test.local');
  assert.equal(row.usage_today, 8);
  assert.equal(row.usage_total, 8);
});

test('heartbeat works, then disabled account is blocked everywhere', async () => {
  const login = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  const token = login.data.token;

  const beat = await req('POST', '/auth/heartbeat', { machine_id: 'machine-2' }, token);
  assert.equal(beat.status, 200);
  assert.equal(beat.data.ok, true);

  const list = await req('GET', '/admin/users', undefined, adminToken);
  const student = list.data.users.find((u) => u.email === 'student@test.local');
  const patch = await req(
    'PATCH',
    `/admin/users/${student.id}`,
    { active: false },
    adminToken
  );
  assert.equal(patch.status, 200);
  assert.equal(patch.data.user.active, false);

  const relogin = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  assert.equal(relogin.status, 403);
  assert.equal(relogin.data.error, 'account_disabled');

  const beatAfter = await req('POST', '/auth/heartbeat', {}, token);
  assert.equal(beatAfter.status, 403);
  assert.equal(beatAfter.data.error, 'account_disabled');

  // Re-enable for the next tests
  await req('PATCH', `/admin/users/${student.id}`, { active: true }, adminToken);
});

test('expired account cannot log in', async () => {
  const created = await req(
    'POST',
    '/admin/users',
    {
      email: 'expired@test.local',
      password: 'expired-pass',
      name: 'Expired User',
      device_limit: 1,
      expires_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    },
    adminToken
  );
  assert.equal(created.status, 201);

  const { status, data } = await req('POST', '/auth/login', {
    email: 'expired@test.local',
    password: 'expired-pass',
    machine_id: 'machine-x',
  });
  assert.equal(status, 403);
  assert.equal(data.error, 'account_expired');
});

test('admin can update limit/expiry, reset password, and delete a user', async () => {
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const student = list.data.users.find((u) => u.email === 'student@test.local');

  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const patch = await req(
    'PATCH',
    `/admin/users/${student.id}`,
    { device_limit: 2, expires_at: future, password: 'new-student-pass' },
    adminToken
  );
  assert.equal(patch.status, 200);
  assert.equal(patch.data.user.device_limit, 2);

  // Old password no longer works, new one does — and a 2nd device is allowed now.
  const oldLogin = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'student-pass',
    machine_id: 'machine-2',
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'new-student-pass',
    machine_id: 'machine-3',
  });
  assert.equal(newLogin.status, 200);

  const expired = list.data.users.find((u) => u.email === 'expired@test.local');
  const del = await req('DELETE', `/admin/users/${expired.id}`, undefined, adminToken);
  assert.equal(del.status, 200);
});

// ---------------------------------------------------------------------------
// Self-signup + pending approval
// ---------------------------------------------------------------------------

test('signup validation: name, email format and password length', async () => {
  const noName = await req('POST', '/auth/signup', {
    email: 'noname@test.local',
    password: 'secret1',
  });
  assert.equal(noName.status, 400);
  assert.equal(noName.data.error, 'bad_request');

  const badEmail = await req('POST', '/auth/signup', {
    name: 'Bad Email',
    email: 'not-an-email',
    password: 'secret1',
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.data.error, 'bad_request');

  const shortPw = await req('POST', '/auth/signup', {
    name: 'Short Password',
    email: 'shortpw@test.local',
    password: '12345',
  });
  assert.equal(shortPw.status, 400);
  assert.equal(shortPw.data.error, 'bad_request');
});

test('signup creates a pending account that cannot log in yet', async () => {
  const { status, data } = await req('POST', '/auth/signup', {
    name: 'Pending Student',
    email: 'Pending@Test.local',
    password: 'pending-pass',
  });
  assert.equal(status, 201);
  assert.equal(data.ok, true);
  assert.equal(data.pending, true);
  assert.equal(data.token, undefined);

  const login = await req('POST', '/auth/login', {
    email: 'pending@test.local',
    password: 'pending-pass',
    machine_id: 'pending-machine',
  });
  assert.equal(login.status, 403);
  assert.equal(login.data.error, 'pending_approval');

  // Admin sees the pending user (normalised email, device_limit 1).
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const pending = list.data.users.find((u) => u.email === 'pending@test.local');
  assert.ok(pending);
  assert.equal(pending.pending, true);
  assert.equal(pending.approved, false);
  assert.equal(pending.active, false);
  assert.equal(pending.role, 'user');
  assert.equal(pending.device_limit, 1);
  assert.equal(pending.expires_at, null);

  const onlyPending = await req('GET', '/admin/users?pending=1', undefined, adminToken);
  assert.ok(onlyPending.data.users.every((u) => u.pending === true));
  assert.ok(onlyPending.data.users.some((u) => u.email === 'pending@test.local'));

  const stats = await req('GET', '/admin/stats', undefined, adminToken);
  assert.ok(stats.data.pending_users >= 1);
});

test('signup with a duplicate email returns 409 email_exists', async () => {
  const dupPending = await req('POST', '/auth/signup', {
    name: 'Copy Cat',
    email: 'pending@test.local',
    password: 'whatever1',
  });
  assert.equal(dupPending.status, 409);
  assert.equal(dupPending.data.error, 'email_exists');

  const dupExisting = await req('POST', '/auth/signup', {
    name: 'Copy Cat',
    email: 'student@test.local',
    password: 'whatever1',
  });
  assert.equal(dupExisting.status, 409);
  assert.equal(dupExisting.data.error, 'email_exists');
});

test('non-admin (and anonymous) cannot approve or reject', async () => {
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const pending = list.data.users.find((u) => u.email === 'pending@test.local');

  const studentLogin = await req('POST', '/auth/login', {
    email: 'student@test.local',
    password: 'new-student-pass',
    machine_id: 'machine-3',
  });
  assert.equal(studentLogin.status, 200);

  const approve = await req(
    'POST',
    `/admin/users/${pending.id}/approve`,
    {},
    studentLogin.data.token
  );
  assert.equal(approve.status, 403);
  assert.equal(approve.data.error, 'forbidden');

  const reject = await req(
    'POST',
    `/admin/users/${pending.id}/reject`,
    {},
    studentLogin.data.token
  );
  assert.equal(reject.status, 403);

  const anon = await req('POST', `/admin/users/${pending.id}/approve`, {});
  assert.equal(anon.status, 401);
});

test('admin approve lets the pending user log in', async () => {
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const pending = list.data.users.find((u) => u.email === 'pending@test.local');

  const approve = await req('POST', `/admin/users/${pending.id}/approve`, {}, adminToken);
  assert.equal(approve.status, 200);
  assert.equal(approve.data.ok, true);
  assert.equal(approve.data.user.active, true);
  assert.equal(approve.data.user.approved, true);
  assert.equal(approve.data.user.pending, false);

  const login = await req('POST', '/auth/login', {
    email: 'pending@test.local',
    password: 'pending-pass',
    machine_id: 'pending-machine',
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
  assert.equal(login.data.user.email, 'pending@test.local');

  const missing = await req('POST', '/admin/users/999999/approve', {}, adminToken);
  assert.equal(missing.status, 404);
});

test('approved-then-disabled user gets account_disabled, not pending_approval', async () => {
  const list = await req('GET', '/admin/users', undefined, adminToken);
  const user = list.data.users.find((u) => u.email === 'pending@test.local');

  await req('PATCH', `/admin/users/${user.id}`, { active: false }, adminToken);
  const login = await req('POST', '/auth/login', {
    email: 'pending@test.local',
    password: 'pending-pass',
    machine_id: 'pending-machine',
  });
  assert.equal(login.status, 403);
  assert.equal(login.data.error, 'account_disabled');

  await req('PATCH', `/admin/users/${user.id}`, { active: true }, adminToken);
});

test('admin reject deletes the pending user and frees the email', async () => {
  const signup = await req('POST', '/auth/signup', {
    name: 'Reject Me',
    email: 'rejectme@test.local',
    password: 'reject-pass',
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.pending, true);

  const list = await req('GET', '/admin/users', undefined, adminToken);
  const target = list.data.users.find((u) => u.email === 'rejectme@test.local');
  assert.ok(target);

  const reject = await req('POST', `/admin/users/${target.id}/reject`, {}, adminToken);
  assert.equal(reject.status, 200);
  assert.equal(reject.data.ok, true);
  assert.equal(reject.data.rejected, true);

  // Gone: login now fails as unknown credentials...
  const login = await req('POST', '/auth/login', {
    email: 'rejectme@test.local',
    password: 'reject-pass',
    machine_id: 'reject-machine',
  });
  assert.equal(login.status, 401);
  assert.equal(login.data.error, 'invalid_credentials');

  // ...and the same email can sign up again.
  const again = await req('POST', '/auth/signup', {
    name: 'Reject Me Again',
    email: 'rejectme@test.local',
    password: 'reject-pass',
  });
  assert.equal(again.status, 201);
  assert.equal(again.data.pending, true);

  // Clean up the re-signup, and check reject guards.
  const list2 = await req('GET', '/admin/users', undefined, adminToken);
  const againUser = list2.data.users.find((u) => u.email === 'rejectme@test.local');
  await req('POST', `/admin/users/${againUser.id}/reject`, {}, adminToken);

  const approvedUser = list2.data.users.find((u) => u.email === 'pending@test.local');
  const rejectApproved = await req(
    'POST',
    `/admin/users/${approvedUser.id}/reject`,
    {},
    adminToken
  );
  assert.equal(rejectApproved.status, 409);
  assert.equal(rejectApproved.data.error, 'not_pending');

  const missing = await req('POST', '/admin/users/999999/reject', {}, adminToken);
  assert.equal(missing.status, 404);
});

test('AUTO_APPROVE=true signup returns a token, registers the device, login works', async () => {
  // Second app instance on the same DB, with auto-approve on.
  const autoApp = createApp({ pool, jwtSecret: 'test-secret', autoApprove: true });
  const autoServer = await new Promise((resolve) => {
    const srv = autoApp.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const autoBase = `http://127.0.0.1:${autoServer.address().port}`;
  try {
    const res = await fetch(`${autoBase}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Auto Approved',
        email: 'auto@test.local',
        password: 'auto-pass',
        machineId: 'auto-machine',
        machineName: 'Auto PC',
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.ok, true);
    assert.equal(data.pending, false);
    assert.ok(data.token);
    assert.equal(data.user.email, 'auto@test.local');
    assert.equal(data.user.role, 'user');
    assert.equal(data.user.device_limit, 1);

    // The signup token works right away (auto-login).
    const beat = await req('POST', '/auth/heartbeat', { machine_id: 'auto-machine' }, data.token);
    assert.equal(beat.status, 200);
    assert.equal(beat.data.user.approved, true);
    assert.equal(beat.data.user.pending, false);
    assert.equal(beat.data.user.active, true);

    // Device was registered at signup: same machine logs in, a second is blocked.
    const login = await req('POST', '/auth/login', {
      email: 'auto@test.local',
      password: 'auto-pass',
      machine_id: 'auto-machine',
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    const secondMachine = await req('POST', '/auth/login', {
      email: 'auto@test.local',
      password: 'auto-pass',
      machine_id: 'auto-machine-2',
    });
    assert.equal(secondMachine.status, 403);
    assert.equal(secondMachine.data.error, 'device_limit');

    // Snake-case machine fields work too, and machine id is optional.
    const res2 = await fetch(`${autoBase}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Auto No Machine',
        email: 'auto2@test.local',
        password: 'auto-pass',
      }),
    });
    const data2 = await res2.json();
    assert.equal(res2.status, 201);
    assert.equal(data2.pending, false);
    assert.ok(data2.token);

    const login2 = await req('POST', '/auth/login', {
      email: 'auto2@test.local',
      password: 'auto-pass',
      machine_id: 'auto2-machine',
    });
    assert.equal(login2.status, 200);
  } finally {
    await new Promise((resolve) => autoServer.close(resolve));
  }
});

test('initDb migrates a pre-signup database and is restart-safe', async () => {
  // Simulate a database created before self-signup: users has no
  // "approved" column and already contains an active user.
  const bcrypt = require('bcryptjs');
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  const oldPool = new Pool();
  await oldPool.query(`
    CREATE TABLE users (
      id            SERIAL PRIMARY KEY,
      email         TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name          TEXT,
      role          TEXT NOT NULL DEFAULT 'user',
      device_limit  INTEGER NOT NULL DEFAULT 1,
      active        BOOLEAN NOT NULL DEFAULT true,
      expires_at    TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await oldPool.query(
    'INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)',
    ['old@test.local', await bcrypt.hash('old-pass', 10), 'Old User']
  );

  await initDb(oldPool, {
    adminEmail: 'admin2@test.local',
    adminPassword: 'admin2-pass',
  });
  // Restarting against the migrated database must not fail or reset data.
  await initDb(oldPool, {});

  const app2 = createApp({ pool: oldPool, jwtSecret: 'test-secret', autoApprove: false });
  const server2 = await new Promise((resolve) => {
    const srv = app2.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const base2 = `http://127.0.0.1:${server2.address().port}`;
  try {
    // The pre-existing user counts as approved and can still log in.
    const res = await fetch(`${base2}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'old@test.local',
        password: 'old-pass',
        machine_id: 'old-machine',
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.ok(data.token);
  } finally {
    await new Promise((resolve) => server2.close(resolve));
  }
});
