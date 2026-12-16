-- Chess Knockz rollback to the legacy single-row JSONB storage layout.
--
-- RUN ONLY AFTER:
-- 1. Taking a Supabase backup/export.
-- 2. Stopping the Render service gracefully so active rooms are snapshotted.
-- 3. Confirming the move-event table has zero rows (all moves are covered by
--    room snapshots or completed match PGNs).
-- 4. Reviewing the older backend version that will be restored.
--
-- This transaction restores ALL normalized room and match records to the
-- chess_knockz_state JSONB row. It does not apply a 10,000-match limit.
-- The pre-existing player_puzzle_completions table is intentionally retained.

BEGIN;

DO $$
DECLARE
  pending_event_count BIGINT;
BEGIN
  IF to_regclass('public.chess_knockz_state') IS NULL THEN
    RAISE EXCEPTION 'public.chess_knockz_state is missing; rollback aborted.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chess_knockz_state WHERE id = 1) THEN
    RAISE EXCEPTION 'Chess Knockz state row id=1 is missing; rollback aborted.';
  END IF;
  IF to_regclass('public.chess_knockz_rooms') IS NULL THEN
    RAISE EXCEPTION 'public.chess_knockz_rooms is missing; rollback aborted.';
  END IF;
  IF to_regclass('public.chess_knockz_matches') IS NULL THEN
    RAISE EXCEPTION 'public.chess_knockz_matches is missing; rollback aborted.';
  END IF;
  IF to_regclass('public.player_puzzle_completions') IS NULL THEN
    RAISE EXCEPTION 'public.player_puzzle_completions is missing; rollback aborted.';
  END IF;
  IF to_regclass('public.chess_knockz_room_moves') IS NULL THEN
    RAISE EXCEPTION 'public.chess_knockz_room_moves is missing; rollback aborted.';
  END IF;

  SELECT COUNT(*) INTO pending_event_count
  FROM public.chess_knockz_room_moves;
  IF pending_event_count <> 0 THEN
    RAISE EXCEPTION
      'Rollback aborted: % move events remain unsnapshotted. Start the new backend, allow room snapshots to compact the event log, stop it gracefully, and retry.',
      pending_event_count;
  END IF;
END $$;

WITH state_row AS (
  SELECT id, state
  FROM public.chess_knockz_state
  WHERE id = 1
  FOR UPDATE
), restored_players AS (
  SELECT COALESCE(
    jsonb_object_agg(
      player_entry.key,
      player_entry.value || jsonb_build_object(
        'completedPuzzleIds', COALESCE(puzzles.puzzle_ids, '[]'::jsonb)
      )
    ),
    '{}'::jsonb
  ) AS value
  FROM state_row
  CROSS JOIN LATERAL jsonb_each(
    CASE
      WHEN jsonb_typeof(state_row.state->'players') = 'object'
        THEN state_row.state->'players'
      ELSE '{}'::jsonb
    END
  ) AS player_entry
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(pc.puzzle_id ORDER BY pc.completed_at ASC, pc.puzzle_id ASC) AS puzzle_ids
    FROM public.player_puzzle_completions AS pc
    WHERE pc.player_id = COALESCE(player_entry.value->>'id', player_entry.key)
  ) AS puzzles ON TRUE
), restored_rooms AS (
  SELECT COALESCE(jsonb_object_agg(room_id, state), '{}'::jsonb) AS value
  FROM public.chess_knockz_rooms
), restored_matches AS (
  SELECT COALESCE(
    jsonb_agg(selected.state ORDER BY selected.completed_at ASC, selected.match_id ASC),
    '[]'::jsonb
  ) AS value
  FROM (
    SELECT match_id, state, completed_at
    FROM public.chess_knockz_matches
  ) AS selected
)
UPDATE public.chess_knockz_state AS target
SET state = jsonb_set(
  jsonb_set(
    jsonb_set(state_row.state, '{players}', restored_players.value, TRUE),
    '{rooms}', restored_rooms.value, TRUE
  ),
  '{matches}', restored_matches.value, TRUE
),
updated_at = NOW()
FROM state_row, restored_players, restored_rooms, restored_matches
WHERE target.id = state_row.id;

-- Drop the new event table first. Keep the pre-existing puzzle-completion table.
DROP TABLE public.chess_knockz_room_moves;
DROP TABLE public.chess_knockz_rooms;
DROP TABLE public.chess_knockz_matches;

COMMIT;

-- Post-rollback verification. These counts should match the reconstructed row.
SELECT
  (SELECT COUNT(*) FROM jsonb_object_keys(state->'players')) AS players,
  (SELECT COUNT(*) FROM jsonb_object_keys(state->'rooms')) AS rooms,
  jsonb_array_length(state->'matches') AS matches
FROM public.chess_knockz_state
WHERE id = 1;
