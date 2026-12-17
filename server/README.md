# Microstock Meta Server

Backend for the **Microstock Meta** desktop app: user login, per-account
device limit, daily usage tracking, and a web admin panel.

- **Stack:** Node.js + Express, PostgreSQL (via `pg`, Supabase-compatible),
  JWT (`jsonwebtoken`), password hashing with `bcryptjs`. CORS enabled.
- **Hosting target:** Render free web service + Supabase free Postgres.
  Step-by-step Bengali deploy guide: [DEPLOY-BN.md](DEPLOY-BN.md)

## Quick start (local)

```bash
npm install
cp .env.example .env   # then edit .env with your DATABASE_URL etc.
npm start              # http://localhost:3000  (admin panel)
npm test               # integration tests (in-memory Postgres via pg-mem)
```

Tables are created automatically on startup, and the first admin account is
seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if no admin exists yet.

## Environment variables

| Variable         | Required | Description |
|------------------|----------|-------------|
| `DATABASE_URL`   | Yes      | Postgres connection string (Supabase URI). SSL is enabled automatically for Supabase / `sslmode=require` URLs; override with `DATABASE_SSL=true/false`. |
| `JWT_SECRET`     | Yes*     | Long random secret for signing tokens. *If missing, an insecure dev secret is used and a warning is printed — never do this in production. |
| `ADMIN_EMAIL`    | First run| Email of the first admin account (seeded only when no admin exists). |
| `ADMIN_PASSWORD` | First run| Password for that admin account. |
| `PORT`           | No       | Set automatically by Render. Local default: `3000`. |
| `AUTO_APPROVE`   | No       | `true` = self-signup is approved immediately and signup returns a login token. Default (`false`/unset) = signups stay **pending** until an admin approves them in the admin panel. |

## Database tables (auto-created)

- `users` — `id, email (unique), password_hash, name, role ('user'|'admin'),
  device_limit (default 1), active (default true),
  approved (default true; `false` only for a self-signup still waiting for
  admin approval — added by an automatic migration on existing databases,
  where all pre-existing users count as approved),
  expires_at (null = never), created_at`
- `devices` — `id, user_id (FK, cascade delete), machine_id, name, last_seen`,
  unique on `(user_id, machine_id)`
- `usage` — `user_id, date, count`, primary key `(user_id, date)`.
  The date is the current day in **Asia/Dhaka** time.

## API

All responses are JSON. Errors look like `{ "error": "code", "message": "..." }`.

### Public / app endpoints

| Method & path       | Auth   | Body / notes |
|---------------------|--------|--------------|
| `GET /health`       | –      | `{ ok: true, ... }`, also checks the DB connection. |
| `POST /auth/signup` | –      | `{ name, email, password }` — self-signup. Creates a `user` with `device_limit: 1`, no expiry. **Default:** account is pending (`active: false, approved: false`) → `201 { ok: true, pending: true }`, no token; login fails with `403 pending_approval` until an admin approves. **With `AUTO_APPROVE=true`:** account is active at once → `201 { ok: true, pending: false, token, user }` (same shape as login, for app auto-login); also send `machine_id`/`device_name` (or `machineId`/`machineName`) to register the device like login does. Errors: `400 bad_request` (missing name, invalid email, password under 6 characters), `409 email_exists` (email already registered). |
| `POST /auth/login`  | –      | `{ email, password, machine_id, device_name }` → `{ token, user: { email, name, role, expires_at, device_limit } }`. Errors: `401 invalid_credentials`, `403 pending_approval` (signed up but not approved yet), `403 account_disabled` (approved account switched off by admin), `403 account_expired`, `403 device_limit` (new machine beyond the limit). A known machine just refreshes `last_seen`. |
| `POST /auth/heartbeat` | Bearer | Optional `{ machine_id }` (defaults to the one in the token). Refreshes device `last_seen`; `403` if the account was disabled/expired, or `403 device_not_registered` after an admin device reset. |
| `POST /usage`       | Bearer | `{ count }` — adds to today's usage. Returns `{ ok, date, today }`. |

Tokens are JWTs valid for 30 days, but every authenticated request re-checks
the account in the database, so disabling or expiring a user takes effect
immediately.

### Admin endpoints (Bearer token with `role = 'admin'`)

| Method & path | Notes |
|---------------|-------|
| `GET /admin/users` | All users with `device_count`, `usage_today`, `usage_total`, plus `approved`/`pending` flags. `?pending=1` returns only signups waiting for approval. |
| `POST /admin/users` | `{ email, password, name, device_limit, expires_at }` (`role` optional). `409` if the email exists. |
| `PATCH /admin/users/:id` | Any of `{ active, approved, device_limit, expires_at, name, password, role }`. `expires_at: null` clears the expiry. Setting `active: true` on a pending signup also approves it. |
| `POST /admin/users/:id/approve` | Approves a pending signup (`approved: true, active: true`) → the user can log in. Returns `{ ok, user }`. |
| `POST /admin/users/:id/reject` | Rejects a pending signup by **deleting** the account (the email is freed and can sign up again). `409 not_pending` if the user was already approved (use `DELETE` for those). |
| `DELETE /admin/users/:id` | Deletes the user (devices + usage cascade). Cannot delete yourself. |
| `POST /admin/users/:id/reset-devices` | Removes all registered devices → user can log in on a new computer. Returns `{ ok, removed }`. |
| `GET /admin/stats` | `{ users, active_users, pending_users, devices, usage_today, usage_total, date, per_user: [...] }` |

### Admin panel

`GET /` serves `public/index.html` — a simple English admin panel (login,
overview stats incl. pending-approval count, a **Pending Approvals** section
with Approve/Reject buttons for new signups, All/Pending/Active/Disabled
user filter, create user, edit limit/expiry/password, enable/disable,
reset devices, delete). `/admin.html` redirects to `/`.

## Project layout

```
src/server.js    entry point: env, DB connect, listen
src/app.js       Express app factory + schema/seed (pool injected for tests)
src/db.js        pg Pool from DATABASE_URL (SSL when needed)
public/index.html  admin panel
test/server.test.js  integration tests (pg-mem in-memory Postgres)
render.yaml      Render Blueprint (free plan)
DEPLOY-BN.md     Bengali step-by-step deploy guide
```

## Notes

- **Render free plan sleeps** after ~15 minutes without traffic; the first
  request after that can take ~30–60 seconds. The desktop app should show a
  "connecting…" state and retry once. See DEPLOY-BN.md.
- Passwords are stored only as bcrypt hashes. Never commit a real `.env`.
