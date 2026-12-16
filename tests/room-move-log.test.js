import test from 'node:test';
import assert from 'node:assert/strict';
import { moveToUci, requestedMoveToUci, replayMoveEvents, validateMoveEventSequence } from '../server/room-move-log.js';

test('moveToUci creates a normalized UCI move including promotion', () => {
  assert.equal(moveToUci({ from: 'e7', to: 'e8', promotion: 'q' }), 'e7e8q');
  assert.equal(moveToUci({ from: 'e2', to: 'e4' }), 'e2e4');
});

test('requested move identity distinguishes pawn promotions from ordinary moves', () => {
  // Ordinary pawn move
  assert.equal(requestedMoveToUci('e2', 'e4', 'q', 'p'), 'e2e4');

  // White and black pawn promotions
  assert.equal(requestedMoveToUci('e7', 'e8', 'q', 'p'), 'e7e8q');
  assert.equal(requestedMoveToUci('e7', 'e8', 'r', 'p'), 'e7e8r');
  assert.equal(requestedMoveToUci('e7', 'e8', 'b', 'p'), 'e7e8b');
  assert.equal(requestedMoveToUci('e7', 'e8', 'n', 'p'), 'e7e8n');
  assert.equal(requestedMoveToUci('a2', 'a1', 'n', 'p'), 'a2a1n');

  // Non-pawns never acquire a promotion suffix on the last rank.
  for (const piece of ['r', 'n', 'b', 'q', 'k']) {
    assert.equal(requestedMoveToUci('a7', 'a8', 'q', piece), 'a7a8');
    assert.equal(requestedMoveToUci('a2', 'a1', 'q', piece), 'a2a1');
  }

  assert.throws(
    () => requestedMoveToUci('e7', 'e8', 'x', 'p'),
    /Unsupported promotion/
  );
});

test('move event sequence rejects gaps and duplicate ply numbers', () => {
  assert.throws(() => validateMoveEventSequence([
    { ply: 1, move_uci: 'e2e4' },
    { ply: 3, move_uci: 'e7e5' },
  ]), /expected ply 2/);
  assert.throws(() => validateMoveEventSequence([
    { ply: 1, move_uci: 'e2e4' },
    { ply: 1, move_uci: 'e7e5' },
  ]), /expected ply 2/);
});

class MiniChessGame {
  constructor() { this.moves = []; this.sideToMove = 'w'; }
  move({ from, to, promotion }) {
    const key = `${from}${to}${promotion || ''}`;
    const legal = {
      e2e4: ['w', 'e4'],
      e7e5: ['b', 'e5'],
      g1f3: ['w', 'Nf3'],
    };
    const rule = legal[key];
    if (!rule || rule[0] !== this.sideToMove) return null;
    this.moves.push(key);
    this.sideToMove = this.sideToMove === 'w' ? 'b' : 'w';
    return { san: rule[1] };
  }
  fen() { return this.moves.join(' '); }
}

test('replay restores the same board from an ordered event suffix using a chess.js-compatible test double', () => {
  const base = new MiniChessGame();
  const events = [
    { ply: 1, move_uci: 'e2e4', san: 'e4' },
    { ply: 2, move_uci: 'e7e5', san: 'e5' },
    { ply: 3, move_uci: 'g1f3', san: 'Nf3' },
  ];
  const target = new MiniChessGame();
  assert.equal(replayMoveEvents(target, events, 0), 3);
  for (const event of events) base.move({ from: event.move_uci.slice(0, 2), to: event.move_uci.slice(2, 4) });
  assert.equal(target.fen(), base.fen());
});

test('replay fails closed for illegal or SAN-mismatched persisted events', () => {
  assert.throws(() => replayMoveEvents(new MiniChessGame(), [
    { ply: 1, move_uci: 'e2e5', san: 'e5' },
  ]), /illegal/);
  assert.throws(() => replayMoveEvents(new MiniChessGame(), [
    { ply: 1, move_uci: 'e2e4', san: 'd4' },
  ]), /SAN does not match/);
});
