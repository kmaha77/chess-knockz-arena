// Server-side entry point for shared Chess Knockz Arena Elo rules.
export {
  MIN_ARENA_RATING,
  INITIAL_ARENA_RATING,
  ELO_K_FACTOR,
  ELO_EXPECTED_SCORE_DIVISOR,
  ARENA_RATING_SYSTEM,
  ARENA_RATING_SYSTEM_VERSION,
  RATING_DIVISIONS,
  RATING_TITLE_STAGES,
  RATING_TITLES,
  createInitialRatingState,
  calculateExpectedEloScore,
  calculateEloChanges,
  migratePlayerToArenaElo,
  normalizeLegacyGender,
  getLegacyStageTitle,
  getRatingDivision,
  getRatingTitle,
  getRatingTitleProgress
} from './shared/progression.js';
