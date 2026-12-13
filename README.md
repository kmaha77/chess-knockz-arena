# Chess Knockz Academy V12 layout patch

## What changed
- Removed the visible **World of Chess** Academy section. Academy navigation now has only **Learn to Play** and **Chess Dictionary**.
- Kept the beginner curriculum's Chapter 1 as the default landing chapter. Existing saved lesson progress and resume behaviour remain intact.
- Reworked the dictionary into a subject-first reference: category selection, search within the selected subject, then one selected term with its definition. Search now matches term names only, so searching `Attack` no longer returns unrelated definitions containing that word.
- Corrected dictionary categorisation: all 60 terms are assigned once; no duplicate category assignments.
- Removed repetitive compact-board heading and helper text.
- Constrained both Learn and Practise chessboards to a square, responsive viewport size; board squares remain a strict 8×8 grid, with the existing green/ivory puzzle palette.
- Kept the chess.js move engine, lesson content, promotion, undo/reset and lesson progression logic unchanged.

## Files
- `LearnAcademy.jsx` — replace the existing Academy component.
- `LearnAcademyEnhancements.css` — replace the existing enhancement stylesheet.
- `style.css` — reference copy only; unchanged from the uploaded source. Do not replace it unless you want to keep the same baseline version.

## Install
1. Extract this ZIP into your project root (the folder containing `package.json`).
2. Open PowerShell in that project root.
3. Run:
   `powershell -ExecutionPolicy Bypass -File .\Install-Academy-V12.ps1`
4. Then build:
   `npm run build`
   `npx cap sync android`
   `cd android`
   `..\node_modules\.bin\gradle.bat assembleDebug`  (or use your project's existing Gradle wrapper: `./gradlew.bat assembleDebug`)

The installer makes timestamped `.v12-backup` copies before replacing files. It stops if it cannot identify exactly one matching source file.

## Validation performed here
- JSX transpilation/parser check: passed with zero diagnostics.
- Dictionary taxonomy check: 60/60 terms categorized exactly once.
- CSS brace-balance check: passed for both stylesheets.
- Full Vite/React build, Android Gradle build, and physical-device testing were **not** run because the complete project and dependencies were not included in the upload. Run those in the project after installation.
