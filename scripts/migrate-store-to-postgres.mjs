#!/usr/bin/env node
/**
 * One-time import of a local Chess Knockz snapshot into PostgreSQL.
 * Safe by default: refuses to overwrite an existing database state row.
 * Use the provider Session Pooler (port 5432), not transaction pooling.
 */
import { Client } from 'pg';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const LOCK_ID = '1129004626';
const dataDirectory = resolve(process.env.DATA_DIR || './.data');
const sourcePath = resolve(process.argv[2] || `${dataDirectory}/chess-knockz-store.json`);
const replaceExisting = process.argv.includes('--replace');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required. Load it with: node --env-file=.env scripts/migrate-store-to-postgres.mjs');
  process.exit(2);
}

let snapshot;
try {
  snapshot = JSON.parse(await readFile(sourcePath, 'utf8'));
} catch (error) {
  console.error(`Cannot read source snapshot ${sourcePath}: ${error.message}`);
  process.exit(2);
}
if (snapshot?.schemaVersion !== 1 || !snapshot.players || !snapshot.devices || !snapshot.rooms || !Array.isArray(snapshot.matches)) {
  console.error('Source file is not a supported Chess Knockz schemaVersion 1 store. No data was imported.');
  process.exit(2);
}

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: false },
  application_name: 'chess-knockz-store-migration'
});
let lockHeld = false;
try {
  await client.connect();
  const lock = await client.query('SELECT pg_try_advisory_lock($1::bigint) AS locked', [LOCK_ID]);
  if (!lock.rows[0]?.locked) throw new Error('A Chess Knockz server or migration process already holds the database lock. Stop it before importing.');
  lockHeld = true;
  await client.query(`CREATE TABLE IF NOT EXISTS chess_knockz_state (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    state JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const existing = await client.query('SELECT updated_at FROM chess_knockz_state WHERE id = 1');
  if (existing.rowCount && !replaceExisting) {
    throw new Error(`Database already contains state (updated ${existing.rows[0].updated_at}). No changes made. Re-run with --replace only if you intentionally want to overwrite it.`);
  }
  await client.query('BEGIN');
  try {
    await client.query(`INSERT INTO chess_knockz_state (id, state, updated_at)
      VALUES (1, $1::jsonb, NOW())
      ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`, [JSON.stringify(snapshot)]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
  console.log(`Imported schemaVersion ${snapshot.schemaVersion}: ${Object.keys(snapshot.players).length} players, ${Object.keys(snapshot.rooms).length} room snapshots, ${snapshot.matches.length} match records.`);
  console.log('Verify /health and sign in before deleting the local source snapshot.');
} catch (error) {
  console.error(`Migration failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (lockHeld) await client.query('SELECT pg_advisory_unlock($1::bigint)', [LOCK_ID]).catch(() => {});
  await client.end().catch(() => {});
}
