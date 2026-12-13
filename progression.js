// Server-side entry point for shared Chess Knockz rating rules.
export {
  MIN_ARENA_RATING, INITIAL_ARENA_RATING, INITIAL_RATING_DEVIATION, INITIAL_RATING_VOLATILITY, GLICKO2_INACTIVITY_PERIOD_MS,
  RATING_FORMATS, RATING_DIVISIONS, RATING_TITLE_STAGES, RATING_TITLES,
  createInitialRatingState, createInitialRatingsByFormat, getRatingFormatForTimeControl, inflateRatingDeviationForInactivity,
  normalizeLegacyGender, getLegacyStageTitle, getRatingDivision, getRatingTitle,
  getRatingTitleProgress, calculateGlicko2Changes
} from './shared/progression.js';
