import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { restoreOnlineGame } from '../src/online-game-state.js';

function makeSampleGame() {
  const game = new Chess();
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O']) {
    const move = game.move(san);
    assert.ok(move, `expected legal sample move ${san}`);
  }
  return game;
}

test('online snapshot restores the complete PGN history and exact server FEN', () => {
  const source = makeSampleGame();
  const restored = restoreOnlineGame({ fen: source.fen(), pgn: source.pgn() });
  assert.equal(restored.fen(), source.fen());
  assert.deepEqual(restored.history(), source.history());
  assert.equal(restored.history().length, 9);
  assert.equal(restored.history({ verbose: true }).at(-1).san, 'O-O');
});

test('online snapshot rejects PGN that does not reproduce the authoritative FEN', () => {
  const source = makeSampleGame();
  const different = new Chess();
  different.move('d4');
  assert.throws(
    () => restoreOnlineGame({ fen: source.fen(), pgn: different.pgn() }),
    /does not reproduce the authoritative server FEN/
  );
});

test('online snapshot rejects malformed or illegal PGN instead of silently losing history', () => {
  assert.throws(
    () => restoreOnlineGame({ fen: new Chess().fen(), pgn: '1. e5' }),
    /invalid or illegal move sequence/
  );
});

test('legacy FEN-only snapshot preserves matching local history', () => {
  const source = makeSampleGame();
  const restored = restoreOnlineGame({ fen: source.fen() }, source);
  assert.equal(restored, source);
  assert.deepEqual(restored.history(), source.history());
});

test('legacy FEN-only snapshot cannot erase history after a reconnect', () => {
  const source = makeSampleGame();
  assert.throws(
    () => restoreOnlineGame({ fen: source.fen() }, new Chess()),
    /missing its PGN/
  );
});

test('empty PGN is valid for a new game at the initial position', () => {
  const start = new Chess();
  const restored = restoreOnlineGame({ fen: start.fen(), pgn: '' });
  assert.equal(restored.fen(), start.fen());
  assert.deepEqual(restored.history(), []);
});
