import { Chess } from 'chess.js';

const INITIAL_FEN = new Chess().fen();

/**
 * Restore a server-authoritative online position without discarding its move history.
 * A supplied PGN is authoritative only when replaying it produces the supplied FEN.
 * Legacy FEN-only snapshots are accepted only when the current client already has
 * the matching history, or when the position is the untouched starting position.
 */
export function restoreOnlineGame(snapshot, currentGame = null) {
  const fen = typeof snapshot?.fen === 'string' ? snapshot.fen.trim() : '';
  if (!fen) throw new TypeError('A server FEN is required to restore an online game.');

  if (typeof snapshot.pgn === 'string') {
    const restored = new Chess();
    try {
      if (snapshot.pgn.trim()) restored.loadPgn(snapshot.pgn);
    } catch (cause) {
      throw new Error('The server PGN contains an invalid or illegal move sequence.', { cause });
    }
    if (restored.fen() !== fen) {
      throw new Error('The server PGN does not reproduce the authoritative server FEN.');
    }
    return restored;
  }

  if (currentGame instanceof Chess && currentGame.fen() === fen) {
    if (currentGame.history().length > 0 || fen === INITIAL_FEN) return currentGame;
  }

  if (fen === INITIAL_FEN) return new Chess(fen);
  throw new Error('The server snapshot is missing its PGN; move history cannot be safely reconstructed from FEN alone.');
}
