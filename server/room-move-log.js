
export function requestedMoveToUci(from, to, promotion = 'q', movingPieceType) {
  if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) {
    throw new TypeError('A valid requested chess move is required.');
  }

  const isPromotionRank =
    (from[1] === '7' && to[1] === '8') ||
    (from[1] === '2' && to[1] === '1');

  const isPawnPromotion = movingPieceType === 'p' && isPromotionRank;
  const piece = String(promotion || 'q').toLowerCase();

  if (isPawnPromotion && !['q', 'r', 'b', 'n'].includes(piece)) {
    throw new TypeError('Unsupported promotion piece.');
  }

  return `${from}${to}${isPawnPromotion ? piece : ''}`;
}

export function moveToUci(move) {
  if (!move || !/^[a-h][1-8]$/.test(move.from) || !/^[a-h][1-8]$/.test(move.to)) {
    throw new TypeError('A valid chess move is required.');
  }
  const promotion = move.promotion ? String(move.promotion).toLowerCase() : '';
  if (promotion && !['q', 'r', 'b', 'n'].includes(promotion)) {
    throw new TypeError('Unsupported promotion piece.');
  }
  return `${move.from}${move.to}${promotion}`;
}

export function validateMoveEventSequence(events, afterPly = 0) {
  if (!Array.isArray(events)) throw new TypeError('Move events must be an array.');
  let expectedPly = afterPly + 1;
  for (const event of events) {
    const ply = Number(event.ply);
    if (!Number.isInteger(ply) || ply !== expectedPly) {
      throw new Error(`Move history gap or duplicate: expected ply ${expectedPly}, received ${event.ply}.`);
    }
    if (typeof event.move_uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(event.move_uci)) {
      throw new Error(`Move history contains an invalid UCI move at ply ${ply}.`);
    }
    expectedPly += 1;
  }
  return expectedPly - 1;
}

/** Replay ordered, persisted UCI events on a chess.js-compatible game instance. */
export function replayMoveEvents(game, events, afterPly = 0) {
  validateMoveEventSequence(events, afterPly);
  for (const event of events) {
    const uci = event.move_uci;
    const move = game.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length === 5 ? { promotion: uci[4] } : {}),
    });
    if (!move) throw new Error(`Persisted move is illegal at ply ${event.ply}.`);
    if (event.san && move.san !== event.san) {
      throw new Error(`Persisted SAN does not match UCI at ply ${event.ply}.`);
    }
  }
  return afterPly + events.length;
}
