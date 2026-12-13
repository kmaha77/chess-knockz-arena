// Chess Knockz competitive progression.
// Arena Rating uses Glicko-2. Material balance is an in-game display only.

export const MIN_ARENA_RATING = 100;
export const INITIAL_ARENA_RATING = 800;
export const INITIAL_RATING_DEVIATION = 350;
export const INITIAL_RATING_VOLATILITY = 0.06;
export const GLICKO2_TAU = 0.5;
export const GLICKO2_EPSILON = 0.000001;
export const GLICKO2_SCALE = 173.7178;
export const GLICKO2_INACTIVITY_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export const RATING_FORMATS = [
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'classical', label: 'Classical' }
];

export function getRatingFormatForTimeControl(timeControl) {
  if (timeControl === '1+0') return 'bullet';
  if (timeControl === '3+2') return 'blitz';
  if (timeControl === '15+10') return 'classical';
  return 'rapid';
}

export function createInitialRatingState(rating = INITIAL_ARENA_RATING) {
  const safeRating = Math.max(MIN_ARENA_RATING, Number(rating) || INITIAL_ARENA_RATING);
  return {
    rating: safeRating,
    rd: INITIAL_RATING_DEVIATION,
    volatility: INITIAL_RATING_VOLATILITY,
    peakRating: safeRating,
    games: 0,
    lastRatedAt: null
  };
}

export function createInitialRatingsByFormat(rating = INITIAL_ARENA_RATING) {
  return Object.fromEntries(RATING_FORMATS.map(({ id }) => [id, createInitialRatingState(rating)]));
}

export const RATING_DIVISIONS = [
  { name: 'Beginner', minimum: 100, maximum: 999 },
  { name: 'Intermediate', minimum: 1000, maximum: 1199 },
  { name: 'Advanced', minimum: 1200, maximum: 1399 },
  { name: 'Expert', minimum: 1400, maximum: 1599 },
  { name: 'Master', minimum: 1600, maximum: 1799 },
  { name: 'Grandmaster League', minimum: 1800, maximum: 1999 },
  { name: 'Elite', minimum: 2000, maximum: Infinity }
];

// Existing King/Kingdom title catalogue and milestones are retained.
export const RATING_TITLE_STAGES = [
  { rating: 750, male: 'Squire', female: 'Squire' },
  { rating: 850, male: 'Knight', female: 'Knight' },
  { rating: 1000, male: 'Lord', female: 'Lady' },
  { rating: 1200, male: 'Baron', female: 'Baroness' },
  { rating: 1400, male: 'Duke', female: 'Duchess' },
  { rating: 1600, male: 'Prince', female: 'Princess' },
  { rating: 1800, male: 'King', female: 'Queen' },
  { rating: 2000, male: 'Emperor', female: 'Empress' }
];

export const RATING_TITLES = RATING_TITLE_STAGES.map(stage => ({
  name: stage.male,
  male: stage.male,
  female: stage.female,
  rating: stage.rating
}));

export function normalizeLegacyGender(gender) {
  return String(gender || '').trim().toLowerCase() === 'female' ? 'female' : 'male';
}

export function getLegacyStageTitle(stageOrTitle, gender = 'male') {
  const track = normalizeLegacyGender(gender);
  if (!stageOrTitle) return null;
  if (typeof stageOrTitle === 'object') {
    return stageOrTitle[track] || stageOrTitle.male || stageOrTitle.name || null;
  }
  const found = RATING_TITLE_STAGES.find(item => item.male === stageOrTitle || item.female === stageOrTitle);
  return found ? found[track] : String(stageOrTitle);
}

export function getRatingDivision(rating) {
  const value = Math.max(MIN_ARENA_RATING, Number(rating) || MIN_ARENA_RATING);
  return RATING_DIVISIONS.find(division => value >= division.minimum && value <= division.maximum) || RATING_DIVISIONS[0];
}

export function getRatingTitle(rating, gender = 'male') {
  const value = Math.max(0, Number(rating) || 0);
  const stage = [...RATING_TITLE_STAGES].reverse().find(item => value >= item.rating) || null;
  return stage ? { ...stage, name: getLegacyStageTitle(stage, gender) } : null;
}

