import test from 'node:test';
import assert from 'node:assert/strict';
import { findCompatibleMatchPair, findNearestConsentMatchPair, getPairRatingTolerance } from '../server/matchmaking-policy.js';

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

test('automatic rating tolerance stays fixed regardless of queue age', () => {
  const old = queued('old', '1+0', 1_000, 1, 350);
  const fresh = queued('fresh', '1+0', 1_140, 119_000, 350);
  const bothWaited = queued('also-waited', '1+0', 1_140, 1, 2_000);

  assert.equal(getPairRatingTolerance(old, fresh, 120_000), 150);
  assert.equal(getPairRatingTolerance(old, bothWaited, 120_000), 150);
});

test('high rating deviation never expands automatic matching beyond 150 points', () => {
  const a = queued('a', '3+2', 1_000, 1, 2_000);
  const b = queued('b', '3+2', 1_140, 1, 2_000);
  const wide = queued('wide', '3+2', 1_440, 1, 2_000);

  assert.equal(getPairRatingTolerance(a, b, 10_000_000), 150);
  assert.equal(findCompatibleMatchPair([a, b], 10_000_000).ratingGap, 140);
  assert.equal(findCompatibleMatchPair([a, wide], 10_000_000), null);
});
test('a 440-point rating gap always requires consent on all five supported clocks', async () => {
  const clocks = ['1+0', '3+2', '5+0', '10+0', '15+10'];

  for (const timeControl of clocks) {
    const a = queued(`${timeControl}-a`, timeControl, 1_020, 1, 2_000);
    const b = queued(`${timeControl}-b`, timeControl, 580, 1, 2_000);
    const immediate = findCompatibleMatchPair([a, b], 2);
    const afterLongWait = findCompatibleMatchPair([a, b], 120_001);

    assert.equal(immediate, null, `${timeControl}: high rating deviation must not cause an immediate wide-gap auto-match`);
    assert.equal(afterLongWait, null, `${timeControl}: queue age must not turn a wide-gap pair into an automatic match`);

    const offerPair = findNearestConsentMatchPair([a, b], 120_001);
    assert.ok(offerPair, `${timeControl}: the wider-rated pair should receive a consent offer`);
    assert.equal(offerPair.ratingGap, 440);
  }
});

