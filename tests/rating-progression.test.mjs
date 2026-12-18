import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_ARENA_RATING, MIN_ARENA_RATING, ELO_K_FACTOR, ARENA_RATING_SYSTEM_VERSION,
  RATING_TITLE_STAGES, createInitialRatingState, calculateExpectedEloScore,
  calculateEloChanges, migratePlayerToArenaElo, getRatingTitle, getRatingTitleProgress
} from '../shared/progression.js';
import { calculateMaterialDifference, materialAdvantageForColor } from '../shared/chess-material.js';

const initial = (rating = INITIAL_ARENA_RATING) => createInitialRatingState(rating);

 test('new players start at 800 and retain the existing title catalogue', () => {
  assert.equal(INITIAL_ARENA_RATING, 800);
  assert.equal(ELO_K_FACTOR, 32);
  assert.equal(getRatingTitle(INITIAL_ARENA_RATING).name, 'Squire');
  assert.deepEqual(RATING_TITLE_STAGES.map(stage => [stage.male, stage.rating]), [
    ['Squire', 750], ['Knight', 850], ['Lord', 1000], ['Baron', 1200],
    ['Duke', 1400], ['Prince', 1600], ['King', 1800], ['Emperor', 2000]
  ]);
  assert.equal(getRatingTitle(1200, 'female').name, 'Baroness');
  assert.equal(getRatingTitle(2000, 'female').name, 'Empress');
  assert.equal(getRatingTitleProgress(850).current.name, 'Knight');
});

test('Elo expected score responds correctly to opponent rating', () => {
  assert.equal(calculateExpectedEloScore(800, 800), 0.5);
  assert.ok(calculateExpectedEloScore(800, 1400) < 0.04);
  assert.ok(calculateExpectedEloScore(1400, 800) > 0.96);
  assert.ok(calculateExpectedEloScore(1200, 900) > calculateExpectedEloScore(800, 900));
});

test('equal-rated win transfers 16 points with K=32', () => {
  const changes = calculateEloChanges(initial(), initial(), 1, Date.parse('2026-12-19T00:00:00.000Z'));
  assert.equal(changes.whiteDelta, 16);
  assert.equal(changes.blackDelta, -16);
  assert.equal(changes.whiteAfter.rating, 816);
  assert.equal(changes.blackAfter.rating, 784);
});

test('upset win earns more and an expected win earns less', () => {
  const equalWin = calculateEloChanges(initial(800), initial(800), 1).whiteDelta;
  const upsetWin = calculateEloChanges(initial(800), initial(1400), 1).whiteDelta;
  const expectedWin = calculateEloChanges(initial(1400), initial(800), 1).whiteDelta;
  assert.ok(upsetWin > equalWin);
  assert.ok(expectedWin < equalWin);
  assert.equal(upsetWin, 31);
});

test('losing to a much stronger player costs less than losing to a weaker player', () => {
  const loseToStronger = calculateEloChanges(initial(800), initial(1400), 0).whiteDelta;
  const loseToWeaker = calculateEloChanges(initial(800), initial(500), 0).whiteDelta;
  assert.ok(Math.abs(loseToStronger) < Math.abs(loseToWeaker));
  assert.equal(loseToStronger, -1);
});

test('draws move rating toward the expected score and equal-rated draws are neutral', () => {
  const equalDraw = calculateEloChanges(initial(800), initial(800), 0.5);
  const drawAgainstStronger = calculateEloChanges(initial(800), initial(1200), 0.5);
  const drawAgainstWeaker = calculateEloChanges(initial(800), initial(500), 0.5);
  assert.equal(equalDraw.whiteDelta, 0);
  assert.equal(equalDraw.blackDelta, 0);
  assert.ok(drawAgainstStronger.whiteDelta > 0);
  assert.ok(drawAgainstStronger.blackDelta < 0);
  assert.ok(drawAgainstWeaker.whiteDelta < 0);
  assert.ok(drawAgainstWeaker.blackDelta > 0);
});

test('Elo is zero-sum for both players before the application floor binds', () => {
  for (const score of [0, 0.5, 1]) {
    const changes = calculateEloChanges(initial(800), initial(1300), score);
    assert.equal(changes.whiteDelta + changes.blackDelta, 0);
    assert.equal(changes.whiteAfter.rating + changes.blackAfter.rating, 2100);
  }
});

test('one game cannot change more than K=32 points', () => {
  for (const whiteRating of [100, 300, 800, 1600, 3000]) {
    for (const blackRating of [100, 400, 900, 1800, 4000]) {
      for (const score of [0, 0.5, 1]) {
        const result = calculateEloChanges(initial(whiteRating), initial(blackRating), score);
        assert.ok(Math.abs(result.whiteDelta) <= ELO_K_FACTOR);
        assert.equal(result.blackDelta + result.whiteDelta, 0);
      }
    }
  }
});

test('minimum Arena Rating floor is enforced without transferring unavailable points', () => {
  assert.equal(MIN_ARENA_RATING, 100);
  const changes = calculateEloChanges(initial(110), initial(100), 0);
  assert.equal(changes.whiteAfter.rating, 100);
  assert.equal(changes.blackAfter.rating, 110);
  assert.equal(changes.whiteDelta, -10);
  assert.equal(changes.blackDelta, 10);
  const atFloor = calculateEloChanges(initial(100), initial(100), 0);
  assert.equal(atFloor.whiteAfter.rating, 100);
  assert.equal(atFloor.blackAfter.rating, 100);
  assert.equal(atFloor.whiteDelta, 0);
});

