import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { Client as PgClient } from 'pg';
import { Chess } from 'chess.js';
import { calculateGlicko2Changes, createInitialRatingState, createInitialRatingsByFormat, getRatingDivision, getRatingFormatForTimeControl, inflateRatingDeviationForInactivity, RATING_FORMATS, INITIAL_ARENA_RATING, MIN_ARENA_RATING } from './progression.js';
import {
  createHash, createHmac, randomBytes, randomUUID, timingSafeEqual, scrypt as scryptCallback
} from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { deleteFirebaseIdentity, verifyFirebaseIdToken } from './server/firebase-rest.js';
import { purgePlayerData } from './server/purge-player-data.js';
import { stageMatchCompletion, terminalOutcomeForGame } from './server/match-finalization.js';
import { moveToUci, requestedMoveToUci, replayMoveEvents } from './server/room-move-log.js';
import { findCompatibleMatchPair, findNearestConsentMatchPair, getMatchmakingBlockReason, matchmakingPairKey } from './server/matchmaking-policy.js';
const scrypt = promisify(scryptCallback);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use(express.json({ limit: '32kb' }));

const isProduction = process.env.NODE_ENV === 'production';
const configuredOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',').map(value => value.trim()).filter(Boolean);
if (isProduction && !configuredOrigins.length) {
  throw new Error('CLIENT_ORIGIN must contain the exact HTTPS web origin and Capacitor origins in production.');
}
const tokenSecret = process.env.TOKEN_SECRET || (isProduction ? '' : 'local-development-only-change-this-secret');
if (isProduction && tokenSecret.length < 32) {
  throw new Error('TOKEN_SECRET must be at least 32 characters in production.');
}
if (isProduction && !process.env.DATA_DIR && !process.env.DATABASE_URL) {
  throw new Error('Configure DATABASE_URL for PostgreSQL persistence or DATA_DIR for a persistent writable volume in production.');
}

const dataDirectory = resolve(process.env.DATA_DIR || './.data');
const storeFile = resolve(dataDirectory, 'chess-knockz-store.json');
const backupFile = `${storeFile}.bak`;
const DATABASE_LOCK_ID = '1129004626';
let databaseClient = null;
let databaseConnectPromise = null;
// Serialize PgClient operations so a failed connection is never closed while
// another request is still queued on the same client.
let databaseQueryQueue = Promise.resolve();
// Tracks the last compact JSONB snapshot successfully persisted to PostgreSQL.
let lastPersistedSnapshot = null;
const puzzleCompletionCounts = new Map();
const roomPersistenceQueues = new Map();
const roomMoveQueues = new Map();
const roomSnapshotUpdatedAtById = new Map();
const SNAPSHOT_INTERVAL_PLIES = 12;
// The 250 ms maintenance loop must checkpoint at most once per 30-second period.
let lastPeriodicSaveAt = Date.now();
let shuttingDown = false;
// Render starts the replacement instance before sending SIGTERM to the old one.
// Keep health checks responsive while the replacement waits for the old DB lock.
let serviceReady = false;
let startupPromise = null;
const STARTUP_LOCK_RETRY_MS = 1_000;
const STARTUP_LOCK_WAIT_MS = 180_000;
let storageMode = process.env.DATABASE_URL ? 'postgres-jsonb-single-instance' : 'persistent-json-single-instance';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 90;
const RECONNECT_GRACE_MS = 90_000;
const WAITING_ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const CHAT_LIMIT = 6;
const CHAT_WINDOW_MS = 10_000;
const ROOM_ACTION_WINDOW_MS = 60_000;
const ROOM_ACTION_LIMIT = 10;
const MAX_ROOMS = 4_000;
const TIME_CONTROLS = {
  '1+0': { baseMs: 60_000, incrementMs: 0 },
  '3+2': { baseMs: 180_000, incrementMs: 2_000 },
  '5+0': { baseMs: 300_000, incrementMs: 0 },
  '10+0': { baseMs: 600_000, incrementMs: 0 },
  '15+10': { baseMs: 900_000, incrementMs: 10_000 }
};

const blankStore = () => ({ schemaVersion: 1, players: {}, devices: {}, rooms: {}, matches: [] });
let store = blankStore();
let saveQueue = Promise.resolve();
const rooms = new Map();
const matchmakingQueue = new Map();
const matchmakingReservations = new Set();
const matchmakingOffers = new Map();
const matchmakingOfferByPlayer = new Map();
const matchmakingPairCooldowns = new Map();
const matchmakingConsentRequiredPairs = new Set();
const approvedMatchPairs = [];
const connectedPlayers = new Map();
// Tombstones block new HTTP/socket work while an account deletion is in progress.
const deletingPlayerIds = new Set();
const deletingRoomIds = new Set();

function cleanName(value) {
  const name = String(value || 'Guest Player').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 24);
  return name || 'Guest Player';
}
function getPlayerRatingState(player, format = 'rapid') {
  const selectedFormat = RATING_FORMATS.some(item => item.id === format) ? format : 'rapid';
  return player?.ratingsByFormat?.[selectedFormat] || createInitialRatingState(player?.rating);
}
function getPuzzleCompletionCount(player) {
  if (process.env.DATABASE_URL) return puzzleCompletionCounts.get(player.id) || 0;
  return Array.isArray(player.completedPuzzleIds) ? player.completedPuzzleIds.length : 0;
}
function publicPlayer(player, format = 'rapid') {
  const selectedRating = getPlayerRatingState(player, format);
  const ratingsByFormat = Object.fromEntries(RATING_FORMATS.map(({ id }) => {
    const state = getPlayerRatingState(player, id);
    return [id, {
      rating: Number(state.rating) || INITIAL_ARENA_RATING,
      rd: Number(state.rd) || 350,
      volatility: Number(state.volatility) || 0.06,
      peakRating: Math.max(Number(state.peakRating) || 0, Number(state.rating) || INITIAL_ARENA_RATING),
      games: Math.max(0, Number(state.games) || 0)
    }];
  }));
  return {
    id: player.id, name: player.name, accountType: player.accountType || (player.passwordHash ? 'email' : player.firebaseUid ? 'firebase' : 'guest'),
    country: player.country || '', rating: selectedRating.rating, ratingDeviation: selectedRating.rd,
    ratingVolatility: selectedRating.volatility, ratingFormat: format, ratingsByFormat,
    peakRating: Math.max(Number(player.peakRating) || 0, Number(player.rating) || INITIAL_ARENA_RATING),
    ratingDivision: getRatingDivision(selectedRating.rating).name,
    wins: player.wins, losses: player.losses, draws: player.draws,
    games: player.games, puzzlesSolved: getPuzzleCompletionCount(player),
    createdAt: player.createdAt
  };
}
function createPlayer(name) {
  const id = randomUUID();
  const now = new Date().toISOString();
  const player = {
    id, name: cleanName(name), rating: INITIAL_ARENA_RATING, peakRating: INITIAL_ARENA_RATING,
    ratingsByFormat: createInitialRatingsByFormat(),
    wins: 0, losses: 0, draws: 0, games: 0,
    ...(process.env.DATABASE_URL ? {} : { completedPuzzleIds: [] }),
    createdAt: now, updatedAt: now
  };
  store.players[id] = player;
  return player;
}
function signToken(playerId, now = Date.now()) {
  const player = store.players[playerId];
  const payload = Buffer.from(JSON.stringify({ sub: playerId, ver: player?.authVersion || 0, exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS })).toString('base64url');
  const signature = createHmac('sha256', tokenSecret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}
function verifyToken(token, { allowDeletedPlayer = false } = {}) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return null;
  const expected = createHmac('sha256', tokenSecret).update(payload).digest();
  let received;
  try { received = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !Number.isInteger(data.exp) || data.exp <= Math.floor(Date.now() / 1000)) return null;
    const player = store.players[data.sub];
    if (!player) return allowDeletedPlayer ? data.sub : null;
    return (data.ver || 0) === (player.authVersion || 0) ? data.sub : null;
  } catch { return null; }
}
function validStore(parsed) {
  return parsed?.schemaVersion === 1 && parsed.players && parsed.devices && parsed.rooms && Array.isArray(parsed.matches);
}
async function connectDatabase() {
  if (!process.env.DATABASE_URL || databaseClient) return;
  if (databaseConnectPromise) return databaseConnectPromise;
  databaseConnectPromise = (async () => {
    const client = new PgClient({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: false },
      application_name: 'chess-knockz-multiplayer'
    });
    await client.connect();
    const lock = await client.query('SELECT pg_try_advisory_lock($1::bigint) AS locked', [DATABASE_LOCK_ID]);
    if (!lock.rows[0]?.locked) {
      await client.end().catch(() => {});
      const error = new Error('Another Chess Knockz multiplayer server still holds the PostgreSQL advisory lock.');
      error.code = 'DATABASE_LOCK_BUSY';
      throw error;
    }
    try {
      await client.query(`CREATE TABLE IF NOT EXISTS public.chess_knockz_state (
        id SMALLINT PRIMARY KEY CHECK (id = 1),
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await client.query(`CREATE TABLE IF NOT EXISTS public.chess_knockz_rooms (
        room_id TEXT PRIMARY KEY,
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await client.query(`CREATE TABLE IF NOT EXISTS public.player_puzzle_completions (
        player_id TEXT NOT NULL,
        puzzle_id TEXT NOT NULL,
        completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_id, puzzle_id)
      )`);
      await client.query(`CREATE TABLE IF NOT EXISTS public.chess_knockz_matches (
        match_id TEXT PRIMARY KEY,
        state JSONB NOT NULL,
        completed_at BIGINT NOT NULL
      )`);
      await client.query(`CREATE INDEX IF NOT EXISTS chess_knockz_matches_completed_at_idx
        ON public.chess_knockz_matches (completed_at DESC, match_id DESC)`);
      await client.query(`CREATE TABLE IF NOT EXISTS public.chess_knockz_room_moves (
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
      )`);
      await client.query(`CREATE INDEX IF NOT EXISTS chess_knockz_room_moves_room_idx
        ON public.chess_knockz_room_moves (room_id, match_id, ply)`);
    } catch (error) {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [DATABASE_LOCK_ID]).catch(() => {});
      await client.end();
      throw new Error(`Could not initialize Chess Knockz PostgreSQL storage: ${error.message}`);
    }
    databaseClient = client;
    storageMode = 'postgres-jsonb+room-snapshots+move-events+matches+puzzles-single-instance';
  })();
  try {
    await databaseConnectPromise;
  } finally {
    databaseConnectPromise = null;
  }
}

function isTransientDatabaseError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return code.startsWith('08') || /connection terminated|connection reset|socket hang up|server closed the connection/i.test(message) || [
    'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE',
    '57P01', '57P02', '57P03'
  ].includes(code);
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Execute one SQL statement at a time on the shared PgClient.
 * A dropped connection can leave a write's commit outcome unknown; never
 * blindly replay it here. The caller receives the error and may retry its
 * idempotent business operation using the same stable event/match identifier.
 */
function queryDatabase(sql, params = []) {
  const operation = databaseQueryQueue.catch(() => {}).then(async () => {
    if (!databaseClient) await connectDatabase();
    const client = databaseClient;
    if (!client) throw new Error('PostgreSQL is configured but no database connection is available.');
    try {
      return await client.query(sql, params);
    } catch (error) {
      if (isTransientDatabaseError(error)) {
        // The queue guarantees there is no other query in flight on this client.
        if (databaseClient === client) databaseClient = null;
        await client.end().catch(() => {});
      }
      throw error;
    }
  });
  databaseQueryQueue = operation.catch(() => {});
  return operation;
}

