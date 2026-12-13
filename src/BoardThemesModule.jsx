import React from 'react';

export const SIX_BOARD_THEMES = [
  { id: 'grandmaster', name: 'Grandmaster Tournament', light: '#eeeed2', dark: '#769656' },
  { id: 'oak',         name: 'Natural Oak Wood',       light: '#e6ccb2', dark: '#9c6644' },
  { id: 'venetian',    name: 'Venetian Mosaic',        light: '#f2e8cf', dark: '#386641' },
  { id: 'granite',     name: 'Royal Granite',          light: '#d8dee9', dark: '#4c566a' },
  { id: 'walnut',      name: 'Imperial Walnut',        light: '#f0d9b5', dark: '#b58863' },
  { id: 'midnight',    name: 'Midnight Slate',         light: '#cbd5e1', dark: '#334155' }
];

export default function BoardThemesModule({ activeBoard, onSelectBoard }) {
  return (
    <section className="ck-board-module">
      <div className="ck-board-module-head">
        <h2>Board Themes</h2>
        <p>Select any of the 6 boards freely.</p>
      </div>

      <div className="ck-board-grid">
        {SIX_BOARD_THEMES.map((theme) => {
          const isEquipped = activeBoard === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              className={`ck-board-card ${isEquipped ? 'is-equipped' : ''}`}
              onClick={() => onSelectBoard(theme.id)}
            >
              <div className="ck-mini-board" aria-hidden="true">
                {Array.from({ length: 16 }).map((_, idx) => {
                  const row = Math.floor(idx / 4);
                  const col = idx % 4;
                  const isLight = (row + col) % 2 === 0;
                  return (
                    <span
                      key={idx}
                      style={{ backgroundColor: isLight ? theme.light : theme.dark }}
                    />
                  );
                })}
              </div>

              <div className="ck-board-card-footer">
                <span className="ck-board-name">{theme.name}</span>
                <span className={`ck-board-pill ${isEquipped ? 'equipped' : ''}`}>
                  {isEquipped ? 'Equipped' : 'Equip'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}