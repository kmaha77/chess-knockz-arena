import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_ARENA_RATING, MIN_ARENA_RATING, INITIAL_RATING_DEVIATION,
  RATING_FORMATS, RATING_TITLE_STAGES, createInitialRatingState,
  createInitialRatingsByFormat, getRatingTitle, getRatingTitleProgress,
  getRatingFormatForTimeControl, inflateRatingDeviationForInactivity, calculateGlicko2Changes
} from '../shared/progression.js';
import { calculateMaterialDifference, materialAdvantageForColor } from '../shared/chess-material.js';

const initial = () => createInitialRatingState(INITIAL_ARENA_RATING);

test('new players retain the existing 800 Arena Rating baseline and title catalogue', () => {
  assert.equal(INITIAL_ARENA_RATING, 800);
  assert.equal(getRatingTitle(INITIAL_ARENA_RATING).name, 'Squire');
  assert.deepEqual(RATING_TITLE_STAGES.map(stage => [stage.male, stage.rating]), [
    ['Squire', 750], ['Knight', 850], ['Lord', 1000], ['Baron', 1200],
    ['Duke', 1400], ['Prince', 1600], ['King', 1800], ['Emperor', 2000]
  ]);
  assert.equal(getRatingTitle(1200, 'female').name, 'Baroness');
  assert.equal(getRatingTitle(2000, 'female').name, 'Empress');
  assert.equal(getRatingTitleProgress(850).current.name, 'Knight');
});

test('new players receive independent Bullet, Blitz, Rapid and Classical Glicko-2 pools', () => {
  const pools = createInitialRatingsByFormat();
  assert.deepEqual(Object.keys(pools), RATING_FORMATS.map(item => item.id));
  assert.equal(pools.rapid.rating, 800);
  assert.equal(pools.rapid.rd, INITIAL_RATING_DEVIATION);
  pools.blitz.rating = 999;
  assert.equal(pools.rapid.rating, 800);
});

test('time controls are mapped to the correct independent rating pool', () => {
  assert.equal(getRatingFormatForTimeControl('1+0'), 'bullet');
  assert.equal(getRatingFormatForTimeControl('3+2'), 'blitz');
  assert.equal(getRatingFormatForTimeControl('5+0'), 'rapid');
  assert.equal(getRatingFormatForTimeControl('10+0'), 'rapid');
  assert.equal(getRatingFormatForTimeControl('15+10'), 'classical');
});

test('a win gives the winner a positive change and the loser a negative change', () => {
  const changes = calculateGlicko2Changes(initial(), initial(), 1);
  assert.ok(changes.whiteDelta > 0);
  assert.ok(changes.blackDelta < 0);
  assert.ok(changes.whiteAfter.rating > 800);
  assert.ok(changes.blackAfter.rating < 800);
});

test('a loss gives a negative change; draw against an equal opponent is neutral', () => {
  const loss = calculateGlicko2Changes(initial(), initial(), 0);
  assert.ok(loss.whiteDelta < 0);
  assert.ok(loss.blackDelta > 0);
  const draw = calculateGlicko2Changes(initial(), initial(), 0.5);
  assert.equal(draw.whiteDelta, 0);
  assert.equal(draw.blackDelta, 0);
  assert.ok(draw.whiteAfter.rd < INITIAL_RATING_DEVIATION);
});

test('a draw against a stronger opponent raises rating and a draw against a weaker opponent lowers it', () => {
  const own = initial();
  const stronger = createInitialRatingState(1200);
  const weaker = createInitialRatingState(500);
  const drawVsStronger = calculateGlicko2Changes(own, stronger, 0.5);
  const drawVsWeaker = calculateGlicko2Changes(own, weaker, 0.5);
  assert.ok(drawVsStronger.whiteDelta > 0);
  assert.ok(drawVsStronger.blackDelta < 0);
  assert.ok(drawVsWeaker.whiteDelta < 0);
  assert.ok(drawVsWeaker.blackDelta > 0);
});

test('beating a stronger opponent earns more rating than beating a weaker opponent', () => {
  const own = initial();
  const stronger = createInitialRatingState(1200);
  const weaker = createInitialRatingState(700);
  const gainVsStronger = calculateGlicko2Changes(own, stronger, 1).whiteDelta;
  const gainVsWeaker = calculateGlicko2Changes(own, weaker, 1).whiteDelta;
  assert.ok(gainVsStronger > gainVsWeaker);
});

test('the minimum Arena Rating floor is enforced', () => {
  assert.equal(MIN_ARENA_RATING, 100);
  const state = createInitialRatingState(MIN_ARENA_RATING);
  const loss = calculateGlicko2Changes(state, createInitialRatingState(1800), 0);
  assert.ok(loss.whiteAfter.rating >= MIN_ARENA_RATING);
});

test('material balance uses standard chess piece values and excludes kings', () => {
  const board = [
    [{ type: 'q', color: 'w' }, { type: 'r', color: 'w' }, { type: 'n', color: 'b' }],
    [{ type: 'p', color: 'w' }, { type: 'b', color: 'b' }, { type: 'k', color: 'w' }]
  ];
  // White: queen 9 + rook 5 + pawn 1; Black: knight 3 + bishop 3 => +9.
  assert.equal(calculateMaterialDifference(board), 9);
  assert.equal(materialAdvantageForColor(9, 'w'), 9);
  assert.equal(materialAdvantageForColor(9, 'b'), -9);
});


test('rating deviation grows after inactivity but never exceeds the provisional maximum', () => {
  const recent = { ...initial(), rd: 75, lastRatedAt: '2026-01-01T00:00:00.000Z' };
  const afterRest = inflateRatingDeviationForInactivity(recent, Date.parse('2026-02-01T00:00:00.000Z'));
  assert.ok(afterRest.rd > recent.rd);
  assert.ok(afterRest.rd <= INITIAL_RATING_DEVIATION);
});
