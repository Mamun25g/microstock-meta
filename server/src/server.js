'use strict';

const fs = require('fs');
const path = require('path');

// Load a local .env when present (no dotenv dependency needed on Node 18+
// hosts like Render, where env vars come from the dashboard instead).
try {
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
} catch {
  // .env is optional; real environment variables take over.
}

const { createApp, initDb } = require('./app');
const { createPool } = require('./db');
const { createMailer } = require('./mailer');

async function main() {
  const port = Number(process.env.PORT) || 3000;

  let jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    console.warn(
      'WARNING: JWT_SECRET is not set. Using an insecure development secret. ' +
        'Set JWT_SECRET in production (Render environment variables)!'
    );
    jwtSecret = 'dev-only-insecure-secret-change-me';
  }

  const pool = createPool(process.env.DATABASE_URL);

  await initDb(pool, {
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
  });

  const autoApprove =
    String(process.env.AUTO_APPROVE || '').trim().toLowerCase() === 'true';
  const mailer = createMailer(process.env);
  const app = createApp({
    pool,
    jwtSecret,
    autoApprove,
    mailer,
    adminEmail: process.env.ADMIN_EMAIL,
    baseUrl: process.env.PUBLIC_BASE_URL,
  });
  app.listen(port, () => {
    console.log(`Microstock Meta server listening on port ${port}`);
    console.log(
      autoApprove
        ? 'Signup: AUTO_APPROVE=true — new signups are approved immediately.'
        : 'Signup: new signups stay pending until an admin approves them.'
    );
    console.log(
      mailer
        ? `Email: signup notifications ON via ${mailer.provider} (admin gets one-click approve/reject links).`
        : 'Email: not configured (set RESEND_API_KEY) — signup notifications OFF (approve from admin panel).'
    );
    console.log(`Admin panel: http://localhost:${port}/`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