async function writeLocalStoreSnapshot(snapshot, { purgeBackup = false } = {}) {
  await mkdir(dataDirectory, { recursive: true });
  const temporary = `${storeFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  if (!purgeBackup) {
    try {
      await copyFile(storeFile, backupFile);
      await chmod(backupFile, 0o600);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  await writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  await rename(temporary, storeFile);
  await chmod(storeFile, 0o600);
  if (purgeBackup) {
    try { await unlink(backupFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function saveStore({ purgeBackup = false } = {}) {
  // Snapshot inside the queue, not at invocation time. This prevents a save
  // queued during match finalization from later overwriting the committed result.
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    const persistentStore = process.env.DATABASE_URL ? { ...store, rooms: {}, matches: [] } : store;
    const snapshot = JSON.stringify(persistentStore);
    if (process.env.DATABASE_URL) {
      if (!purgeBackup && snapshot === lastPersistedSnapshot) return;
      await queryDatabase(`INSERT INTO public.chess_knockz_state (id, state, updated_at)
        VALUES (1, $1::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`, [snapshot]);
      lastPersistedSnapshot = snapshot;
      return;
    }
    await writeLocalStoreSnapshot(snapshot, { purgeBackup });
  });
  return saveQueue;
}

function queueRoomDatabaseOperation(roomId, operation) {
  const previous = roomPersistenceQueues.get(roomId) || Promise.resolve();
  const queued = previous.catch(() => {}).then(operation);
  roomPersistenceQueues.set(roomId, queued);
  return queued.finally(() => {
    if (roomPersistenceQueues.get(roomId) === queued) roomPersistenceQueues.delete(roomId);
  });
}

async function loadDatabaseMatches() {
  if (!process.env.DATABASE_URL) return;
  const legacyMatches = Array.isArray(store.matches) ? store.matches : [];
  if (legacyMatches.length) {
    const batchSize = 200;
    for (let offset = 0; offset < legacyMatches.length; offset += batchSize) {
      const batch = legacyMatches.slice(offset, offset + batchSize)
        .filter(match => typeof match?.id === 'string' && match.id.length > 0);
      if (!batch.length) continue;
      await queryDatabase(`INSERT INTO public.chess_knockz_matches
        (match_id, state, completed_at)
        SELECT item.match_id, item.match_state::jsonb, item.completed_at
        FROM UNNEST($1::text[], $2::text[], $3::bigint[])
          AS item(match_id, match_state, completed_at)
        ON CONFLICT (match_id) DO NOTHING`, [
          batch.map(match => match.id),
          batch.map(match => JSON.stringify(match)),
          batch.map(match => Math.max(0, Math.floor(Number(match.completedAt) || 0)))
        ]);
    }
  }
  // Keep legacy rows temporarily for the one-time historical-peak migration.
  // The normal DB-backed API queries match history by player and page size.
  store.matches = legacyMatches;
}

async function getExistingMoveEvent(matchId, eventId) {
  const result = await queryDatabase(`SELECT ply, event_id, move_uci, san, white_ms, black_ms, created_at
    FROM public.chess_knockz_room_moves
    WHERE match_id = $1 AND event_id = $2
    LIMIT 1`, [matchId, eventId]);
  return result.rows[0] || null;
}

async function persistMoveEvent(room, move, eventId) {
  const ply = room.game.history().length;
  const moveUci = moveToUci(move);
  const params = [
    room.matchId, room.id, ply, eventId, moveUci, move.san,
    Math.max(0, Math.floor(Number(room.clock.wMs) || 0)),
    Math.max(0, Math.floor(Number(room.clock.bMs) || 0)),
  ];
  const inserted = await queryDatabase(`INSERT INTO public.chess_knockz_room_moves
      (match_id, room_id, ply, event_id, move_uci, san, white_ms, black_ms)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT DO NOTHING
    RETURNING ply, event_id, move_uci, san`, params);
  if (!inserted.rowCount) {
    const existing = await queryDatabase(`SELECT ply, event_id, move_uci, san, white_ms, black_ms, created_at
      FROM public.chess_knockz_room_moves
      WHERE match_id = $1 AND (ply = $2 OR event_id = $3)
      ORDER BY ply
      LIMIT 1`, [room.matchId, ply, eventId]);
    const row = existing.rows[0];
    if (!row || Number(row.ply) !== ply || row.event_id !== eventId || row.move_uci !== moveUci) {
      throw new Error(`Conflicting persisted chess move at match ${room.matchId}, ply ${ply}.`);
    }
  }
  room.lastPersistedPly = ply;
  room.recentMoveEvents = [...(room.recentMoveEvents || []), { ply, eventId, moveUci }].slice(-64);
  return { ply, eventId, moveUci };
}

function isAmbiguousMovePersistenceError(error) {
  return isTransientDatabaseError(error) || /connection|timeout|socket|network|terminated|temporarily unavailable/i.test(String(error?.message || ''));
}

async function retryPendingMovePersistence(room) {
  if (deletingRoomIds.has(room?.id)) return false;
  const pending = room?.pendingMovePersistence;
  if (!pending) return true;
  if (pending.retryPromise) return pending.retryPromise;
  if (Date.now() < (pending.retryAt || 0)) return false;

  const task = (async () => {
    try {
      const move = {
        from: pending.from,
        to: pending.to,
        ...(pending.promotion ? { promotion: pending.promotion } : {}),
        san: pending.san,
      };
      const saved = await persistMoveEvent(room, move, pending.eventId);
      room.pendingMovePersistence = null;
      const terminal = terminalOutcomeForGame(room.game);
      if (terminal && !room.completionPending) {
        room.completionPending = { ...terminal, completedAt: pending.createdAt || Date.now() };
      }
      if (room.completionPending) {
        room.clock.activeColor = null;
        room.clock.lastTickAt = null;
      } else {
        room.clock.activeColor = room.game.turn();
        room.clock.lastTickAt = Date.now();
      }
      // A socket that connected while this room was frozen was deliberately
      // not joined. Reattach it only after the move is durably confirmed.
      for (const seat of room.players) {
        const liveSocketId = connectedPlayers.get(seat.id);
        const liveSocket = liveSocketId ? io.sockets.sockets.get(liveSocketId) : null;
        if (liveSocket && liveSocket.data.room !== room.id) resumePlayerRoom(liveSocket);
      }
      emitState(room);
      syncClock(room);
      const currentSocketId = connectedPlayers.get(pending.playerId);
      const currentSocket = currentSocketId ? io.sockets.sockets.get(currentSocketId) : null;
      currentSocket?.emit('move-accepted', {
        eventId: saved.eventId,
        ply: saved.ply,
        durable: true,
        duplicate: false,
        recovered: true,
      });
      return true;
    } catch (error) {
      pending.retryCount = (pending.retryCount || 0) + 1;
      pending.retryAt = Date.now() + Math.min(30_000, 1_000 * (2 ** Math.min(5, pending.retryCount - 1)));
      console.error(`Move ${pending.eventId} for ${room.matchId} is awaiting durable confirmation; retry scheduled:`, error);
      return false;
    } finally {
      pending.retryPromise = null;
    }
  })();
  pending.retryPromise = task;
  return task;
}

async function deletePlayerMatchRecords(playerId) {
  if (!process.env.DATABASE_URL) return;
  await queryDatabase(`WITH removed_matches AS (
      DELETE FROM public.chess_knockz_matches
      WHERE state->'white'->>'id' = $1 OR state->'black'->>'id' = $1
      RETURNING match_id
    )
    DELETE FROM public.chess_knockz_room_moves
    WHERE match_id IN (SELECT match_id FROM removed_matches)`, [playerId]);
}

async function loadDatabaseRooms() {
  if (!process.env.DATABASE_URL) return;
  const legacyRooms = Object.entries(store.rooms || {}).filter(([, state]) =>
    state && typeof state === 'object' && !Array.isArray(state)
  );
  // Repeatable migration from the old all-in-one JSONB row. DO NOTHING keeps
  // newer normalized room snapshots intact while filling any rows missed by
  // an interrupted first migration.
  if (legacyRooms.length) {
    const batchSize = 200;
    for (let offset = 0; offset < legacyRooms.length; offset += batchSize) {
      const batch = legacyRooms.slice(offset, offset + batchSize);
      const roomIds = batch.map(([roomId]) => roomId);
      const roomStates = batch.map(([, state]) => JSON.stringify(state));
      await queryDatabase(`INSERT INTO public.chess_knockz_rooms (room_id, state, updated_at)
        SELECT item.room_id, item.room_state::jsonb, NOW()
        FROM UNNEST($1::text[], $2::text[]) AS item(room_id, room_state)
        ON CONFLICT (room_id) DO NOTHING`, [roomIds, roomStates]);
    }
  }
  const result = await queryDatabase(
    'SELECT room_id, state, updated_at FROM public.chess_knockz_rooms'
  );
  roomSnapshotUpdatedAtById.clear();
  store.rooms = Object.fromEntries(result.rows.map(row => {
    roomSnapshotUpdatedAtById.set(row.room_id, row.updated_at);
    return [row.room_id, row.state];
  }));
}


function queueRoomMoveOperation(roomId, operation) {
  if (deletingRoomIds.has(roomId)) {
    const error = new Error('Room ' + roomId + ' is being removed with a player account.');
    error.code = 'ROOM_DELETION_IN_PROGRESS';
    throw error;
  }
  const previous = roomMoveQueues.get(roomId) || Promise.resolve();
  const queued = previous.catch(() => {}).then(operation);
  roomMoveQueues.set(roomId, queued);
  return queued.finally(() => {
    if (roomMoveQueues.get(roomId) === queued) roomMoveQueues.delete(roomId);
  });
}

async function replayRoomMoveEvents(room, saved, snapshotUpdatedAt = null) {
  if (!process.env.DATABASE_URL || !room.matchId) return;
  const basePly = Number.isInteger(Number(saved.lastPly))
    ? Math.max(0, Number(saved.lastPly))
    : room.game.history().length;
  const result = await queryDatabase(`SELECT ply, event_id, move_uci, san, white_ms, black_ms, created_at
    FROM public.chess_knockz_room_moves
    WHERE match_id = $1 AND room_id = $2 AND ply > $3
    ORDER BY ply ASC`, [room.matchId, room.id, basePly]);
  const latestPly = replayMoveEvents(room.game, result.rows, basePly);
  room.lastSnapshotPly = basePly;
  room.lastPersistedPly = latestPly;
  room.recentMoveEvents = [
    ...(Array.isArray(saved.recentMoveEvents) ? saved.recentMoveEvents : []),
    ...result.rows.map(row => ({ ply: Number(row.ply), eventId: row.event_id, moveUci: row.move_uci })),
  ].slice(-64);
  const latestEvent = result.rows[result.rows.length - 1];
  if (latestEvent) {
    const eventTime = new Date(latestEvent.created_at).getTime();
    const snapshotTime = snapshotUpdatedAt ? new Date(snapshotUpdatedAt).getTime() : 0;
    // A 30-second clock checkpoint can be newer than the last move snapshot.
    // Prefer it; otherwise use the latest durable move's clock balances.
    if (!Number.isFinite(snapshotTime) || eventTime >= snapshotTime) {
      room.clock.wMs = Math.max(0, Number(latestEvent.white_ms) || 0);
      room.clock.bMs = Math.max(0, Number(latestEvent.black_ms) || 0);
    }
  }
}

async function migrateLegacyPuzzleCompletions() {
  if (!process.env.DATABASE_URL) return false;
  const playerIds = [];
  const puzzleIds = [];
  for (const player of Object.values(store.players)) {
    for (const puzzleId of (Array.isArray(player.completedPuzzleIds) ? player.completedPuzzleIds : [])) {
      if (typeof puzzleId === 'string' && puzzleId.length > 0 && puzzleId.length <= 120) {
        playerIds.push(player.id);
        puzzleIds.push(puzzleId);
      }
    }
  }
  const batchSize = 500;
  for (let offset = 0; offset < playerIds.length; offset += batchSize) {
    await queryDatabase(`INSERT INTO public.player_puzzle_completions (player_id, puzzle_id)
      SELECT item.player_id, item.puzzle_id
      FROM UNNEST($1::text[], $2::text[]) AS item(player_id, puzzle_id)
      ON CONFLICT (player_id, puzzle_id) DO NOTHING`,
    [playerIds.slice(offset, offset + batchSize), puzzleIds.slice(offset, offset + batchSize)]);
  }
  let removedLegacyFields = false;
  for (const player of Object.values(store.players)) {
    if (Object.prototype.hasOwnProperty.call(player, 'completedPuzzleIds')) {
      delete player.completedPuzzleIds;
      removedLegacyFields = true;
    }
  }
  return removedLegacyFields;
}

async function loadDatabasePuzzleCounts() {
  if (!process.env.DATABASE_URL) return;
  const result = await queryDatabase(`SELECT player_id, COUNT(*)::int AS puzzles_solved
    FROM public.player_puzzle_completions
    GROUP BY player_id`);
  puzzleCompletionCounts.clear();
  for (const row of result.rows) {
    puzzleCompletionCounts.set(row.player_id, Number(row.puzzles_solved) || 0);
  }
}

async function recordPuzzleCompletions(player, puzzleIds) {
  if (process.env.DATABASE_URL) {
    const result = await queryDatabase(`INSERT INTO public.player_puzzle_completions
      (player_id, puzzle_id, completed_at)
      SELECT $1, incoming.puzzle_id, NOW()
      FROM UNNEST($2::text[]) AS incoming(puzzle_id)
      ON CONFLICT (player_id, puzzle_id) DO NOTHING
      RETURNING puzzle_id`, [player.id, puzzleIds]);
    const recorded = result.rowCount ?? result.rows.length;
    const puzzlesSolved = (puzzleCompletionCounts.get(player.id) || 0) + recorded;
    puzzleCompletionCounts.set(player.id, puzzlesSolved);
    return { recorded, puzzlesSolved };
  }

  if (!Array.isArray(player.completedPuzzleIds)) player.completedPuzzleIds = [];
  const currentIds = new Set(player.completedPuzzleIds);
  const newIds = puzzleIds.filter(id => !currentIds.has(id));
  if (player.completedPuzzleIds.length + newIds.length > 10000) {
    const error = new Error('Your puzzle completion history has reached its storage limit.');
    error.statusCode = 409;
    throw error;
  }
  if (newIds.length) {
    const originalLength = player.completedPuzzleIds.length;
    player.completedPuzzleIds.push(...newIds);
    player.updatedAt = new Date().toISOString();
    try {
      await saveStore();
    } catch (error) {
      player.completedPuzzleIds.splice(originalLength);
      throw error;
    }
  }
  return { recorded: newIds.length, puzzlesSolved: player.completedPuzzleIds.length };
}

async function deletePlayerPuzzleCompletions(playerId) {
  if (!process.env.DATABASE_URL) return;
  await queryDatabase(
    'DELETE FROM public.player_puzzle_completions WHERE player_id = $1',
    [playerId]
  );
  puzzleCompletionCounts.delete(playerId);
}

async function lockPlayerRoomsForDeletion(playerId) {
  const roomIds = new Set();
  for (const [roomId, room] of rooms) {
    if (room.players?.some(seat => seat.id === playerId)) roomIds.add(roomId);
  }
  for (const [roomId, snapshot] of Object.entries(store.rooms || {})) {
    if (Array.isArray(snapshot?.players) && snapshot.players.some(seat => seat?.id === playerId)) {
      roomIds.add(roomId);
    }
  }

  // Install the fence before waiting. New move/snapshot operations for these
  // rooms are rejected, while operations already in the queues are allowed to
  // settle and are drained below.
  for (const roomId of roomIds) deletingRoomIds.add(roomId);

  try {
    const activeRetries = [...roomIds]
      .map(roomId => rooms.get(roomId)?.pendingMovePersistence?.retryPromise)
      .filter(Boolean);
    await Promise.all(activeRetries.map(operation => operation.catch(() => {})));

    // A running move can enqueue a database snapshot as it finishes. Recheck
    // both maps until no affected room has pending work.
    while (true) {
      const pending = [];
      for (const roomId of roomIds) {
        const moveOperation = roomMoveQueues.get(roomId);
        const databaseOperation = roomPersistenceQueues.get(roomId);
        if (moveOperation) pending.push(moveOperation.catch(() => {}));
        if (databaseOperation) pending.push(databaseOperation.catch(() => {}));
      }
      if (!pending.length) break;
      await Promise.all(pending);
      await new Promise(resolve => setImmediate(resolve));
    }
  } catch (error) {
    for (const roomId of roomIds) deletingRoomIds.delete(roomId);
    throw error;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const roomId of roomIds) deletingRoomIds.delete(roomId);
  };
}
async function deletePlayerRoomRecords(playerId) {
  if (!process.env.DATABASE_URL) return;

  await queryDatabase(`WITH affected_rooms AS (
      SELECT room.room_id
      FROM public.chess_knockz_rooms AS room
      WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(room.state->'players') = 'array'
            THEN room.state->'players' ELSE '[]'::jsonb END
        ) AS seat
        WHERE seat->>'id' = $1
      )
    ), removed_moves AS (
      DELETE FROM public.chess_knockz_room_moves
      WHERE room_id IN (SELECT room_id FROM affected_rooms)
      RETURNING room_id
    )
    DELETE FROM public.chess_knockz_rooms
    WHERE room_id IN (SELECT room_id FROM affected_rooms)`, [playerId]);
}

async function loadStore() {
  let parsed = null;
  let primaryError = null;
  if (process.env.DATABASE_URL) {
    await connectDatabase();
    const result = await queryDatabase('SELECT state FROM chess_knockz_state WHERE id = 1');
    parsed = result.rows[0]?.state || null;
    // Establish the loaded database snapshot as the baseline for no-op save detection.
    lastPersistedSnapshot = parsed ? JSON.stringify(parsed) : null;
    if (parsed && !validStore(parsed)) throw new Error('PostgreSQL state row has an unsupported schema; do not overwrite it.');
  } else {
    await mkdir(dataDirectory, { recursive: true });
    try {
      parsed = JSON.parse(await readFile(storeFile, 'utf8'));
    if (!validStore(parsed)) throw new Error('Unsupported multiplayer store schema. Preserve the existing data file and migrate it before starting.');
  } catch (error) {
    primaryError = error;
    try {
      const recovered = JSON.parse(await readFile(backupFile, 'utf8'));
      if (!validStore(recovered)) throw new Error('The multiplayer backup has an unsupported schema.');
      parsed = recovered;
      const corruptFile = `${storeFile}.corrupt-${Date.now()}`;
      try { await rename(storeFile, corruptFile); } catch (renameError) { if (renameError.code !== 'ENOENT') throw renameError; }
      await copyFile(backupFile, storeFile);
      await chmod(storeFile, 0o600);
      console.error('Recovered multiplayer data from the last atomic backup. Inspect the preserved corrupt file before deleting it.');
    } catch (backupError) {
      if (primaryError.code !== 'ENOENT' || backupError.code !== 'ENOENT') {
        throw new Error(`Cannot load multiplayer data. Primary store: ${primaryError.message}; backup: ${backupError.message}`);
      }
      }
    }
  }
  if (parsed) store = parsed;
  else {
    store = blankStore();
    await saveStore();
  }
  if (process.env.DATABASE_URL) {
    await loadDatabaseMatches();
    await loadDatabaseRooms();
    // Both legacy fields have now been migrated safely; compact the main row once.
    await saveStore();
  }

  // Migrate legacy single-pool Elo records to four independent Glicko-2 pools.
  // Preserve the prior Arena Rating in every new pool so no existing player loses points.
  let migratedPlayers = false;
  for (const player of Object.values(store.players)) {
    if (!Number.isFinite(Number(player.rating))) {
      player.rating = INITIAL_ARENA_RATING;
      migratedPlayers = true;
    }
    const legacyRating = Math.max(MIN_ARENA_RATING, Number(player.rating) || INITIAL_ARENA_RATING);
    const legacyPeak = Math.max(legacyRating, Number(player.peakRating) || legacyRating);
    const existingPools = player.ratingsByFormat && typeof player.ratingsByFormat === 'object' ? player.ratingsByFormat : {};
    const normalizedPools = {};
    for (const { id } of RATING_FORMATS) {
      const existing = existingPools[id] && typeof existingPools[id] === 'object' ? existingPools[id] : {};
      const rating = Math.max(MIN_ARENA_RATING, Number.isFinite(Number(existing.rating)) ? Number(existing.rating) : legacyRating);
      normalizedPools[id] = {
        rating,
        rd: Math.min(350, Math.max(30, Number.isFinite(Number(existing.rd)) ? Number(existing.rd) : 350)),
        volatility: Math.min(0.2, Math.max(0.01, Number.isFinite(Number(existing.volatility)) ? Number(existing.volatility) : 0.06)),
        peakRating: Math.max(rating, Number(existing.peakRating) || legacyPeak),
        games: Math.max(0, Number(existing.games) || 0),
        lastRatedAt: existing.lastRatedAt || null
      };
    }
    if (!player.ratingsByFormat || JSON.stringify(player.ratingsByFormat) !== JSON.stringify(normalizedPools)) migratedPlayers = true;
    player.ratingsByFormat = normalizedPools;
    player.rating = normalizedPools.rapid.rating;
    const historicalPeak = store.matches.reduce((peak, match) => {
      const whiteRating = match?.white?.id === player.id ? Number(match.white.rating) : 0;
      const blackRating = match?.black?.id === player.id ? Number(match.black.rating) : 0;
      return Math.max(peak, Number.isFinite(whiteRating) ? whiteRating : 0, Number.isFinite(blackRating) ? blackRating : 0);
    }, 0);
    const nextPeak = Math.max(legacyPeak, historicalPeak, ...Object.values(normalizedPools).map(pool => pool.peakRating));
    if (player.peakRating !== nextPeak) {
      player.peakRating = nextPeak;
      migratedPlayers = true;
    }
    for (const retiredField of ['rankedXp', 'rankedRewardDate', 'rankedRewardGames']) {
      if (Object.prototype.hasOwnProperty.call(player, retiredField)) {
        delete player[retiredField];
        migratedPlayers = true;
      }
    }
    if (!Number.isInteger(player.wins)) { player.wins = 0; migratedPlayers = true; }
    if (!Number.isInteger(player.losses)) { player.losses = 0; migratedPlayers = true; }
    if (!Number.isInteger(player.draws)) { player.draws = 0; migratedPlayers = true; }
    if (!Number.isInteger(player.games)) { player.games = 0; migratedPlayers = true; }
    if (!Array.isArray(player.completedPuzzleIds)) {
      player.completedPuzzleIds = [];
      migratedPlayers = true;
    } else {
      const normalizedPuzzleIds = [...new Set(player.completedPuzzleIds
        .filter(id => typeof id === 'string' && id.length > 0 && id.length <= 120))].slice(0, 10000);
      if (normalizedPuzzleIds.length !== player.completedPuzzleIds.length ||
          normalizedPuzzleIds.some((id, index) => id !== player.completedPuzzleIds[index])) {
        player.completedPuzzleIds = normalizedPuzzleIds;
        migratedPlayers = true;
      }
    }
  }
  if (process.env.DATABASE_URL) {
    if (await migrateLegacyPuzzleCompletions()) migratedPlayers = true;
    await loadDatabasePuzzleCounts();
  }

  let migratedMatches = false;
  const migratedMatchRows = [];
  for (const match of store.matches) {
    if (match && Object.prototype.hasOwnProperty.call(match, 'rankedXpAwards')) {
      delete match.rankedXpAwards;
      migratedMatches = true;
      migratedMatchRows.push(match);
    }
  }
  if (databaseClient && migratedMatchRows.length) {
    const batchSize = 200;
    for (let offset = 0; offset < migratedMatchRows.length; offset += batchSize) {
      const batch = migratedMatchRows.slice(offset, offset + batchSize);
      await queryDatabase(`INSERT INTO public.chess_knockz_matches
        (match_id, state, completed_at)
        SELECT item.match_id, item.match_state::jsonb, item.completed_at
        FROM UNNEST($1::text[], $2::text[], $3::bigint[])
          AS item(match_id, match_state, completed_at)
        ON CONFLICT (match_id) DO UPDATE
          SET state = EXCLUDED.state, completed_at = EXCLUDED.completed_at`,
      [
        batch.map(match => match.id),
        batch.map(match => JSON.stringify(match)),
        batch.map(match => Math.max(0, Math.floor(Number(match.completedAt) || 0)))
      ]);
    }
  }
  if (migratedPlayers || (migratedMatches && !databaseClient)) await saveStore();
  // In PostgreSQL mode, completed match history is queried per player from the
  // matches table. Keeping the entire history in RAM would waste memory and egress.
  if (process.env.DATABASE_URL) store.matches = [];

  const now = Date.now();
  for (const [code, saved] of Object.entries(store.rooms)) {
    try {
      if (!saved || !Array.isArray(saved.players) || saved.players.length > 2 || !saved.pgn) {
        if (!saved?.pgn && saved?.fen) {
          const game = new Chess(saved.fen);
          saved.pgn = game.pgn();
        }
      }
      const game = new Chess();
      if (saved.pgn) game.loadPgn(saved.pgn);
      else if (saved.fen) game.load(saved.fen);
      const room = {
        ...saved,
        id: code,
        ended: saved.status === 'finished' || Boolean(saved.ended),
        game,
        players: (saved.players || []).map(player => ({ ...player, socketId: null, connected: false, disconnectedAt: player.connected ? now : (player.disconnectedAt || now) })),
        clock: { ...(saved.clock || {}), activeColor: null, lastTickAt: null, lastBroadcastAt: 0 },
        suspendedAfterRestart: true,
        recoveryDeadline: saved.status === 'active' && saved.players?.length === 2 ? now + RECONNECT_GRACE_MS : null,
        chatTimesByPlayer: new Map(),
        roomActionTimesByPlayer: new Map(),
        drawOfferBy: null,
        rematchRequests: new Set(),
        lastSnapshotPly: Number.isInteger(Number(saved.lastPly)) ? Number(saved.lastPly) : game.history().length,
        lastPersistedPly: Number.isInteger(Number(saved.lastPly)) ? Number(saved.lastPly) : game.history().length,
        recentMoveEvents: Array.isArray(saved.recentMoveEvents) ? saved.recentMoveEvents.slice(-64) : [],
        completionPending: saved.completionPending && typeof saved.completionPending === 'object'
          ? { ...saved.completionPending } : null,
        completionPromise: null,
        completionRetryAt: 0,
        completionRetryCount: 0,
      };
      if (room.status === 'finished' && room.completedAt && now - room.completedAt > 7 * 24 * 60 * 60 * 1000) {
        continue;
      }
      await replayRoomMoveEvents(room, saved, roomSnapshotUpdatedAtById.get(code));
      if (!room.ended) {
        const recoveredOutcome = terminalOutcomeForGame(room.game);
        if (!room.completionPending && recoveredOutcome) {
          room.completionPending = { ...recoveredOutcome, completedAt: now };
          room.clock.activeColor = null;
          room.clock.lastTickAt = null;
        }
      }
      rooms.set(code, room);
    } catch (error) {
      // Never delete a room merely because a recovery replay failed. Preserve
      // the database snapshot and event log for diagnosis/manual recovery.
      throw new Error(`Cannot safely recover Chess Knockz room ${code}; its stored data was preserved. ${error.message}`);
    }
  }
  const staleRoomIds = Object.keys(store.rooms).filter(code => !rooms.has(code));
  if (staleRoomIds.length) {
    for (const code of staleRoomIds) delete store.rooms[code];
    if (process.env.DATABASE_URL) {
      await queryDatabase(
        'DELETE FROM public.chess_knockz_rooms WHERE room_id = ANY($1::text[])',
        [staleRoomIds]
      );
    } else {
      await saveStore();
    }
  }
}
function serializeRoom(room) {
  return {
    id: room.id, matchId: room.matchId, matchType: room.matchType, rated: room.rated,
    status: room.status, ended: Boolean(room.ended), timeControl: room.timeControl, createdAt: room.createdAt,
    startedAt: room.startedAt, completedAt: room.completedAt || null,
    result: room.result || null, termination: room.termination || null,
    lastPly: room.game.history().length,
    recentMoveEvents: (room.recentMoveEvents || []).slice(-64),
    completionPending: room.completionPending ? { ...room.completionPending } : null,
    players: room.players.map(({ socketId, ...player }) => ({ ...player, socketId: null })),
    pgn: room.game.pgn(), fen: room.game.fen(),
    clock: { ...room.clock, activeColor: room.clock.activeColor }
  };
}
async function persistRoom(room, { skipMoveQueue = false } = {}) {
  if (room.pendingMovePersistence) {
    throw new Error(`Room ${room.id} has a move awaiting durable confirmation; snapshot is paused.`);
  }
  // A room snapshot must never observe a move that is still being persisted
  // (or a move that may subsequently be rolled back after a failed insert).
  if (!skipMoveQueue) {
    return queueRoomMoveOperation(room.id, () => persistRoom(room, { skipMoveQueue: true }));
  }
  const snapshot = serializeRoom(room);
  const previousSnapshot = store.rooms[room.id];
  if (!process.env.DATABASE_URL) {
    store.rooms[room.id] = snapshot;
    try {
      await saveStore();
    } catch (error) {
      if (previousSnapshot) store.rooms[room.id] = previousSnapshot;
      else delete store.rooms[room.id];
      throw error;
    }
    room.lastSnapshotPly = snapshot.lastPly;
    return;
  }
  await queueRoomDatabaseOperation(room.id, async () => {
    const sql = `INSERT INTO public.chess_knockz_rooms (room_id, state, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (room_id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`;
    const params = [room.id, JSON.stringify(snapshot)];
    try {
      await queryDatabase(sql, params);
    } catch (writeError) {
      // An interrupted connection can lose the acknowledgement after PostgreSQL
      // committed. Reconcile by the stable room and match IDs before retrying.
      if (!isAmbiguousMovePersistenceError(writeError)) throw writeError;
      let persisted = null;
      try {
        const result = await queryDatabase(
          'SELECT state FROM public.chess_knockz_rooms WHERE room_id = $1',
          [room.id]
        );
        persisted = result.rows[0]?.state || null;
      } catch (reconcileError) {
        reconcileError.cause = writeError;
        throw reconcileError;
      }
      const sameRoom = persisted &&
        persisted.id === snapshot.id &&
        persisted.matchId === snapshot.matchId &&
        persisted.createdAt === snapshot.createdAt &&
        persisted.fen === snapshot.fen &&
        persisted.pgn === snapshot.pgn &&
        persisted.status === snapshot.status &&
        JSON.stringify((persisted.players || []).map(seat => seat.id)) ===
          JSON.stringify(snapshot.players.map(seat => seat.id));
      if (!sameRoom) {
        // The upsert is idempotent for this room_id; retry exactly the same
        // snapshot once, never create a second room identity.
        await queryDatabase(sql, params);
      }
    }
    store.rooms[room.id] = snapshot;
    // Keep compact move rows for the lifetime of an active match. Besides
    // allowing replay after the latest snapshot, their event IDs remain an
    // idempotency receipt if a client retries an old request after losing its
    // acknowledgement. The finalization transaction removes these rows only
    // after the completed match and player state are committed.
    room.lastSnapshotPly = snapshot.lastPly;
    roomSnapshotUpdatedAtById.set(room.id, new Date());
  });
}

async function deletePersistedRoom(roomId, { skipMoveQueue = false } = {}) {
  if (!skipMoveQueue) {
    return queueRoomMoveOperation(roomId, () => deletePersistedRoom(roomId, { skipMoveQueue: true }));
  }
  const room = rooms.get(roomId);
  if (room?.pendingMovePersistence) {
    throw new Error(`Room ${roomId} cannot be deleted while a move is awaiting durable confirmation.`);
  }
  if (process.env.DATABASE_URL) {
    await queueRoomDatabaseOperation(roomId, async () => {
      // One statement makes removal atomic. Keep the live room until PostgreSQL
      // confirms the delete; a failed/ambiguous write can then be retried safely.
      await queryDatabase(`WITH removed_moves AS (
        DELETE FROM public.chess_knockz_room_moves AS moves
        WHERE moves.room_id = $1
          AND NOT EXISTS (SELECT 1 FROM public.chess_knockz_matches WHERE match_id = moves.match_id)
        RETURNING room_id
      ) DELETE FROM public.chess_knockz_rooms WHERE room_id = $1`, [roomId]);
    });
  } else {
    const previousSnapshot = store.rooms[roomId];
    delete store.rooms[roomId];
    try {
      await saveStore();
    } catch (error) {
      if (previousSnapshot) store.rooms[roomId] = previousSnapshot;
      throw error;
    }
  }
  rooms.delete(roomId);
  emitArenaStats();
}

async function persistActiveRoomClockCheckpoints() {
  if (!process.env.DATABASE_URL) return;
  const activeRoomIds = [...rooms.values()]
    .filter(room => !deletingRoomIds.has(room.id) && !room.ended && room.startedAt && !room.suspendedAfterRestart && !room.pendingMovePersistence)
    .map(room => room.id);
  if (!activeRoomIds.length) return;

  // First freeze each room's move queue. This makes the clock values below a
  // consistent point between accepted moves, rather than racing an in-flight
  // move insert or rollback.
  let releaseMoveBarrier;
  const moveBarrier = new Promise(resolve => { releaseMoveBarrier = resolve; });
  const moveReady = [];
  const moveReservations = activeRoomIds.map(roomId => {
    let markReady;
    moveReady.push(new Promise(resolve => { markReady = resolve; }));
    return queueRoomMoveOperation(roomId, async () => {
      markReady();
      await moveBarrier;
    });
  });

  let releaseDatabaseBarrier = null;
  let databaseReservations = [];
  let writeError = null;
  try {
    await Promise.all(moveReady);
    const checkpointAt = Date.now();
    const checkpoints = activeRoomIds.map(roomId => rooms.get(roomId)).filter(Boolean).map(room => {
      const view = clockView(room, checkpointAt);
      return { roomId: room.id, wMs: view.wMs, bMs: view.bMs };
    });
    if (!checkpoints.length) return;

    // Also wait behind any previously queued snapshot write and prevent later
    // snapshots from overtaking this checkpoint update.
    const databaseBarrier = new Promise(resolve => { releaseDatabaseBarrier = resolve; });
    const databaseReady = [];
    databaseReservations = checkpoints.map(({ roomId }) => {
      let markReady;
      databaseReady.push(new Promise(resolve => { markReady = resolve; }));
      return queueRoomDatabaseOperation(roomId, async () => {
        markReady();
        await databaseBarrier;
      });
    });

    await Promise.all(databaseReady);
    const batchSize = 500;
    for (let offset = 0; offset < checkpoints.length; offset += batchSize) {
      const batch = checkpoints.slice(offset, offset + batchSize);
      await queryDatabase(`UPDATE public.chess_knockz_rooms AS room
        SET state = jsonb_set(
          jsonb_set(room.state, '{clock,wMs}', to_jsonb(incoming.w_ms), TRUE),
          '{clock,bMs}', to_jsonb(incoming.b_ms), TRUE
        ), updated_at = NOW()
        FROM UNNEST($1::text[], $2::bigint[], $3::bigint[])
          AS incoming(room_id, w_ms, b_ms)
        WHERE room.room_id = incoming.room_id`, [
        batch.map(item => item.roomId),
        batch.map(item => item.wMs),
        batch.map(item => item.bMs),
      ]);
    }
  } catch (error) {
    writeError = error;
  } finally {
    if (releaseDatabaseBarrier) releaseDatabaseBarrier();
    await Promise.allSettled(databaseReservations);
    releaseMoveBarrier();
    await Promise.allSettled(moveReservations);
  }
  if (writeError) throw writeError;
}

function newClock(controlId, activeColor = null) {
  const control = TIME_CONTROLS[controlId] || TIME_CONTROLS['5+0'];
  return {
    wMs: control.baseMs, bMs: control.baseMs, baseMs: control.baseMs,
    incrementMs: control.incrementMs, activeColor,
    lastTickAt: null, lastBroadcastAt: 0
  };
}
function clockView(room, now = Date.now()) {
  let wMs = room.clock.wMs;
  let bMs = room.clock.bMs;
  if (room.clock.activeColor && room.clock.lastTickAt && !room.ended && !room.suspendedAfterRestart) {
    const elapsed = Math.max(0, now - room.clock.lastTickAt);
    if (room.clock.activeColor === 'w') wMs = Math.max(0, wMs - elapsed);
    else bMs = Math.max(0, bMs - elapsed);
  }
  return { wMs: Math.floor(wMs), bMs: Math.floor(bMs), activeColor: room.clock.activeColor, serverTime: now, started: room.startedAt != null, timeControl: room.timeControl };
}
function applyClockTick(room, now = Date.now()) {
  if (!room.startedAt || room.ended || room.suspendedAfterRestart || !room.clock.activeColor || !room.clock.lastTickAt) return null;
  const elapsed = Math.max(0, now - room.clock.lastTickAt);
  room.clock.lastTickAt = now;
  const key = room.clock.activeColor === 'w' ? 'wMs' : 'bMs';
  room.clock[key] = Math.max(0, room.clock[key] - elapsed);
  if (room.clock[key] <= 0) {
    return room.clock.activeColor === 'w' ? 'b' : 'w';
  }
  return null;
}
function publicState(room) {
  return {
    room: room.id, matchId: room.matchId, matchType: room.matchType,
    fen: room.game.fen(), pgn: room.game.pgn(), turn: room.game.turn(),
    over: room.ended || room.game.isGameOver(), started: Boolean(room.startedAt),
    timeControl: room.timeControl, clock: clockView(room),
    players: room.players.map(player => ({ id: player.id, name: player.name, color: player.color, connected: Boolean(player.connected) })),
    ...(process.env.CHESS_MOVE_DIAGNOSTICS === 'true' && room.lastMoveDiagnostics
      ? { moveDiagnostics: room.lastMoveDiagnostics }
      : {})
  };
}
function emitState(room) {
  io.to(room.id).emit('state', publicState(room));
}
function reject(socket, message, room = null) {
  socket.emit('room-error', { message, ...(room ? { state: publicState(room), fen: room.game.fen() } : {}) });
}
function findPlayer(room, socket) {
  return room?.players.find(player => player.id === socket.data.playerId && player.socketId === socket.id);
}
function playerRoom(playerId) {
  return [...rooms.values()].find(room => room.status !== 'finished' && room.players.some(player => player.id === playerId));
}
function makeRoomCode() {
  let id;
  do { id = randomBytes(4).toString('hex').toUpperCase(); } while (rooms.has(id));
  return id;
}
function getPlayer(playerId) {
  return store.players[playerId] || null;
}
function createRoom({ players, matchType, timeControl }) {
  const id = makeRoomCode();
  const clock = newClock(timeControl, players.length === 2 ? 'w' : null);
  const now = Date.now();
  const room = {
    id, matchId: randomUUID(), matchType, rated: matchType === 'public', status: players.length === 2 ? 'active' : 'waiting',
    timeControl, game: new Chess(), players, clock,
    createdAt: now, startedAt: players.length === 2 ? now : null, completedAt: null,
    ended: false, result: null, termination: null, drawOfferBy: null,
    rematchRequests: new Set(), chatTimesByPlayer: new Map(), roomActionTimesByPlayer: new Map(),
    suspendedAfterRestart: false, lastSnapshotPly: 0, lastPersistedPly: 0,
    completionPending: null, completionPromise: null, completionRetryAt: 0, completionRetryCount: 0,
    recentMoveEvents: []
  };
  // The clock starts only after the initial room snapshot is durable.
  rooms.set(id, room);
  return room;
}
function assignSocket(room, player, socket) {
  if (socket.data.room && socket.data.room !== room.id) socket.leave(socket.data.room);
  player.socketId = socket.id;
  player.connected = true;
  player.disconnectedAt = null;
  socket.data.room = room.id;
  socket.data.color = player.color;
  socket.join(room.id);
}
function getPlayerStatsSnapshot(player) {
  return publicPlayer(player);
}
async function persistCompletedRoom(room, outcome) {
  return queueRoomDatabaseOperation(room.id, () => {
    const operation = saveQueue.catch(() => {}).then(async () => {
      const completedAt = Number(outcome.completedAt) || Date.now();
      const plan = stageMatchCompletion({
        room,
        playersById: store.players,
        winnerColor: outcome.winnerColor ?? null,
        result: outcome.result || 'Draw',
        termination: outcome.termination || 'draw',
        now: completedAt,
      });
      const finalClock = { ...room.clock, activeColor: null, lastTickAt: null };
      const finalizedRoom = {
        ...room,
        ended: true,
        status: 'finished',
        result: plan.result,
        termination: plan.termination,
        completedAt: plan.completedAt,
        completionPending: null,
        clock: finalClock,
      };
      const roomSnapshot = serializeRoom(finalizedRoom);
      const nextPlayers = { ...store.players, ...plan.players };
      const nextStore = {
        ...store,
        players: nextPlayers,
        rooms: { ...store.rooms, [room.id]: roomSnapshot },
        matches: process.env.DATABASE_URL ? store.matches : [...store.matches, plan.match],
      };
      let committedMatch = plan.match;
      let committedRatingChanges = plan.ratingChanges;

      if (process.env.DATABASE_URL) {
        const compactSnapshot = JSON.stringify({ ...nextStore, rooms: {}, matches: [] });
        const persisted = await queryDatabase(`WITH match_upsert AS (
            INSERT INTO public.chess_knockz_matches (match_id, state, completed_at)
            VALUES ($1, $2::jsonb, $3)
            ON CONFLICT (match_id) DO NOTHING
            RETURNING match_id
          ), room_upsert AS (
            INSERT INTO public.chess_knockz_rooms (room_id, state, updated_at)
            SELECT $4, $5::jsonb, NOW()
            WHERE EXISTS (SELECT 1 FROM match_upsert)
            ON CONFLICT (room_id) DO UPDATE
              SET state = EXCLUDED.state, updated_at = NOW()
            RETURNING room_id
          ), state_upsert AS (
            INSERT INTO public.chess_knockz_state (id, state, updated_at)
            SELECT 1, $6::jsonb, NOW()
            WHERE EXISTS (SELECT 1 FROM match_upsert)
            ON CONFLICT (id) DO UPDATE
              SET state = EXCLUDED.state, updated_at = NOW()
            RETURNING id
          ), move_cleanup AS (
            DELETE FROM public.chess_knockz_room_moves
            WHERE match_id = $1 AND EXISTS (SELECT 1 FROM match_upsert)
            RETURNING event_id
          )
          SELECT
            (SELECT COUNT(*) FROM match_upsert) AS match_saved,
            (SELECT COUNT(*) FROM room_upsert) AS room_saved,
            (SELECT COUNT(*) FROM state_upsert) AS state_saved,
            (SELECT COUNT(*) FROM move_cleanup) AS moves_cleaned`, [
          plan.match.id,
          JSON.stringify(plan.match),
          Math.max(0, Math.floor(Number(plan.match.completedAt) || 0)),
          room.id,
          JSON.stringify(roomSnapshot),
          compactSnapshot,
        ]);

        if (Number(persisted.rows[0]?.match_saved) === 1) {
          lastPersistedSnapshot = compactSnapshot;
        } else {
          // The previous SQL statement may have committed but its response was
          // lost. The match ID is the idempotency key: load the committed result
          // and canonical player state instead of applying the rating twice.
          const [stateResult, matchResult, roomResult] = await Promise.all([
            queryDatabase('SELECT state FROM public.chess_knockz_state WHERE id = 1'),
            queryDatabase('SELECT state FROM public.chess_knockz_matches WHERE match_id = $1', [plan.match.id]),
            queryDatabase('SELECT state, updated_at FROM public.chess_knockz_rooms WHERE room_id = $1', [room.id]),
          ]);
          if (!stateResult.rows[0]?.state || !matchResult.rows[0]?.state) {
            throw new Error(`Match ${plan.match.id} was not inserted and its prior committed state could not be recovered.`);
          }
          const persistedState = stateResult.rows[0].state;
          for (const seat of room.players) {
            if (persistedState.players?.[seat.id]) nextStore.players[seat.id] = persistedState.players[seat.id];
          }
          committedMatch = matchResult.rows[0].state;
          committedRatingChanges = committedMatch.ratingChanges || {};
          if (roomResult.rows[0]?.state) {
            nextStore.rooms[room.id] = roomResult.rows[0].state;
            roomSnapshotUpdatedAtById.set(room.id, roomResult.rows[0].updated_at);
          }
          lastPersistedSnapshot = JSON.stringify({ ...persistedState, rooms: {}, matches: [] });
        }
      } else {
        await writeLocalStoreSnapshot(JSON.stringify(nextStore));
      }

      // Publish changes to in-memory state only after durable persistence succeeds.
      for (const seat of room.players) {
        const committedPlayer = nextStore.players[seat.id];
        if (committedPlayer) store.players[seat.id] = committedPlayer;
      }
      store.rooms[room.id] = nextStore.rooms[room.id] || roomSnapshot;
      if (!process.env.DATABASE_URL && !store.matches.some(item => item.id === committedMatch.id)) {
        store.matches.push(committedMatch);
      }
      Object.assign(room, {
        ended: true,
        status: 'finished',
        result: outcome.result || 'Draw',
        termination: committedMatch.termination || outcome.termination || 'draw',
        completedAt: Number(committedMatch.completedAt) || completedAt,
        clock: finalClock,
        completionPending: null,
        completionRetryAt: 0,
        completionRetryCount: 0,
      });
      store.rooms[room.id] = serializeRoom(room);
      room.lastSnapshotPly = room.game.history().length;
      roomSnapshotUpdatedAtById.set(room.id, new Date());
      return { match: committedMatch, ratingChanges: committedRatingChanges };
    });
    saveQueue = operation.catch(() => {});
    return operation;
  });
}


async function finishRoom(room, outcome) {
  if (!room || room.ended) return true;
  if (deletingRoomIds.has(room.id)) return false;
  if (room.completionPromise) return room.completionPromise;
  if (!room.completionPending) {
    room.completionPending = { ...outcome, completedAt: Date.now() };
  }
  // Pause the clock and reject new moves while the final result is pending.
  room.clock.activeColor = null;
  room.clock.lastTickAt = null;

  const task = (async () => {
    const inFlightMoves = roomMoveQueues.get(room.id);
    if (inFlightMoves) await inFlightMoves.catch(() => {});
    if (deletingRoomIds.has(room.id)) return false;
    if (room.ended) return true;
    if (room.pendingMovePersistence) {
      const moveSaved = await retryPendingMovePersistence(room);
      if (!moveSaved) throw new Error('A pending move must be durably confirmed before the match can be finalized.');
    }
    room.clock.activeColor = null;
    room.clock.lastTickAt = null;
    const completion = room.completionPending;
    const persisted = await persistCompletedRoom(room, completion);
    const playerStats = {};
    for (const seat of room.players) {
      const player = getPlayer(seat.id);
      if (player) playerStats[seat.id] = getPlayerStatsSnapshot(player);
    }
    // Clients receive the final board and final statistics only after the
    // match row and player state have been durably committed.
    io.to(room.id).emit('state', publicState(room));
    io.to(room.id).emit('game-ended', {
      result: completion.result || 'Draw',
      termination: completion.termination || 'draw',
      winnerColor: completion.winnerColor ?? null,
      message: completion.message || 'The game ended.',
      playerStats,
      ratingChanges: persisted.ratingChanges,
      rated: room.rated,
      fen: room.game.fen(),
      pgn: room.game.pgn(),
      match: {
        id: persisted.match.id,
        result: persisted.match.result,
        rated: room.rated,
        ratingFormat: persisted.match.ratingFormat,
      },
    });
    emitArenaStats();
    return true;
  })();

  room.completionPromise = task;
  try {
    return await task;
  } catch (error) {
    room.completionRetryCount = (room.completionRetryCount || 0) + 1;
    const retryDelay = Math.min(30_000, 1_000 * (2 ** Math.min(5, room.completionRetryCount - 1)));
    room.completionRetryAt = Date.now() + retryDelay;
    room.clock.activeColor = null;
    room.clock.lastTickAt = null;
    console.error(`Match completion ${room.matchId} is pending durable persistence; retry scheduled:`, error);
    // Best-effort checkpoint of the pending result intent. If the database is
    // unavailable this also fails harmlessly; the in-memory retry remains active.
    persistRoom(room).catch(checkpointError => {
      console.error(`Pending result checkpoint failed for ${room.matchId}:`, checkpointError);
    });
    io.to(room.id).emit('room-error', {
      message: 'The match result is being safely saved. Please stay connected while the server retries.',
    });
    return false;
  } finally {
    if (room.completionPromise === task) room.completionPromise = null;
  }
}

function syncClock(room, now = Date.now()) {
  const clock = clockView(room, now);
  io.to(room.id).emit('clock', clock);
}
function actionAllowed(room, playerId, max = ROOM_ACTION_LIMIT) {
  const now = Date.now();
  const list = (room.roomActionTimesByPlayer.get(playerId) || []).filter(time => now - time < ROOM_ACTION_WINDOW_MS);
  if (list.length >= max) return false;
  list.push(now);
  room.roomActionTimesByPlayer.set(playerId, list);
  return true;
}
function emitRoomPresence(room) {
  io.to(room.id).emit('room-presence', publicState(room));
}
async function resumePlayerRoom(socket) {
  const room = playerRoom(socket.data.playerId);
  if (!room) return;
  if (deletingRoomIds.has(room.id)) {
    socket.emit('room-error', { message: 'This room is closing because a player is deleting their account.' });
    return;
  }
  const player = room.players.find(item => item.id === socket.data.playerId);
  if (!player) return;
  if (room.pendingMovePersistence) {
    socket.emit('room-error', { message: 'A move is awaiting database confirmation. The game is temporarily paused; reconnect after the server confirms it.' });
    return;
  }
  const previous = {
    seats: room.players.map(seat => ({
      seat, socketId: seat.socketId, connected: seat.connected, disconnectedAt: seat.disconnectedAt
    })),
    suspendedAfterRestart: room.suspendedAfterRestart,
    recoveryDeadline: room.recoveryDeadline,
    clock: { ...room.clock },
  };
  for (const seat of room.players) {
    if (seat.id === player.id) {
      seat.connected = true;
      seat.disconnectedAt = null;
      continue;
    }
    const liveSocketId = connectedPlayers.get(seat.id);
    const liveSocket = liveSocketId ? io.sockets.sockets.get(liveSocketId) : null;
    if (!liveSocket?.connected) {
      seat.connected = false;
      seat.socketId = null;
      seat.disconnectedAt = seat.disconnectedAt || Date.now();
    } else {
      seat.connected = true;
      seat.disconnectedAt = null;
    }
  }
  const everyoneBack = room.players.length === 2 && room.players.every(seat => seat.connected);
  if (room.startedAt && everyoneBack && !room.clock.activeColor) {
    room.clock.activeColor = room.game.turn();
  }
  if (room.suspendedAfterRestart && everyoneBack) {
    room.suspendedAfterRestart = false;
    room.recoveryDeadline = null;
    room.clock.activeColor = room.game.turn();
    room.clock.lastTickAt = null;
  }
  try {
    await persistRoom(room);
  } catch (error) {
    for (const priorSeat of previous.seats) {
      priorSeat.seat.socketId = priorSeat.socketId;
      priorSeat.seat.connected = priorSeat.connected;
      priorSeat.seat.disconnectedAt = priorSeat.disconnectedAt;
    }
    room.suspendedAfterRestart = previous.suspendedAfterRestart;
    room.recoveryDeadline = previous.recoveryDeadline;
    room.clock = previous.clock;
    console.error(`Could not durably persist reconnect for ${room.id}:`, error);
    socket.emit('room-error', { message: 'Your reconnection could not yet be saved. Please retry shortly.' });
    return;
  }
  matchmakingReservations.delete(player.id);
  const previousSocket = connectedPlayers.get(player.id);
  if (previousSocket && previousSocket !== socket.id) {
    const old = io.sockets.sockets.get(previousSocket);
    if (old) old.disconnect(true);
  }
  connectedPlayers.set(player.id, socket.id);
  io.emit('arena-stats', getArenaStats());
  assignSocket(room, player, socket);
  if (room.suspendedAfterRestart && room.players.length === 2 && room.players.every(seat => seat.connected)) {
    room.suspendedAfterRestart = false;
    room.recoveryDeadline = null;
    room.clock.activeColor = room.game.turn();
  }
  if (room.startedAt && room.clock.activeColor && !room.suspendedAfterRestart) {
    room.clock.lastTickAt = Date.now();
  }
  const opponent = room.players.find(seat => seat.id !== player.id);
  socket.emit('room-resumed', {
    room: room.id, matchId: room.matchId, color: player.color,
    opponent: opponent?.name || 'Waiting for player',
    matchType: room.matchType, state: publicState(room)
  });
  emitRoomPresence(room);
}

function authHttp(request, response, next) {
  const token = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const playerId = verifyToken(token);
  if (!playerId) return response.status(401).json({ error: 'Your player session is missing or expired. Reconnect to create a new guest session.' });
  if (deletingPlayerIds.has(playerId)) return response.status(423).json({ error: 'Account deletion is in progress. Please retry shortly.' });
  request.playerId = playerId;
  request.player = getPlayer(playerId);
  next();
}

// Deletion is the only route allowed to validate a still-signed token after
// the player record has already been purged. This makes a client retry safe.
function authDeleteHttp(request, response, next) {
  const token = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const playerId = verifyToken(token, { allowDeletedPlayer: true });
  if (!playerId) return response.status(401).json({ error: 'Your player session is missing or expired. Sign in again and retry account deletion.' });
  if (deletingPlayerIds.has(playerId)) return response.status(409).json({ error: 'An account deletion request is already being processed.' });
  deletingPlayerIds.add(playerId);
  let released = false;
  const releaseDeletionGate = () => {
    if (released) return;
    released = true;
    deletingPlayerIds.delete(playerId);
  };
  request.releaseDeletionGate = releaseDeletionGate;
  request.playerId = playerId;
  request.player = getPlayer(playerId);
  next();
}

app.use((request, response, next) => {
  const origin = request.headers.origin;
  if (origin && (isProduction ? !configuredOrigins.includes(origin) : configuredOrigins.length && !configuredOrigins.includes(origin))) {
    return response.status(403).json({ error: 'Origin is not allowed.' });
  }
  if (origin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
  }
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Firebase-ID-Token');
  if (request.method === 'OPTIONS') return response.sendStatus(204);
  next();
});

// Only the liveness endpoint is available while this instance is taking over.
// Render needs a bound, healthy listener before it will retire the old instance;
// all game/auth endpoints remain closed until PostgreSQL and state recovery finish.
app.use((request, response, next) => {
  if (request.path === '/health' || request.method === 'OPTIONS') return next();
  if (!serviceReady) {
    response.setHeader('Retry-After', '2');
    return response.status(503).json({ error: 'Chess Knockz is starting up. Please retry shortly.' });
  }
  next();
});

app.get('/health', (_request, response) => response.status(200).json({
  ok: true, ready: serviceReady,
  startupState: serviceReady ? 'ready' : shuttingDown ? 'stopping' : 'starting',
  service: 'Chess Knockz multiplayer service', version: '0.6.4',
  storage: storageMode, activeRooms: activeRoomCount(),
  queuedPlayers: matchmakingQueue.size, connectedPlayers: connectedPlayers.size,
  matchmaking: getQueueDiagnostics()
}));

const guestSessionAttempts = new Map();
let lastGuestLimitCleanup = 0;
app.post('/api/session/guest', async (request, response) => {
  const ip = request.ip || request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = (guestSessionAttempts.get(ip) || []).filter(time => now - time < 60_000);
  if (attempts.length >= 12) return response.status(429).json({ error: 'Too many guest session attempts. Try again in one minute.' });
  attempts.push(now); guestSessionAttempts.set(ip, attempts);
  const deviceKey = String(request.body?.deviceKey || '');
  if (!/^[A-Za-z0-9_-]{24,128}$/.test(deviceKey)) return response.status(400).json({ error: 'A valid device session key is required.' });
  const digest = createHash('sha256').update(deviceKey).digest('hex');
  let playerId = store.devices[digest];
  let player = playerId ? getPlayer(playerId) : null;
  let storeChanged = false;
  if (!player) {
    player = createPlayer(request.body?.name);
    playerId = player.id;
    store.devices[digest] = playerId;
    storeChanged = true;
  }
  const requestedName = cleanName(request.body?.name);
  if (requestedName !== player.name) {
    player.name = requestedName;
    player.updatedAt = new Date().toISOString();
    storeChanged = true;
  }
  // Returning an existing guest session must not rewrite the full JSONB/file store.
  if (storeChanged) await saveStore();
  response.json({ token: signToken(player.id), player: publicPlayer(player) });
});

const normalizeEmail = value => String(value || '').trim().toLowerCase();
async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derived = await scrypt(String(password), salt, 64);
  return { salt, hash: Buffer.from(derived).toString('hex') };
}
async function verifyPassword(password, player) {
  if (!player?.passwordSalt || !player?.passwordHash) return false;
  const derived = await scrypt(String(password), player.passwordSalt, 64);
  const expected = Buffer.from(player.passwordHash, 'hex');
  const actual = Buffer.from(derived);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function authRateLimit(request, response) {
  const ip = request.ip || request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = (authAttempts.get(ip) || []).filter(time => now - time < 10 * 60_000);
  if (attempts.length >= 20) { response.status(429).json({ error: 'Too many authentication attempts. Try again later.' }); return false; }
  attempts.push(now); authAttempts.set(ip, attempts); return true;
}
const authAttempts = new Map();
app.post('/api/auth/firebase', async (request, response) => {
  if (!authRateLimit(request, response)) return;
  try {
    const identity = await verifyFirebaseIdToken(request.body?.idToken);
    if (!identity.email) return response.status(400).json({ error: 'The Google account did not provide an email address.' });

    let player = Object.values(store.players).find(item => item.firebaseUid === identity.uid);
    const isNew = !player;
    if (!player) {
      const emailOwner = Object.values(store.players).find(item => normalizeEmail(item.email) === identity.email);
      if (emailOwner) {
        return response.status(409).json({
          error: 'This email already belongs to an Email/Password Chess Knockz account. Sign in with that method first or contact support to link accounts.'
        });
      }
      player = createPlayer(identity.displayName || identity.email.split('@')[0]);
      Object.assign(player, {
        email: identity.email,
        accountType: 'firebase',
        firebaseUid: identity.uid,
        emailVerified: identity.emailVerified,
      });
    } else {
      player.accountType = 'firebase';
      player.email = identity.email;
      player.emailVerified = identity.emailVerified;
      player.updatedAt = new Date().toISOString();
      if (!player.firebaseUid) player.firebaseUid = identity.uid;
    }

    await saveStore();
    response.json({
      token: signToken(player.id),
      player: publicPlayer(player),
      accountType: 'firebase',
      firebaseUid: identity.uid,
      isNew,
    });
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 502;
    response.status(status).json({ error: error?.message || 'Google sign-in could not be verified.' });
  }
});

app.post('/api/auth/register', async (request, response) => {
  if (!authRateLimit(request, response)) return;
  const email = normalizeEmail(request.body?.email);
  const password = String(request.body?.password || '');
  const name = cleanName(request.body?.name);
  const country = String(request.body?.country || '').trim().slice(0, 56);
  const chessLevel = String(request.body?.chessLevel || 'Beginner').slice(0, 24);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return response.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 10 || password.length > 128) return response.status(400).json({ error: 'Password must be 10–128 characters.' });
  if (name.length < 2 || name.length > 24) return response.status(400).json({ error: 'Username must be 2–24 characters.' });
  if (Object.values(store.players).some(player => normalizeEmail(player.email) === email)) return response.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
  const player = createPlayer(name);
  const credentials = await hashPassword(password);
  Object.assign(player, { email, passwordSalt: credentials.salt, passwordHash: credentials.hash, country, chessLevel, accountType: 'email', emailVerified: false });
  await saveStore();
  response.status(201).json({ token: signToken(player.id), player: publicPlayer(player), accountType: 'email', account: { email, country, chessLevel, emailVerified: false } });
});
app.post('/api/auth/login', async (request, response) => {
  if (!authRateLimit(request, response)) return;
  const email = normalizeEmail(request.body?.email);
  const player = Object.values(store.players).find(item => normalizeEmail(item.email) === email && item.accountType === 'email');
  if (!player || !(await verifyPassword(request.body?.password || '', player))) return response.status(401).json({ error: 'Email or password is incorrect.' });
  response.json({ token: signToken(player.id), player: publicPlayer(player), accountType: 'email', account: { email: player.email, country: player.country || '', chessLevel: player.chessLevel || 'Beginner', emailVerified: Boolean(player.emailVerified) } });
});
app.post('/api/auth/logout', authHttp, async (request, response) => {
  request.player.authVersion = (request.player.authVersion || 0) + 1;
  request.player.updatedAt = new Date().toISOString();
  await saveStore();
  // This backend permits one active socket per player; close it immediately so
  // a logged-out token cannot continue sending match actions over an open socket.
  const activeSocketId = connectedPlayers.get(request.playerId);
  if (activeSocketId) io.sockets.sockets.get(activeSocketId)?.disconnect(true);
  response.json({ ok: true, sessionsRevoked: true });
});
app.get('/api/auth/account', authHttp, (request, response) => response.json({ account: { email: request.player.email || null, accountType: request.player.accountType || 'guest', country: request.player.country || '', chessLevel: request.player.chessLevel || 'Beginner', emailVerified: Boolean(request.player.emailVerified) } }));

app.get('/api/me', authHttp, (request, response) => response.json({ player: publicPlayer(request.player) }));
app.patch('/api/me', authHttp, async (request, response) => {
  const name = cleanName(request.body?.name);
  if (name.length < 2) return response.status(400).json({ error: 'Player name must contain at least two characters.' });
  request.player.name = name;
  if (typeof request.body?.country === 'string') request.player.country = request.body.country.trim().slice(0, 56);
  if (typeof request.body?.chessLevel === 'string') request.player.chessLevel = request.body.chessLevel.trim().slice(0, 24);
  request.player.updatedAt = new Date().toISOString();
  await saveStore();
  response.json({ player: publicPlayer(request.player) });
});

app.delete('/api/me', authDeleteHttp, async (request, response) => {
  const playerId = request.playerId;
  const player = request.player;
  let releaseRoomDeletionLocks = () => {};
  try {
    cancelMatchmakingOfferForPlayer(playerId, 'PLAYER_CANCELLED');
    matchmakingQueue.delete(playerId);
    releaseRoomDeletionLocks = await lockPlayerRoomsForDeletion(playerId);

    // A previous successful request may have removed this player already.
    if (!player) {
      try {
        // Database cleanup is idempotent. Do it before mutating live memory so a
        // failed retry leaves enough state for the next request to finish safely.
        await deletePlayerRoomRecords(playerId);
        await deletePlayerMatchRecords(playerId);
        await deletePlayerPuzzleCompletions(playerId);
        purgePlayerData(store, playerId);
        await saveStore({ purgeBackup: true });
      } catch (error) {
        console.error('Account deletion retry persistence failed:', error);
        return response.status(500).json({ error: 'Account deletion cleanup is incomplete. Please retry.' });
      }
      return response.json({ ok: true, alreadyDeleted: true });
    }

    const accountType = player.accountType || (player.passwordHash ? 'email' : 'guest');
    if (accountType === 'firebase') {
      const firebaseIdToken = String(request.headers['x-firebase-id-token'] || '');
      if (!player.firebaseUid || !firebaseIdToken) {
        return response.status(400).json({ error: 'A fresh Google sign-in token is required to delete this Google-linked account.' });
      }
      try {
        await deleteFirebaseIdentity(firebaseIdToken, player.firebaseUid);
      } catch (error) {
        const status = Number.isInteger(error?.statusCode) ? error.statusCode : 502;
        return response.status(status).json({ error: error?.message || 'Google account data could not be deleted. Please retry.' });
      }
    }

    // Persist all destructive database changes before removing the live state.
    // Each DELETE is idempotent, so a partial failure can be retried with the
    // signed deletion token even if the Firebase identity has already been removed.
    try {
      await deletePlayerRoomRecords(playerId);
      await deletePlayerMatchRecords(playerId);
      await deletePlayerPuzzleCompletions(playerId);
    } catch (error) {
      console.error('Account deletion database cleanup failed:', error);
      return response.status(500).json({ error: 'The linked identity may already be removed, but multiplayer data cleanup is incomplete. Retry account deletion to finish.' });
    }

    cancelMatchmakingOfferForPlayer(playerId, 'PLAYER_CANCELLED');
    matchmakingQueue.delete(playerId);
    for (const room of [...rooms.values()]) {
      if (!room.players.some(seat => seat.id === playerId)) continue;
      io.to(room.id).emit('room-closed', { message: 'This room has closed because a player deleted their account.' });
      for (const seat of room.players) {
        const socketId = connectedPlayers.get(seat.id);
        if (socketId) {
          const liveSocket = io.sockets.sockets.get(socketId);
          if (liveSocket) {
            liveSocket.data.room = undefined;
            liveSocket.leave(room.id);
          }
        }
      }
      rooms.delete(room.id);
      delete store.rooms[room.id];
    }
    const activeSocketId = connectedPlayers.get(playerId);
    connectedPlayers.delete(playerId);
    if (activeSocketId) io.sockets.sockets.get(activeSocketId)?.disconnect(true);

    purgePlayerData(store, playerId);
    try {
      await saveStore({ purgeBackup: true });
    } catch (error) {
      console.error('Account deletion memory snapshot failed:', error);
      return response.status(500).json({ error: 'Database cleanup completed, but the local account snapshot could not be saved. Retry account deletion.' });
    }

    io.emit('arena-stats', getArenaStats());
    response.json({ ok: true, deleted: true, accountType });
  } catch (error) {
    console.error('Account deletion failed before cleanup could finish:', error);
    if (!response.headersSent && !response.writableEnded) {
      response.status(500).json({ error: 'Account deletion could not safely complete. Please retry.' });
    }
  } finally {
    releaseRoomDeletionLocks();
    request.releaseDeletionGate?.();
  }
});
function activeRoomCount() {
  return [...rooms.values()].filter(room => !room.ended).length;
}

function isAtRoomCapacity() {
  return activeRoomCount() >= MAX_ROOMS;
}

function getQueueDiagnostics(now = Date.now()) {
  const queueEntries = [...matchmakingQueue.values()];
  const queueByTimeControl = {};
  let oldestQueuedAt = null;
  for (const entry of queueEntries) {
    const clock = TIME_CONTROLS[entry.timeControl] ? entry.timeControl : 'invalid';
    queueByTimeControl[clock] = (queueByTimeControl[clock] || 0) + 1;
    const queuedAt = Number(entry.queuedAt);
    if (Number.isFinite(queuedAt)) oldestQueuedAt = oldestQueuedAt === null ? queuedAt : Math.min(oldestQueuedAt, queuedAt);
  }
  return {
    processorBusy: matchmakingProcessing,
    pendingOffers: matchmakingOffers.size,
    pairCooldowns: matchmakingPairCooldowns.size,
    queueByTimeControl,
    oldestWaitMs: oldestQueuedAt === null ? 0 : Math.max(0, now - oldestQueuedAt),
    lastRunAt: lastMatchmakingRunAt || null,
    lastNoPairReason: lastNoPairReason || null,
    activeRooms: activeRoomCount(),
    roomLimit: MAX_ROOMS
  };
}

function getArenaStats() {
  return {
    onlinePlayers: connectedPlayers.size,
    queuedPlayers: matchmakingQueue.size,
    activeGames: [...rooms.values()].filter(room => !room.ended).length,
    pendingOffers: matchmakingOffers.size
  };
}

function emitArenaStats() {
  io.emit('arena-stats', getArenaStats());
}

let matchmakingProcessing = false;
let lastMatchmakingSweepAt = 0;
let lastMatchmakingRunAt = 0;
let lastNoPairReason = null;
let lastNoPairDiagnosticAt = 0;
let lastLoggedMatchmakingBlockReason = null;
const MATCHMAKING_SWEEP_MS = 1_000;
const MATCHMAKING_BATCH_LIMIT = 8;
const MATCHMAKING_OFFER_TTL_MS = 20_000;
const MATCHMAKING_PAIR_COOLDOWN_MS = 60_000;

function getLiveQueueSocket(entry) {
  if (!entry || deletingPlayerIds.has(entry.playerId)) return null;
  if (connectedPlayers.get(entry.playerId) !== entry.socketId) return null;
  const socket = io.sockets.sockets.get(entry.socketId);
  return socket?.connected ? socket : null;
}

function emitMatchmakingOfferToEntry(offer, entry) {
  const opponent = offer.first.playerId === entry.playerId ? offer.second : offer.first;
  const socket = getLiveQueueSocket(entry);
  if (!socket) return false;
  socket.emit('matchmaking-offer', {
    offerId: offer.id,
    timeControl: offer.timeControl,
    yourRating: Number(entry.rating),
    opponent: { name: opponent.name || 'Chess Knockz player', rating: Number(opponent.rating) },
    ratingDifference: offer.ratingGap,
    expiresAt: offer.expiresAt,
    expiresInMs: Math.max(0, offer.expiresAt - Date.now()),
    yourResponse: offer.responses.has(entry.playerId) ? 'accepted' : null,
    opponentAccepted: offer.responses.has(opponent.playerId)
  });
  return true;
}

function clearMatchmakingOffer(offer) {
  if (!offer || matchmakingOffers.get(offer.id) !== offer) return false;
  matchmakingOffers.delete(offer.id);
  for (const entry of [offer.first, offer.second]) {
    if (matchmakingOfferByPlayer.get(entry.playerId) === offer.id) {
      matchmakingOfferByPlayer.delete(entry.playerId);
    }
  }
  return true;
}

function endMatchmakingOffer(offer, reason, options = {}) {
  if (!clearMatchmakingOffer(offer)) return false;
  const removePlayerId = options.removePlayerId || null;
  const cooldown = options.cooldown !== false;
  if (reason === 'DECLINED' || reason === 'EXPIRED') {
    // A player who already declined must never be auto-paired with that same
    // opponent merely because the ordinary rating window widens later.
    matchmakingConsentRequiredPairs.add(matchmakingPairKey(offer.first.playerId, offer.second.playerId));
  }
  if (cooldown) {
    matchmakingPairCooldowns.set(
      matchmakingPairKey(offer.first.playerId, offer.second.playerId),
      Date.now() + MATCHMAKING_PAIR_COOLDOWN_MS
    );
  }
  const defaultMessage = reason === 'DECLINED'
    ? 'The match offer was declined. Both players are back in the queue; searching for another opponent.'
    : reason === 'EXPIRED'
      ? 'The match offer expired. Both players are back in the queue; searching for another opponent.'
      : reason === 'PLAYER_CANCELLED'
        ? 'The other player left the match offer. You remain in the queue.'
        : reason === 'OPPONENT_DISCONNECTED'
          ? 'The other player disconnected. You remain in the queue.'
          : 'The match offer ended. Your search has been updated.';

  for (const entry of [offer.first, offer.second]) {
    const requeued = entry.playerId !== removePlayerId;
    if (!requeued) removeQueuedEntry(entry);
    const socket = getLiveQueueSocket(entry);
    socket?.emit('matchmaking-offer-ended', {
      offerId: offer.id,
      reason,
      requeued,
      message: options.message || (requeued ? defaultMessage : 'Your search was cancelled.')
    });
  }
  emitArenaStats();
  return true;
}

function cancelMatchmakingOfferForPlayer(playerId, reason = 'PLAYER_CANCELLED') {
  const offerId = matchmakingOfferByPlayer.get(playerId);
  if (!offerId) return false;
  const offer = matchmakingOffers.get(offerId);
  if (!offer) {
    matchmakingOfferByPlayer.delete(playerId);
    return false;
  }
  return endMatchmakingOffer(offer, reason, { removePlayerId: playerId });
}

function expireMatchmakingOffers(now = Date.now()) {
  for (const offer of [...matchmakingOffers.values()]) {
    if (offer.expiresAt <= now) endMatchmakingOffer(offer, 'EXPIRED');
  }
  for (const [key, expiresAt] of matchmakingPairCooldowns) {
    if (expiresAt <= now) matchmakingPairCooldowns.delete(key);
  }
  for (const pairKey of matchmakingConsentRequiredPairs) {
    const [firstId, secondId] = pairKey.split('::');
    if (!matchmakingQueue.has(firstId) || !matchmakingQueue.has(secondId)) matchmakingConsentRequiredPairs.delete(pairKey);
  }
}

function createMatchmakingOffer(pair) {
  if (!pair?.first || !pair?.second || pair.first.playerId === pair.second.playerId) return false;
  if (matchmakingQueue.get(pair.first.playerId) !== pair.first || matchmakingQueue.get(pair.second.playerId) !== pair.second) return false;
  if (matchmakingOfferByPlayer.has(pair.first.playerId) || matchmakingOfferByPlayer.has(pair.second.playerId)) return false;
  if (!getLiveQueueSocket(pair.first) || !getLiveQueueSocket(pair.second)) return false;

  const offer = {
    id: randomUUID(), first: pair.first, second: pair.second,
    timeControl: pair.first.timeControl,
    ratingGap: Math.abs(Number(pair.first.rating) - Number(pair.second.rating)),
    createdAt: Date.now(), expiresAt: Date.now() + MATCHMAKING_OFFER_TTL_MS,
    responses: new Map()
  };
  matchmakingOffers.set(offer.id, offer);
  matchmakingOfferByPlayer.set(pair.first.playerId, offer.id);
  matchmakingOfferByPlayer.set(pair.second.playerId, offer.id);
  emitMatchmakingOfferToEntry(offer, pair.first);
  emitMatchmakingOfferToEntry(offer, pair.second);
  lastNoPairReason = 'CONSENT_OFFERS_SENT';
  emitArenaStats();
  return true;
}

function emitMatchmakingError(entry, message, reconnect = false, requeue = false) {
  const socket = entry ? getLiveQueueSocket(entry) : null;
  socket?.emit('matchmaking-error', { message, reconnect, requeue });
}

function removeQueuedEntry(entry) {
  if (!entry || matchmakingQueue.get(entry.playerId) !== entry) return false;
  return matchmakingQueue.delete(entry.playerId);
}

async function createPublicMatchFromQueue(first, second) {
  if (!first || !second || first.playerId === second.playerId) return false;
  if (matchmakingReservations.has(first.playerId) || matchmakingReservations.has(second.playerId)) return false;
  if (matchmakingQueue.get(first.playerId) !== first || matchmakingQueue.get(second.playerId) !== second) return false;

  const firstSocket = getLiveQueueSocket(first);
  const secondSocket = getLiveQueueSocket(second);
  const firstPlayer = getPlayer(first.playerId);
  const secondPlayer = getPlayer(second.playerId);
  if (!firstSocket || !secondSocket || !firstPlayer || !secondPlayer ||
      playerRoom(first.playerId) || playerRoom(second.playerId)) return false;

  // Reserve both IDs synchronously before the first await. The single-instance
  // processor plus these reservations prevents competing pair attempts.
  matchmakingReservations.add(first.playerId);
  matchmakingReservations.add(second.playerId);
  const room = createRoom({
    matchType: 'public',
    timeControl: first.timeControl,
    players: [
      { id: firstPlayer.id, socketId: null, name: firstPlayer.name, color: 'w', connected: true, disconnectedAt: null },
      { id: secondPlayer.id, socketId: null, name: secondPlayer.name, color: 'b', connected: true, disconnectedAt: null }
    ]
  });
  let initialSnapshotDurable = false;

  try {
    // Never tell clients that they have a match until the room identity and
    // initial state are durable in PostgreSQL (or the configured store).
    await persistRoom(room);
    initialSnapshotDurable = true;

    const liveSockets = new Map([
      [first.playerId, getLiveQueueSocket(first)],
      [second.playerId, getLiveQueueSocket(second)]
    ]);
    for (const seat of room.players) {
      const liveSocket = liveSockets.get(seat.id);
      seat.connected = Boolean(liveSocket);
      seat.disconnectedAt = liveSocket ? null : Date.now();
      if (liveSocket) assignSocket(room, seat, liveSocket);
    }

    const bothConnected = room.players.every(seat => seat.connected);
    if (bothConnected) {
      room.clock.activeColor = room.game.turn();
      room.clock.lastTickAt = Date.now();
    } else {
      // Do not start a rated clock while one player is reconnecting.
      room.clock.activeColor = null;
      room.clock.lastTickAt = null;
      await persistRoom(room);
    }

    removeQueuedEntry(first);
    removeQueuedEntry(second);
    matchmakingReservations.delete(first.playerId);
    matchmakingReservations.delete(second.playerId);

    for (const seat of room.players) {
      const opponent = room.players.find(item => item.id !== seat.id);
      const target = io.sockets.sockets.get(seat.socketId);
      if (!target?.connected) continue;
      target.emit('room-joined', {
        room: room.id, matchId: room.matchId, color: seat.color,
        fen: room.game.fen(), opponent: opponent.name,
        matchType: 'public', state: publicState(room)
      });
    }
    emitRoomPresence(room);
    emitArenaStats();
    return true;
  } catch (error) {
    const ambiguous = isAmbiguousMovePersistenceError(error);
    // A definitely-unsaved room can be discarded. If persistence is ambiguous
    // or a first snapshot already succeeded, retain the room so reconnect can
    // recover it; never create a second match identity for these players.
    if (!initialSnapshotDurable && !ambiguous) rooms.delete(room.id);
    if (ambiguous || initialSnapshotDurable) {
      const recoveryAt = Date.now();
      for (const seat of room.players) {
        seat.connected = false;
        seat.socketId = null;
        seat.disconnectedAt = recoveryAt;
      }
      // Treat a partially delivered public match like a restart recovery:
      // neither clock nor disconnect adjudication starts until both players
      // have re-established their authenticated sockets.
      room.clock.activeColor = null;
      room.clock.lastTickAt = null;
      room.suspendedAfterRestart = true;
      room.recoveryDeadline = recoveryAt + RECONNECT_GRACE_MS;
      try {
        await persistRoom(room);
      } catch (checkpointError) {
        // The original write may have committed without its acknowledgement.
        // Startup recovery also marks every recovered active room suspended.
        console.error(`Matchmaking recovery checkpoint failed for ${room.matchId}:`, checkpointError);
      }
    }
    removeQueuedEntry(first);
    removeQueuedEntry(second);
    // Reservations protect only the asynchronous creation window. Once a room
    // exists in memory, playerRoom() prevents duplicate matchmaking; keeping
    // reservations after a failed setup would strand players after completion.
    matchmakingReservations.delete(first.playerId);
    matchmakingReservations.delete(second.playerId);
    console.error(`Matchmaking room ${room.id} could not be durably created:`, error);
    const durableOrRecoverable = ambiguous || initialSnapshotDurable;
    const message = durableOrRecoverable
      ? `Match ${room.id} is being recovered. Reconnecting will restore it if its durable snapshot was committed.`
      : 'The match could not be safely saved. Please search again.';
    const retrySearchIfNoRoom = ambiguous && !initialSnapshotDurable;
    emitMatchmakingError(first, message, durableOrRecoverable, retrySearchIfNoRoom);
    emitMatchmakingError(second, message, durableOrRecoverable, retrySearchIfNoRoom);
    emitArenaStats();
    return true;
  }
}

async function processMatchmakingQueue() {
  expireMatchmakingOffers(Date.now());
  if (matchmakingQueue.size < 2) lastNoPairReason = null;
  if (!serviceReady || shuttingDown || matchmakingProcessing || matchmakingQueue.size < 2) return;
  matchmakingProcessing = true;
  lastMatchmakingRunAt = Date.now();
  let statsChanged = false;
  try {
    // Remove stale sockets, deleted accounts and players who already own a room.
    // Players with an active consent offer remain reserved in the queue until
    // both respond or the offer expires.
    for (const entry of [...matchmakingQueue.values()]) {
      if (matchmakingReservations.has(entry.playerId) || matchmakingOfferByPlayer.has(entry.playerId)) continue;
      const socket = getLiveQueueSocket(entry);
      const occupied = playerRoom(entry.playerId);
      if (!socket || occupied) {
        if (removeQueuedEntry(entry)) statsChanged = true;
        if (socket && occupied) {
          socket.emit('matchmaking-error', { message: 'Your existing match is being restored. Please wait for the game screen to open.', reconnect: false });
        }
      }
    }

    let processed = 0;
    if (matchmakingQueue.size >= 2 && isAtRoomCapacity()) {
      lastNoPairReason = 'ROOM_CAPACITY_REACHED';
    }
    while (processed < MATCHMAKING_BATCH_LIMIT && matchmakingQueue.size >= 2 && !isAtRoomCapacity()) {
      // A pair that both players already accepted always gets first priority.
      const approvedPair = approvedMatchPairs.shift();
      if (approvedPair) {
        const { first, second } = approvedPair;
        if (matchmakingQueue.get(first.playerId) !== first || matchmakingQueue.get(second.playerId) !== second) continue;
        const consumed = await createPublicMatchFromQueue(first, second);
        if (!consumed) break;
        statsChanged = true;
        processed += 1;
        continue;
      }

      const eligible = [...matchmakingQueue.values()].filter(entry =>
        !matchmakingReservations.has(entry.playerId) && !matchmakingOfferByPlayer.has(entry.playerId) &&
        !deletingPlayerIds.has(entry.playerId) && getLiveQueueSocket(entry) && !playerRoom(entry.playerId));
      const decisionAt = Date.now();
      const coolingPairs = new Set([...matchmakingPairCooldowns]
        .filter(([, expiresAt]) => expiresAt > decisionAt)
        .map(([key]) => key));
      // A pair that recently declined, timed out, cancelled, or disconnected
      // must not be immediately auto-paired again during its short cooldown.
      const excludedAutomaticPairs = new Set([
        ...matchmakingConsentRequiredPairs,
        ...coolingPairs
      ]);
      const automaticPair = findCompatibleMatchPair(eligible, decisionAt, excludedAutomaticPairs);
      if (automaticPair) {
        lastNoPairReason = null;
        const consumed = await createPublicMatchFromQueue(automaticPair.first, automaticPair.second);
        if (!consumed) break;
        statsChanged = true;
        processed += 1;
        continue;
      }

      // No normal-range pair is available. Offer the globally closest-rated
      // same-clock pair, even above 500 points; the room is not created unless
      // BOTH authenticated players explicitly accept.
      const consentPair = findNearestConsentMatchPair(eligible, decisionAt, coolingPairs);
      if (consentPair) {
        if (!createMatchmakingOffer(consentPair)) break;
        processed += 1;
        continue;
      }

      const reason = eligible.length < 2 && matchmakingOffers.size
        ? 'CONSENT_OFFERS_PENDING'
        : eligible.length < 2
          ? 'NO_LIVE_ELIGIBLE_PAIR'
        : coolingPairs.size ? 'PAIR_COOLDOWN' : getMatchmakingBlockReason(eligible, decisionAt);
      lastNoPairReason = reason;
      if (reason !== 'NO_LIVE_ELIGIBLE_PAIR' &&
          (reason !== lastLoggedMatchmakingBlockReason || decisionAt - lastNoPairDiagnosticAt >= 30_000)) {
        console.warn(`[matchmaking] waiting: reason=${reason} eligible=${eligible.length} queued=${matchmakingQueue.size} clocks=${JSON.stringify(getQueueDiagnostics(decisionAt).queueByTimeControl)}`);
        lastLoggedMatchmakingBlockReason = reason;
        lastNoPairDiagnosticAt = decisionAt;
      }
      break;
    }
  } finally {
    matchmakingProcessing = false;
    if (statsChanged) emitArenaStats();
  }
}

app.get('/api/stats', (_request, response) => {
  response.json(getArenaStats());
});

function isRegisteredLeaderboardPlayer(player) {
  if (!player || typeof player !== 'object') return false;
  const accountType = String(player.accountType || '').trim().toLowerCase();
  if (accountType === 'email' || accountType === 'firebase') return true;
  if (accountType) return false;
  // Backward compatibility for older saved records before accountType was added.
  return Boolean(player.passwordHash || player.firebaseUid);
}

const puzzleCompletionAttempts = new Map();
app.post('/api/puzzles/complete', authHttp, async (request, response) => {
  if (!isRegisteredLeaderboardPlayer(request.player)) {
    return response.status(403).json({ error: 'Sign in with an Email or Google account to record leaderboard puzzle progress.' });
  }
  const puzzleId = request.body?.puzzleId;
  if (typeof puzzleId !== 'string' || !puzzleId.trim() || puzzleId.length > 120 || /[\u0000-\u001f]/.test(puzzleId)) {
    return response.status(400).json({ error: 'A valid puzzle ID is required.' });
  }
  const now = Date.now();
  const recent = (puzzleCompletionAttempts.get(request.playerId) || []).filter(time => now - time < 60_000);
  if (recent.length >= 60) {
    return response.status(429).json({ error: 'Puzzle progress is being submitted too quickly. Please try again shortly.' });
  }
  recent.push(now);
  puzzleCompletionAttempts.set(request.playerId, recent);

  try {
    const result = await recordPuzzleCompletions(request.player, [puzzleId.trim()]);
    response.json({
      ok: true,
      alreadyRecorded: result.recorded === 0,
      puzzlesSolved: result.puzzlesSolved
    });
  } catch (error) {
    if (error.statusCode === 409) return response.status(409).json({ error: error.message });
    console.error('Puzzle completion could not be saved:', error);
    response.status(500).json({ error: 'Puzzle progress could not be saved. Please retry.' });
  }
});

function getLeaderboardScope(request) {
  const countryQuery = String(request.query.country || '').trim().toLocaleLowerCase();
  const allowedFormats = new Set(RATING_FORMATS.map(item => item.id));
  const requestedFormat = String(request.query.format || '').toLowerCase();
  const ratingFormat = allowedFormats.has(requestedFormat) ? requestedFormat : 'rapid';
  const eligiblePlayers = Object.values(store.players).filter(isRegisteredLeaderboardPlayer);
  const scopedPlayers = countryQuery
    ? eligiblePlayers.filter(player => String(player.country || '').trim().toLocaleLowerCase() === countryQuery)
    : eligiblePlayers;
  const sortedPlayers = scopedPlayers.slice().sort((a, b) =>
    getPlayerRatingState(b, ratingFormat).rating - getPlayerRatingState(a, ratingFormat).rating ||
    (Number(b.wins) || 0) - (Number(a.wins) || 0)
  );
  return { sortedPlayers, ratingFormat, countryQuery };
}

app.get('/api/leaderboard/me', authHttp, (request, response) => {
  if (!isRegisteredLeaderboardPlayer(request.player)) {
    return response.status(403).json({ error: 'A registered account is required for leaderboard ranking.' });
  }
  const { sortedPlayers, ratingFormat, countryQuery } = getLeaderboardScope(request);
  const rankIndex = sortedPlayers.findIndex(player => player.id === request.playerId);
  const playerMatchesScope = rankIndex >= 0;
  response.json({
    player: playerMatchesScope
      ? { rank: rankIndex + 1, ...publicPlayer(sortedPlayers[rankIndex], ratingFormat) }
      : null,
    rank: playerMatchesScope ? rankIndex + 1 : null,
    totalPlayers: sortedPlayers.length,
    format: ratingFormat,
    scope: countryQuery ? 'country' : 'worldwide'
  });
});

app.post('/api/puzzles/complete-batch', authHttp, async (request, response) => {
  if (!isRegisteredLeaderboardPlayer(request.player)) {
    return response.status(403).json({ error: 'Sign in with an Email or Google account to record leaderboard puzzle progress.' });
  }
  const rawIds = request.body?.puzzleIds;
  if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 50) {
    return response.status(400).json({ error: 'Submit between 1 and 50 puzzle IDs per batch.' });
  }
  const normalizedIds = [];
  const seen = new Set();
  for (const rawId of rawIds) {
    if (typeof rawId !== 'string' || !rawId.trim() || rawId.length > 120 || /[\u0000-\u001f]/.test(rawId)) {
      return response.status(400).json({ error: 'Every puzzle ID must be a valid string of at most 120 characters.' });
    }
    const id = rawId.trim();
    if (!seen.has(id)) { seen.add(id); normalizedIds.push(id); }
  }

  const now = Date.now();
  const recent = (puzzleCompletionAttempts.get(request.playerId) || []).filter(time => now - time < 60_000);
  if (recent.length >= 12) return response.status(429).json({ error: 'Puzzle progress is being submitted too quickly. Please try again shortly.' });
  recent.push(now);
  puzzleCompletionAttempts.set(request.playerId, recent);

  try {
    const result = await recordPuzzleCompletions(request.player, normalizedIds);
    response.json({
      ok: true,
      recorded: result.recorded,
      alreadyRecorded: normalizedIds.length - result.recorded,
      puzzlesSolved: result.puzzlesSolved,
      player: publicPlayer(request.player)
    });
  } catch (error) {
    if (error.statusCode === 409) return response.status(409).json({ error: error.message });
    console.error('Puzzle completion batch could not be saved:', error);
    response.status(500).json({ error: 'Puzzle progress could not be saved. It remains queued on the device and can be retried.' });
  }
});

app.get('/api/leaderboard', (request, response) => {
  const eligiblePlayers = Object.values(store.players).filter(isRegisteredLeaderboardPlayer);
  const countryMap = new Map();
  for (const player of eligiblePlayers) {
    const country = String(player.country || '').trim();
    if (!country) continue;
    const key = country.toLocaleLowerCase();
    if (!countryMap.has(key)) countryMap.set(key, country);
  }

  const { sortedPlayers, ratingFormat, countryQuery } = getLeaderboardScope(request);
  // Worldwide is intentionally capped at Top 50; a country view ranks that country's full pool.
  const rankedPlayers = countryQuery ? sortedPlayers : sortedPlayers.slice(0, 50);
  const players = rankedPlayers.map((player, index) => ({ rank: index + 1, ...publicPlayer(player, ratingFormat) }));

  // Optional auth lets one leaderboard request return both public standings
  // and this viewer's actual rank. Guests and anonymous visitors remain public.
  const bearerToken = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const viewerId = bearerToken ? verifyToken(bearerToken) : null;
  const viewer = viewerId ? getPlayer(viewerId) : null;
  let personal = null;
  if (isRegisteredLeaderboardPlayer(viewer)) {
    const personalIndex = sortedPlayers.findIndex(player => player.id === viewerId);
    personal = {
      rank: personalIndex >= 0 ? personalIndex + 1 : null,
      totalPlayers: sortedPlayers.length,
      player: personalIndex >= 0 ? { rank: personalIndex + 1, ...publicPlayer(sortedPlayers[personalIndex], ratingFormat) } : null
    };
  }
  response.json({
    players, format: ratingFormat,
    countries: Array.from(countryMap.values()).sort((a, b) => a.localeCompare(b)),
    personal,
    stats: getArenaStats()
  });
});

app.get('/api/matches', authHttp, async (request, response) => {
  const limit = Math.min(50, Math.max(1, Number(request.query.limit) || 20));
  if (process.env.DATABASE_URL) {
    try {
      const result = await queryDatabase(`SELECT state
        FROM public.chess_knockz_matches
        WHERE state->'white'->>'id' = $1 OR state->'black'->>'id' = $1
        ORDER BY completed_at DESC, match_id DESC
        LIMIT $2`, [request.playerId, limit]);
      return response.json({ matches: result.rows.map(row => row.state) });
    } catch (error) {
      console.error('Match history query failed:', error);
      return response.status(503).json({ error: 'Match history is temporarily unavailable. Please retry.' });
    }
  }
  const matches = store.matches.filter(match => match.white?.id === request.playerId || match.black?.id === request.playerId).slice(-limit).reverse();
  response.json({ matches });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: configuredOrigins.length ? configuredOrigins : (isProduction ? false : '*'), methods: ['GET', 'POST'] },
  maxHttpBufferSize: 100_000,
  pingInterval: 25_000,
  pingTimeout: 20_000,
  connectionStateRecovery: { maxDisconnectionDuration: RECONNECT_GRACE_MS, skipMiddlewares: false }
});
io.use((socket, next) => {
  if (!serviceReady) return next(new Error('Chess Knockz is starting up. Please reconnect shortly.'));
  const playerId = verifyToken(socket.handshake.auth?.token);
  if (!playerId || deletingPlayerIds.has(playerId)) return next(new Error('Unauthorized or deleting player session.'));
  socket.data.playerId = playerId;
  next();
});

io.on('connection', socket => {
  const player = getPlayer(socket.data.playerId);
  if (!player) return socket.disconnect(true);
  socket.data.chatTimes = [];
  socket.data.roomActionTimes = [];
  socket.data.playerActionTimes = new Map();
  const prior = connectedPlayers.get(player.id);
  if (prior && prior !== socket.id) {
    const old = io.sockets.sockets.get(prior);
    if (old) old.disconnect(true);
  }
  connectedPlayers.set(player.id, socket.id);
  const priorQueueEntry = matchmakingQueue.get(player.id);
  if (priorQueueEntry) {
    // Preserve queue identity and original wait priority across socket replacement.
    priorQueueEntry.socketId = socket.id;
  }
  socket.emit('authenticated', { player: publicPlayer(player) });
  const pendingOfferId = matchmakingOfferByPlayer.get(player.id);
  const pendingOffer = pendingOfferId ? matchmakingOffers.get(pendingOfferId) : null;
  if (pendingOffer) {
    const offeredEntry = pendingOffer.first.playerId === player.id ? pendingOffer.first : pendingOffer.second;
    emitMatchmakingOfferToEntry(pendingOffer, offeredEntry);
  }
  emitArenaStats();
  resumePlayerRoom(socket);

  function ensureNotQueued() {
    const endedOffer = cancelMatchmakingOfferForPlayer(player.id, 'PLAYER_CANCELLED');
    const entry = matchmakingQueue.get(player.id);
    const removedEntry = Boolean(entry && entry.socketId === socket.id && !matchmakingReservations.has(player.id) && matchmakingQueue.delete(player.id));
    if (removedEntry) socket.emit('matchmaking-cancelled');
    if (endedOffer || removedEntry) {
      emitArenaStats();
      processMatchmakingQueue().catch(error => console.error('Queue processing after leaving search failed:', error));
    }
  }

  socket.on('find-match', payload => {
    if (deletingPlayerIds.has(player.id)) {
      socket.emit('matchmaking-error', { message: 'Account deletion is in progress.' });
      return;
    }
    if (isAtRoomCapacity()) {
      socket.emit('matchmaking-error', { message: 'The online arena is at capacity. Try again shortly.' });
      return;
    }
    const occupiedRoom = playerRoom(player.id);
    if (occupiedRoom && occupiedRoom.status !== 'finished') {
      socket.emit('matchmaking-error', { message: 'Your existing match is being restored. Please wait for the game screen to open.', reconnect: false });
      return;
    }
    if (matchmakingReservations.has(player.id)) {
      socket.emit('matchmaking-error', { message: 'Your previous match is still being secured. Please reconnect before searching again.', reconnect: true });
      return;
    }

    if (!Object.hasOwn(TIME_CONTROLS, payload?.timeControl)) {
      socket.emit('matchmaking-error', {
        message: 'Invalid time control. Please select a supported clock and search again.',
        requeue: false, code: 'INVALID_TIME_CONTROL'
      });
      return;
    }
    const timeControl = payload.timeControl;
    const activeOfferId = matchmakingOfferByPlayer.get(player.id);
    const activeOffer = activeOfferId ? matchmakingOffers.get(activeOfferId) : null;
    if (activeOffer) {
      const existingEntry = activeOffer.first.playerId === player.id ? activeOffer.first : activeOffer.second;
      if (timeControl !== existingEntry.timeControl) {
        socket.emit('matchmaking-error', { message: 'Please respond to your current opponent offer before changing the match clock.', code: 'MATCH_OFFER_PENDING' });
        return;
      }
      existingEntry.socketId = socket.id;
      socket.emit('matchmaking-queued', { timeControl: existingEntry.timeControl, queuedAt: existingEntry.queuedAt, offerPending: true });
      emitMatchmakingOfferToEntry(activeOffer, existingEntry);
      return;
    }
    const ratingFormat = getRatingFormatForTimeControl(timeControl);
    const ratingState = getPlayerRatingState(player, ratingFormat);
    const previous = matchmakingQueue.get(player.id);
    const sameSearch = previous && previous.socketId === socket.id && previous.timeControl === timeControl;
    const queuedAt = sameSearch ? previous.queuedAt : Date.now();
    const entry = {
      playerId: player.id,
      socketId: socket.id,
      name: player.name,
      rating: Number(ratingState.rating) || INITIAL_ARENA_RATING,
      ratingDeviation: Number(ratingState.rd) || 350,
      timeControl,
      queuedAt
    };
    matchmakingQueue.set(player.id, entry);
    socket.emit('matchmaking-queued', { timeControl, queuedAt });
    emitArenaStats();
    processMatchmakingQueue().catch(error => console.error('Matchmaking queue processing failed:', error));
  });

  socket.on('matchmaking-offer-response', payload => {
    const offerId = String(payload?.offerId || '');
    const expectedOfferId = matchmakingOfferByPlayer.get(player.id);
    if (!offerId || offerId !== expectedOfferId) return;
    const offer = matchmakingOffers.get(offerId);
    if (!offer) {
      matchmakingOfferByPlayer.delete(player.id);
      return;
    }
    if (offer.expiresAt <= Date.now()) {
      endMatchmakingOffer(offer, 'EXPIRED');
      emitArenaStats();
      processMatchmakingQueue().catch(error => console.error('Queue processing after offer expiry failed:', error));
      return;
    }
    const respondingEntry = offer.first.playerId === player.id ? offer.first : offer.second;
    const otherEntry = offer.first.playerId === player.id ? offer.second : offer.first;
    if (matchmakingQueue.get(player.id) !== respondingEntry ||
        connectedPlayers.get(player.id) !== socket.id || !socket.connected) return;
    if (offer.responses.has(player.id)) return;

    if (payload?.accept !== true) {
      // A decline is not a cancellation: BOTH original queue tickets remain,
      // retaining their original queuedAt priority for the next opponent.
      endMatchmakingOffer(offer, 'DECLINED');
      emitArenaStats();
      processMatchmakingQueue().catch(error => console.error('Queue processing after declined offer failed:', error));
      return;
    }

    offer.responses.set(player.id, true);
    socket.emit('matchmaking-offer-status', { offerId, status: 'accepted_waiting', message: 'You accepted. Waiting for the other player.' });
    const otherSocket = getLiveQueueSocket(otherEntry);
    otherSocket?.emit('matchmaking-offer-status', { offerId, status: 'opponent_accepted', message: 'The other player accepted. Your response is still needed.' });

    if (offer.responses.size === 2) {
      clearMatchmakingOffer(offer);
      approvedMatchPairs.push({ first: offer.first, second: offer.second, offerId });
      for (const entry of [offer.first, offer.second]) {
        getLiveQueueSocket(entry)?.emit('matchmaking-offer-status', { offerId, status: 'both_accepted', message: 'Both players accepted. Preparing your match…' });
      }
      processMatchmakingQueue().catch(error => console.error('Accepted matchmaking pair processing failed:', error));
    }
  });

  socket.on('cancel-match', () => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    if (matchmakingReservations.has(player.id)) {
      socket.emit('matchmaking-error', { message: 'A match is already being secured. Please wait for the match result.' });
      return;
    }
    cancelMatchmakingOfferForPlayer(player.id, 'PLAYER_CANCELLED');
    const entry = matchmakingQueue.get(player.id);
    if (entry && entry.socketId === socket.id) matchmakingQueue.delete(player.id);
    socket.emit('matchmaking-cancelled');
    emitArenaStats();
    processMatchmakingQueue().catch(error => console.error('Queue processing after cancellation failed:', error));
  });

  socket.on('create-room', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    if (!actionAllowed({ roomActionTimesByPlayer: socket.data.playerActionTimes }, player.id, 5)) return reject(socket, 'Please wait before creating another room.');
    if (isAtRoomCapacity()) return reject(socket, 'The private-room service is at capacity.');
    const occupiedRoom = playerRoom(player.id);
    if (occupiedRoom && occupiedRoom.status !== 'finished') return reject(socket, 'Leave your current game before creating another room.');
    if (matchmakingReservations.has(player.id)) return reject(socket, 'A public match is being secured. Please wait before creating a private room.');
    ensureNotQueued();
    const timeControl = Object.hasOwn(TIME_CONTROLS, payload?.timeControl) ? payload.timeControl : '5+0';
    const room = createRoom({
      matchType: 'private', timeControl,
      players: [{ id: player.id, socketId: null, name: player.name, color: 'w', connected: true, disconnectedAt: null }]
    });
    try {
      await persistRoom(room);
      if (!socket.connected || connectedPlayers.get(player.id) !== socket.id) {
        room.players[0].connected = false;
        room.players[0].disconnectedAt = Date.now();
        await persistRoom(room);
        return reject(socket, 'Your connection changed while creating the room. Reconnect to retrieve your room.');
      }
      assignSocket(room, room.players[0], socket);
      socket.emit('room-joined', {
        room: room.id, matchId: room.matchId, color: 'w', fen: room.game.fen(),
        opponent: 'Waiting for player', matchType: 'private', state: publicState(room)
      });
      emitArenaStats();
    } catch (error) {
      if (!isAmbiguousMovePersistenceError(error)) rooms.delete(room.id);
      console.error(`Private room ${room.id} could not be durably created:`, error);
      reject(socket, isAmbiguousMovePersistenceError(error)
        ? `Room ${room.id} is awaiting database recovery. Reconnect shortly.`
        : 'The room could not be safely saved. Please retry.');
    }
  });

  socket.on('join-room', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    if (!actionAllowed({ roomActionTimesByPlayer: socket.data.playerActionTimes }, player.id, 8)) return reject(socket, 'Please wait before trying another room code.');
    const id = String(payload?.room || '').trim().toUpperCase();
    if (deletingRoomIds.has(id)) return reject(socket, 'This room is closing because a player is deleting their account.');
    if (!/^[A-Z0-9]{8}$/.test(id)) return reject(socket, 'Enter a valid 8-character room code.');
    const room = rooms.get(id);
    if (!room || room.matchType !== 'private' || room.ended || room.players.length >= 2) return reject(socket, 'Room not found, expired or full.');
    if (room.players.some(seat => seat.id === player.id)) return reject(socket, 'You already own this room.');
    const occupiedRoom = playerRoom(player.id);
    if (occupiedRoom && occupiedRoom.id !== room.id && occupiedRoom.status !== 'finished') return reject(socket, 'Leave your current game before joining another room.');
    if (matchmakingReservations.has(player.id)) return reject(socket, 'A public match is being secured. Please wait before joining a private room.');
    if (!socket.connected || connectedPlayers.get(player.id) !== socket.id) return reject(socket, 'Your connection changed. Please reconnect and try again.');
    ensureNotQueued();
    const host = room.players[0];
    const previous = {
      players: room.players.slice(), status: room.status, startedAt: room.startedAt,
      clock: { ...room.clock }, suspendedAfterRestart: room.suspendedAfterRestart,
      recoveryDeadline: room.recoveryDeadline,
    };
    room.players.push({ id: player.id, socketId: null, name: player.name, color: 'b', connected: true, disconnectedAt: null });
    room.status = 'active';
    room.startedAt = Date.now();
    room.clock.activeColor = 'w';
    room.clock.lastTickAt = null;
    room.suspendedAfterRestart = false;
    room.recoveryDeadline = null;
    try {
      await persistRoom(room);
      if (!socket.connected || connectedPlayers.get(player.id) !== socket.id) {
        Object.assign(room, previous);
        room.players = previous.players;
        await persistRoom(room);
        return reject(socket, 'Your connection changed while joining. Please reconnect and try again.');
      }
      assignSocket(room, room.players[1], socket);
      room.clock.lastTickAt = Date.now();
      socket.emit('room-joined', {
        room: room.id, matchId: room.matchId, color: 'b', fen: room.game.fen(),
        opponent: host.name, matchType: 'private', state: publicState(room)
      });
      const hostSocket = io.sockets.sockets.get(host.socketId);
      hostSocket?.emit('player-joined', { name: player.name });
      emitRoomPresence(room);
      emitArenaStats();
    } catch (error) {
      if (!isAmbiguousMovePersistenceError(error)) {
        Object.assign(room, previous);
        room.players = previous.players;
        try { await persistRoom(room); } catch (rollbackError) {
          console.error(`Room ${room.id} rollback after failed join also failed:`, rollbackError);
        }
      }
      console.error(`Private room ${room.id} could not durably accept a guest:`, error);
      reject(socket, isAmbiguousMovePersistenceError(error)
        ? `Your join to room ${room.id} is awaiting database recovery. Reconnect shortly.`
        : 'The room could not safely save your join. Please retry.');
    }
  });

  socket.on('move', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    if (shuttingDown) return reject(socket, 'The game server is restarting. Please reconnect shortly.');
    const roomId = String(payload?.room || '').toUpperCase();
    let completion = null;
    const moveReceivedAt = Date.now(); // CHESS_KNOCKZ_MOVE_LATENCY_DIAGNOSTICS_V1
    try {
      await queueRoomMoveOperation(roomId, async () => {
        const operationStartedAt = Date.now();
        const room = rooms.get(roomId);
        const seat = findPlayer(room, socket);
        if (!room || socket.data.room !== roomId || !seat) return reject(socket, 'Room not found.');
        if (room.players.length !== 2 || !room.startedAt) return reject(socket, 'Waiting for your opponent.', room);
        if (room.pendingMovePersistence) {
          socket.emit('room-error', { message: 'The previous move is still being verified. Please wait for its confirmation before moving again.' });
          return;
        }
        if (room.ended || room.game.isGameOver() || room.completionPending) return reject(socket, 'This game has already ended or is awaiting result confirmation.', room);
        if (room.suspendedAfterRestart) return reject(socket, 'Both players must reconnect before the game resumes.', room);

        const from = String(payload?.from || '');
        const to = String(payload?.to || '');
        const promotion = String(payload?.promotion || 'q').toLowerCase();
        if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || !['q', 'r', 'b', 'n'].includes(promotion)) {
          return reject(socket, 'Invalid move format.', room);
        }
               const suppliedEventId = String(payload?.eventId ?? payload?.moveId ?? '').trim();
        if (suppliedEventId && !/^[A-Za-z0-9:_-]{8,128}$/.test(suppliedEventId)) {
          return reject(socket, 'Invalid move event identifier.', room);
        }
        const eventId = suppliedEventId || randomUUID();

        // Idempotency check: first consult IDs retained in the room snapshot,
        // then the active move log (which is pruned only after a newer snapshot).
        let previousEvent = (room.recentMoveEvents || []).find(item => item.eventId === eventId) || null;
        if (!previousEvent && process.env.DATABASE_URL) previousEvent = await getExistingMoveEvent(room.matchId, eventId);
        if (previousEvent) {
          const priorPly = Number(previousEvent.ply);
          const currentPly = room.game.history().length;
          if (!Number.isInteger(priorPly) || priorPly < 1) {
            return reject(socket, 'The saved move receipt is invalid. Please reconnect.', room);
          }
          if (priorPly === currentPly + 1) {
            const movingPiece = room.game.get(from);
            const requestedUci = requestedMoveToUci(from, to, promotion, movingPiece?.type);
            if ((previousEvent.moveUci || previousEvent.move_uci) &&
                (previousEvent.moveUci || previousEvent.move_uci) !== requestedUci) {
              return reject(socket, 'This move identifier was already used for a different move.', room);
            }
            const replayed = room.game.move({ from, to, promotion });
            if (!replayed || moveToUci(replayed) !== requestedUci ||
                (previousEvent.san && replayed.san !== previousEvent.san)) {
              return reject(socket, 'The saved move cannot be safely reconciled. Please reconnect.', room);
            }
            if (Number.isFinite(Number(previousEvent.white_ms))) room.clock.wMs = Math.max(0, Number(previousEvent.white_ms));
            if (Number.isFinite(Number(previousEvent.black_ms))) room.clock.bMs = Math.max(0, Number(previousEvent.black_ms));
            room.clock.activeColor = room.game.turn();
            room.clock.lastTickAt = Date.now();
            room.lastPersistedPly = priorPly;
            room.recentMoveEvents = [...(room.recentMoveEvents || []), {
              ply: priorPly, eventId, moveUci: requestedUci,
            }].slice(-64);
          } else if (priorPly <= currentPly) {
            const recordedMove = room.game.history({ verbose: true })[priorPly - 1];
            const requestedUci = requestedMoveToUci(from, to, promotion, recordedMove?.piece);
            if (!recordedMove ||
                ((previousEvent.moveUci || previousEvent.move_uci) &&
                 (previousEvent.moveUci || previousEvent.move_uci) !== requestedUci) ||
                moveToUci(recordedMove) !== requestedUci ||
                (previousEvent.san && recordedMove.san !== previousEvent.san)) {
              return reject(socket, 'This move receipt does not match the current board history. Please reconnect.', room);
            }
          } else {
            return reject(socket, 'A previous move is not present in the current board state. Please reconnect.', room);
          }
          emitState(room);
          syncClock(room);
          socket.emit('move-accepted', { eventId, ply: priorPly, durable: true, duplicate: true });
          const recoveredTerminal = terminalOutcomeForGame(room.game);
          if (recoveredTerminal) completion = recoveredTerminal;
          return;
        }

        const now = Date.now();
        const expiredWinner = applyClockTick(room, now);
        if (expiredWinner) {
          completion = {
            winnerColor: expiredWinner,
            result: 'Timeout',
            termination: 'timeout',
            message: `${expiredWinner === 'w' ? 'White' : 'Black'} wins on time.`,
          };
          return;
        }
        if (room.game.turn() !== seat.color) return reject(socket, 'It is not your turn.', room);

        const clockBeforeMove = { ...room.clock };
        const previousDrawOffer = room.drawOfferBy;
        const previousRematchRequests = new Set(room.rematchRequests);
        let move;
        try { move = room.game.move({ from, to, promotion }); } catch { return reject(socket, 'Illegal move.', room); }
        if (!move) return reject(socket, 'Illegal move.', room);
        const validationCompletedAt = Date.now();
        const clockKey = seat.color === 'w' ? 'wMs' : 'bMs';
        room.clock[clockKey] += room.clock.incrementMs;
        room.clock.activeColor = room.game.turn();
        room.clock.lastTickAt = now;
        room.drawOfferBy = null;
        room.rematchRequests.clear();

        const persistenceStartedAt = Date.now();
        try {
          if (process.env.DATABASE_URL) {
            await persistMoveEvent(room, move, eventId);
          } else {
            await persistRoom(room, { skipMoveQueue: true });
          }
        } catch (error) {
          console.error(`Move persistence failed for ${room.matchId}:`, error);
          if (process.env.DATABASE_URL && isAmbiguousMovePersistenceError(error)) {
            // The database may have committed the INSERT but the acknowledgement
            // may have been lost. Do not roll the board back and risk diverging
            // from PostgreSQL. Freeze this room and retry the same event ID.
            room.pendingMovePersistence = {
              eventId, playerId: seat.id, from, to, promotion: move.promotion || '',
              san: move.san, createdAt: now, retryAt: Date.now() + 1_000,
              retryCount: 0, retryPromise: null,
            };
            room.clock.activeColor = null;
            room.clock.lastTickAt = null;
            socket.emit('room-error', {
              message: 'Your move is being verified with the database. This game is temporarily paused; do not submit another move until confirmation arrives.',
            });
            return;
          }
          // A deterministic SQL rejection means the INSERT did not commit.
          // Undo the board move while charging the time spent before submission.
          room.game.undo();
          room.clock = clockBeforeMove;
          room.drawOfferBy = previousDrawOffer;
          room.rematchRequests = previousRematchRequests;
          return reject(socket, 'Move could not be safely saved. Please try again.', room);
        }

        if (process.env.CHESS_MOVE_DIAGNOSTICS === 'true') {
          room.lastMoveDiagnostics = {
            eventId,
            queueWaitMs: Math.max(0, operationStartedAt - moveReceivedAt),
            validationMs: Math.max(0, validationCompletedAt - operationStartedAt),
            persistenceMs: Math.max(0, Date.now() - persistenceStartedAt),
            serverTotalMs: Math.max(0, Date.now() - moveReceivedAt),
            persistedAt: Date.now(),
          };
          console.info('[ChessKnockz move latency]', JSON.stringify({
            roomId, matchId: room.matchId, ...room.lastMoveDiagnostics,
          }));
        }
        emitState(room);
        syncClock(room, now);
        socket.emit('move-accepted', {
          eventId,
          ply: room.game.history().length,
          durable: true,
          duplicate: false,
        });

        const terminal = terminalOutcomeForGame(room.game);
        if (terminal) {
          completion = {
            ...terminal,
            message: terminal.termination === 'checkmate'
              ? `${seat.name} delivered checkmate.`
              : terminal.message,
          };
          return;
        }

        if (process.env.DATABASE_URL && room.game.history().length - (room.lastSnapshotPly || 0) >= SNAPSHOT_INTERVAL_PLIES) {
          await persistRoom(room, { skipMoveQueue: true }).catch(error => {
            // The move event is already durable; this only delays compaction.
            console.error(`Room snapshot compaction failed for ${room.matchId}:`, error);
          });
        }
      });
      if (completion) await finishRoom(rooms.get(roomId), completion);
    } catch (error) {
      console.error(`Move handler failed for room ${roomId}:`, error);
      const room = rooms.get(roomId);
      reject(socket, 'The move could not be confirmed. Please reconnect and verify the board.', room || null);
    }
  });

  socket.on('chat', payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    const roomId = String(payload?.room || '').toUpperCase();
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    const room = rooms.get(roomId);
    const seat = findPlayer(room, socket);
    if (!room || socket.data.room !== roomId || !seat || typeof payload?.text !== 'string') return;
    const now = Date.now();
    const times = (room.chatTimesByPlayer.get(player.id) || []).filter(time => now - time < CHAT_WINDOW_MS);
    if (times.length >= CHAT_LIMIT) return reject(socket, 'Please slow down before sending another message.');
    const text = payload.text.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 200);
    if (!text) return;
    times.push(now); room.chatTimesByPlayer.set(player.id, times);
    io.to(roomId).emit('chat', { name: seat.name, text, sentAt: now });
  });

  socket.on('offer-draw', payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    const roomId = String(payload?.room || '').toUpperCase();
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    const room = rooms.get(roomId);
    const seat = findPlayer(room, socket);
    if (!room || socket.data.room !== roomId || !seat || room.players.length !== 2 || room.ended) return;
    if (room.drawOfferBy) return reject(socket, 'A draw offer is already pending.');
    if (!actionAllowed(room, player.id, 2)) return reject(socket, 'Please wait before another action.');
    room.drawOfferBy = player.id;
    const opponent = room.players.find(item => item.id !== player.id);
    const opponentSocket = io.sockets.sockets.get(opponent?.socketId);
    opponentSocket?.emit('draw-offer', { room: roomId, from: seat.name });
    socket.emit('draw-offer-sent');
  });

  socket.on('draw-response', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    const roomId = String(payload?.room || '').toUpperCase();
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    const room = rooms.get(roomId);
    const seat = findPlayer(room, socket);
    if (!room || socket.data.room !== roomId || !seat || !room.drawOfferBy || room.drawOfferBy === player.id || room.ended) return;
    if (payload?.accept === true) await finishRoom(room, { winnerColor: null, result: 'Draw', termination: 'agreement', message: 'Both players agreed to a draw.' });
    else {
      const offerer = room.players.find(item => item.id === room.drawOfferBy);
      const offererSocket = io.sockets.sockets.get(offerer?.socketId);
      offererSocket?.emit('draw-declined');
      room.drawOfferBy = null;
    }
  });

  socket.on('rematch', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    if (shuttingDown) return reject(socket, 'The game server is restarting. Please reconnect shortly.');
    const roomId = String(payload?.room || '').toUpperCase();
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    try {
      await queueRoomMoveOperation(roomId, async () => {
        const room = rooms.get(roomId);
        if (!room || socket.data.room !== roomId || !findPlayer(room, socket) || room.players.length !== 2 || !room.ended) {
          return reject(socket, 'Finish the current game before requesting a rematch.');
        }
        room.rematchRequests.add(player.id);
        io.to(roomId).emit('rematch-status', { accepted: room.rematchRequests.size, total: 2 });
        if (room.rematchRequests.size !== 2) return;

        const previousStoredSnapshot = store.rooms[roomId];
        const previous = {
          game: room.game, matchId: room.matchId, ended: room.ended, result: room.result,
          termination: room.termination, status: room.status, completedAt: room.completedAt,
          startedAt: room.startedAt, clock: { ...room.clock }, lastSnapshotPly: room.lastSnapshotPly,
          lastPersistedPly: room.lastPersistedPly, recentMoveEvents: [...(room.recentMoveEvents || [])],
          completionPending: room.completionPending, completionPromise: room.completionPromise,
          completionRetryAt: room.completionRetryAt, completionRetryCount: room.completionRetryCount,
          drawOfferBy: room.drawOfferBy, rematchRequests: new Set(room.rematchRequests),
        };
        room.game = new Chess(); room.matchId = randomUUID(); room.ended = false; room.result = null; room.termination = null;
        room.status = 'active'; room.completedAt = null; room.startedAt = Date.now();
        room.clock = newClock(room.timeControl, 'w'); room.clock.lastTickAt = Date.now();
        room.lastSnapshotPly = 0; room.lastPersistedPly = 0; room.recentMoveEvents = [];
        room.completionPending = null; room.completionPromise = null; room.completionRetryAt = 0; room.completionRetryCount = 0;
        room.drawOfferBy = null; room.rematchRequests.clear();
        try {
          await persistRoom(room, { skipMoveQueue: true });
        } catch (error) {
          Object.assign(room, previous);
          room.rematchRequests = previous.rematchRequests;
          if (previousStoredSnapshot) store.rooms[roomId] = previousStoredSnapshot;
          else delete store.rooms[roomId];
          console.error(`Rematch persistence failed for ${room.id}:`, error);
          reject(socket, 'The rematch could not be saved. The previous result has been preserved.', room);
          return;
        }
        io.to(roomId).emit('state', publicState(room));
        io.to(roomId).emit('rematch-started');
      });
    } catch (error) {
      console.error(`Rematch operation failed for ${roomId}:`, error);
      reject(socket, 'The rematch could not be safely started. Please retry.');
    }
  });

  socket.on('resign', async payload => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    const roomId = String(payload?.room || '').toUpperCase();
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    const room = rooms.get(roomId);
    const seat = findPlayer(room, socket);
    if (!room || socket.data.room !== roomId || !seat || room.players.length !== 2 || room.ended) return reject(socket, 'Resignation is unavailable for this game.');
    const winnerColor = seat.color === 'w' ? 'b' : 'w';
    await finishRoom(room, { winnerColor, result: 'Resignation', termination: 'resignation', message: `${seat.name} resigned.` });
  });

  socket.on('leave-room', async () => {
    if (deletingPlayerIds.has(player.id)) return reject(socket, 'Account deletion is in progress.');
    const roomId = socket.data.room;
    if (deletingRoomIds.has(roomId)) return reject(socket, 'This room is closing because a player is deleting their account.');
    const room = rooms.get(roomId);
    const seat = findPlayer(room, socket);
    if (room && seat) {
      if (room.startedAt && !room.ended && room.players.length === 2) {
        const winnerColor = seat.color === 'w' ? 'b' : 'w';
        await finishRoom(room, { winnerColor, result: 'Resignation', termination: 'left-game', message: `${seat.name} left the game.` });
      } else {
        await deletePersistedRoom(room.id);
      }
    }
    socket.leave(roomId);
    socket.data.room = undefined;
    socket.data.color = undefined;
  });

  socket.on('disconnect', async () => {
    let statsChanged = false;
    if (connectedPlayers.get(player.id) === socket.id) {
      cancelMatchmakingOfferForPlayer(player.id, 'OPPONENT_DISCONNECTED');
      connectedPlayers.delete(player.id);
      statsChanged = true;
    }
    const queuedEntry = matchmakingQueue.get(player.id);
    if (queuedEntry && queuedEntry.socketId === socket.id && !matchmakingReservations.has(player.id)) {
      matchmakingQueue.delete(player.id);
      statsChanged = true;
    }
    if (statsChanged) {
      emitArenaStats();
      processMatchmakingQueue().catch(error => console.error('Queue processing after disconnect failed:', error));
    }
    if (deletingPlayerIds.has(player.id)) return;
    const room = rooms.get(socket.data.room);
    const seat = room?.players.find(item => item.id === player.id && item.socketId === socket.id);
    if (!room || !seat) return;
    seat.socketId = null; seat.connected = false; seat.disconnectedAt = Date.now();
    await persistRoom(room).catch(error => console.error('Could not persist disconnect:', error));
    emitRoomPresence(room);
  });
});

// One-second authoritative clock broadcasts and disconnect-grace adjudication.
let maintenanceRunning = false;
const maintenanceTimer = setInterval(async () => {
  if (!serviceReady || maintenanceRunning || shuttingDown) return;
  maintenanceRunning = true;
  try {
  const now = Date.now();
  expireMatchmakingOffers(now);
  if (now - lastMatchmakingSweepAt >= MATCHMAKING_SWEEP_MS) {
    lastMatchmakingSweepAt = now;
    processMatchmakingQueue().catch(error => console.error('Scheduled matchmaking sweep failed:', error));
  }
  if (now - lastGuestLimitCleanup > 10 * 60 * 1000) {
    for (const [ip, attempts] of guestSessionAttempts) {
      const recent = attempts.filter(time => now - time < 60_000);
      if (recent.length) guestSessionAttempts.set(ip, recent); else guestSessionAttempts.delete(ip);
    }
    lastGuestLimitCleanup = now;
  }
  for (const room of rooms.values()) {
    if (deletingRoomIds.has(room.id)) continue;
    if (room.pendingMovePersistence) {
      const recovered = await retryPendingMovePersistence(room);
      if (!recovered) continue;
    }
    if (room.completionPending && !room.ended) {
      if (!room.completionPromise && now >= (room.completionRetryAt || 0)) {
        await finishRoom(room, room.completionPending);
      }
      continue;
    }
    if (room.status === 'finished' && room.completedAt && now - room.completedAt > 2 * 60 * 60 * 1000) {
      await deletePersistedRoom(room.id); continue;
    }
    if (room.status === 'waiting' && now - room.createdAt > WAITING_ROOM_TTL_MS) {
      await deletePersistedRoom(room.id); continue;
    }
    if (room.ended || !room.startedAt) continue;
    if (room.suspendedAfterRestart) {
      const connectedSeats = room.players.filter(seat => seat.connected);
      if (room.players.length === 2 && connectedSeats.length === 1 && room.recoveryDeadline && now > room.recoveryDeadline) {
        const disconnectedSeat = room.players.find(seat => !seat.connected);
        await finishRoom(room, {
          winnerColor: connectedSeats[0].color,
          result: 'Disconnect', termination: 'restart-reconnect-forfeit',
          message: `${disconnectedSeat?.name || 'Your opponent'} did not reconnect after the server restarted.`
        }).catch(error => console.error(error));
      } else if (room.players.length === 2 && connectedSeats.length === 0 && room.recoveryDeadline && now - room.recoveryDeadline > WAITING_ROOM_TTL_MS) {
        await deletePersistedRoom(room.id);
      }
      continue;
    }
    const disconnected = room.players.find(seat => !seat.connected && seat.disconnectedAt && now - seat.disconnectedAt > RECONNECT_GRACE_MS);
    if (disconnected) {
      const winnerColor = disconnected.color === 'w' ? 'b' : 'w';
      await finishRoom(room, { winnerColor, result: 'Disconnect', termination: 'disconnect-forfeit', message: `${disconnected.name} did not reconnect in time.` }).catch(error => console.error(error));
      continue;
    }
    const timeoutWinner = applyClockTick(room, now);
    if (timeoutWinner) {
      await finishRoom(room, { winnerColor: timeoutWinner, result: 'Timeout', termination: 'timeout', message: `${timeoutWinner === 'w' ? 'White' : 'Black'} wins on time.` }).catch(error => console.error(error));
      continue;
    }
    if (now - (room.clock.lastBroadcastAt || 0) >= 1_000) {
      room.clock.lastBroadcastAt = now;
      syncClock(room, now);
    }
  }
  // Expired waiting rooms are removed from the durable snapshot in batches.
  if (now - lastPeriodicSaveAt >= 30_000) {
    // The old modulo window stayed true for about one second, triggering ~4 full writes.
    lastPeriodicSaveAt = now;
    try {
      // In normalized PostgreSQL mode, the main store no longer contains room
      // snapshots. Checkpoint active clocks in compact batches instead.
      if (process.env.DATABASE_URL) await persistActiveRoomClockCheckpoints();
      await saveStore();
    } catch (error) {
      // Retry after about five seconds instead of spamming PostgreSQL every 250 ms.
      lastPeriodicSaveAt = now - 25_000;
      console.error('Periodic store flush failed:', error);
    }
  }
  } catch (error) {
    console.error('Maintenance cycle failed:', error);
  } finally {
    maintenanceRunning = false;
  }
}, 250);

async function loadStoreWithLockRetry() {
  const deadline = Date.now() + STARTUP_LOCK_WAIT_MS;
  let attempts = 0;
  while (!shuttingDown) {
    try {
      await loadStore();
      return;
    } catch (error) {
      if (error?.code !== 'DATABASE_LOCK_BUSY') throw error;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting ${STARTUP_LOCK_WAIT_MS} ms for the previous Chess Knockz instance to release its PostgreSQL lock.`);
      }
      attempts += 1;
      if (attempts === 1 || attempts % 10 === 0) {
        console.warn(`PostgreSQL advisory lock is still held by the previous instance; retry ${attempts} in ${STARTUP_LOCK_RETRY_MS} ms.`);
      }
      await wait(STARTUP_LOCK_RETRY_MS);
    }
  }
  throw new Error('Startup cancelled because this instance received a shutdown signal before becoming ready.');
}

