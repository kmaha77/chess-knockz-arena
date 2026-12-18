// Chess Knockz Arena Elo progression.
// One universal, zero-sum Arpad Elo rating is shared by every ranked time control.

export const MIN_ARENA_RATING = 100;
export const INITIAL_ARENA_RATING = 800;
export const ELO_K_FACTOR = 32;
export const ELO_EXPECTED_SCORE_DIVISOR = 400;
export const ARENA_RATING_SYSTEM = 'chess-knockz-elo';
export const ARENA_RATING_SYSTEM_VERSION = 'arena-elo-v1';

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
  const number = Number(rating);
  const value = Math.max(MIN_ARENA_RATING, Number.isFinite(number) ? number : MIN_ARENA_RATING);
  return RATING_DIVISIONS.find(division => value >= division.minimum && value <= division.maximum) || RATING_DIVISIONS[0];
}

export function getRatingTitle(rating, gender = 'male') {
  const number = Number(rating);
  const value = Math.max(0, Number.isFinite(number) ? number : 0);
  const stage = [...RATING_TITLE_STAGES].reverse().find(item => value >= item.rating) || null;
  return stage ? { ...stage, name: getLegacyStageTitle(stage, gender) } : null;
}

export function getRatingTitleProgress(rating, gender = 'male') {
  const number = Number(rating);
  const value = Math.max(0, Number.isFinite(number) ? number : 0);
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

function normalizeRating(value, fallback = INITIAL_ARENA_RATING) {
  return Math.max(MIN_ARENA_RATING, Math.round(finiteNumber(value, fallback)));
}

function normalizeEloState(state = {}) {
  const rating = normalizeRating(state.rating);
  return {
    rating,
    peakRating: Math.max(rating, normalizeRating(state.peakRating, rating)),
    ratedGames: Math.max(0, Math.floor(finiteNumber(state.ratedGames, 0))),
    lastRatedAt: typeof state.lastRatedAt === 'string' && Number.isFinite(Date.parse(state.lastRatedAt))
      ? state.lastRatedAt
      : null
  };
}

export function createInitialRatingState(rating = INITIAL_ARENA_RATING) {
  const safeRating = normalizeRating(rating);
  return {
    rating: safeRating,
    peakRating: safeRating,
    ratedGames: 0,
    lastRatedAt: null
  };
}

/**
 * Standard Arpad Elo expected score. This is intentionally independent of
 * time control: all public ranked clocks share one Arena Rating.
 */
export function calculateExpectedEloScore(playerRating, opponentRating) {
  const player = normalizeRating(playerRating);
  const opponent = normalizeRating(opponentRating);
  const exponent = (opponent - player) / ELO_EXPECTED_SCORE_DIVISOR;
  // Avoid numeric overflow for corrupted/extreme legacy values while preserving
  // the mathematical limiting values (expected score 0 or 1).
  if (exponent >= 300) return 0;
  if (exponent <= -300) return 1;
  return 1 / (1 + (10 ** exponent));
}

/**
 * Apply one ranked game's standard Elo update to both players.
 * whiteScore: 1 = White win, 0.5 = draw, 0 = White loss.
 * The same integer transfer is applied in opposite directions, preserving the
 * zero-sum Elo property. The 100-point floor limits the transfer if needed.
 */
export function calculateEloChanges(whiteState, blackState, whiteScore, now = Date.now()) {
  const score = Number(whiteScore);
  if (![0, 0.5, 1].includes(score)) {
    throw new RangeError('whiteScore must be 0, 0.5, or 1.');
  }

  const whiteBefore = normalizeEloState(whiteState);
  const blackBefore = normalizeEloState(blackState);
  const expectedWhite = calculateExpectedEloScore(whiteBefore.rating, blackBefore.rating);
  const requestedTransfer = Math.round(ELO_K_FACTOR * (score - expectedWhite));

  // Normalise JavaScript's negative zero so neutral results serialize and
  // compare as an ordinary zero in API responses and persisted match records.
  let transfer = Object.is(requestedTransfer, -0) ? 0 : requestedTransfer;
  if (transfer > 0) {
    // Black is the rating loser; do not take the losing player below the floor.
    transfer = Math.min(transfer, Math.max(0, blackBefore.rating - MIN_ARENA_RATING));
  } else if (transfer < 0) {
    // White is the rating loser; do not take the losing player below the floor.
    transfer = -Math.min(-transfer, Math.max(0, whiteBefore.rating - MIN_ARENA_RATING));
  }
  if (transfer === 0) transfer = 0;

  const timestamp = new Date(Number(now)).toISOString();
  const whiteRating = whiteBefore.rating + transfer;
  const blackRating = blackBefore.rating - transfer;
  const whiteAfter = {
    rating: whiteRating,
    peakRating: Math.max(whiteBefore.peakRating, whiteRating),
    ratedGames: whiteBefore.ratedGames + 1,
    lastRatedAt: timestamp
  };
  const blackAfter = {
    rating: blackRating,
    peakRating: Math.max(blackBefore.peakRating, blackRating),
    ratedGames: blackBefore.ratedGames + 1,
    lastRatedAt: timestamp
  };

  const oppositeTransfer = transfer === 0 ? 0 : -transfer;
  return {
    whiteBefore,
    blackBefore,
    whiteAfter,
    blackAfter,
    expectedWhite,
    whiteDelta: transfer,
    blackDelta: oppositeTransfer
  };
}

/**
 * One-time migration from legacy four-pool Glicko-2 or older single-pool data
 * to the single shared Arena Elo state. The visible Rapid rating is the seed,
 * while all old pool data and the highest known peak are retained for audit.
 */
export function migratePlayerToArenaElo(player, historicalPeak = 0) {
  if (!player || typeof player !== 'object' || Array.isArray(player)) {
    throw new TypeError('A player object is required for Arena Elo migration.');
  }

  const before = JSON.stringify(player);
  const next = { ...player };
  const activePools = next.ratingsByFormat && typeof next.ratingsByFormat === 'object'
    ? next.ratingsByFormat
    : null;
  const archivedPools = next.legacyRatingsByFormat && typeof next.legacyRatingsByFormat === 'object'
    ? next.legacyRatingsByFormat
    : null;
  // If a previous interrupted deployment left both active and archived pools,
  // merge them so no historical format state is discarded. Active values win
  // for duplicate keys because they are the latest live snapshot.
  const sourcePools = activePools && archivedPools
    ? { ...archivedPools, ...activePools }
    : activePools || archivedPools || {};
  const poolsToArchive = activePools && archivedPools
    ? { ...archivedPools, ...activePools }
    : sourcePools;
  const rapidRating = Number(sourcePools.rapid?.rating);
  const existingRating = Number(next.rating);

  if (next.ratingSystemVersion !== ARENA_RATING_SYSTEM_VERSION) {
    const seedRating = Number.isFinite(rapidRating)
      ? rapidRating
      : Number.isFinite(existingRating) ? existingRating : INITIAL_ARENA_RATING;
    next.rating = normalizeRating(seedRating);

    const poolValues = Object.values(poolsToArchive).filter(value => value && typeof value === 'object');
    const poolPeaks = poolValues.flatMap(pool => [
      finiteNumber(pool.peakRating, 0),
      finiteNumber(pool.rating, 0)
    ]);
    next.peakRating = Math.max(
      next.rating,
      finiteNumber(next.peakRating, next.rating),
      finiteNumber(historicalPeak, 0),
      ...poolPeaks
    );

    if (Object.keys(poolsToArchive).length) {
      // JSON data from the store is plain data; JSON cloning makes the archive
      // detached from any later mutation of the active rating state.
      next.legacyRatingsByFormat = JSON.parse(JSON.stringify(poolsToArchive));
    }
    if (Object.keys(poolsToArchive).length) {
      next.legacyRatingSystem = next.legacyRatingSystem || next.ratingSystem || 'glicko-2-four-pool';
    } else if (!next.legacyRatingSystem) {
      next.legacyRatingSystem = next.ratingSystem || 'legacy-single-pool';
    }

    const legacyRatedGames = poolValues.reduce((total, pool) =>
      total + Math.max(0, Math.floor(finiteNumber(pool.games, 0))), 0);
    next.ratedGames = Math.max(0, Math.floor(finiteNumber(next.ratedGames, legacyRatedGames)));

    const timestamps = [next.lastRatedAt, ...poolValues.map(pool => pool.lastRatedAt)]
      .filter(value => typeof value === 'string' && Number.isFinite(Date.parse(value)))
      .sort((a, b) => Date.parse(b) - Date.parse(a));
    next.lastRatedAt = timestamps[0] || null;
  } else {
    // Be defensive about interrupted/manual partial migrations: if an active
    // legacy pool is still present but has not been archived, preserve it before
    // deleting the retired active field below. Never reseed an already migrated
    // player's current Elo rating from the old Rapid value.
    if (activePools && Object.keys(activePools).length) {
      const mergedArchive = archivedPools ? { ...archivedPools, ...activePools } : activePools;
      next.legacyRatingsByFormat = JSON.parse(JSON.stringify(mergedArchive));
      next.legacyRatingSystem = next.legacyRatingSystem || 'glicko-2-four-pool';
    }
    next.rating = normalizeRating(next.rating);
    next.peakRating = Math.max(next.rating, finiteNumber(next.peakRating, next.rating), finiteNumber(historicalPeak, 0));
    next.ratedGames = Math.max(0, Math.floor(finiteNumber(next.ratedGames, 0)));
    if (typeof next.lastRatedAt !== 'string' || !Number.isFinite(Date.parse(next.lastRatedAt))) next.lastRatedAt = null;
  }

  next.ratingSystem = ARENA_RATING_SYSTEM;
  next.ratingSystemVersion = ARENA_RATING_SYSTEM_VERSION;
  delete next.ratingsByFormat;
  delete next.ratingDeviation;
  delete next.ratingVolatility;
  delete next.ratingFormat;

  return { player: next, migrated: JSON.stringify(next) !== before };
}
