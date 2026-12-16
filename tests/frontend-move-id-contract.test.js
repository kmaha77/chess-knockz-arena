import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

function getPerformMove() {
  const start = app.indexOf('function performMove(');
  const end = app.indexOf('function onSquareClick', start);

  assert.notEqual(start, -1, 'performMove function must exist');
  assert.notEqual(end, -1, 'onSquareClick function boundary must exist');

  return app.slice(start, end);
}

test('online moves carry a stable event ID and wait for durable acknowledgement', () => {
  const move = getPerformMove();

  assert.match(app, /function createOnlineMoveEventId\(\)/);
  assert.match(move, /const eventId = createOnlineMoveEventId\(\)/);
  assert.match(move, /onlinePayload = \{ room: roomCode, from, to, promotion, eventId \}/);
  assert.match(move, /pendingOnlineMoveRef\.current = \{ eventId, room:/);
  assert.match(app, /socket\.on\('move-accepted'/);
  assert.match(app, /data\?\.eventId === pending\.eventId/);
});

test('client blocks a second online move while the prior move is pending', () => {
  const move = getPerformMove();

  assert.match(move, /if \(pendingOnlineMoveRef\.current\) \{\s*notify\('Please wait for the previous move to be confirmed\.'/);
});

test('client resends the same move ID after room reconnection', () => {
  assert.match(app, /socket\.on\('room-resumed'[\s\S]*?socket\.emit\('move', pending\.payload\)/);
});

test('client does not submit optimistic online moves while disconnected', () => {
  const move = getPerformMove();

  assert.match(move, /if \(!socketRef\.current\?\.connected\) \{\s*notify\('Reconnecting to the game server/);
});

test('online guards and pending receipt are established before optimistic board updates', () => {
  const move = getPerformMove();

  const pendingGuard = move.indexOf('if (pendingOnlineMoveRef.current)');
  const connectionGuard = move.indexOf('if (!socketRef.current?.connected)');
  const pendingReceipt = move.indexOf('pendingOnlineMoveRef.current =');
  const optimisticUpdate = move.indexOf('setGame(next)');
  const emitMove = move.indexOf("socketRef.current.emit('move', onlinePayload)");

  assert.ok(pendingGuard >= 0 && connectionGuard > pendingGuard);
  assert.ok(pendingReceipt > connectionGuard);
  assert.ok(optimisticUpdate > pendingReceipt);
  assert.ok(emitMove > optimisticUpdate);
});
