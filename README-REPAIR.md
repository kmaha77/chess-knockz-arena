# Chess Knockz Duel Arena 0.6.0 — Authentication & Account Deletion Repair

This is a repaired **source package** for the existing Chess Knockz Duel Arena project. It is not a signed APK/AAB. The project keeps the custom Node.js multiplayer JWT for REST and Socket.IO, and uses Firebase Authentication only for Google identity.

## Main repairs

- Google sign-in sends the Firebase ID token to `POST /api/auth/firebase`. The server verifies the token against the configured Firebase project using Identity Toolkit and returns a separate Chess Knockz JWT. A Firebase ID token is never used as a multiplayer JWT.
- Google users are linked to a multiplayer player record through `firebaseUid`. The same email is not silently merged into an existing Email/Password account; that case returns a clear conflict.
- Google profile synchronization reads/writes Realtime Database under the Firebase UID. Email/Password profiles remain associated with the multiplayer player ID.
- `DELETE /api/me` requires a valid Chess Knockz JWT. For Google-linked accounts it additionally requires a fresh Firebase ID token belonging to the same linked UID.
- The deletion handler removes the Firebase `users/{uid}` subtree and Firebase Authentication identity for Google accounts, then purges the server player record, mapped device digests, stored rooms and match-history records involving that player. Active rooms containing the player are closed and the room is removed.
- The file-backed store writes the deletion without rotating the previous `.bak` file and removes that backup after the new store is committed. This does not control hosting-provider snapshots or independent backups.
- The client clears local profile/session information only after the server explicitly confirms deletion. A server failure keeps local account data and shows an error. Guest-only offline builds can clear device-local data, but they cannot confirm or remove server-side records.
- CORS preflight permits the DELETE method and `X-Firebase-ID-Token` header.
- Added Node built-in regression tests for Firebase token validation, UID matching, deletion order, data purging and the frontend/server contract.
- Updated the public Privacy Policy and Account/Data Deletion instructions to remove stale Facebook-login references and describe the current account types.
- Advanced Android `versionCode` from 3 to 4 and `versionName` from 1.0 to 1.0.1 for the next Play upload.
- Android icon build step now accepts the launcher resources already present in `android/app/src/main/res` when the optional `android-resources/res` folder is not part of the source export. The Stockfish copy script uses the engine files already shipped in `public/engine` and no longer requires an undeclared npm package.

## Server environment variables

Configure these in the multiplayer server hosting dashboard, not in a committed production `.env` file:

- `NODE_ENV=production`
- `CLIENT_ORIGIN=https://chess-knock.web.app,capacitor://localhost,http://localhost` — replace/add the exact deployed web origin(s) and the Capacitor origins actually used by the app.
- `TOKEN_SECRET` — a private random secret of at least 32 characters. Never reuse the development example.
- `DATA_DIR` — a persistent writable directory, or use `DATABASE_URL` for the configured PostgreSQL-backed state.
- `FIREBASE_WEB_API_KEY` — the Web API key for the `chess-knock` Firebase project. Copy the value of `apiKey` from `src/firebaseClient.js` into the server hosting dashboard. This is the Firebase client API key, not a service-account private key.
- `FIREBASE_DATABASE_URL=https://chess-knock-default-rtdb.asia-southeast1.firebasedatabase.app`

The server-side Firebase REST helper uses `FIREBASE_WEB_API_KEY` for Identity Toolkit token lookup and account deletion. Ensure any API-key restrictions allow the Identity Toolkit API. Do not upload or commit a Firebase service-account private key for this implementation.

For every Android build with online play, set `VITE_MULTIPLAYER_URL` to the deployed multiplayer server's public HTTPS base URL **before** running `npm run build` or the Android build script. `localhost` on an Android phone points to the phone, not the development PC. An offline-only build may leave this variable unset, but online multiplayer, registered account operations and server-backed deletion will not work.

The Node server must be redeployed with the new `index.js` and `server/` files before testing the updated app. The server's `CLIENT_ORIGIN` must include the real deployed web origin and configured Capacitor origin(s).

## Firebase Realtime Database rules

The current cloud profile path is `users/{uid}`. The ID-token-authenticated REST deletion request must be allowed to delete only the signed-in user's own subtree. Check the existing rules for the `users/$uid` path and merge the appropriate owner-only permission into your existing ruleset. Do not replace the entire Firebase ruleset blindly. Test profile read/write and account deletion with a test account before production rollout.

If Firebase reports a recent-login error while deleting a Google account, have the player sign in again with the same Google account and retry. The server returns the failure instead of reporting a false success.

## Build and test

```bash
npm ci
npm test
npm run check
npm run build
npm run android:sync
npm run android:icons
```

For the Windows debug build, after setting `VITE_MULTIPLAYER_URL`:

```powershell
.\scriptsuild-android.ps1
```

`npm ci` requires internet access or a complete npm cache. `npm run build` uses the Vite dependencies from `package-lock.json`. Run the app's integration tests against a separate test Firebase account and a non-production server/store before publishing.

## Release signing requirement

The supplied project refers to `android/app/chessknockz-release.jks` and expects `STORE_PASSWORD` and `KEY_PASSWORD` environment variables. The signing keystore and passwords are intentionally not included in this source ZIP. Restore the original keystore securely and set those environment variables on your build machine to create a Play-uploadable signed release. Do not create a new keystore if you need to update the already-published Play app; losing the original signing key may prevent updates unless Play App Signing provides the configured upload-key reset/recovery path.

## Data retention boundary

The app deletion implementation purges the active configured multiplayer store and Firebase records addressed by this project. Hosting-provider database snapshots, backups, infrastructure logs or records that must be retained under applicable law may follow separate provider retention periods and are not deleted by this app code. Review those controls in the production hosting account.
