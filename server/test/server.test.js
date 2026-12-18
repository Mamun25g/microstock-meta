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


// ---------------------------------------------------------------------------
// Student Usage Report (GET /admin/stats additive fields)
// ---------------------------------------------------------------------------

function todayDhakaForTest() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysForTest(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

let reportStats;

test('usage report: 7d/30d windows, totals and zero-filled daily series', async () => {
  const today = todayDhakaForTest();
  const day = (delta) => addDaysForTest(today, delta);

  // Create dedicated users so their per-user numbers are exact, and take
  // a baseline so overall totals / daily can be asserted as deltas
  // (earlier tests already recorded some usage today).
  async function makeUser(email, name) {
    const created = await req(
      'POST',
      '/admin/users',
      { email, password: 'report-pass', name, device_limit: 1 },
      adminToken
    );
    assert.equal(created.status, 201);
    return created.data.user.id;
  }
  // Tie-break pair created E-then-D on purpose: equal usage_30d, but D
  // has the larger usage_total, so D must rank first despite the higher id.
  const idE = await makeUser('report-e@test.local', 'Report E');
  const idD = await makeUser('report-d@test.local', 'Report D');
  const idA = await makeUser('report-a@test.local', 'Report A');
  const idB = await makeUser('report-b@test.local', 'Report B');
  const idC = await makeUser('report-c@test.local', 'Report C');
  const idF = await makeUser('report-f@test.local', 'Report F (no usage)');

  const before = (await req('GET', '/admin/stats', undefined, adminToken)).data;
  const dailyBefore = new Map((before.daily || []).map((d) => [d.date, d.total]));

  // Seed usage rows directly across the window boundaries.
  async function seed(userId, delta, count) {
    await pool.query(
      'INSERT INTO public.usage (user_id, date, count) VALUES ($1, $2, $3)',
      [userId, day(delta), count]
    );
  }
  // A: today 10, -6d 5 (inside 7d), -7d 100 (outside 7d, inside 30d),
  //    -29d 7 (inside 30d), -30d 1000 (outside 30d)
  await seed(idA, 0, 10);
  await seed(idA, -6, 5);
  await seed(idA, -7, 100);
  await seed(idA, -29, 7);
  await seed(idA, -30, 1000);
  // B: today 3, yesterday 50
  await seed(idB, 0, 3);
  await seed(idB, -1, 50);
  // C: only old usage, outside both windows
  await seed(idC, -31, 5000);
  // D/E: same 30d usage (20 at -2d); D also has 30 from -35d
  await seed(idD, -2, 20);
  await seed(idD, -35, 30);
  await seed(idE, -2, 20);
  // F: no usage rows at all

  const { status, data } = await req('GET', '/admin/stats', undefined, adminToken);
  assert.equal(status, 200);
  reportStats = data;

  const byEmail = (email) => data.per_user.find((u) => u.email === email);
  const a = byEmail('report-a@test.local');
  assert.equal(a.usage_today, 10);
  assert.equal(a.usage_7d, 15); // 10 + 5; the -7d row is excluded
  assert.equal(a.usage_30d, 122); // 10 + 5 + 100 + 7; the -30d row is excluded
  assert.equal(a.usage_total, 1122);
  assert.equal(a.last_active_date, today);

  const b = byEmail('report-b@test.local');
  assert.equal(b.usage_today, 3);
  assert.equal(b.usage_7d, 53);
  assert.equal(b.usage_30d, 53);
  assert.equal(b.usage_total, 53);
  assert.equal(b.last_active_date, today);

  const c = byEmail('report-c@test.local');
  assert.equal(c.usage_today, 0);
  assert.equal(c.usage_7d, 0);
  assert.equal(c.usage_30d, 0);
  assert.equal(c.usage_total, 5000);
  assert.equal(c.last_active_date, day(-31));

  const f = byEmail('report-f@test.local');
  assert.equal(f.usage_today, 0);
  assert.equal(f.usage_7d, 0);
  assert.equal(f.usage_30d, 0);
  assert.equal(f.usage_total, 0);
  assert.equal(f.last_active_date, null);

  // Overall totals move by exactly the seeded in-window amounts.
  assert.equal(data.usage_today - before.usage_today, 13);
  assert.equal(data.usage_7d - before.usage_7d, 108); // A15 + B53 + D20 + E20
  assert.equal(data.usage_30d - before.usage_30d, 215); // A122 + B53 + D20 + E20
  assert.equal(data.usage_total - before.usage_total, 6245);

  // Daily series: 30 zero-filled days, ascending, ending today (Dhaka).
  assert.equal(data.daily.length, 30);
  assert.equal(data.daily[0].date, day(-29));
  assert.equal(data.daily[29].date, today);
  assert.equal(data.date, today);
  for (let i = 0; i < 30; i += 1) {
    assert.equal(data.daily[i].date, day(i - 29));
    assert.equal(typeof data.daily[i].total, 'number');
  }
  const dailyAfter = new Map(data.daily.map((d) => [d.date, d.total]));
  const deltaOn = (delta) =>
    dailyAfter.get(day(delta)) - (dailyBefore.get(day(delta)) || 0);
  assert.equal(deltaOn(0), 13);
  assert.equal(deltaOn(-1), 50);
  assert.equal(deltaOn(-2), 40);
  assert.equal(deltaOn(-6), 5);
  assert.equal(deltaOn(-7), 100);
  assert.equal(deltaOn(-29), 7);
  assert.equal(deltaOn(-15), 0); // untouched day stays zero-filled
  assert.equal(dailyAfter.has(day(-30)), false); // outside the series
});

test('usage report: top_users ordering and /admin/users usage fields', async () => {
  assert.ok(reportStats, 'previous test seeded the report data');
  const top = reportStats.top_users;
  assert.ok(Array.isArray(top));
  assert.ok(top.length <= 10);

  const emails = top.map((u) => u.email);
  // Ranked by usage_30d (A 122, B 53), then the 20/20 tie broken by
  // usage_total (D 50 before E 20), and old-only C (30d = 0, total
  // 5000) ranks below everyone with recent usage.
  assert.equal(emails[0], 'report-a@test.local');
  assert.equal(emails[1], 'report-b@test.local');
  assert.ok(emails.indexOf('report-d@test.local') < emails.indexOf('report-e@test.local'));
  assert.ok(emails.indexOf('report-e@test.local') < emails.indexOf('report-c@test.local'));
  // A user who never generated usage is not a "top student".
  assert.equal(emails.includes('report-f@test.local'), false);

  const topA = top[0];
  assert.equal(topA.name, 'Report A');
  assert.equal(topA.usage_today, 10);
  assert.equal(topA.usage_7d, 15);
  assert.equal(topA.usage_30d, 122);
  assert.equal(topA.usage_total, 1122);
  assert.equal(topA.last_active_date, todayDhakaForTest());

  // The same additive fields are available on GET /admin/users.
  const list = await req('GET', '/admin/users', undefined, adminToken);
  assert.equal(list.status, 200);
  const a = list.data.users.find((u) => u.email === 'report-a@test.local');
  assert.equal(a.usage_today, 10);
  assert.equal(a.usage_7d, 15);
  assert.equal(a.usage_30d, 122);
  assert.equal(a.usage_total, 1122);
  assert.equal(a.last_active_date, todayDhakaForTest());
  const f = list.data.users.find((u) => u.email === 'report-f@test.local');
  assert.equal(f.usage_7d, 0);
  assert.equal(f.usage_30d, 0);
  assert.equal(f.last_active_date, null);
});

test('usage report: non-admin is forbidden, anonymous is unauthorized', async () => {
  const login = await req('POST', '/auth/login', {
    email: 'report-a@test.local',
    password: 'report-pass',
    machine_id: 'report-machine',
  });
  assert.equal(login.status, 200);

  const asStudent = await req('GET', '/admin/stats', undefined, login.data.token);
  assert.equal(asStudent.status, 403);
  assert.equal(asStudent.data.error, 'forbidden');

  const anon = await req('GET', '/admin/stats');
  assert.equal(anon.status, 401);
});

// ---------------------------------------------------------------------------
// Email notification + one-click approve/reject links
// ---------------------------------------------------------------------------

const jwtForTest = require('jsonwebtoken');

async function startMailApp(mailer) {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  const p = new Pool();
  await initDb(p, { adminEmail: 'boss@test.local', adminPassword: 'boss-pass-123' });
  const app = createApp({
    pool: p,
    jwtSecret: 'mail-test-secret',
    autoApprove: false,
    mailer,
    adminEmail: 'boss@test.local',
  });
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { srv, pool: p, base: `http://127.0.0.1:${srv.address().port}` };
}

async function reqAt(baseUrl, method, path, body, token) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* HTML page */ }
  return { status: res.status, data, text };
}

