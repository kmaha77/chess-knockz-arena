import React from 'react';

const LICENSE_URLS = {
  "MIT": "https://spdx.org/licenses/MIT.html",
  "Apache-2.0": "https://spdx.org/licenses/Apache-2.0.html",
  "ISC": "https://spdx.org/licenses/ISC.html",
  "BSD-2-Clause": "https://spdx.org/licenses/BSD-2-Clause.html",
  "GPL-3.0": "https://spdx.org/licenses/GPL-3.0-only.html",
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/"
};

const sectionStyle = {
  borderTop: '1px solid rgba(212,175,55,.24)',
  paddingTop: 12,
  marginTop: 12
};
const linkStyle = { color: '#8ecae6', overflowWrap: 'anywhere' };
const itemStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: 12,
  padding: '7px 0',
  borderBottom: '1px solid rgba(255,255,255,.08)',
  fontSize: 12,
  lineHeight: 1.45
};

const DIRECT_DEPENDENCIES = [
  ['@capacitor/core', '8.6.3', 'MIT'],
  ['@capacitor/android', '8.6.3', 'MIT'],
  ['@capacitor/app', '8.1.2', 'MIT'],
  ['@capacitor/keyboard', '8.0.6', 'MIT'],
  ['@capacitor/cli', '8.6.3', 'MIT'],
  ['@capacitor-community/admob', '8.5.1', 'MIT'],
  ['@capacitor-firebase/authentication', '8.6.0', 'Apache-2.0'],
  ['firebase', '12.19.0', 'Apache-2.0'],
  ['react', '19.3.1', 'MIT'],
  ['react-dom', '19.3.1', 'MIT'],
  ['chess.js', '1.4.0', 'BSD-2-Clause'],
  ['lucide-react', '1.85.0', 'ISC'],
  ['socket.io', '4.8.4', 'MIT'],
  ['socket.io-client', '4.8.4', 'MIT'],
  ['express', '4.22.3', 'MIT'],
  ['pg', '8.23.1', 'MIT'],
  ['vite', '8.4.0', 'MIT'],
  ['@vitejs/plugin-react', '6.3.0', 'MIT']
];

export default function OpenSourceLicensesModal({ open, onClose }) {
  if (!open) return null;

  const closeOnBackdrop = (event) => {
    if (event.target === event.currentTarget) onClose?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Open source licenses"
      onClick={closeOnBackdrop}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(8,12,22,.76)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 12,
        boxSizing: 'border-box'
      }}
    >
      <div
        style={{
          width: 'min(680px, 100%)',
          maxHeight: 'min(88dvh, 900px)',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          background: '#171d2b',
          color: '#f4f5f8',
          border: '1px solid rgba(212,175,55,.65)',
          borderRadius: 18,
          padding: 18,
          boxShadow: '0 18px 60px rgba(0,0,0,.45)',
          boxSizing: 'border-box'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            position: 'sticky',
            top: -18,
            zIndex: 2,
            background: '#171d2b',
            padding: '4px 0 12px'
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 20, color: '#f3d27a' }}>
              Open-Source Licenses
            </h2>
            <div style={{ fontSize: 12, opacity: .75, marginTop: 3 }}>
              Chess Knockz – Duel Arena
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              border: 0,
              borderRadius: 9,
              padding: '9px 13px',
              background: '#d4af37',
              color: '#171d2b',
              fontWeight: 800
            }}
          >
            Close
          </button>
        </div>

        <section>
          <h3 style={{ margin: '8px 0 5px', color: '#f3d27a', fontSize: 15 }}>
            Chess engine
          </h3>
          <b>Stockfish.js 19.0.1 Lite – single-threaded WebAssembly</b>
          <p style={{ margin: '5px 0', fontSize: 13, lineHeight: 1.5 }}>
            Licence: GPL-3.0. Commercial distribution is permitted subject to GPL
            conditions, including making the corresponding source for the exact
            distributed engine build available.
          </p>
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>
            <a style={linkStyle} href="https://github.com/nmrugg/stockfish.js/tree/v19.0.1" target="_blank" rel="noreferrer">
              Corresponding Stockfish.js v19.0.1 source
            </a><br />
            <a style={linkStyle} href="https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.1" target="_blank" rel="noreferrer">
              Matching release
            </a><br />
            <a style={linkStyle} href={LICENSE_URLS['GPL-3.0']} target="_blank" rel="noreferrer">
              GNU GPL version 3
            </a>
          </div>
        </section>

        <section style={sectionStyle}>
          <h3 style={{ margin: '0 0 5px', color: '#f3d27a', fontSize: 15 }}>
            Puzzle database
          </h3>
          <b>Lichess Open Database – 25,000 puzzle records</b>
          <p style={{ margin: '5px 0', fontSize: 13, lineHeight: 1.5 }}>
            Licence: CC0-1.0. The puzzle dataset is dedicated to the public domain
            to the extent permitted by law.
          </p>
          <a style={linkStyle} href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">
            Lichess puzzle database
          </a>
          {' · '}
          <a style={linkStyle} href={LICENSE_URLS['CC0-1.0']} target="_blank" rel="noreferrer">
            CC0-1.0 deed
          </a>
        </section>

        <section style={sectionStyle}>
          <h3 style={{ margin: '0 0 5px', color: '#f3d27a', fontSize: 15 }}>
            Main application libraries
          </h3>
          <p style={{ margin: '4px 0 8px', fontSize: 12, opacity: .8 }}>
            Direct dependencies and their licence identifiers from the supplied lockfile.
          </p>
          <div>
            {DIRECT_DEPENDENCIES.map(([name, version, license]) => (
              <div key={name} style={itemStyle}>
                <span>
                  <b>{name}</b> <span style={{ opacity: .7 }}>v{version}</span>
                </span>
                <a
                  style={{ ...linkStyle, whiteSpace: 'nowrap' }}
                  href={LICENSE_URLS[license] || 'https://spdx.org/licenses/'}
                  target="_blank"
                  rel="noreferrer"
                >
                  {license}
                </a>
              </div>
            ))}
          </div>
        </section>

        <p style={{ fontSize: 11, opacity: .72, lineHeight: 1.5, marginTop: 14 }}>
          This summary lists the principal components. The full third-party notice
          contains the locked npm dependency inventory. Preserve the applicable
          upstream copyright, licence and NOTICE files with distributed software.
          Android native dependencies require a separate review.
        </p>
        <a style={linkStyle} href="/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noreferrer">
          View full third-party software notice
        </a>
      </div>
    </div>
  );
}
