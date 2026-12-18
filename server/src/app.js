'use strict';

const path = require('path');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { escapeHtml } = require('./mailer');

// ---------------------------------------------------------------------------
// Database schema (auto-created on startup)
// ---------------------------------------------------------------------------

async function initDb(pool, options = {}) {
  // Tables live in the public schema. Qualify every name: on Supabase an
  // unqualified check can match auth.users, and the transaction pooler
  // does not guarantee a search_path, so unqualified DDL can silently
  // target / miss the wrong schema.
  await pool.query('CREATE SCHEMA IF NOT EXISTS public');
  // Check public specifically: on Supabase, information_schema also lists
  // auth.users, which previously made this skip creating public.users.
  async function ensureTable(name, ddl) {
    const { rows } = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1",
      [name]
    );
    if (rows.length === 0) await pool.query(ddl);
  }
  await ensureTable('users', `
    CREATE TABLE IF NOT EXISTS public.users (
      id            SERIAL PRIMARY KEY,
      email         TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name          TEXT,
      role          TEXT NOT NULL DEFAULT 'user',
      device_limit  INTEGER NOT NULL DEFAULT 1,
      active        BOOLEAN NOT NULL DEFAULT true,
      approved      BOOLEAN NOT NULL DEFAULT true,
      expires_at    TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  // Migration for databases created before self-signup existed:
  // existing / admin-created users count as approved (default true);
  // only self-signup (POST /auth/signup) inserts approved = false.
  await pool.query(
    'ALTER TABLE public.users ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT true'
  );
  await ensureTable('devices', `
    CREATE TABLE IF NOT EXISTS public.devices (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      machine_id TEXT NOT NULL,
      name       TEXT,
      last_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (user_id, machine_id)
    );
  `);
  await ensureTable('usage', `
    CREATE TABLE IF NOT EXISTS public.usage (
      user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      date    DATE NOT NULL,
      count   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date)
    );
  `);

  await seedAdmin(pool, options);
}

// Create the first admin from ADMIN_EMAIL / ADMIN_PASSWORD, but only when
// no admin account exists yet. Later restarts never touch existing admins.
async function seedAdmin(pool, { adminEmail, adminPassword } = {}) {
  if (!adminEmail || !adminPassword) return false;

  const existing = await pool.query(
    "SELECT id FROM public.users WHERE role = 'admin' LIMIT 1"
  );
  if (existing.rows.length > 0) return false;

  const email = String(adminEmail).trim().toLowerCase();
  const hash = await bcrypt.hash(String(adminPassword), 10);

  const byEmail = await pool.query('SELECT id FROM public.users WHERE email = $1', [email]);
  if (byEmail.rows.length > 0) {
    // A plain user with the admin email exists but there is no admin yet:
    // promote it and set its password to ADMIN_PASSWORD.
    await pool.query(
      "UPDATE public.users SET role = 'admin', active = true, approved = true, password_hash = $1 WHERE email = $2",
      [hash, email]
    );
  } else {
    await pool.query(
      `INSERT INTO public.users (email, password_hash, name, role, device_limit, active, approved)
       VALUES ($1, $2, 'Admin', 'admin', 10, true, true)`,
      [email, hash]
    );
  }
  console.log(`[seed] Admin account ready: ${email}`);
  return true;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isExpired(user) {
  return Boolean(user.expires_at) && new Date(user.expires_at).getTime() <= Date.now();
}

// A self-signed-up user who has not been approved yet. Admin-created and
// pre-existing users have approved = true, so they are never "pending".
function isPending(user) {
  return user.approved === false;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name || null,
    role: user.role,
    device_limit: user.device_limit,
    active: user.active,
    approved: !isPending(user),
    pending: isPending(user),
    expires_at: user.expires_at || null,
    created_at: user.created_at || null,
  };
}

// Today's date in Asia/Dhaka (YYYY-MM-DD), so daily usage rolls over at
// local midnight for Bangladesh users instead of UTC midnight.
function todayDhaka() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// Shift a YYYY-MM-DD date string by whole days (UTC math, so no DST or
// server-timezone surprises). Used to compute usage-report window bounds
// in JS and pass them to SQL as plain date-string params, which behaves
// identically on real Postgres and pg-mem.
function addDays(dateStr, delta) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

// Normalise a DATE value coming back from the driver to YYYY-MM-DD.
// Real pg parses DATE as a Date at *local* midnight, pg-mem returns one
// at *UTC* midnight, and some drivers return the string as-is; handle
// all three without shifting the calendar day.
function normalizeDateString(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (n) => String(n).padStart(2, '0');
    const isLocalMidnight =
      value.getHours() === 0 && value.getMinutes() === 0 &&
      value.getSeconds() === 0 && value.getMilliseconds() === 0;
    if (isLocalMidnight) {
      return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  return String(value).slice(0, 10);
}

function parseDeviceLimit(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1000) return null;
  return n;
}

function parseExpiresAt(value) {
  // undefined = not provided, null/'' = clear (never expires)
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'invalid';
  return d.toISOString();
}

// ---------------------------------------------------------------------------
// App factory (pool is injected so tests can pass a pg-mem pool)
// ---------------------------------------------------------------------------

function createApp({ pool, jwtSecret, autoApprove, mailer, adminEmail, baseUrl }) {
  // mailer: optional { sendSignupNotification } (see src/mailer.js). When
  // absent (SMTP not configured), signups work as before, just no email.
  // adminEmail: where signup notifications go (ADMIN_EMAIL).
  // baseUrl: optional public origin for approve/reject links
  // (PUBLIC_BASE_URL); otherwise derived from the incoming request.
  // AUTO_APPROVE=true -> self-signup is approved immediately (no admin
  // approval step) and signup returns a login token. Default: false.
  const autoApproveSignup =
    autoApprove !== undefined
      ? Boolean(autoApprove)
      : String(process.env.AUTO_APPROVE || '').trim().toLowerCase() === 'true';
  if (!pool) throw new Error('createApp requires a pg pool');
  if (!jwtSecret) throw new Error('createApp requires a jwtSecret');

  const app = express();
  // Render sits behind a proxy; trust X-Forwarded-Proto/Host so links
  // built from the request use https:// and the public hostname.
  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  // The password-reset page is a plain HTML form.
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  // --- auth middleware: verify JWT, then load the fresh user row so that
  // disabling / expiring an account takes effect immediately. -------------
  async function requireAuth(req, res, next) {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : null;
      if (!token) {
        return res.status(401).json({ error: 'unauthorized', message: 'Missing token' });
      }
      let payload;
      try {
        payload = jwt.verify(token, jwtSecret);
      } catch {
        return res.status(401).json({ error: 'unauthorized', message: 'Invalid or expired token' });
      }
      // One-click approve/reject link tokens carry a purpose and must
      // never work as login tokens.
      if (payload.purpose) {
        return res.status(401).json({ error: 'unauthorized', message: 'Invalid or expired token' });
      }
      const { rows } = await pool.query('SELECT * FROM public.users WHERE id = $1', [payload.sub]);
      if (rows.length === 0) {
        return res.status(401).json({ error: 'unauthorized', message: 'Account no longer exists' });
      }
      req.user = rows[0];
      req.tokenPayload = payload;
      next();
    } catch (err) {
      next(err);
    }
  }

  // For app-facing endpoints: a disabled or expired account is blocked
  // even with a still-valid JWT.
  function requireUsableAccount(req, res, next) {
    if (isPending(req.user)) {
      return res.status(403).json({
        error: 'pending_approval',
        message:
          'Your account is waiting for admin approval. ' +
          'Please wait until the admin approves your signup, then log in.',
      });
    }
    if (!req.user.active) {
      return res.status(403).json({
        error: 'account_disabled',
        message: 'Your account has been disabled. Please contact the admin.',
      });
    }
    if (isExpired(req.user)) {
      return res.status(403).json({
        error: 'account_expired',
        message: 'Your account has expired. Please contact the admin to renew.',
      });
    }
    next();
  }

  function requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'forbidden', message: 'Admin access required' });
    }
    next();
  }

  // Register (or refresh) a device for a user, enforcing device_limit.
  // Returns { ok: true } or { status, body } describing the failure.
  async function registerDevice(user, machineId, deviceName) {
    const known = await pool.query(
      'SELECT id FROM public.devices WHERE user_id = $1 AND machine_id = $2',
      [user.id, machineId]
    );
    if (known.rows.length > 0) {
      await pool.query(
        'UPDATE public.devices SET last_seen = now(), name = COALESCE($1, name) WHERE id = $2',
        [deviceName ? String(deviceName) : null, known.rows[0].id]
      );
      return { ok: true };
    }
    const countRes = await pool.query(
      'SELECT COUNT(*)::int AS c FROM public.devices WHERE user_id = $1',
      [user.id]
    );
    if (countRes.rows[0].c >= user.device_limit) {
      return {
        ok: false,
        status: 403,
        body: {
          error: 'device_limit',
          message:
            `Device limit reached (${user.device_limit}). ` +
            'This account is already used on another computer. ' +
            'Ask the admin to reset your devices.',
        },
      };
    }
    await pool.query(
      'INSERT INTO public.devices (user_id, machine_id, name) VALUES ($1, $2, $3)',
      [user.id, machineId, deviceName ? String(deviceName) : null]
    );
    return { ok: true };
  }

  function loginResponse(user, machineId) {
    const token = jwt.sign(
      { sub: user.id, email: user.email, role: user.role, machine_id: machineId || null },
      jwtSecret,
      { expiresIn: '30d' }
    );
    return {
      token,
      user: {
        email: user.email,
        name: user.name || null,
        role: user.role,
        expires_at: user.expires_at || null,
        device_limit: user.device_limit,
      },
    };
  }

  // --- one-click approve / reject links -----------------------------------
  // Signed, purpose-scoped JWTs (7 days) emailed to the admin on signup.
  // Clicking needs no login; the signature is the authorization.
  function actionToken(purpose, userId, expiresIn) {
    return jwt.sign({ purpose, sub: userId }, jwtSecret, {
      expiresIn: expiresIn || '7d',
    });
  }

  function requestBaseUrl(req) {
    const configured =
      baseUrl || process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || '';
    if (configured) return String(configured).replace(/\/+$/, '');
    return `${req.protocol}://${req.get('host')}`;
  }

  // Email the admin about a pending signup. Best-effort: any failure is
  // logged and never fails the signup itself.
  async function notifyAdminOfSignup(req, user) {
    if (!mailer || !adminEmail) {
      console.log(
        '[mail] SMTP not configured; skipping signup notification ' +
          `for ${user.email} (approve from the admin panel)`
      );
      return;
    }
    try {
      const base = requestBaseUrl(req);
      await mailer.sendSignupNotification({
        to: adminEmail,
        name: user.name,
        email: user.email,
        approveUrl: `${base}/admin/approve-link?token=${actionToken('approve', user.id)}`,
        rejectUrl: `${base}/admin/reject-link?token=${actionToken('reject', user.id)}`,
      });
      console.log(`[mail] Signup notification sent to admin for ${user.email}`);
    } catch (err) {
      console.error(`[mail] Failed to send signup notification: ${err.message}`);
    }
  }

  function linkPage(res, status, title, message, footerHtml) {
    res.status(status).type('html').send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — Microstock Meta</title></head>
<body style="font-family:Arial,sans-serif;background:#f5f3ff;margin:0;padding:40px 16px">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,.08)">
<h2 style="color:#6d28d9;margin-top:0">${escapeHtml(title)}</h2>
<p style="color:#333;line-height:1.6">${message}</p>
${footerHtml === undefined
  ? '<p><a href="/" style="color:#6d28d9">Open the admin panel</a></p>'
  : footerHtml}
