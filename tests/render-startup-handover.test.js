import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Missing source end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('HTTP listener binds before PostgreSQL ownership and store recovery are attempted', () => {
  const startup = section('async function start() {', '\nasync function shutdown() {');
  assert.ok(startup.indexOf('httpServer.listen(') >= 0);
  assert.ok(startup.indexOf('httpServer.listen(') < startup.indexOf('loadStoreWithLockRetry()'));
});

test('advisory lock contention is classified for retry instead of treated as fatal startup', () => {
  const connect = section('async function connectDatabase() {', '\nfunction isTransientDatabaseError');
  assert.match(connect, /error\.code = 'DATABASE_LOCK_BUSY'/);
  assert.match(connect, /await client\.end\(\)\.catch\(\(\) => \{\}\);[\s\S]*error\.code = 'DATABASE_LOCK_BUSY'/);
});

test('startup retries only lock contention and has a finite deadline', () => {
  const retry = section('async function loadStoreWithLockRetry() {', '\nasync function start() {');
  assert.match(retry, /const deadline = Date\.now\(\) \+ STARTUP_LOCK_WAIT_MS/);
  assert.match(retry, /error\?\.code !== 'DATABASE_LOCK_BUSY'/);
  assert.match(retry, /await wait\(STARTUP_LOCK_RETRY_MS\)/);
  assert.match(retry, /Timed out waiting/);
});

test('health endpoint remains available but reports that the application is not ready', () => {
  const health = section("app.get('/health'", '\nconst guestSessionAttempts');
  assert.match(health, /response\.status\(200\)/);
  assert.match(health, /ok: true, ready: serviceReady/);
  assert.match(health, /startupState: serviceReady \? 'ready' : shuttingDown \? 'stopping' : 'starting'/);
});

test('HTTP application routes return 503 until durable startup completes', () => {
  const gate = section('// Only the liveness endpoint is available while this instance is taking over.', "app.get('/health'");
  assert.match(gate, /request\.path === '\/health'/);
  assert.match(gate, /request\.method === 'OPTIONS'/);
  assert.match(gate, /if \(!serviceReady\)/);
  assert.match(gate, /response\.status\(503\)/);
  assert.ok(source.indexOf('// Only the liveness endpoint') < source.indexOf("app.post('/api/session/guest'"));
});

test('Socket.IO connections and maintenance are disabled until startup is ready', () => {
  const socketGate = section('io.use((socket, next) => {', '\nio.on(\'connection\'');
  assert.match(socketGate, /if \(!serviceReady\)/);
  assert.match(source, /if \(!serviceReady \|\| maintenanceRunning \|\| shuttingDown\) return;/);
});

test('shutdown during startup never writes the uninitialized in-memory store', () => {
  const shutdown = section('async function shutdown() {', '\nprocess.on(\'SIGINT\'');
  assert.match(shutdown, /const wasReady = serviceReady/);
  assert.match(shutdown, /if \(wasReady\)/);
  assert.match(shutdown, /Startup was not ready; skipping store writes/);
  assert.match(shutdown, /if \(startupPromise\) await startupPromise\.catch\(\(\) => \{\}\)/);
  assert.doesNotMatch(shutdown, /queryDatabase\('SELECT pg_advisory_unlock/);
  assert.match(shutdown, /const client = databaseClient;[\s\S]*if \(client\)/);
});