test('signup emails admin; approve link approves; second click says already approved', async () => {
  const sent = [];
  const { srv, base: b } = await startMailApp({
    sendSignupNotification: async (msg) => { sent.push(msg); },
  });
  try {
    const signup = await reqAt(b, 'POST', '/auth/signup', {
      name: 'Link Student', email: 'link@test.local', password: 'student-pass',
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.pending, true);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'boss@test.local');
    assert.equal(sent[0].name, 'Link Student');
    assert.equal(sent[0].email, 'link@test.local');
    assert.match(sent[0].approveUrl, /\/admin\/approve-link\?token=/);
    assert.match(sent[0].rejectUrl, /\/admin\/reject-link\?token=/);

    // Cannot log in before approval.
    const early = await reqAt(b, 'POST', '/auth/login', {
      email: 'link@test.local', password: 'student-pass', machine_id: 'm1',
    });
    assert.equal(early.status, 403);
    assert.equal(early.data.error, 'pending_approval');

    // The approve token must not work as a login (Bearer) token.
    const approveToken = new URL(sent[0].approveUrl).searchParams.get('token');
    const misuse = await reqAt(b, 'GET', '/admin/users', undefined, approveToken);
    assert.equal(misuse.status, 401);

    // One click approves (no login needed), HTML confirmation shown.
    const click = await reqAt(b, 'GET', new URL(sent[0].approveUrl).pathname +
      '?token=' + approveToken);
    assert.equal(click.status, 200);
    assert.match(click.text, /Student approved/);
    assert.match(click.text, /link@test\.local/);

    const login = await reqAt(b, 'POST', '/auth/login', {
      email: 'link@test.local', password: 'student-pass', machine_id: 'm1',
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    // Clicking again is harmless: already approved.
    const again = await reqAt(b, 'GET', '/admin/approve-link?token=' + approveToken);
    assert.equal(again.status, 200);
    assert.match(again.text, /Already approved/);

    // Reject link after approval does nothing.
    const rejectToken = new URL(sent[0].rejectUrl).searchParams.get('token');
    const rejectLate = await reqAt(b, 'GET', '/admin/reject-link?token=' + rejectToken);
    assert.equal(rejectLate.status, 200);
    assert.match(rejectLate.text, /Already approved/);
  } finally {
    srv.close();
  }
});

test('reject link deletes the pending signup and frees the email', async () => {
  const sent = [];
  const { srv, base: b } = await startMailApp({
    sendSignupNotification: async (msg) => { sent.push(msg); },
  });
  try {
    await reqAt(b, 'POST', '/auth/signup', {
      name: 'Spam Signup', email: 'spam@test.local', password: 'student-pass',
    });
    assert.equal(sent.length, 1);
    const rejectToken = new URL(sent[0].rejectUrl).searchParams.get('token');

    const click = await reqAt(b, 'GET', '/admin/reject-link?token=' + rejectToken);
    assert.equal(click.status, 200);
    assert.match(click.text, /Signup rejected/);

    // Email is free again: a fresh signup succeeds (and notifies again).
    const again = await reqAt(b, 'POST', '/auth/signup', {
      name: 'Real Student', email: 'spam@test.local', password: 'student-pass',
    });
    assert.equal(again.status, 201);
    assert.equal(sent.length, 2);

    // Old approve link now points at a deleted user id... unless the id
    // was reused; either way it must not approve the new account by
    // accident when ids differ. (pg-mem serial ids are not reused.)
    const oldApprove = new URL(sent[0].approveUrl).searchParams.get('token');
    const stale = await reqAt(b, 'GET', '/admin/approve-link?token=' + oldApprove);
    assert.equal(stale.status, 404);
    assert.match(stale.text, /Already handled/);
  } finally {
    srv.close();
  }
});

test('expired, tampered and wrong-purpose link tokens show an error page', async () => {
  const { srv, base: b, pool: p } = await startMailApp({
    sendSignupNotification: async () => {},
  });
  try {
    await reqAt(b, 'POST', '/auth/signup', {
      name: 'Expiry Student', email: 'expiry@test.local', password: 'student-pass',
    });
    const { rows } = await p.query(
      "SELECT id FROM public.users WHERE email = 'expiry@test.local'"
    );
    const uid = rows[0].id;

    const expired = jwtForTest.sign(
      { purpose: 'approve', sub: uid }, 'mail-test-secret', { expiresIn: '-1s' }
    );
    const r1 = await reqAt(b, 'GET', '/admin/approve-link?token=' + expired);
    assert.equal(r1.status, 400);
    assert.match(r1.text, /expired or invalid/i);

    const r2 = await reqAt(b, 'GET', '/admin/approve-link?token=not-a-token');
    assert.equal(r2.status, 400);

    const r3 = await reqAt(b, 'GET', '/admin/approve-link');
    assert.equal(r3.status, 400);

    // A reject token used on the approve endpoint is refused.
    const wrongPurpose = jwtForTest.sign(
      { purpose: 'reject', sub: uid }, 'mail-test-secret', { expiresIn: '7d' }
    );
    const r4 = await reqAt(b, 'GET', '/admin/approve-link?token=' + wrongPurpose);
    assert.equal(r4.status, 400);

    // Student is still pending after all of that.
    const login = await reqAt(b, 'POST', '/auth/login', {
      email: 'expiry@test.local', password: 'student-pass', machine_id: 'm1',
    });
    assert.equal(login.status, 403);
  } finally {
    srv.close();
  }
});

test('signup still works when SMTP is not configured or mail sending fails', async () => {
  // No mailer at all (SMTP env unset).
  const noMail = await startMailApp(null);
  try {
    const signup = await reqAt(noMail.base, 'POST', '/auth/signup', {
      name: 'No Mail', email: 'nomail@test.local', password: 'student-pass',
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.pending, true);
  } finally {
    noMail.srv.close();
  }

  // Mailer that throws (SMTP down / wrong password).
  const badMail = await startMailApp({
    sendSignupNotification: async () => { throw new Error('SMTP auth failed'); },
  });
  try {
    const signup = await reqAt(badMail.base, 'POST', '/auth/signup', {
      name: 'Bad Mail', email: 'badmail@test.local', password: 'student-pass',
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.pending, true);
  } finally {
    badMail.srv.close();
  }
});

test('createMailer returns null without SMTP env and builds links with a transport', async () => {
  const { createMailer } = require('../src/mailer');
  assert.equal(createMailer({}), null);
  assert.equal(createMailer({ SMTP_HOST: 'smtp.gmail.com' }), null);

  const sent = [];
  const mailer = createMailer(
    { SMTP_USER: 'boss@gmail.com' },
    { sendMail: async (msg) => { sent.push(msg); } }
  );
  assert.ok(mailer);
  await mailer.sendSignupNotification({
    to: 'boss@gmail.com',
    name: 'A <b>Student</b>',
    email: 'a@test.local',
    approveUrl: 'https://example.com/admin/approve-link?token=x',
    rejectUrl: 'https://example.com/admin/reject-link?token=y',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'boss@gmail.com');
  assert.match(sent[0].subject, /new signup/);
  assert.match(sent[0].text, /approve-link\?token=x/);
  assert.match(sent[0].html, /Approve student/);
  // Student-supplied name is escaped in HTML.
  assert.equal(sent[0].html.includes('<b>Student</b>'), false);
  assert.match(sent[0].html, /&lt;b&gt;/);
});

test('createMailer uses Resend HTTPS API when RESEND_API_KEY is set', async () => {
  const { createMailer } = require('../src/mailer');
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ id: 'email_123' }) };
  };
  // Resend wins even when SMTP vars are also present (Render free blocks SMTP).
  const mailer = createMailer(
    {
      RESEND_API_KEY: 're_test_key',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_USER: 'boss@gmail.com',
      SMTP_PASS: 'app-password',
    },
    undefined,
    fakeFetch
  );
  assert.ok(mailer);
  assert.equal(mailer.provider, 'resend');
  await mailer.sendSignupNotification({
    to: 'boss@gmail.com',
    name: 'A <b>Student</b>',
    email: 'a@test.local',
    approveUrl: 'https://example.com/admin/approve-link?token=x',
    rejectUrl: 'https://example.com/admin/reject-link?token=y',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer re_test_key');
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.from, 'Microstock Meta <onboarding@resend.dev>');
  assert.deepEqual(body.to, ['boss@gmail.com']);
  assert.match(body.subject, /new signup/);
  assert.match(body.text, /approve-link\?token=x/);
  assert.match(body.html, /Approve student/);
  assert.equal(body.html.includes('<b>Student</b>'), false);
  assert.match(body.html, /&lt;b&gt;/);
});

test('Resend mailer honours MAIL_FROM and throws on API error', async () => {
  const { createMailer } = require('../src/mailer');
  const calls = [];
  const okFetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ id: 'email_124' }) };
  };
  const mailer = createMailer(
    { RESEND_API_KEY: 're_test_key', MAIL_FROM: 'Microstock Meta <noreply@example.com>' },
    undefined,
    okFetch
  );
  await mailer.sendSignupNotification({
    to: 'boss@gmail.com', name: 'Stu', email: 's@test.local',
    approveUrl: 'https://example.com/a', rejectUrl: 'https://example.com/r',
  });
  assert.equal(JSON.parse(calls[0].opts.body).from, 'Microstock Meta <noreply@example.com>');

  const failFetch = async () => ({
    ok: false,
    status: 403,
    json: async () => ({ message: 'You can only send testing emails to your own email address' }),
  });
  const badMailer = createMailer({ RESEND_API_KEY: 're_bad' }, undefined, failFetch);
  await assert.rejects(
    badMailer.sendSignupNotification({
      to: 'boss@gmail.com', name: 'Stu', email: 's@test.local',
      approveUrl: 'https://example.com/a', rejectUrl: 'https://example.com/r',
    }),
    /Resend API error 403/
  );
});