</div></body></html>`);
  }

  // Shared handler for GET /admin/approve-link and /admin/reject-link.
  // Registered before the authenticated admin router below.
  async function handleActionLink(purpose, req, res, next) {
    try {
      const token = req.query.token ? String(req.query.token) : '';
      let payload;
      try {
        payload = jwt.verify(token, jwtSecret);
      } catch {
        return linkPage(
          res, 400, 'Link expired or invalid',
          'This link is no longer valid. Please open the admin panel ' +
            'and approve or reject the student from Pending Approvals.'
        );
      }
      if (payload.purpose !== purpose || !payload.sub) {
        return linkPage(
          res, 400, 'Link expired or invalid',
          'This link is no longer valid. Please open the admin panel ' +
            'and approve or reject the student from Pending Approvals.'
        );
      }
      const { rows } = await pool.query('SELECT * FROM public.users WHERE id = $1', [
        payload.sub,
      ]);
      const user = rows[0];
      if (!user) {
        return linkPage(
          res, 404, 'Already handled',
          'This signup no longer exists. It may already have been rejected.'
        );
      }
      const who = `<strong>${escapeHtml(user.name || user.email)}</strong> (${escapeHtml(user.email)})`;
      if (purpose === 'approve') {
        if (!isPending(user)) {
          return linkPage(res, 200, 'Already approved',
            `${who} is already approved and can log in. Nothing more to do.`);
        }
        await pool.query(
          'UPDATE public.users SET approved = true, active = true WHERE id = $1',
          [user.id]
        );
        return linkPage(res, 200, 'Student approved ✅',
          `${who} has been approved and can now log in to Microstock Meta.`);
      }
      // reject
      if (!isPending(user)) {
        return linkPage(res, 200, 'Already approved',
          `${who} is already approved, so this reject link did nothing. ` +
            'Disable the account from the admin panel if needed.');
      }
      await pool.query('DELETE FROM public.users WHERE id = $1', [user.id]);
      return linkPage(res, 200, 'Signup rejected',
        `The pending signup for ${who} has been deleted. ` +
          'They can sign up again later if needed.');
    } catch (err) {
      next(err);
    }
  }


  // --- forgot / reset password -------------------------------------------
  // POST /auth/forgot-password always answers ok (no account probing):
  // if the email exists, a signed reset link (purpose=reset, 1 hour) is
  // emailed to the student. GET /auth/reset-password shows an English
  // form; POST sets the new bcrypt hash. Existing login tokens are
  // stateless JWTs and stay valid until they expire (simple by design);
  // the student just signs in with the new password.
  const FORGOT_OK = {
    ok: true,
    message:
      'If an account with that email exists, a password reset link ' +
      'has been sent. Please check your inbox (and spam folder).',
  };

  app.post('/auth/forgot-password', async (req, res, next) => {
    try {
      const email = String((req.body && req.body.email) || '')
        .trim()
        .toLowerCase();
      if (email && email.length <= 254 && EMAIL_RE.test(email)) {
        const { rows } = await pool.query(
          'SELECT * FROM public.users WHERE email = $1',
          [email]
        );
        const user = rows[0];
        if (user) {
          if (mailer && typeof mailer.sendPasswordReset === 'function') {
            try {
              const base = requestBaseUrl(req);
              await mailer.sendPasswordReset({
                to: user.email,
                name: user.name,
                resetUrl:
                  `${base}/auth/reset-password?token=` +
                  actionToken('reset', user.id, '1h'),
              });
              console.log(`[mail] Password reset email sent for ${user.email}`);
            } catch (err) {
              console.error(
                `[mail] Failed to send password reset email: ${err.message}`
              );
            }
          } else {
            console.log(
              '[mail] Email not configured; cannot send password reset ' +
                `for ${user.email} (admin can reset it from the panel)`
            );
          }
        }
      }
      return res.json(FORGOT_OK);
    } catch (err) {
      next(err);
    }
  });

  function verifyResetToken(token) {
    try {
      const payload = jwt.verify(String(token || ''), jwtSecret);
      if (payload.purpose !== 'reset' || !payload.sub) return null;
      return payload;
    } catch {
      return null;
    }
  }

  function resetPage(res, status, token, errorMsg) {
    res.status(status).type('html').send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reset password — Microstock Meta</title></head>
<body style="font-family:Arial,sans-serif;background:#f5f3ff;margin:0;padding:40px 16px">
<div style="max-width:420px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(0,0,0,.08)">
<h2 style="color:#6d28d9;margin-top:0;text-align:center">Choose a new password</h2>
${errorMsg ? `<p style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:10px 12px">${escapeHtml(errorMsg)}</p>` : ''}
<form method="POST" action="/auth/reset-password">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<p><label>New password<br>
<input type="password" name="password" required minlength="6"
  autocomplete="new-password" placeholder="At least 6 characters"
  style="width:100%;box-sizing:border-box;padding:11px;margin-top:6px;border:1px solid #ddd;border-radius:8px"></label></p>
