import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [server, app] = await Promise.all([read('../index.js'), read('../src/App.jsx')]);

const section = (source, start, end) => {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `could not locate ${start}..${end}`);
  return source.slice(a, b);
};

test('find-match always refreshes or preserves a queue ticket and triggers matchmaking processing', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /matchmakingQueue\.set\(player\.id, entry\)/);
  assert.match(body, /processMatchmakingQueue\(\)/);
  assert.doesNotMatch(body, /if\s*\(matchmakingQueue\.has\(player\.id\)\)\s*return/);
});

test('a reconnecting player with an existing room is not bounced through another forced reconnect', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /Your existing match is being restored/);
  assert.match(body, /reconnect: false/);
});

test('existing guarded maintenance loop periodically re-evaluates matchmaking', () => {
  const timer = section(server, 'const maintenanceTimer = setInterval(', 'async function loadStoreWithLockRetry(');
  assert.match(timer, /lastMatchmakingSweepAt/);
  assert.match(timer, /processMatchmakingQueue\(\)/);
});

test('room creation reserves both users and persists before room-joined notification', () => {
  const body = section(server, 'async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.ok(body.indexOf('matchmakingReservations.add(first.playerId)') >= 0);
  assert.ok(body.indexOf('matchmakingReservations.add(second.playerId)') >= 0);
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf("target.emit('room-joined'"));
  assert.ok(body.indexOf('await persistRoom(room)') < body.indexOf('assignSocket(room'));
});

test("switching into a private room cancels the same player's public queue ticket", () => {
  const createRoom = section(server, "socket.on('create-room'", "socket.on('join-room'");
  const joinRoom = section(server, "socket.on('join-room'", "socket.on('move'");
  assert.match(createRoom, /ensureNotQueued\(\)/);
  assert.match(joinRoom, /ensureNotQueued\(\)/);
  assert.match(server, /socket\.emit\('matchmaking-cancelled'\);[\s\S]{0,80}emitArenaStats\(\)/);
});

test('stale old-socket disconnect cannot remove a replacement socket queue ticket', () => {
  const body = section(server, "socket.on('disconnect'", '\n  });');
  assert.match(body, /queuedEntry\.socketId === socket\.id/);
  assert.match(server, /priorQueueEntry\.socketId = socket\.id/);
});

test('frontend remembers matchmaking intent and re-submits it after reconnect', () => {
  assert.match(app, /const matchmakingIntentRef = useRef\(null\)/);
  assert.match(app, /const intent = matchmakingIntentRef\.current;[\s\S]{0,180}socket\.emit\('find-match'/);
  assert.match(app, /Connection interrupted\. Reconnecting to the arena/);
});

test('manual retry explicitly reconnects an existing Socket.IO client', () => {
  const body = section(app, 'function retryMultiplayerConnection()', 'function findOnlineMatch()');
  assert.match(body, /socket\.connect\(\)/);
  assert.match(body, /socket\.auth = \{ token \}/);
});

test('matchmaking errors clear stale search state or retain intent for a safe ambiguous-write requeue', () => {
  assert.match(app, /preserveSearchForRetry = data\?\.requeue === true/);
  assert.match(app, /setMatchmaking\(preserveSearchForRetry\)/);
  assert.match(app, /if \(!joinedGame\) return false;\s*matchmakingIntentRef\.current = null;/);
});

test('ambiguous room delivery pauses clocks and releases temporary reservations after recovery checkpoint', () => {
  const body = section(server, 'async function createPublicMatchFromQueue(', 'async function processMatchmakingQueue(');
  assert.match(body, /room\.suspendedAfterRestart = true/);
  assert.match(body, /room\.recoveryDeadline = recoveryAt \+ RECONNECT_GRACE_MS/);
  assert.match(body, /await persistRoom\(room\)/);
  assert.match(body, /matchmakingReservations\.delete\(first\.playerId\)/);
  assert.match(body, /matchmakingReservations\.delete\(second\.playerId\)/);
  assert.match(body, /retrySearchIfNoRoom = ambiguous && !initialSnapshotDurable/);
});

test('manual Retry forces a fresh authenticated handshake even when transport appears connected', () => {
  const body = section(app, 'function retryMultiplayerConnection()', 'function findOnlineMatch()');
  assert.match(body, /if \(socket\.connected\) socket\.disconnect\(\)/);
  assert.match(body, /socket\.connect\(\)/);
});

test('search UI explains network recovery instead of claiming the queue is still held', () => {
  assert.match(app, /Reconnecting to matchmaking/);
  assert.match(app, /Your search will resume automatically when the arena connection returns/);
});


test('queue rejects unsupported clocks instead of silently substituting 5+0', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /INVALID_TIME_CONTROL/);
  assert.match(body, /if \(!Object\.hasOwn\(TIME_CONTROLS, payload\?\.timeControl\)\)\s*\{/);
  assert.doesNotMatch(body, /payload\?\.timeControl\s*:\s*'5\+0'/);
});

