-- Chess Knockz: compact durable move-event log.
-- Safe to execute more than once. Do not delete or truncate existing data.
-- The backend also performs CREATE TABLE/INDEX IF NOT EXISTS at startup.

CREATE TABLE IF NOT EXISTS public.chess_knockz_room_moves (
  match_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  ply INTEGER NOT NULL CHECK (ply > 0),
  event_id TEXT NOT NULL,
  move_uci TEXT NOT NULL CHECK (move_uci ~ '^[a-h][1-8][a-h][1-8][qrbn]?$'),
  san TEXT NOT NULL,
  white_ms BIGINT NOT NULL CHECK (white_ms >= 0),
  black_ms BIGINT NOT NULL CHECK (black_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, ply),
  UNIQUE (match_id, event_id)
);

CREATE INDEX IF NOT EXISTS chess_knockz_room_moves_room_idx
  ON public.chess_knockz_room_moves (room_id, match_id, ply);
