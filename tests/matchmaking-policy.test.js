import test from 'node:test';
import assert from 'node:assert/strict';
import { findCompatibleMatchPair, getPairRatingTolerance } from '../server/matchmaking-policy.js';

const queued = (playerId, timeControl, rating, queuedAt, ratingDeviation = 350) => ({
  playerId, timeControl, rating, queuedAt, ratingDeviation
});

test('only pairs players using the exact same clock', () => {
  const entries = [
    queued('bullet-a', '1+0', 1200, 1),
    queued('blitz-b', '3+2', 1200, 1),
    queued('bullet-c', '1+0', 1250, 2)
  ];
  const pair = findCompatibleMatchPair(entries, 2_000);
  assert.equal(pair.first.playerId, 'bullet-a');
  assert.equal(pair.second.playerId, 'bullet-c');
});

test('rating window widens only after both players have waited', () => {
  const old = queued('old', '1+0', 1_000, 1);
  const fresh = queued('fresh', '1+0', 1_400, 119_000);
  assert.equal(getPairRatingTolerance(old, fresh, 120_000), 175);
  const bothWaited = queued('also-waited', '1+0', 1_400, 1);
  assert.equal(getPairRatingTolerance(old, bothWaited, 120_000), 500);
});

test('pairing tolerance is capped at 500 rating points', () => {
  const a = queued('a', '3+2', 1_000, 1, 2_000);
  const b = queued('b', '3+2', 1_900, 1, 2_000);
  assert.equal(getPairRatingTolerance(a, b, 10_000_000), 500);
  assert.equal(findCompatibleMatchPair([a, b], 10_000_000), null);
});

test('oldest eligible player is prioritized and nearest-rated opponent is preferred', () => {
  const entries = [
    queued('oldest', '5+0', 1_000, 1),
    queued('farther', '5+0', 1_160, 2),
    queued('closer', '5+0', 1_020, 3),
    queued('later-pool', '10+0', 1_000, 4)
  ];
  const pair = findCompatibleMatchPair(entries, 5_000);
  assert.equal(pair.first.playerId, 'oldest');
  assert.equal(pair.second.playerId, 'closer');
});

test('invalid queue records are ignored', () => {
  const entries = [
    queued('a', '10+0', 1_000, 1),
    { playerId: 'bad', timeControl: '10+0', rating: 'not-a-rating', queuedAt: 2 },
    queued('b', '10+0', 1_050, 3)
  ];
  assert.equal(findCompatibleMatchPair(entries, 4_000).second.playerId, 'b');
});
