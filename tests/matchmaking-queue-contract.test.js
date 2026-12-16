import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [server, app] = await Promise.all([read('../index.js'), read('../src/App.jsx')]);

const section = (source, start, end) => {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `could not locate ${start}..${end}`);
  return source.slice(a, b);
};

test('find-match always refreshes or preserves a queue ticket and triggers matchmaking processing', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /matchmakingQueue\.set\(player\.id, entry\)/);
  assert.match(body, /processMatchmakingQueue\(\)/);
  assert.doesNotMatch(body, /if\s*\(matchmakingQueue\.has\(player\.id\)\)\s*return/);
});

test('a reconnecting player with an existing room is not bounced through another forced reconnect', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /Your existing match is being restored/);
  assert.match(body, /reconnect: false/);
});

test('existing guarded maintenance loop periodically re-evaluates matchmaking', () => {
  const timer = section(server, 'const maintenanceTimer = setInterval(', 'async function loadStoreWithLockRetry(');
  assert.match(timer, /lastMatchmakingSweepAt/);
  assert.match(timer, /processMatchmakingQueue\(\)/);
});

test('room creation reserves both users and persists before room-joined notification', () => {
  const body = section(server, 'async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.ok(body.indexOf('matchmakingReservations.add(first.playerId)') >= 0);
  assert.ok(body.indexOf('matchmakingReservations.add(second.playerId)') >= 0);
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("target.emit('room-joined'"));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('assignSocket(room'));
});

test("switching into a private room cancels the same player's public queue ticket", () => {
  const createRoom = section(server, "socket.on('create-room'", "socket.on('join-room'");
  const joinRoom = section(server, "socket.on('join-room'", "socket.on('move'");
  assert.match(createRoom, /ensureNotQueued\(\)/);
  assert.match(joinRoom, /ensureNotQueued\(\)/);
  assert.match(server, /socket\.emit\('matchmaking-cancelled'\);[\s\S]{0,80}emitArenaStats\(\)/);
});

test('stale old-socket disconnect cannot remove a replacement socket queue ticket', () => {
  const body = section(server, "socket.on('disconnect'", '\n  });');
  assert.match(body, /queuedEntry\.socketId === socket\.id/);
  assert.match(server, /priorQueueEntry\.socketId = socket\.id/);
});

test('frontend remembers matchmaking intent and re-submits it after reconnect', () => {
  assert.match(app, /const matchmakingIntentRef = useRef\(null\)/);
  assert.match(app, /const intent = matchmakingIntentRef\.current;[\s\S]{0,180}socket\.emit\('find-match'/);
  assert.match(app, /Connection interrupted\. Reconnecting to the arena/);
});

test('manual retry explicitly reconnects an existing Socket.IO client', () => {
  const body = section(app, 'function retryMultiplayerConnection()', 'function findOnlineMatch()');
  assert.match(body, /socket\.connect\(\)/);
  assert.match(body, /socket\.auth = \{ token \}/);
});

test('matchmaking errors clear stale search state or retain intent for a safe ambiguous-write requeue', () => {
  assert.match(app, /preserveSearchForRetry = data\?\.requeue === true/);
  assert.match(app, /setMatchmaking\(preserveSearchForRetry\)/);
  assert.match(app, /if \(!joinedGame\) return false;\s*matchmakingIntentRef\.current = null;/);
});

test('ambiguous room delivery pauses clocks and releases temporary reservations after recovery checkpoint', () => {
  const body = section(server, 'async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.match(body, /room\.suspendedAfterRestart = true/);
  assert.match(body, /room\.recoveryDeadline = recoveryAt \+ RECONNECT_GRACE_MS/);
  assert.match(body, /await persistRoom\(room\)/);
  assert.match(body, /matchmakingReservations\.delete\(first\.playerId\)/);
  assert.match(body, /matchmakingReservations\.delete\(second\.playerId\)/);
  assert.match(body, /retrySearchIfNoRoom = ambiguous && !initialSnapshotDurable/);
});

test('manual Retry forces a fresh authenticated handshake even when transport appears connected', () => {
  const body = section(app, 'function retryMultiplayerConnection()', 'function findOnlineMatch()');
  assert.match(body, /if \(socket\.connected\) socket\.disconnect\(\)/);
  assert.match(body, /socket\.connect\(\)/);
});

test('search UI explains network recovery instead of claiming the queue is still held', () => {
  assert.match(app, /Reconnecting to matchmaking/);
  assert.match(app, /Your search will resume automatically when the arena connection returns/);
});
