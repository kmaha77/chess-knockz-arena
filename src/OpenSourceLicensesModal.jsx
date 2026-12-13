import React from 'react';

export default function OpenSourceLicensesModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: '#1b1610',
          color: '#f5efe6',
          border: '1px solid #d4af37',
          borderRadius: '14px',
          maxWidth: '520px',
          width: '100%',
          maxHeight: '80vh',
          overflowY: 'auto',
          padding: '20px',
          boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#f3d27a' }}>Open Source Licenses</h2>
          <button
            onClick={onClose}
            style={{
              background: '#d4af37',
              color: '#1b1610',
              border: 'none',
              borderRadius: '6px',
              padding: '4px 10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>

        <div style={{ fontSize: '0.9rem', lineHeight: 1.5, display: 'grid', gap: '14px' }}>
          <section>
            <strong style={{ color: '#f3d27a' }}>Stockfish 19 Lite (GPLv3)</strong>
            <p style={{ margin: '4px 0' }}>
              Chess engine powered by Stockfish, licensed under the GNU General Public License v3.0 (GPLv3).
              Copyright &copy; The Stockfish developers.
            </p>
            <p style={{ margin: '4px 0' }}>
              <a href="https://www.gnu.org/licenses/gpl-3.0.en.html" target="_blank" rel="noreferrer" style={{ color: '#8ecae6' }}>
                Read Full GPLv3 License
              </a>{' '}
              |{' '}
              <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noreferrer" style={{ color: '#8ecae6' }}>
                Stockfish Source Code
              </a>
            </p>
          </section>

          <section>
            <strong style={{ color: '#f3d27a' }}>React &amp; Capacitor (MIT License)</strong>
            <p style={{ margin: '4px 0' }}>
              Built with React (Copyright &copy; Meta Platforms, Inc.) and Capacitor (Copyright &copy; Ionic / Drifty Co.),
              distributed under the MIT License.
            </p>
          </section>

          <section>
            <strong style={{ color: '#f3d27a' }}>Lichess Puzzle Database (CC0-1.0)</strong>
            <p style={{ margin: '4px 0' }}>
              Tactical puzzles are derived from the Lichess open puzzle dataset under the CC0 1.0 Public Domain Dedication.
            </p>
          </section>

          <section>
            <a href="/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noreferrer" style={{ color: '#f3d27a', textDecoration: 'underline' }}>
              View Full Third-Party License Notice (.txt)
            </a>
          </section>
        </div>
      </div>
    </div>
  );
}