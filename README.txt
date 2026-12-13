Chess Knockz – Duel Arena 0.6.0
Rankings Continuous Scroll + Server Puzzle Stats Patch

Files in this patch (replace these exact project files):
- index.js        -> project root/index.js
- App.jsx         -> project/src/App.jsx
- style.css       -> project/src/style.css

What changes:
1. Replaces 5-player pagination with one continuous, vertically scrollable rankings list.
2. Keeps the ranking page header, scope selector, country selector, self-rank strip, and bottom app banner outside the scrolling list.
3. Adds Player, ELO, Wins, and Puzzles columns.
4. Preserves worldwide Top 50 and full country leaderboard behaviour.
5. Adds an authenticated /api/leaderboard/me endpoint that returns the signed-in account's actual rank in the selected scope, even when outside the worldwide Top 50.
6. Adds POST /api/puzzles/complete. The server stores unique puzzle IDs on the authenticated registered account and returns the server count.
7. Adds puzzlesSolved to public player/leaderboard data.
8. Keeps the existing ELO sorting/tie-break rule and existing storage model (PostgreSQL JSONB or persistent JSON file).

Important limitations:
- Puzzle IDs are deduplicated server-side, but this endpoint does not independently validate that the client genuinely solved the puzzle. It prevents repeat submissions of the same ID; it is not a cheat-proof puzzle verifier.
- Existing local-only puzzle totals are not imported into the server count because client-side totals are not independently verifiable. The server count starts accumulating as puzzles are solved after this patch.
- Guests do not contribute to the registered-account leaderboard puzzle total.
- No AdMob IDs, banner implementation, login flow, rating calculations, or title progression are changed.

Apply safely:
1. Stop the backend and close the app/dev server.
2. Make a backup copy of the current root index.js, src/App.jsx, and src/style.css.
3. Extract this ZIP into a temporary folder.
4. Copy the three files into the matching project locations, replacing the originals.
5. Run:
   node --check .\index.js
   npm run build
6. If the build succeeds, deploy/restart the backend and rebuild/sync the Android app using your normal project workflow.

Do not replace your database or delete the existing .data folder. This patch uses the existing store and adds a backwards-compatible player field.
