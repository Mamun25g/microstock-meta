'use strict';

const { Pool } = require('pg');

// Build a pg Pool from a Supabase / Render style DATABASE_URL.
// SSL is enabled automatically for Supabase and sslmode=require URLs
// (both require it); override with DATABASE_SSL=true/false if needed.
function createPool(databaseUrl) {
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env for local runs, ' +
        'or set DATABASE_URL in your host (Render) environment variables.'
    );
  }

  let ssl;
  if (process.env.DATABASE_SSL === 'true') ssl = { rejectUnauthorized: false };
  else if (process.env.DATABASE_SSL === 'false') ssl = false;
  else if (/supabase\.co|supabase\.com|sslmode=require/i.test(databaseUrl)) {
    ssl = { rejectUnauthorized: false };
  } else ssl = false;

  return new Pool({
    connectionString: databaseUrl,
    ssl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
}

module.exports = { createPool };
