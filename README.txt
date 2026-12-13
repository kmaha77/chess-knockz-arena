CHESS KNOCKZ – BACKGROUND MUSIC PATCH
=====================================

Contents
--------
Apply-ChessKnockz-Music-Patch.ps1
assets/chess-knockz-bg.mp3

What this patch changes
-----------------------
- Adds one persistent background music player to the main App component.
- Uses the supplied MP3 at /audio/chess-knockz-bg.mp3.
- Enables infinite looping.
- Adds Background Music ON/OFF and a 0–100 volume slider in Settings.
- Defaults to Music ON at 18% volume.
- Stores preferences through the existing Chess Knockz profile persistence.
- Starts playback after the first user interaction, because mobile browsers/WebViews
  generally block audio autoplay before user interaction.
- Pauses when the app/document is backgrounded and resumes if it was playing.
- Does not modify existing chess move/capture sound effect logic.

How to apply
------------
1. Extract the contents of this ZIP directly into the project root:
   D:\Chess_Knockz_Duel_Arena_0.6.0_REPAIRED_SOURCE_v2
   Allow the assets folder to be added. Do not extract over unrelated files.
2. Open PowerShell in that project root.
3. Run:
   Set-ExecutionPolicy -Scope Process Bypass
   .\Apply-ChessKnockz-Music-Patch.ps1
4. If the patch reports success, run:
   npm run build
5. If the build succeeds, sync Android:
   npm run android:sync

Backups
-------
The script creates timestamped backups under:
.backups\music_patch_YYYYMMDD_HHMMSS

Safety
------
The script checks that every expected source section appears exactly once.
If the source differs from the inspected version, it stops rather than guessing.
It writes App.jsx and style.css only after all source checks pass.