// ---------------------------------------------------------------------------
// Forgot / reset password
// ---------------------------------------------------------------------------

test('forgot-password emails reset link; reset form changes password', async () => {
  const sent = [];
  const { srv, base: b } = await startMailApp({
    sendSignupNotification: async () => {},
    sendPasswordReset: async (msg) => { sent.push(msg); },
  });
  try {
    await reqAt(b, 'POST', '/auth/signup', {
      name: 'Forgetful Student', email: 'forget@test.local', password: 'old-pass-1',
    });
    // Approve via admin login so we can test login with new password.
    const admin = await reqAt(b, 'POST', '/auth/login', {
      email: 'boss@test.local', password: 'boss-pass-123', machine_id: 'boss-m',
    });
    const users = await reqAt(b, 'GET', '/admin/users', undefined, admin.data.token);
    const stu = users.data.users.find((u) => u.email === 'forget@test.local');
    await reqAt(b, 'POST', `/admin/users/${stu.id}/approve`, {}, admin.data.token);

    const forgot = await reqAt(b, 'POST', '/auth/forgot-password', {
      email: 'Forget@Test.local',
    });
    assert.equal(forgot.status, 200);
    assert.equal(forgot.data.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'forget@test.local');
    assert.match(sent[0].resetUrl, /\/auth\/reset-password\?token=.+/);
    const token = new URL(sent[0].resetUrl).searchParams.get('token');
    const payload = jwtForTest.verify(token, 'mail-test-secret');
    assert.equal(payload.purpose, 'reset');
    assert.ok(payload.exp - payload.iat <= 3600 && payload.exp - payload.iat > 3500);

    // Reset token must not work as a Bearer login token.
    const misuse = await reqAt(b, 'GET', '/admin/users', undefined, token);
    assert.equal(misuse.status, 401);

    // GET shows the English form.
    const page = await reqAt(b, 'GET', '/auth/reset-password?token=' + token);
    assert.equal(page.status, 200);
    assert.match(page.text, /Choose a new password/);
    assert.match(page.text, /name="password"/);

    // Mismatched confirm re-renders the form with an error.
    const form = new URLSearchParams({ token, password: 'new-pass-2', confirm: 'nope-nope' });
    const bad = await fetch(b + '/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    assert.equal(bad.status, 400);
    assert.match(await bad.text(), /do not match/);

    // Correct form POST changes the password.
    const good = new URLSearchParams({ token, password: 'new-pass-2', confirm: 'new-pass-2' });
    const done = await fetch(b + '/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: good.toString(),
    });
    assert.equal(done.status, 200);
    assert.match(await done.text(), /Password changed/);

    const oldLogin = await reqAt(b, 'POST', '/auth/login', {
      email: 'forget@test.local', password: 'old-pass-1', machine_id: 'm1',
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await reqAt(b, 'POST', '/auth/login', {
      email: 'forget@test.local', password: 'new-pass-2', machine_id: 'm1',
    });
    assert.equal(newLogin.status, 200);
    assert.ok(newLogin.data.token);
  } finally {
    srv.close();
  }
});

test('forgot-password never reveals whether an account exists', async () => {
  const sent = [];
  const { srv, base: b } = await startMailApp({
    sendSignupNotification: async () => {},
    sendPasswordReset: async (msg) => { sent.push(msg); },
  });
  try {
    for (const email of ['nobody@test.local', 'not-an-email', '', undefined]) {
      const r = await reqAt(b, 'POST', '/auth/forgot-password', { email });
      assert.equal(r.status, 200);
      assert.equal(r.data.ok, true);
      assert.match(r.data.message, /If an account with that email exists/);
    }
    assert.equal(sent.length, 0);
  } finally {
    srv.close();
  }

  // No mailer configured: still ok, no crash.
  const noMail = await startMailApp(null);
  try {
    await reqAt(noMail.base, 'POST', '/auth/signup', {
      name: 'No Mail Reset', email: 'nomailreset@test.local', password: 'student-pass',
    });
    const r = await reqAt(noMail.base, 'POST', '/auth/forgot-password', {
      email: 'nomailreset@test.local',
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  } finally {
    noMail.srv.close();
  }
});

test('reset-password rejects expired, tampered and wrong-purpose tokens', async () => {
  const { srv, base: b, pool: p } = await startMailApp({
    sendSignupNotification: async () => {},
    sendPasswordReset: async () => {},
  });
  try {
    await reqAt(b, 'POST', '/auth/signup', {
      name: 'Reset Expiry', email: 'resetexpiry@test.local', password: 'student-pass',
    });
    const { rows } = await p.query(
      "SELECT id FROM public.users WHERE email = 'resetexpiry@test.local'"
    );
    const uid = rows[0].id;
    const expired = jwtForTest.sign(
      { purpose: 'reset', sub: uid }, 'mail-test-secret', { expiresIn: '-1s' }
    );
    const wrongPurpose = jwtForTest.sign(
      { purpose: 'approve', sub: uid }, 'mail-test-secret', { expiresIn: '1h' }
    );
    for (const token of [expired, wrongPurpose, 'garbage', '']) {
      const page = await reqAt(b, 'GET', '/auth/reset-password?token=' + token);
      assert.equal(page.status, 400);
      assert.match(page.text, /expired or invalid/i);
      const post = await reqAt(b, 'POST', '/auth/reset-password', {
        token, password: 'brand-new-pass', confirm: 'brand-new-pass',
      });
      assert.equal(post.status, 400);
    }
    // Short password with a valid token is refused, password unchanged.
    const valid = jwtForTest.sign(
      { purpose: 'reset', sub: uid }, 'mail-test-secret', { expiresIn: '1h' }
    );
    const short = await reqAt(b, 'POST', '/auth/reset-password', {
      token: valid, password: '123', confirm: '123',
    });
    assert.equal(short.status, 400);
    assert.match(short.text, /at least 6 characters/);
  } finally {
    srv.close();
  }
});

test('Resend mailer sends password reset email to the student', async () => {
  const { createMailer } = require('../src/mailer');
  const calls = [];
  const mailer = createMailer(
    { RESEND_API_KEY: 're_test_key' },
    null,
    async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, status: 200, json: async () => ({ id: 'x' }) };
    }
  );
  await mailer.sendPasswordReset({
    to: 'student@test.local',
    name: 'Stu <Dent>',
    resetUrl: 'https://example.com/auth/reset-password?token=<redacted>',
  });
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].opts.body);
  assert.deepEqual(body.to, ['student@test.local']);
  assert.match(body.subject, /reset your password/i);
  assert.match(body.text, /reset-password/);
  assert.match(body.html, /Stu &lt;Dent&gt;/);
});