async function start() {
  const port = Number(process.env.PORT || 3001);
  await new Promise((resolveListen, rejectListen) => {
    const onError = error => {
      httpServer.off('listening', onListening);
      rejectListen(error);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolveListen();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port, '0.0.0.0');
  });

  console.log(`Chess Knockz multiplayer service v0.6.4 HTTP listener active on ${port}; storage startup is pending.`);
  console.log('Waiting for PostgreSQL ownership and durable state recovery before enabling game traffic.');
  startupPromise = loadStoreWithLockRetry();
  try {
    await startupPromise;
    if (shuttingDown) return;
    serviceReady = true;
    console.log(`Chess Knockz multiplayer service v0.6.4 READY on ${port}`);
    console.log(`Persistence: ${storageMode}${databaseClient ? ' (database lock held; one instance only)' : ` (${storeFile})`}`);
  } finally {
    startupPromise = null;
  }
}

async function shutdown() {
  if (shuttingDown) return;
  const wasReady = serviceReady;
  shuttingDown = true;
  serviceReady = false;
  clearInterval(maintenanceTimer);

  if (wasReady) {
    console.log('Saving Chess Knockz multiplayer data before shutdown…');
    try {
      await Promise.all([...roomMoveQueues.values()].map(operation => operation.catch(() => {})));
      const now = Date.now();
      const roomsToPersist = [];
      for (const room of rooms.values()) {
        if (!room.ended && room.startedAt && !room.suspendedAfterRestart) {
          const timeoutWinner = applyClockTick(room, now);
          if (timeoutWinner) {
            await finishRoom(room, { winnerColor: timeoutWinner, result: 'Timeout', termination: 'timeout', message: `${timeoutWinner === 'w' ? 'White' : 'Black'} wins on time.` });
          } else {
            // A graceful restart pauses live games at the exact persisted clock snapshot.
            room.clock.activeColor = null;
            room.clock.lastTickAt = null;
            room.suspendedAfterRestart = true;
            store.rooms[room.id] = serializeRoom(room);
            if (process.env.DATABASE_URL) roomsToPersist.push(persistRoom(room));
          }
        }
      }
      if (databaseClient && roomsToPersist.length) await Promise.all(roomsToPersist);
      await saveStore();
    } catch (error) { console.error('Final save failed:', error); }
  } else {
    // Never persist the blank in-memory store when SIGTERM arrives during lock wait.
    console.log('Startup was not ready; skipping store writes to protect the existing PostgreSQL state.');
    if (startupPromise) await startupPromise.catch(() => {});
  }

  io.close(async () => {
    // Close only the connection this process actually owns. Do not reconnect here:
    // a starting replacement may be shutting down while the old instance still owns the lock.
    const pendingConnect = databaseConnectPromise;
    if (pendingConnect) await pendingConnect.catch(() => {});
    await databaseQueryQueue.catch(() => {});
    const client = databaseClient;
    databaseClient = null;
    if (client) {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [DATABASE_LOCK_ID]).catch(() => {});
      await client.end().catch(error => console.error('PostgreSQL close failed:', error));
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start().catch(error => {
  console.error('Unable to start Chess Knockz multiplayer service:', error);
  process.exit(1);
});
