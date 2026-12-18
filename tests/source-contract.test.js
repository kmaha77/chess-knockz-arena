import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [server, app, authModals, firebaseClient] = await Promise.all([
  read('../index.js'),
  read('../src/App.jsx'),
  read('../src/AuthModals.jsx'),
  read('../src/firebaseClient.js'),
]);

test('Google sign-in exchanges a verified Firebase ID token for a server JWT', () => {
  assert.match(server, /app\.post\(['"]\/api\/auth\/firebase['"]/);
  assert.match(server, /verifyFirebaseIdToken\(request\.body\?\.idToken\)/);
  assert.match(server, /firebaseUid:\s*identity\.uid/);
  assert.match(server, /token:\s*signToken\(player\.id\)/);
  assert.match(authModals, /\/api\/auth\/firebase/);
  assert.doesNotMatch(authModals, /token:\s*idToken/);
});

test('server supports authenticated account deletion and the required CORS method/header', () => {
  assert.match(server, /app\.delete\(['"]\/api\/me['"],\s*authDeleteHttp/);
  assert.match(server, /Access-Control-Allow-Methods['"],\s*'GET,POST,PATCH,DELETE,OPTIONS'/);
  assert.match(server, /X-Firebase-ID-Token/);
  assert.match(server, /purgePlayerData\(store,\s*playerId\)/);
  assert.match(server, /saveStore\(\{\s*purgeBackup:\s*true\s*\}\)/);
});

test('Google deletion requires the same Firebase UID and a fresh provider ID token', () => {
  assert.match(server, /request\.headers\[['"]x-firebase-id-token['"]\]/);
  assert.match(server, /deleteFirebaseIdentity\(firebaseIdToken,\s*player\.firebaseUid\)/);
  assert.match(app, /firebaseUser\.uid !== expectedUid/);
  assert.match(app, /X-Firebase-ID-Token/);
});

test('frontend does not discard account data before the server confirms deletion', () => {
  const deleteFnStart = app.indexOf('const deleteAccount = useCallback');
  const deleteFnEnd = app.indexOf('const logoutAccount', deleteFnStart);
  assert.ok(deleteFnStart >= 0 && deleteFnEnd > deleteFnStart);
  const deleteFn = app.slice(deleteFnStart, deleteFnEnd);
  const confirmationIndex = deleteFn.indexOf('result?.ok !== true');
  const clearIndex = deleteFn.indexOf("localStorage.removeItem('chessknockz.profile')");
  assert.ok(confirmationIndex >= 0 && clearIndex > confirmationIndex);
  assert.doesNotMatch(app, /deleteUserAccountData/);
  assert.match(firebaseClient, /signOutFirebaseUser/);
});

test('invalid Firebase token is never passed to the multiplayer socket as a server JWT', () => {
  assert.match(app, /const refreshedSession = await ensurePlayerSession\(\)/);
  assert.doesNotMatch(authModals, /token:\s*idToken/);
  assert.match(app, /String\(prior\.token\)\.startsWith\('local_'\)/);
});


test('Arena rating uses one shared Elo system and exposes no active Glicko pools', () => {
  assert.match(server, /migratePlayerToArenaElo\(player,\s*historicalPeak\)/);
  assert.match(server, /ratingSystem:\s*ARENA_RATING_SYSTEM/);
  assert.match(server, /ratingKFactor:\s*ELO_K_FACTOR/);
  assert.doesNotMatch(server, /getRatingFormatForTimeControl|calculateGlicko2Changes|inflateRatingDeviationForInactivity/);
  assert.doesNotMatch(server, /getPlayerRatingState\(player,\s*['"]rapid['"]\)/);
  assert.doesNotMatch(app, /ratingsByFormat|ratingDeviation|ratingVolatility|selectedFormat|Rating pool/);
});

test('legacy Glicko pools are archived and migration is versioned and idempotent', async () => {
  const progression = await read('../shared/progression.js');
  assert.match(progression, /ARENA_RATING_SYSTEM_VERSION\s*=\s*['"]arena-elo-v1['"]/);
  assert.match(progression, /legacyRatingsByFormat/);
  assert.match(progression, /next\.ratingSystemVersion !== ARENA_RATING_SYSTEM_VERSION/);
  assert.match(progression, /const seedRating = Number\.isFinite\(rapidRating\)/);
});

test('historical Glicko match deltas are not labelled as current Arena Elo', () => {
  assert.match(app, /match\.ratingSystem === ARENA_RATING_SYSTEM/);
  assert.match(app, /const ratingDelta = isCurrentArenaElo \? match\.ratingChanges\?\.\[playerId\] : undefined/);
  assert.match(app, /Historical ranked result · archived rating/);
});