export function getRatingTitleProgress(rating, gender = 'male') {
  const value = Math.max(0, Number(rating) || 0);
  const track = normalizeLegacyGender(gender);
  const current = getRatingTitle(value, track);
  const currentIndex = current ? RATING_TITLE_STAGES.findIndex(stage => stage.rating === current.rating) : -1;
  const nextStage = RATING_TITLE_STAGES[currentIndex + 1] || null;
  const next = nextStage ? { ...nextStage, name: nextStage[track] } : null;

  if (!next) {
    return { current, next: null, currentRating: value, progressRating: 0, requiredRating: 0, percent: 100, remainingRating: 0 };
  }

  const previousMilestone = current?.rating || 0;
  const requiredRating = next.rating - previousMilestone;
  const progressRating = Math.max(0, Math.min(requiredRating, value - previousMilestone));
  return {
    current, next, currentRating: value, progressRating, requiredRating,
    percent: Math.max(0, Math.min(100, (progressRating / requiredRating) * 100)),
    remainingRating: Math.max(0, next.rating - value)
  };
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeGlickoState(state = {}) {
  return {
    rating: Math.max(MIN_ARENA_RATING, finiteNumber(state.rating, INITIAL_ARENA_RATING)),
    rd: Math.min(INITIAL_RATING_DEVIATION, Math.max(30, finiteNumber(state.rd, INITIAL_RATING_DEVIATION))),
    volatility: Math.min(0.2, Math.max(0.01, finiteNumber(state.volatility, INITIAL_RATING_VOLATILITY))),
    lastRatedAt: state.lastRatedAt || null
  };
}

function g(phi) {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectedScore(mu, opponentMu, opponentPhi) {
  return 1 / (1 + Math.exp(-g(opponentPhi) * (mu - opponentMu)));
}

function updateVolatility(phi, sigma, delta, variance) {
  const tau = GLICKO2_TAU;
  const epsilon = GLICKO2_EPSILON;
  const a = Math.log(sigma * sigma);
  const deltaSquared = delta * delta;
  const phiSquared = phi * phi;

  const f = x => {
    const expX = Math.exp(x);
    const numerator = expX * (deltaSquared - phiSquared - variance - expX);
    const denominator = 2 * Math.pow(phiSquared + variance + expX, 2);
    return numerator / denominator - (x - a) / (tau * tau);
  };

  let A = a;
  let B;
  if (deltaSquared > phiSquared + variance) {
    B = Math.log(deltaSquared - phiSquared - variance);
  } else {
    let k = 1;
    while (f(a - k * tau) >= 0 && k < 100) k += 1;
    B = a - k * tau;
  }

  let fA = f(A);
  let fB = f(B);
  let iterations = 0;
  while (Math.abs(B - A) > epsilon && iterations < 100) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    A = B;
    fA = fB;
    B = C;
    fB = fC;
    iterations += 1;
  }
  return Math.exp(A / 2);
}

function updateOnePlayer(playerState, opponentState, score) {
  const player = normalizeGlickoState(playerState);
  const opponent = normalizeGlickoState(opponentState);
  const mu = (player.rating - 1500) / GLICKO2_SCALE;
  const phi = player.rd / GLICKO2_SCALE;
  const opponentMu = (opponent.rating - 1500) / GLICKO2_SCALE;
  const opponentPhi = opponent.rd / GLICKO2_SCALE;

  const gOpponent = g(opponentPhi);
  const expected = expectedScore(mu, opponentMu, opponentPhi);
  const variance = 1 / (gOpponent * gOpponent * expected * (1 - expected));
  const delta = variance * gOpponent * (score - expected);
  const nextVolatility = updateVolatility(phi, player.volatility, delta, variance);
  const phiStar = Math.sqrt(phi * phi + nextVolatility * nextVolatility);
  const nextPhi = 1 / Math.sqrt((1 / (phiStar * phiStar)) + (1 / variance));
  const nextMu = mu + nextPhi * nextPhi * gOpponent * (score - expected);
  let rating = Math.max(MIN_ARENA_RATING, Math.round(1500 + GLICKO2_SCALE * nextMu));
  // Keep displayed win/loss deltas directionally honest after integer rounding.
  const resultDirection = score - expected;
  if ((score === 1 || resultDirection > 0) && rating <= player.rating) rating = player.rating + 1;
  if ((score === 0 || resultDirection < 0) && rating >= player.rating) rating = Math.max(MIN_ARENA_RATING, player.rating - 1);
  const rd = Math.min(INITIAL_RATING_DEVIATION, Math.max(30, Number((GLICKO2_SCALE * nextPhi).toFixed(2))));
  const volatility = Number(Math.min(0.2, Math.max(0.01, nextVolatility)).toFixed(6));

  return { rating, rd, volatility, lastRatedAt: player.lastRatedAt };
}


/** Inflate rating deviation after inactivity, using one rating period per seven days. */
export function inflateRatingDeviationForInactivity(state, now = Date.now()) {
  const player = normalizeGlickoState(state);
  const lastRatedAt = player.lastRatedAt ? Date.parse(player.lastRatedAt) : NaN;
  if (!Number.isFinite(lastRatedAt)) return player;
  const periods = Math.floor(Math.max(0, Number(now) - lastRatedAt) / GLICKO2_INACTIVITY_PERIOD_MS);
  if (periods < 1) return player;
  const phi = player.rd / GLICKO2_SCALE;
  const phiAfter = Math.sqrt(phi * phi + player.volatility * player.volatility * periods);
  return { ...player, rd: Math.min(INITIAL_RATING_DEVIATION, Number((GLICKO2_SCALE * phiAfter).toFixed(2))) };
}

/**
 * Applies one completed rated game as a Glicko-2 rating period for both players.
 * Both updates use the pre-game states, so update order cannot affect the result.
 * whiteScore must be 1 (white win), 0.5 (draw), or 0 (white loss).
 */
export function calculateGlicko2Changes(whiteState, blackState, whiteScore) {
  const score = Number(whiteScore);
  if (![0, 0.5, 1].includes(score)) throw new RangeError('whiteScore must be 0, 0.5, or 1.');
  const whiteBefore = normalizeGlickoState(whiteState);
  const blackBefore = normalizeGlickoState(blackState);
  const whiteAfter = updateOnePlayer(whiteBefore, blackBefore, score);
  const blackAfter = updateOnePlayer(blackBefore, whiteBefore, 1 - score);

  return {
    whiteBefore,
    blackBefore,
    whiteAfter: { ...whiteAfter, peakRating: Math.max(finiteNumber(whiteState?.peakRating, whiteBefore.rating), whiteAfter.rating) },
    blackAfter: { ...blackAfter, peakRating: Math.max(finiteNumber(blackState?.peakRating, blackBefore.rating), blackAfter.rating) },
    whiteDelta: whiteAfter.rating - whiteBefore.rating,
    blackDelta: blackAfter.rating - blackBefore.rating
  };
}