test('close-rated players can still auto-match immediately on all five supported clocks', () => {
  const clocks = ['1+0', '3+2', '5+0', '10+0', '15+10'];

  for (const timeControl of clocks) {
    const a = queued(`${timeControl}-a`, timeControl, 1_020, 10_000, 350);
    const b = queued(`${timeControl}-b`, timeControl, 950, 10_000, 350);
    const pair = findCompatibleMatchPair([a, b], 10_001);

    assert.ok(pair, `${timeControl}: a 70-point gap should auto-match immediately`);
    assert.equal(pair.ratingGap, 70);
  }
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

test('block reason distinguishes players waiting on different exact clocks', async () => {
  const { getMatchmakingBlockReason } = await import('../server/matchmaking-policy.js');
  const entries = [queued('a', '1+0', 1200, 1), queued('b', '3+2', 1200, 2)];
  assert.equal(getMatchmakingBlockReason(entries, 10_000), 'TIME_CONTROL_POOLS_SPLIT');
});

test('block reason distinguishes a rating window that has not widened enough', async () => {
  const { getMatchmakingBlockReason } = await import('../server/matchmaking-policy.js');
  const entries = [queued('a', '5+0', 1000, 9_000), queued('b', '5+0', 1300, 9_000)];
  assert.equal(getMatchmakingBlockReason(entries, 10_000), 'CONSENT_MATCH_REQUIRED_OR_PAIR_COOLDOWN');
});

test('block reason identifies a pair beyond the hard rating limit', async () => {
  const { getMatchmakingBlockReason } = await import('../server/matchmaking-policy.js');
  const entries = [queued('a', '5+0', 1000, 1), queued('b', '5+0', 1600, 1)];
  assert.equal(getMatchmakingBlockReason(entries, 10_000_000), 'CONSENT_MATCH_REQUIRED_OR_PAIR_COOLDOWN');
});

test('block reason does not disclose player identities', async () => {
  const { getMatchmakingBlockReason } = await import('../server/matchmaking-policy.js');
  const entries = [queued('private-player-a', '1+0', 1000, 1), queued('private-player-b', '3+2', 1000, 2)];
  const reason = getMatchmakingBlockReason(entries, 10_000);
  assert.equal(reason, 'TIME_CONTROL_POOLS_SPLIT');
  assert.equal(JSON.stringify(reason).includes('private-player'), false);
});

test('consent fallback selects the nearest-rated same-clock pair even beyond 500 points', async () => {
  const { findNearestConsentMatchPair } = await import('../server/matchmaking-policy.js');
  const entries = [
    queued('far-a', '5+0', 1_000, 1),
    queued('far-b', '5+0', 1_650, 2),
    queued('other-clock', '10+0', 1_001, 3)
  ];
  const pair = findNearestConsentMatchPair(entries, 10_000);
  assert.equal(pair.first.playerId, 'far-a');
  assert.equal(pair.second.playerId, 'far-b');
  assert.equal(pair.ratingGap, 650);
});

test('consent fallback prefers the globally closest-rated pair', async () => {
  const { findNearestConsentMatchPair } = await import('../server/matchmaking-policy.js');
  const entries = [
    queued('a', '3+2', 1_000, 1),
    queued('b', '3+2', 1_600, 2),
    queued('c', '3+2', 2_000, 3),
    queued('d', '3+2', 2_012, 4)
  ];
  const pair = findNearestConsentMatchPair(entries, 10_000);
  assert.equal(pair.ratingGap, 12);
  assert.deepEqual(new Set([pair.first.playerId, pair.second.playerId]), new Set(['c', 'd']));
});

test('consent fallback skips a recently declined pair and tries the next closest pair', async () => {
  const { findNearestConsentMatchPair, matchmakingPairKey } = await import('../server/matchmaking-policy.js');
  const entries = [
    queued('a', '5+0', 1_000, 1),
    queued('b', '5+0', 1_010, 2),
    queued('c', '5+0', 1_200, 3)
  ];
  const cooling = new Set([matchmakingPairKey('a', 'b')]);
  const pair = findNearestConsentMatchPair(entries, 10_000, cooling);
  assert.deepEqual(new Set([pair.first.playerId, pair.second.playerId]), new Set(['b', 'c']));
  assert.equal(pair.ratingGap, 190);
});

test('consent fallback never crosses exact clock groups', async () => {
  const { findNearestConsentMatchPair } = await import('../server/matchmaking-policy.js');
  const entries = [queued('a', '1+0', 1_000, 1), queued('b', '3+2', 1_001, 2)];
  assert.equal(findNearestConsentMatchPair(entries, 10_000), null);
});


test('automatic matching prefers the globally nearest normal-range pair', () => {
  const entries = [
    queued('oldest', '5+0', 1_000, 1),
    queued('middle-a', '5+0', 1_150, 2),
    queued('middle-b', '5+0', 1_160, 3)
  ];
  const pair = findCompatibleMatchPair(entries, 5_000);
  assert.equal(pair.ratingGap, 10);
  assert.deepEqual(new Set([pair.first.playerId, pair.second.playerId]), new Set(['middle-a', 'middle-b']));
});

test('automatic matcher skips a pair that previously declined a consent offer', () => {
  const entries = [queued('a', '5+0', 1_000, 1), queued('b', '5+0', 1_100, 2)];
  const excluded = new Set(['a::b']);
  assert.equal(findCompatibleMatchPair(entries, 5_000, excluded), null);
});

test('150 points auto-match while 151 points require consent on every supported clock', () => {
  const clocks = ['1+0', '3+2', '5+0', '10+0', '15+10'];

  for (const timeControl of clocks) {
    const within = [
      queued(`${timeControl}-a`, timeControl, 1000, 1),
      queued(`${timeControl}-b`, timeControl, 1150, 2)
    ];

    const beyond = [
      queued(`${timeControl}-a`, timeControl, 1000, 1),
      queued(`${timeControl}-b`, timeControl, 1151, 2)
    ];

    const automatic = findCompatibleMatchPair(within, 10_000);
    assert.ok(automatic, `${timeControl}: 150 points should auto-match`);
    assert.equal(automatic.ratingGap, 150);

    assert.equal(
      findCompatibleMatchPair(beyond, 10_000),
      null,
      `${timeControl}: 151 points must not auto-match`
    );

    const offer = findNearestConsentMatchPair(beyond, 10_000);
    assert.ok(offer, `${timeControl}: 151 points should require consent`);
    assert.equal(offer.ratingGap, 151);
  }
});