import test from 'node:test';
import assert from 'node:assert/strict';
import { stageMatchCompletion, terminalOutcomeForGame } from '../server/match-finalization.js';

function player(id) {
  return {
    id,
    name: id.toUpperCase(),
    rating: 800,
    peakRating: 800,
    ratingsByFormat: {
      bullet: { rating: 800, rd: 350, volatility: 0.06, peakRating: 800, games: 0 },
      blitz: { rating: 800, rd: 350, volatility: 0.06, peakRating: 800, games: 0 },
      rapid: { rating: 800, rd: 350, volatility: 0.06, peakRating: 800, games: 0 },
      classical: { rating: 800, rd: 350, volatility: 0.06, peakRating: 800, games: 0 },
    },
    wins: 0, losses: 0, draws: 0, games: 0,
  };
}

function room({ rated = true } = {}) {
  return {
    id: 'ROOM0001', matchId: 'match-test-1', matchType: rated ? 'public' : 'private', rated,
    timeControl: '5+0', startedAt: 1000,
    players: [
      { id: 'white', name: 'WHITE', color: 'w' },
      { id: 'black', name: 'BLACK', color: 'b' },
    ],
    game: { pgn: () => '', fen: () => 'test-fen', history: () => [] },
  };
}

test('completion staging does not mutate source players before persistence', () => {
  const players = { white: player('white'), black: player('black') };
  const beforeWhite = structuredClone(players.white);
  const plan = stageMatchCompletion({ room: room(), playersById: players, winnerColor: 'w', result: 'Checkmate', termination: 'checkmate', now: 10000 });
  assert.deepEqual(players.white, beforeWhite);
  assert.equal(plan.players.white.wins, 1);
  assert.equal(plan.players.black.losses, 1);
  assert.equal(plan.players.white.games, 1);
  assert.equal(plan.players.black.games, 1);
  assert.ok(plan.ratingChanges.white > 0);
  assert.ok(plan.ratingChanges.black < 0);
  assert.equal(plan.match.result, '1-0');
  assert.equal(plan.match.completedAt, 10000);
});

test('completion staging counts draws once and does not rate private matches', () => {
  const players = { white: player('white'), black: player('black') };
  const plan = stageMatchCompletion({ room: room({ rated: false }), playersById: players, winnerColor: null, result: 'Draw', termination: 'agreement', now: 20000 });
  assert.equal(plan.players.white.draws, 1);
  assert.equal(plan.players.black.draws, 1);
  assert.equal(plan.players.white.games, 1);
  assert.deepEqual(plan.ratingChanges, {});
  assert.equal(plan.players.white.rating, 800);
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
