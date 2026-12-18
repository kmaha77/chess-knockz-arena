import test from 'node:test';
import assert from 'node:assert/strict';
import { stageMatchCompletion, terminalOutcomeForGame } from '../server/match-finalization.js';

function player(id) {
  return {
    id,
    name: id.toUpperCase(),
    rating: 800,
    peakRating: 800,
    ratedGames: 0,
    lastRatedAt: null,
    ratingSystem: 'chess-knockz-elo',
    ratingSystemVersion: 'arena-elo-v1',
    wins: 0, losses: 0, draws: 0, games: 0,
  };
}

function room({ rated = true, timeControl = '5+0' } = {}) {
  return {
    id: 'ROOM0001', matchId: 'match-test-1', matchType: rated ? 'public' : 'private', rated,
    timeControl, startedAt: 1000,
    players: [
      { id: 'white', name: 'WHITE', color: 'w' },
      { id: 'black', name: 'BLACK', color: 'b' },
    ],
    game: { pgn: () => '', fen: () => 'test-fen', history: () => [] },
  };
}

test('completion staging does not mutate source players and applies zero-sum Elo once', () => {
  const players = { white: player('white'), black: player('black') };
  const beforeWhite = structuredClone(players.white);
  const plan = stageMatchCompletion({ room: room(), playersById: players, winnerColor: 'w', result: 'Checkmate', termination: 'checkmate', now: Date.parse('2026-12-19T00:00:00.000Z') });
  assert.deepEqual(players.white, beforeWhite);
  assert.equal(plan.players.white.wins, 1);
  assert.equal(plan.players.black.losses, 1);
  assert.equal(plan.players.white.games, 1);
  assert.equal(plan.players.black.games, 1);
  assert.equal(plan.players.white.rating, 816);
  assert.equal(plan.players.black.rating, 784);
  assert.equal(plan.players.white.ratedGames, 1);
  assert.equal(plan.players.black.ratedGames, 1);
  assert.equal(plan.ratingChanges.white, 16);
  assert.equal(plan.ratingChanges.black, -16);
  assert.equal(plan.ratingChanges.white + plan.ratingChanges.black, 0);
  assert.equal(plan.match.ratingSystem, 'chess-knockz-elo');
  assert.equal(plan.match.ratingKFactor, 32);
  assert.equal(plan.match.result, '1-0');
  assert.equal(plan.match.completedAt, Date.parse('2026-12-19T00:00:00.000Z'));
});

test('all supported ranked clock formats update the same universal rating', () => {
  for (const timeControl of ['1+0', '3+2', '5+0', '10+0', '15+10']) {
    const players = { white: player('white'), black: player('black') };
    const plan = stageMatchCompletion({ room: room({ timeControl }), playersById: players, winnerColor: 'w', now: 10000 });
    assert.equal(plan.players.white.rating, 816, timeControl);
    assert.equal(plan.players.black.rating, 784, timeControl);
    assert.equal(plan.match.timeControl, timeControl);
    assert.equal(Object.hasOwn(plan.players.white, 'ratingsByFormat'), false);
  }
});

test('private matches update career record but never Arena Elo', () => {
  const players = { white: player('white'), black: player('black') };
  const plan = stageMatchCompletion({ room: room({ rated: false }), playersById: players, winnerColor: null, result: 'Draw', termination: 'agreement', now: 20000 });
  assert.equal(plan.players.white.draws, 1);
  assert.equal(plan.players.black.draws, 1);
  assert.equal(plan.players.white.games, 1);
  assert.equal(plan.players.white.rating, 800);
  assert.equal(plan.players.black.rating, 800);
  assert.equal(plan.players.white.ratedGames, 0);
  assert.deepEqual(plan.ratingChanges, {});
  assert.equal(plan.match.rated, false);
});

test('equal-rated draw is neutral while a draw against stronger opponent rewards lower-rated player', () => {
  const equal = { white: player('white'), black: player('black') };
  const equalDraw = stageMatchCompletion({ room: room(), playersById: equal, winnerColor: null, now: 30000 });
  assert.equal(equalDraw.ratingChanges.white, 0);
  assert.equal(equalDraw.ratingChanges.black, 0);

  const upsetDraw = { white: player('white'), black: { ...player('black'), rating: 1200, peakRating: 1200 } };
  const draw = stageMatchCompletion({ room: room(), playersById: upsetDraw, winnerColor: null, now: 30000 });
  assert.ok(draw.ratingChanges.white > 0);
  assert.ok(draw.ratingChanges.black < 0);
});

test('staging the same result from the same original state is deterministic', () => {
  const players = { white: player('white'), black: player('black') };
  const args = { room: room(), playersById: players, winnerColor: 'b', result: 'Resignation', termination: 'resignation', now: 30000 };
  const first = stageMatchCompletion(args);
  const retry = stageMatchCompletion(args);
  assert.deepEqual(retry.players, first.players);
  assert.deepEqual(retry.match, first.match);
});

test('terminal checkmate result is recoverable from the final chess position', () => {
  const game = {
    isGameOver: () => true,
    isCheckmate: () => true,
    isStalemate: () => false,
    turn: () => 'w',
  };
  assert.deepEqual(terminalOutcomeForGame(game), {
    winnerColor: 'b', result: 'Checkmate', termination: 'checkmate', message: 'Checkmate.',
  });
});
