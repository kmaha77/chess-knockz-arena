import {
  calculateGlicko2Changes,
  createInitialRatingState,
  getRatingFormatForTimeControl,
  inflateRatingDeviationForInactivity,
  INITIAL_ARENA_RATING,
} from '../shared/progression.js';

function ratingState(player, format) {
  return player?.ratingsByFormat?.[format] || createInitialRatingState(player?.rating);
}

/**
 * Build a completion result without mutating the live player objects.
 * The caller must persist this plan atomically before applying it in memory.
 */
export function stageMatchCompletion({ room, playersById, winnerColor = null, result = 'Draw', termination = 'draw', now = Date.now() }) {
  if (!room || !Array.isArray(room.players)) throw new TypeError('A room with a players array is required.');
  if (winnerColor !== null && winnerColor !== 'w' && winnerColor !== 'b') {
    throw new TypeError('winnerColor must be w, b, or null.');
  }
  const nextPlayers = {};
  for (const seat of room.players) {
    const source = playersById?.[seat.id];
    if (source) nextPlayers[seat.id] = structuredClone(source);
  }

  const whiteSeat = room.players.find(player => player.color === 'w');
  const blackSeat = room.players.find(player => player.color === 'b');
  const white = whiteSeat ? nextPlayers[whiteSeat.id] : null;
  const black = blackSeat ? nextPlayers[blackSeat.id] : null;
  const ratingFormat = getRatingFormatForTimeControl(room.timeControl);
  let ratingChanges = {};

  if (white && black && room.rated) {
    const whiteState = inflateRatingDeviationForInactivity(ratingState(white, ratingFormat), now);
    const blackState = inflateRatingDeviationForInactivity(ratingState(black, ratingFormat), now);
    const whiteScore = winnerColor === 'w' ? 1 : winnerColor === 'b' ? 0 : 0.5;
    const changes = calculateGlicko2Changes(whiteState, blackState, whiteScore);
    const ratedAt = new Date(now).toISOString();

    white.ratingsByFormat = { ...(white.ratingsByFormat || {}), [ratingFormat]: {
      ...changes.whiteAfter,
      lastRatedAt: ratedAt,
      peakRating: Math.max(Number(whiteState.peakRating) || whiteState.rating, changes.whiteAfter.rating),
      games: (Number(whiteState.games) || 0) + 1,
    } };
    black.ratingsByFormat = { ...(black.ratingsByFormat || {}), [ratingFormat]: {
      ...changes.blackAfter,
      lastRatedAt: ratedAt,
      peakRating: Math.max(Number(blackState.peakRating) || blackState.rating, changes.blackAfter.rating),
      games: (Number(blackState.games) || 0) + 1,
    } };
    white.rating = white.ratingsByFormat.rapid?.rating ?? INITIAL_ARENA_RATING;
    black.rating = black.ratingsByFormat.rapid?.rating ?? INITIAL_ARENA_RATING;
    white.peakRating = Math.max(...Object.values(white.ratingsByFormat).map(item => Number(item.peakRating) || Number(item.rating) || INITIAL_ARENA_RATING));
    black.peakRating = Math.max(...Object.values(black.ratingsByFormat).map(item => Number(item.peakRating) || Number(item.rating) || INITIAL_ARENA_RATING));
    ratingChanges = { [white.id]: changes.whiteDelta, [black.id]: changes.blackDelta };
  }

  for (const seat of room.players) {
    const player = nextPlayers[seat.id];
    if (!player) continue;
    const outcome = winnerColor === null ? 'draw' : winnerColor === seat.color ? 'win' : 'loss';
    player.games = Math.max(0, Number(player.games) || 0) + 1;
    if (outcome === 'draw') player.draws = Math.max(0, Number(player.draws) || 0) + 1;
    else if (outcome === 'win') player.wins = Math.max(0, Number(player.wins) || 0) + 1;
    else player.losses = Math.max(0, Number(player.losses) || 0) + 1;
    player.peakRating = Math.max(Number(player.peakRating) || Number(player.rating) || INITIAL_ARENA_RATING, Number(player.rating) || INITIAL_ARENA_RATING);
    player.updatedAt = new Date(now).toISOString();
  }

  const completedAt = now;
  const match = {
    id: room.matchId,
    room: room.id,
    type: room.matchType,
    rated: Boolean(room.rated),
    timeControl: room.timeControl,
    ratingFormat,
    white: whiteSeat ? { id: whiteSeat.id, name: whiteSeat.name, rating: white ? ratingState(white, ratingFormat).rating : null } : null,
    black: blackSeat ? { id: blackSeat.id, name: blackSeat.name, rating: black ? ratingState(black, ratingFormat).rating : null } : null,
    result: winnerColor === 'w' ? '1-0' : winnerColor === 'b' ? '0-1' : '1/2-1/2',
    termination,
    pgn: room.game.pgn(),
    fen: room.game.fen(),
    moves: room.game.history().length,
    startedAt: room.startedAt,
    completedAt,
    ratingChanges,
  };
  return { players: nextPlayers, match, ratingChanges, completedAt, result, termination, winnerColor };
}

export function terminalOutcomeForGame(game) {
  if (!game || typeof game.isGameOver !== 'function' || !game.isGameOver()) return null;
  if (game.isCheckmate()) {
    const winnerColor = game.turn() === 'w' ? 'b' : 'w';
    return { winnerColor, result: 'Checkmate', termination: 'checkmate', message: 'Checkmate.' };
  }
  if (game.isStalemate()) {
    return { winnerColor: null, result: 'Draw', termination: 'stalemate', message: 'The game ended in a stalemate.' };
  }
  return { winnerColor: null, result: 'Draw', termination: 'draw', message: 'The game ended in a draw.' };
}