test('room capacity counts active rooms, not completed rooms retained for history cleanup', () => {
  assert.match(server, /function activeRoomCount\(\) \{\s*return \[\.\.\.rooms\.values\(\)\]\.filter\(room => !room\.ended\)\.length;/);
  assert.match(server, /function isAtRoomCapacity\(\) \{\s*return activeRoomCount\(\) >= MAX_ROOMS;/);
  assert.doesNotMatch(server, /rooms\.size\s*[<>]=?\s*MAX_ROOMS/);
});

test('health endpoint reports aggregate queue diagnostics without player identifiers', () => {
  const health = section(server, "app.get('/health'", "const guestSessionAttempts");
  assert.match(health, /matchmaking: getQueueDiagnostics\(\)/);
  assert.match(server, /queueByTimeControl/);
  assert.match(server, /lastNoPairReason/);
  assert.match(server, /getMatchmakingBlockReason/);
});


test('Node engine range satisfies Capacitor 8 and Vite 8 minimums and is bounded', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(packageJson.engines.node, '>=22.12.0 <27.0.0');
});

test('wide-gap fallback sends consent offers for the nearest same-clock pair', () => {
  assert.match(server, /findNearestConsentMatchPair\(eligible, decisionAt, coolingPairs\)/);
  assert.match(server, /BOTH authenticated players explicitly accept/);
  assert.match(server, /MATCHMAKING_OFFER_TTL_MS = 20_000/);
  assert.match(server, /MATCHMAKING_PAIR_COOLDOWN_MS = 60_000/);
});

test('declining or timing out an offer retains both original queue tickets', () => {
  const decline = section(server, "socket.on('matchmaking-offer-response'", "socket.on('cancel-match'");
  assert.match(decline, /endMatchmakingOffer\(offer, 'DECLINED'\)/);
  assert.match(server, /endMatchmakingOffer\(offer, 'EXPIRED'\)/);
  assert.match(server, /BOTH original queue tickets remain/);
  assert.match(server, /queuedAt/);
});

test('both acceptances are required and accepted pairs return to the serialized queue processor', () => {
  const response = section(server, "socket.on('matchmaking-offer-response'", "socket.on('cancel-match'");
  assert.match(response, /offer\.responses\.set\(player\.id, true\)/);
  assert.match(response, /if \(offer\.responses\.size === 2\)/);
  assert.match(response, /approvedMatchPairs\.push/);
  assert.match(response, /processMatchmakingQueue\(\)/);
});

test('active cooldown excludes only the same pair from automatic and consent matching', () => {
  const body = section(server, 'async function processMatchmakingQueue()', "app.get('/api/stats'");
  assert.match(body, /const coolingPairs = new Set/);
  assert.match(body, /findCompatibleMatchPair\(eligible, decisionAt, coolingPairs\)/);
  assert.match(body, /findNearestConsentMatchPair\(eligible, decisionAt, coolingPairs\)/);
  assert.doesNotMatch(body, /matchmakingConsentRequiredPairs/);
});

test('only declined or expired offers create temporary same-pair cooldowns', () => {
  const ending = section(server, 'function endMatchmakingOffer(', 'function cancelMatchmakingOfferForPlayer(');
  assert.match(ending, /const cooldown = reason === 'DECLINED' \|\| reason === 'EXPIRED'/);
  assert.match(ending, /matchmakingPairCooldowns\.set/);

  const expiry = section(server, 'function expireMatchmakingOffers(', 'function createMatchmakingOffer(');
  assert.match(expiry, /if \(expiresAt <= now\) matchmakingPairCooldowns.delete\(key\)/);
  assert.match(server, /MATCHMAKING_PAIR_COOLDOWN_MS = 60_000/);
  assert.doesNotMatch(server, /matchmakingConsentRequiredPairs/);
});

test('frontend displays both ratings and explicit accept/decline choices', () => {
  assert.match(app, /matchmaking-offer/);
  assert.match(app, /YOUR RATING/);
  assert.match(app, /OPPONENT RATING/);
  assert.match(app, /Accept match/);
  assert.match(app, /Decline & keep searching/);
});

test('frontend tells both players a decline returns them to the queue', () => {
  assert.match(app, /Declining or letting the offer expire puts both players back in the queue/);
  assert.match(app, /matchmaking-offer-ended/);
  assert.match(app, /Both players are back in the queue/);
});

test('matchmaking uses the same universal Arena Elo for every supported time control', () => {
  const body = section(server, "socket.on('find-match'", "socket.on('cancel-match'");
  assert.match(body, /const matchmakingRating = Math\.max\(MIN_ARENA_RATING, Number\(player\.rating\)/);
  assert.match(body, /rating: matchmakingRating/);
  assert.doesNotMatch(body, /ratingDeviation/);
  assert.doesNotMatch(body, /ratingsByFormat/);
});
