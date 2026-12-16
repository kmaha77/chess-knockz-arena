import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');

function section(start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, `missing section: ${start}`);
  const b = source.indexOf(end, a);
  assert.notEqual(b, -1, `missing section end: ${end}`);
  return source.slice(a, b);
}

test('room snapshot is published to memory only after durable PostgreSQL upsert', () => {
  const body = section('async function persistRoom(', 'async function deletePersistedRoom(');
  const sql = body.indexOf('await queryDatabase(sql, params)');
  const publish = body.lastIndexOf('store.rooms[room.id] = snapshot');
  assert.ok(sql >= 0);
  assert.ok(publish > sql);
  assert.match(body, /An interrupted connection can lose the acknowledgement/);
  assert.match(body, /SELECT state FROM public\.chess_knockz_rooms WHERE room_id = \$1/);
});

test('matchmaking enqueues for the shared processor and durable pairing reserves candidates', () => {
  const handler = section("socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(handler, /matchmakingQueue\.set\(player\.id, entry\)/);
  assert.match(handler, /processMatchmakingQueue\(\)/);
  const pairing = section('async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.match(pairing, /matchmakingReservations\.add\(first\.playerId\)/);
  assert.match(pairing, /matchmakingReservations\.add\(second\.playerId\)/);
  assert.ok(pairing.indexOf('await persistRoom(room)') < pairing.indexOf("target.emit('room-joined'"));
  assert.ok(pairing.indexOf('await persistRoom(room)') < pairing.indexOf('assignSocket(room'));
});

test('failed public room delivery enters reconnect recovery and releases only temporary reservations', () => {
  const pairing = section('async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.match(pairing, /room\.suspendedAfterRestart = true/);
  assert.match(pairing, /room\.recoveryDeadline = recoveryAt \+ RECONNECT_GRACE_MS/);
  assert.match(pairing, /matchmakingReservations\.delete\(first\.playerId\)/);
  assert.match(pairing, /matchmakingReservations\.delete\(second\.playerId\)/);
  assert.match(pairing, /retrySearchIfNoRoom = ambiguous && !initialSnapshotDurable/);
});

test('private room creation persists before assigning socket or acknowledging', () => {
  const body = section("socket.on('create-room'", "socket.on('join-room'");
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('assignSocket(room'));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("socket.emit('room-joined'"));
});

test('private room join persists before guest/host notifications and starts clock afterwards', () => {
  const body = section("socket.on('join-room'", "socket.on('move'");
  assert.match(body, /room\.clock\.lastTickAt = null/);
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('assignSocket(room'));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("socket.emit('room-joined'"));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("hostSocket?.emit('player-joined'"));
  assert.ok(body.indexOf("room.clock.lastTickAt = Date.now()") > body.indexOf('await persistRoom(room)'));
});

test('reconnect is durably persisted before room-resumed notification', () => {
  const body = section('async function resumePlayerRoom(', 'function authHttp(');
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("socket.emit('room-resumed'"));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('assignSocket(room'));
});

test('disconnect presence is emitted after persistence attempt', () => {
  const at = source.indexOf("socket.on('disconnect'");
  const end = source.indexOf("\n  });", at);
  const body = source.slice(at, end);
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('emitRoomPresence(room)'));
});
