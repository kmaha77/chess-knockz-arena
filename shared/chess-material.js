/** Standard chess material balance: positive means White has more material. */
export const PIECE_MATERIAL_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9 });

export function calculateMaterialDifference(board) {
  if (!Array.isArray(board)) return 0;
  return board.flat().reduce((balance, entry) => {
    const piece = entry?.piece || entry;
    if (!piece || typeof piece !== 'object' || piece.type === 'k') return balance;
    const value = PIECE_MATERIAL_VALUES[String(piece.type).toLowerCase()] || 0;
    if (piece.color === 'w') return balance + value;
    if (piece.color === 'b') return balance - value;
    return balance;
  }, 0);
}

/** Returns a player's signed material balance from that player's colour. */
export function materialAdvantageForColor(whiteMinusBlack, color) {
  const balance = Number(whiteMinusBlack) || 0;
  return color === 'w' ? balance : color === 'b' ? -balance : 0;
}
