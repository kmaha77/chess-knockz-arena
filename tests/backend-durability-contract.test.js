import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [server, migration, rollback] = await Promise.all([
  read('../index.js'),
  read('../database/001_chess_knockz_room_moves.sql'),
  read('../database/ROLLBACK_TO_LEGACY_JSONB.sql'),
]);

test('match history has no automatic 10,000-record pruning', () => {
  assert.doesNotMatch(server, /MATCH_HISTORY_LIMIT/);
  assert.doesNotMatch(server, /DELETE FROM public\.chess_knockz_matches[\s\S]{0,180}OFFSET\s+\$1/);
  assert.match(server, /FROM public\.chess_knockz_matches[\s\S]*ORDER BY completed_at DESC[\s\S]*LIMIT \$2/);
});

test('match completion stages player changes and commits match, room and player state atomically', () => {
  assert.match(server, /stageMatchCompletion\(/);
  assert.match(server, /WITH match_upsert AS \([\s\S]*INSERT INTO public\.chess_knockz_matches/);
  assert.match(server, /WHERE EXISTS \(SELECT 1 FROM match_upsert\)/);
  assert.match(server, /Publish changes to in-memory state only after durable persistence succeeds/);
  assert.match(server, /ON CONFLICT \(match_id\) DO NOTHING/);
});

test('room move log enforces unique match ply and event ID', () => {
  assert.match(server, /PRIMARY KEY \(match_id, ply\)/);
  assert.match(server, /UNIQUE \(match_id, event_id\)/);
  assert.match(migration, /PRIMARY KEY \(match_id, ply\)/);
  assert.match(migration, /UNIQUE \(match_id, event_id\)/);
});

test('room snapshots wait behind room move operations before serialization', () => {
  assert.match(server, /return queueRoomMoveOperation\(room\.id, \(\) => persistRoom\(room, \{ skipMoveQueue: true \}\)\)/);
  assert.match(server, /snapshot is paused/);
  assert.match(server, /SNAPSHOT_INTERVAL_PLIES = 12/);
});

test('ambiguous move persistence freezes the room and retries the same event identifier', () => {
  assert.match(server, /pendingMovePersistence = \{/);
  assert.match(server, /retryPendingMovePersistence\(room\)/);
  assert.match(server, /persistMoveEvent\(room, move, pending\.eventId\)/);
  assert.match(server, /do not submit another move until confirmation arrives/);
  assert.match(server, /room\.pendingMovePersistence\)[\s\S]{0,200}previous move is still being verified/);
});


test('pending non-chess terminal outcomes are included in room snapshots for graceful restart recovery', () => {
  assert.match(server, /completionPending: room\.completionPending \? \{ \.\.\.room\.completionPending \} : null/);
  assert.match(server, /completionPending: saved\.completionPending[\s\S]{0,120}\? \{ \.\.\.saved\.completionPending \} : null/);
  assert.match(server, /Pending result checkpoint failed/);
});

test('move replay loads event IDs so recent requests remain deduplicated after restart', () => {
  assert.match(server, /SELECT ply, event_id, move_uci, san, white_ms, black_ms, created_at[\s\S]{0,120}FROM public\.chess_knockz_room_moves/);
  assert.match(server, /eventId: row\.event_id, moveUci: row\.move_uci/);
});

test('rollback refuses to discard unsnapshotted move events and restores all matches', () => {
  assert.match(rollback, /pending_event_count <> 0/);
  assert.match(rollback, /restored_matches AS/);
  assert.doesNotMatch(rollback, /LIMIT\s+10000/i);
  assert.match(rollback, /jsonb_object_keys\(state->'players'\)/);
  assert.match(rollback, /DROP TABLE public\.chess_knockz_room_moves/);
});

test('active-match move event receipts survive snapshot compaction and are cleaned only at finalization', () => {
  const persistRoom = server.slice(server.indexOf('async function persistRoom('), server.indexOf('async function deletePersistedRoom('));
  assert.match(persistRoom, /Keep compact move rows for the lifetime of an active match/);
  assert.doesNotMatch(persistRoom, /DELETE FROM public\.chess_knockz_room_moves/);
  assert.match(server, /move_cleanup AS \([\s\S]*DELETE FROM public\.chess_knockz_room_moves[\s\S]*WHERE match_id = \$1 AND EXISTS \(SELECT 1 FROM match_upsert\)/);
});

test('account deletion keeps its tombstone until route cleanup finishes, independent of HTTP disconnect', () => {
  assert.match(server, /const deletingPlayerIds = new Set\(\)/);
  assert.match(server, /deletingPlayerIds\.add\(playerId\)/);
  assert.match(server, /request\.releaseDeletionGate = releaseDeletionGate/);
  const middlewareStart = server.indexOf('function authDeleteHttp(');
  const middlewareEnd = server.indexOf('\napp.use(', middlewareStart);
  const middleware = server.slice(middlewareStart, middlewareEnd);
  assert.doesNotMatch(middleware, /response\.once\('(finish|close)'/);
  const routeStart = server.indexOf("app.delete('/api/me', authDeleteHttp");
  const routeEnd = server.indexOf('\nfunction getArenaStats()', routeStart);
  const route = server.slice(routeStart, routeEnd);
  assert.match(route, /matchmakingQueue\.delete\(playerId\)[\s\S]*lockPlayerRoomsForDeletion\(playerId\)/);
  assert.match(route, /finally\s*\{[\s\S]*releaseRoomDeletionLocks\(\)[\s\S]*request\.releaseDeletionGate\?\.\(\)/);
});

test('account deletion fences affected room operations and drains pending retries and queues', () => {
  assert.match(server, /const deletingRoomIds = new Set\(\)/);
  assert.match(server, /async function lockPlayerRoomsForDeletion\(playerId\)[\s\S]*deletingRoomIds\.add\(roomId\)/);
  assert.match(server, /function queueRoomMoveOperation\(roomId, operation\)[\s\S]{0,220}deletingRoomIds\.has\(roomId\)/);
  assert.match(server, /async function retryPendingMovePersistence\(room\)[\s\S]{0,120}deletingRoomIds\.has\(room\?\.id\)/);
  assert.match(server, /async function finishRoom\(room, outcome\)[\s\S]*deletingRoomIds\.has\(room\.id\)/);
  assert.match(server, /for \(const room of rooms\.values\(\)\) \{\s*if \(deletingRoomIds\.has\(room\.id\)\) continue;/);
  assert.match(server, /roomPersistenceQueues\.get\(roomId\)/);
  assert.match(server, /roomMoveQueues\.get\(roomId\)/);
  for (const eventName of ['chat', 'offer-draw', 'draw-response', 'rematch', 'resign', 'leave-room']) {
    const eventAt = server.indexOf(`socket.on('${eventName}'`);
    assert.notEqual(eventAt, -1, `missing ${eventName} handler`);
    const guardAt = server.indexOf('deletingRoomIds.has(roomId)', eventAt);
    assert.ok(guardAt > eventAt && guardAt < server.indexOf("socket.on('", eventAt + 1), `${eventName} is missing room deletion guard`);
  }
});

test('normal HTTP and Socket.IO sessions cannot start new work during account deletion', () => {
  assert.match(server, /function authHttp\(request, response, next\)[\s\S]*deletingPlayerIds\.has\(playerId\)/);
  assert.match(server, /io\.use\(\(socket, next\) => \{[\s\S]*deletingPlayerIds\.has\(playerId\)/);
  for (const eventName of ['find-match', 'create-room', 'join-room', 'move', 'chat', 'offer-draw', 'draw-response', 'rematch', 'resign', 'leave-room']) {
    const eventAt = server.indexOf(`socket.on('${eventName}'`);
    assert.notEqual(eventAt, -1, `missing ${eventName} handler`);
    const guard = server.indexOf('deletingPlayerIds.has(player.id)', eventAt);
    assert.ok(guard > eventAt && guard < server.indexOf("socket.on('", eventAt + 1), `${eventName} is missing deletion guard`);
  }
});

test('disconnect during account deletion does not enqueue a room snapshot', () => {
  const disconnectAt = server.indexOf("socket.on('disconnect'");
  const guardAt = server.indexOf('if (deletingPlayerIds.has(player.id)) return;', disconnectAt);
  const persistAt = server.indexOf('await persistRoom(room)', disconnectAt);
  assert.ok(guardAt > disconnectAt && guardAt < persistAt);
});
