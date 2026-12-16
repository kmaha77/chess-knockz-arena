import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const server = await readFile(new URL('../index.js', import.meta.url), 'utf8');

test('room connection, presence, state and recovery restore PGN-backed online history', () => {
  assert.match(app, /restoreOnlineGame\(snapshot, gameRef\.current\)/);
  assert.match(app, /restoreOnlineSnapshot\(\{ fen, pgn: state\.pgn \?\? data\.pgn \}\)/);
  assert.match(app, /socket\.on\('room-presence',[\s\S]*?restoreOnlineSnapshot\(data\)/);
  assert.match(app, /socket\.on\('state',[\s\S]*?restoreOnlineSnapshot\(data\)/);
  assert.match(app, /socket\.on\('room-error',[\s\S]*?restoreOnlineSnapshot\(error\.state/);
});

test('final game event includes its own authoritative FEN and PGN', () => {
  const start = server.indexOf("io.to(room.id).emit('game-ended'");
  assert.notEqual(start, -1);
  const block = server.slice(start, server.indexOf('});', start) + 3);
  assert.match(block, /fen: room\.game\.fen\(\)/);
  assert.match(block, /pgn: room\.game\.pgn\(\)/);
  assert.match(app, /const finalGame = data\?\.fen \? restoreOnlineSnapshot\(data\) : gameRef\.current/);
});