test('rated Elo updates record game count, peak and timestamp', () => {
  const before = { ...initial(820), peakRating: 840, ratedGames: 12 };
  const changes = calculateEloChanges(before, initial(800), 1, Date.parse('2026-12-19T01:00:00.000Z'));
  assert.equal(changes.whiteAfter.ratedGames, 13);
  assert.equal(changes.whiteAfter.peakRating, 840, 'the historical peak must never decrease');
  assert.equal(changes.whiteAfter.lastRatedAt, '2026-12-19T01:00:00.000Z');
});

test('Glicko-2 format pools migrate once to shared Elo using Rapid as the seed', () => {
  const oldPlayer = {
    id: 'p1', rating: 1020, peakRating: 1450, wins: 20, games: 30,
    ratingsByFormat: {
      bullet: { rating: 920, rd: 120, volatility: 0.06, peakRating: 1100, games: 4 },
      blitz: { rating: 980, rd: 100, volatility: 0.06, peakRating: 1200, games: 5 },
      rapid: { rating: 1020, rd: 90, volatility: 0.06, peakRating: 1300, games: 12, lastRatedAt: '2026-12-10T00:00:00.000Z' },
      classical: { rating: 1100, rd: 150, volatility: 0.06, peakRating: 1550, games: 3 }
    }
  };
  const migration = migratePlayerToArenaElo(oldPlayer, 1600);
  assert.equal(migration.migrated, true);
  assert.equal(migration.player.rating, 1020);
  assert.equal(migration.player.peakRating, 1600);
  assert.equal(migration.player.ratedGames, 24);
  assert.equal(migration.player.ratingSystemVersion, ARENA_RATING_SYSTEM_VERSION);
  assert.deepEqual(migration.player.legacyRatingsByFormat, oldPlayer.ratingsByFormat);
  assert.equal(Object.hasOwn(migration.player, 'ratingsByFormat'), false);

  // A second startup must not reset rating to the archived Rapid value.
  const afterOneGame = { ...migration.player, rating: 1052, peakRating: 1600, ratedGames: 25 };
  const second = migratePlayerToArenaElo(afterOneGame, 1600);
  assert.equal(second.migrated, false);
  assert.equal(second.player.rating, 1052);
  assert.equal(second.player.ratedGames, 25);
});

test('interrupted migrations merge active and archived legacy pools without losing formats', () => {
  const player = {
    rating: 1010,
    ratingsByFormat: {
      rapid: { rating: 1010, rd: 100, volatility: 0.06, games: 8 },
      blitz: { rating: 990, rd: 110, volatility: 0.06, games: 5 }
    },
    legacyRatingsByFormat: {
      bullet: { rating: 930, rd: 120, volatility: 0.06, games: 4 },
      classical: { rating: 1080, rd: 140, volatility: 0.06, games: 3 }
    }
  };
  const migration = migratePlayerToArenaElo(player);
  assert.equal(migration.player.rating, 1010);
  assert.deepEqual(Object.keys(migration.player.legacyRatingsByFormat).sort(), ['blitz', 'bullet', 'classical', 'rapid']);
  assert.equal(migration.player.ratedGames, 20);
  assert.equal(Object.hasOwn(migration.player, 'ratingsByFormat'), false);
});

test('archive-only interrupted migration keeps the Glicko-2 provenance and Rapid seed', () => {
  const migration = migratePlayerToArenaElo({
    rating: 1000,
    legacyRatingsByFormat: {
      rapid: { rating: 1040, rd: 80, volatility: 0.06, games: 12 },
      blitz: { rating: 990, rd: 90, volatility: 0.06, games: 8 }
    }
  });
  assert.equal(migration.player.rating, 1040);
  assert.equal(migration.player.ratedGames, 20);
  assert.equal(migration.player.legacyRatingSystem, 'glicko-2-four-pool');
  assert.equal(Object.hasOwn(migration.player, 'legacyRatingsByFormat'), true);
});

test('empty active pools preserve archived Rapid rating during interrupted migration', () => {
  const migration = migratePlayerToArenaElo({
    rating: 1000,
    ratingsByFormat: {},
    legacyRatingsByFormat: {
      rapid: { rating: 1180, rd: 80, volatility: 0.06, games: 12 },
      blitz: { rating: 1090, rd: 90, volatility: 0.06, games: 8 }
    }
  });

  assert.equal(migration.player.rating, 1180);
  assert.equal(migration.player.ratedGames, 20);
  assert.deepEqual(
    Object.keys(migration.player.legacyRatingsByFormat).sort(),
    ['blitz', 'rapid']
  );
  assert.equal(Object.hasOwn(migration.player, 'ratingsByFormat'), false);
});
test('older single-pool Elo accounts keep their current rating and peak', () => {
  const migration = migratePlayerToArenaElo({ rating: 1265, peakRating: 1400, wins: 7 }, 1320);
  assert.equal(migration.player.rating, 1265);
  assert.equal(migration.player.peakRating, 1400);
  assert.equal(migration.player.ratedGames, 0);
  assert.equal(migration.player.ratingSystemVersion, ARENA_RATING_SYSTEM_VERSION);
});

test('material balance uses standard chess piece values and excludes kings', () => {
  const board = [
    [{ type: 'q', color: 'w' }, { type: 'r', color: 'w' }, { type: 'n', color: 'b' }],
    [{ type: 'p', color: 'w' }, { type: 'b', color: 'b' }, { type: 'k', color: 'w' }]
  ];
  assert.equal(calculateMaterialDifference(board), 9);
  assert.equal(materialAdvantageForColor(9, 'w'), 9);
  assert.equal(materialAdvantageForColor(9, 'b'), -9);
});