<p><label>Type it again<br>
<input type="password" name="confirm" required minlength="6"
  autocomplete="new-password" placeholder="Same password again"
  style="width:100%;box-sizing:border-box;padding:11px;margin-top:6px;border:1px solid #ddd;border-radius:8px"></label></p>
<p><button type="submit"
  style="width:100%;background:#6d28d9;color:#fff;border:0;padding:13px;border-radius:8px;font-size:15px;font-weight:bold;cursor:pointer">Save new password</button></p>
</form>
<p style="color:#666;font-size:13px;text-align:center">After saving, open
Microstock Meta and sign in with your new password.</p>
</div></body></html>`);
  }

  const RESET_LINK_INVALID =
    'This password reset link is no longer valid (links work for 1 hour). ' +
    'Please open Microstock Meta, tap "Forgot password?" and ask for a new link.';

  app.get('/auth/reset-password', (req, res) => {
    const token = req.query.token ? String(req.query.token) : '';
    if (!verifyResetToken(token)) {
      return linkPage(res, 400, 'Link expired or invalid', RESET_LINK_INVALID, '');
    }
    return resetPage(res, 200, token, '');
  });

  app.post('/auth/reset-password', async (req, res, next) => {
    try {
      const body = req.body || {};
      const token = body.token ? String(body.token) : '';
      const payload = verifyResetToken(token);
      if (!payload) {
        return linkPage(res, 400, 'Link expired or invalid', RESET_LINK_INVALID, '');
      }
      const password = body.password ? String(body.password) : '';
      const confirm = body.confirm ? String(body.confirm) : '';
      if (!password || password.length < 6) {
        return resetPage(res, 400, token,
          'Password must be at least 6 characters. Please try again.');
      }
      if (confirm && confirm !== password) {
        return resetPage(res, 400, token,
          'The two passwords do not match. Please type the same password twice.');
      }
      const { rows } = await pool.query(
        'SELECT id FROM public.users WHERE id = $1',
        [payload.sub]
      );
      if (rows.length === 0) {
        return linkPage(res, 404, 'Account not found',
          'This account no longer exists. Please contact the administrator.', '');
      }
      const hash = await bcrypt.hash(password, 10);
      await pool.query(
        'UPDATE public.users SET password_hash = $1 WHERE id = $2',
        [hash, payload.sub]
      );
      return linkPage(
        res, 200, 'Password changed ✅',
        'Your new password is saved. Open Microstock Meta and sign in ' +
          'with your email and the new password.',
        ''
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/admin/approve-link', (req, res, next) => handleActionLink('approve', req, res, next));
  app.get('/admin/reject-link', (req, res, next) => handleActionLink('reject', req, res, next));

  // --- health -------------------------------------------------------------
  app.get('/health', async (req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, service: 'microstock-meta-server', time: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // --- signup ---------------------------------------------------------------
  // Self-signup from the desktop app. By default the account is created
  // pending (active = false, approved = false) and cannot log in until an
  // admin approves it in the admin panel. With AUTO_APPROVE=true the
  // account is active immediately and a login token is returned so the
  // app can auto-login; send machine_id/machine_name (or machineId/
  // machineName) to register the device exactly like login does.
  app.post('/auth/signup', async (req, res, next) => {
    try {
      const body = req.body || {};
      const name = body.name ? String(body.name).trim() : '';
      const email = body.email ? String(body.email).trim().toLowerCase() : '';
      const password = body.password ? String(body.password) : '';
      const machineIdRaw = body.machine_id || body.machineId || null;
      const deviceName = body.device_name || body.machineName || body.deviceName || null;

      if (!name) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'Name is required',
        });
      }
      if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'A valid email address is required',
        });
      }
      if (!password || password.length < 6) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'Password must be at least 6 characters',
        });
      }

      const dup = await pool.query('SELECT id FROM public.users WHERE email = $1', [email]);
      if (dup.rows.length > 0) {
        return res.status(409).json({
          error: 'email_exists',
          message: 'An account with this email already exists. Please log in instead.',
        });
      }

      const hash = await bcrypt.hash(password, 10);
      let user;
      try {
        const { rows } = await pool.query(
          `INSERT INTO public.users (email, password_hash, name, role, device_limit, active, approved, expires_at)
           VALUES ($1, $2, $3, 'user', 1, $4, $4, NULL)
           RETURNING *`,
          [email, hash, name, autoApproveSignup]
        );
        user = rows[0];
      } catch (err) {
        // Lost a race with a simultaneous signup for the same email.
        if (err && err.code === '23505') {
          return res.status(409).json({
            error: 'email_exists',
            message: 'An account with this email already exists. Please log in instead.',
          });
        }
        throw err;
      }

      if (!autoApproveSignup) {
        // Pending approval: no token until an admin approves the account.
        // Notify the admin by email (best-effort, never fails signup).
        await notifyAdminOfSignup(req, user);
        return res.status(201).json({ ok: true, pending: true });
      }

      const machineId = machineIdRaw ? String(machineIdRaw) : null;
      if (machineId) {
        const reg = await registerDevice(user, machineId, deviceName);
        if (!reg.ok) return res.status(reg.status).json(reg.body);
      }
      return res.status(201).json({ ok: true, pending: false, ...loginResponse(user, machineId) });
    } catch (err) {
      next(err);
    }
  });

  // --- login --------------------------------------------------------------
  app.post('/auth/login', async (req, res, next) => {
    try {
      const { email, password, machine_id, device_name } = req.body || {};
      if (!email || !password || !machine_id) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'email, password and machine_id are required',
        });
      }

      const { rows } = await pool.query('SELECT * FROM public.users WHERE email = $1', [
        String(email).trim().toLowerCase(),
      ]);
      const user = rows[0];

      // Same error for unknown email and wrong password (no account probing).
      if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
        return res.status(401).json({
          error: 'invalid_credentials',
          message: 'Invalid email or password',
        });
      }
      if (isPending(user)) {
        return res.status(403).json({
          error: 'pending_approval',
          message:
            'Your account is waiting for admin approval. ' +
            'Please wait until the admin approves your signup, then log in.',
        });
      }
      if (!user.active) {
        return res.status(403).json({
          error: 'account_disabled',
          message: 'Your account has been disabled. Please contact the admin.',
        });
      }
      if (isExpired(user)) {
        return res.status(403).json({
          error: 'account_expired',
          message: 'Your account has expired. Please contact the admin to renew.',
        });
      }

      // Device check
      const machineId = String(machine_id);
      const reg = await registerDevice(user, machineId, device_name);
      if (!reg.ok) return res.status(reg.status).json(reg.body);

      res.json(loginResponse(user, machineId));
    } catch (err) {
      next(err);
    }
  });

  // --- heartbeat ------------------------------------------------------------
  app.post('/auth/heartbeat', requireAuth, requireUsableAccount, async (req, res, next) => {
    try {
      const machineId =
        (req.body && req.body.machine_id) || req.tokenPayload.machine_id || null;
      if (machineId) {
        const upd = await pool.query(
          'UPDATE public.devices SET last_seen = now() WHERE user_id = $1 AND machine_id = $2',
          [req.user.id, String(machineId)]
        );
        if (upd.rowCount === 0) {
          return res.status(403).json({
            error: 'device_not_registered',
            message: 'This device was reset. Please log in again.',
          });
        }
      }
      res.json({ ok: true, user: publicUser(req.user) });
    } catch (err) {
      next(err);
    }
  });

  // --- usage ----------------------------------------------------------------
  app.post('/usage', requireAuth, requireUsableAccount, async (req, res, next) => {
    try {
      let count = req.body && req.body.count !== undefined ? Number(req.body.count) : 1;
      if (!Number.isInteger(count) || count <= 0 || count > 100000) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'count must be a positive integer',
        });
      }
      const today = todayDhaka();
      const upd = await pool.query(
        'UPDATE public.usage SET count = count + $3 WHERE user_id = $1 AND date = $2 RETURNING count',
        [req.user.id, today, count]
      );
      let totalToday;
      if (upd.rows.length > 0) {
        totalToday = upd.rows[0].count;
      } else {
        const ins = await pool.query(
          'INSERT INTO public.usage (user_id, date, count) VALUES ($1, $2, $3) RETURNING count',
          [req.user.id, today, count]
        );
        totalToday = ins.rows[0].count;
      }
      res.json({ ok: true, date: today, today: totalToday });
    } catch (err) {
      next(err);
    }
  });

  // --- admin ----------------------------------------------------------------
  const admin = express.Router();
  admin.use(requireAuth, requireAdmin);

  admin.get('/users', async (req, res, next) => {
    try {
      const onlyPending = ['1', 'true'].includes(
        String(req.query.pending || '').toLowerCase()
      );
      const today = todayDhaka();
      const { rows } = await pool.query(
        `SELECT u.id, u.email, u.name, u.role, u.device_limit, u.active, u.approved,
                u.expires_at, u.created_at,
                COALESCE(dc.c, 0) AS device_count,
                COALESCE(ua.usage_today, 0) AS usage_today,
                COALESCE(ua.usage_7d, 0) AS usage_7d,
                COALESCE(ua.usage_30d, 0) AS usage_30d,
                COALESCE(ua.usage_total, 0) AS usage_total,
                ua.last_active_date
           FROM public.users u
           LEFT JOIN (SELECT user_id, COUNT(*)::int AS c
                        FROM public.devices GROUP BY user_id) dc ON dc.user_id = u.id
           LEFT JOIN (SELECT user_id,
                             COALESCE(SUM(CASE WHEN date = $1 THEN count ELSE 0 END), 0)::int AS usage_today,
                             COALESCE(SUM(CASE WHEN date >= $2 AND date <= $1 THEN count ELSE 0 END), 0)::int AS usage_7d,
                             COALESCE(SUM(CASE WHEN date >= $3 AND date <= $1 THEN count ELSE 0 END), 0)::int AS usage_30d,
                             SUM(count)::int AS usage_total,
                             MAX(date) AS last_active_date
                        FROM public.usage GROUP BY user_id) ua ON ua.user_id = u.id
          ${onlyPending ? 'WHERE u.approved = false' : ''}
          ORDER BY u.created_at ASC, u.id ASC`,
        [today, addDays(today, -6), addDays(today, -29)]
      );
      res.json({
        users: rows.map((u) => ({
          ...publicUser(u),
          device_count: u.device_count,
          usage_today: Number(u.usage_today) || 0,
          usage_7d: Number(u.usage_7d) || 0,
          usage_30d: Number(u.usage_30d) || 0,
          usage_total: Number(u.usage_total) || 0,
          last_active_date: normalizeDateString(u.last_active_date),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  admin.post('/users', async (req, res, next) => {
    try {
      const { email, password, name, role } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'email and password are required',
        });
      }
      const deviceLimit = parseDeviceLimit(req.body.device_limit, 1);
      if (deviceLimit === null) {
        return res.status(400).json({ error: 'bad_request', message: 'Invalid device_limit' });
      }
      const expiresAt = parseExpiresAt(req.body.expires_at);
      if (expiresAt === 'invalid') {
        return res.status(400).json({ error: 'bad_request', message: 'Invalid expires_at' });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      const dup = await pool.query('SELECT id FROM public.users WHERE email = $1', [cleanEmail]);
      if (dup.rows.length > 0) {
        return res.status(409).json({
          error: 'email_exists',
          message: 'A user with this email already exists',
        });
      }
      const hash = await bcrypt.hash(String(password), 10);
      const { rows } = await pool.query(
        `INSERT INTO public.users (email, password_hash, name, role, device_limit, active, approved, expires_at)
         VALUES ($1, $2, $3, $4, $5, true, true, $6)
         RETURNING *`,
        [
          cleanEmail,
          hash,
          name ? String(name) : null,
          role === 'admin' ? 'admin' : 'user',
          deviceLimit,
          expiresAt === undefined ? null : expiresAt,
        ]
      );
      res.status(201).json({ user: publicUser(rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  admin.patch('/users/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const body = req.body || {};
      const sets = [];
      const values = [];
      const push = (column, value) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };

      if (body.active !== undefined) {
        push('active', Boolean(body.active));
        // Enabling a pending signup counts as approving it, so the account
        // is never left active-but-still-pending (which could not log in).
        if (body.active) push('approved', true);
      }
      if (body.approved !== undefined) push('approved', Boolean(body.approved));
      if (body.name !== undefined) push('name', body.name ? String(body.name) : null);
      if (body.role !== undefined) push('role', body.role === 'admin' ? 'admin' : 'user');
      if (body.device_limit !== undefined) {
        const deviceLimit = parseDeviceLimit(body.device_limit, null);
        if (deviceLimit === null) {
          return res.status(400).json({ error: 'bad_request', message: 'Invalid device_limit' });
        }
        push('device_limit', deviceLimit);
      }
      if (Object.prototype.hasOwnProperty.call(body, 'expires_at')) {
        const expiresAt = parseExpiresAt(body.expires_at);
        if (expiresAt === 'invalid') {
          return res.status(400).json({ error: 'bad_request', message: 'Invalid expires_at' });
        }
        push('expires_at', expiresAt);
      }
      if (body.password) {
        push('password_hash', await bcrypt.hash(String(body.password), 10));
      }

      if (sets.length === 0) {
        return res.status(400).json({ error: 'bad_request', message: 'Nothing to update' });
      }
      values.push(id);
      const { rows } = await pool.query(
        `UPDATE public.users SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
        values
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'not_found', message: 'User not found' });
      }
      res.json({ user: publicUser(rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  admin.delete('/users/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (id === req.user.id) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'You cannot delete your own admin account',
        });
      }
      const del = await pool.query('DELETE FROM public.users WHERE id = $1', [id]);
      if (del.rowCount === 0) {
        return res.status(404).json({ error: 'not_found', message: 'User not found' });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Approve a pending self-signup: account becomes active and can log in.
  admin.post('/users/:id/approve', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { rows } = await pool.query(
        'UPDATE public.users SET approved = true, active = true WHERE id = $1 RETURNING *',
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'not_found', message: 'User not found' });
      }
      res.json({ ok: true, user: publicUser(rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  // Reject a pending self-signup: the account is deleted, which also frees
  // the email so the person can sign up again later. Only pending users can
  // be rejected this way (use DELETE for approved users).
  admin.post('/users/:id/reject', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const found = await pool.query('SELECT id, approved FROM public.users WHERE id = $1', [id]);
      if (found.rows.length === 0) {
        return res.status(404).json({ error: 'not_found', message: 'User not found' });
      }
      if (found.rows[0].approved !== false) {
        return res.status(409).json({
          error: 'not_pending',
          message: 'This user is not pending approval',
        });
      }
      await pool.query('DELETE FROM public.users WHERE id = $1', [id]);
      res.json({ ok: true, rejected: true });
    } catch (err) {
      next(err);
    }
  });

  admin.post('/users/:id/reset-devices', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const found = await pool.query('SELECT id FROM public.users WHERE id = $1', [id]);
      if (found.rows.length === 0) {
        return res.status(404).json({ error: 'not_found', message: 'User not found' });
      }
      const del = await pool.query('DELETE FROM public.devices WHERE user_id = $1', [id]);
      res.json({ ok: true, removed: del.rowCount });
    } catch (err) {
      next(err);
    }
  });

  // Overview totals + Student Usage Report. All report fields are
  // additive: usage_7d / usage_30d (overall, last 7 / 30 days including
  // today, Asia/Dhaka), per_user rows gain usage_7d / usage_30d /
  // last_active_date, plus top_users (top 10 by usage_30d, then
  // usage_total; only users who have ever generated usage) and daily
  // (zero-filled last-30-days series, ascending, ending today).
  admin.get('/stats', async (req, res, next) => {
    try {
      const today = todayDhaka();
      const start7 = addDays(today, -6);
      const start30 = addDays(today, -29);
      const totals = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM public.users) AS users,
           (SELECT COUNT(*)::int FROM public.users WHERE active = true) AS active_users,
           (SELECT COUNT(*)::int FROM public.users WHERE approved = false) AS pending_users,
           (SELECT COUNT(*)::int FROM public.devices) AS devices,
           COALESCE((SELECT SUM(count)::int FROM public.usage WHERE date = $1), 0) AS usage_today,
           COALESCE((SELECT SUM(count)::int FROM public.usage
                      WHERE date >= $2 AND date <= $1), 0) AS usage_7d,
           COALESCE((SELECT SUM(count)::int FROM public.usage
                      WHERE date >= $3 AND date <= $1), 0) AS usage_30d,
           COALESCE((SELECT SUM(count)::int FROM public.usage), 0) AS usage_total`,
        [today, start7, start30]
      );
      const perUser = await pool.query(
        `SELECT u.id, u.email, u.name, u.role, u.active, u.approved, u.expires_at, u.device_limit,
                COALESCE(dc.c, 0) AS devices,
                COALESCE(ua.usage_today, 0) AS usage_today,
                COALESCE(ua.usage_7d, 0) AS usage_7d,
                COALESCE(ua.usage_30d, 0) AS usage_30d,
                COALESCE(ua.usage_total, 0) AS usage_total,
                ua.last_active_date
           FROM public.users u
           LEFT JOIN (SELECT user_id, COUNT(*)::int AS c
                        FROM public.devices GROUP BY user_id) dc ON dc.user_id = u.id
           LEFT JOIN (SELECT user_id,
                             COALESCE(SUM(CASE WHEN date = $1 THEN count ELSE 0 END), 0)::int AS usage_today,
                             COALESCE(SUM(CASE WHEN date >= $2 AND date <= $1 THEN count ELSE 0 END), 0)::int AS usage_7d,
                             COALESCE(SUM(CASE WHEN date >= $3 AND date <= $1 THEN count ELSE 0 END), 0)::int AS usage_30d,
                             SUM(count)::int AS usage_total,
                             MAX(date) AS last_active_date
                        FROM public.usage GROUP BY user_id) ua ON ua.user_id = u.id
          ORDER BY usage_total DESC, u.id ASC`,
        [today, start7, start30]
      );
      const perUserRows = perUser.rows.map((u) => ({
        ...u,
        devices: Number(u.devices) || 0,
        usage_today: Number(u.usage_today) || 0,
        usage_7d: Number(u.usage_7d) || 0,
        usage_30d: Number(u.usage_30d) || 0,
        usage_total: Number(u.usage_total) || 0,
        last_active_date: normalizeDateString(u.last_active_date),
      }));

      const topUsers = perUserRows
        .filter((u) => u.usage_total > 0)
        .sort(
          (a, b) =>
            b.usage_30d - a.usage_30d ||
            b.usage_total - a.usage_total ||
            a.id - b.id
        )
        .slice(0, 10)
        .map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name || null,
          usage_today: u.usage_today,
          usage_7d: u.usage_7d,
          usage_30d: u.usage_30d,
          usage_total: u.usage_total,
          last_active_date: u.last_active_date,
        }));

      const dailyRows = await pool.query(
        `SELECT date, SUM(count)::int AS total
           FROM public.usage
          WHERE date >= $1 AND date <= $2
          GROUP BY date
          ORDER BY date ASC`,
        [start30, today]
      );
      const dailyByDate = new Map(
        dailyRows.rows.map((r) => [normalizeDateString(r.date), Number(r.total) || 0])
      );
      const daily = [];
      for (let i = 29; i >= 0; i -= 1) {
        const date = addDays(today, -i);
        daily.push({ date, total: dailyByDate.get(date) || 0 });
      }

      const t = totals.rows[0];
      res.json({
        ...t,
        usage_today: Number(t.usage_today) || 0,
        usage_7d: Number(t.usage_7d) || 0,
        usage_30d: Number(t.usage_30d) || 0,
        usage_total: Number(t.usage_total) || 0,
        date: today,
        per_user: perUserRows,
        top_users: topUsers,
        daily,
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/admin', admin);

  // --- admin panel (static) -------------------------------------------------
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Not found' });
  });

  // --- error handler ----------------------------------------------------------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'server_error', message: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp, initDb, seedAdmin };
