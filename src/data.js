export const boardThemes = [
  { id: 'grandmaster', name: 'Grandmaster Tournament', description: 'Classic tournament green & cream', light: '#eeeed2', dark: '#769656', frame: '#2d3a24', border: '#769656', price: 0, cost: 0, gems: 0, unlocked: true },
  { id: 'oak', name: 'Natural Oak Wood', description: 'Warm natural oak & walnut finish', light: '#e6ccb2', dark: '#9c6644', frame: '#5c3a21', border: '#9c6644', price: 0, cost: 0, gems: 0, unlocked: true },
  { id: 'venetian', name: 'Venetian Mosaic', description: 'Ivory & deep emerald mosaic', light: '#f2e8cf', dark: '#386641', frame: '#1f3d26', border: '#386641', price: 0, cost: 0, gems: 0, unlocked: true },
  { id: 'granite', name: 'Royal Granite', description: 'Refined cool stone & slate', light: '#d8dee9', dark: '#4c566a', frame: '#2e3440', border: '#4c566a', price: 0, cost: 0, gems: 0, unlocked: true },
  { id: 'walnut', name: 'Imperial Walnut', description: 'Traditional wooden tournament board', light: '#f0d9b5', dark: '#b58863', frame: '#6b4423', border: '#b58863', price: 0, cost: 0, gems: 0, unlocked: true },
  { id: 'midnight', name: 'Midnight Slate', description: 'Modern high-contrast dark slate', light: '#cbd5e1', dark: '#334155', frame: '#0f172a', border: '#334155', price: 0, cost: 0, gems: 0, unlocked: true }
];

export const dailyPuzzle = {
  id: 'daily-001',
  fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  moves: ['h5f7'],
  rating: 900,
  themes: ['mateIn1', 'short']
};
export const pieceThemes = [
  { id: 'classic', name: 'Classic 3D Gold', subtitle: 'Default tournament pieces', price: 0 },
  { id: 'carved-wood', name: 'Carved Wood', subtitle: 'Warm sepia oak & mahogany finish', price: 120 },
  { id: 'royal-marble', name: 'Royal Marble', subtitle: 'Crisp high-contrast silver & obsidian', price: 180 },
  { id: 'neon-crystal', name: 'Neon Crystal', subtitle: 'Vibrant arcade glow finish', price: 250 }
];