import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { io } from 'socket.io-client';

const BASE_URL = (process.env.TEST_SERVER_URL || 'http://localhost:3001').replace(/\/$/, '');
const TIMEOUT_MS = Number(process.env.TEST_TIMEOUT_MS || 10_000);
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E5_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

function waitFor(socket, eventName, predicate = () => true, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Timed out waiting for '${eventName}'`)), timeoutMs);
    const handler = payload => {
      try {
        if (!predicate(payload)) return;
        finish(null, payload);
      } catch (error) {
        finish(error);
      }
    };
    function finish(error, payload) {
      clearTimeout(timer);
      socket.off(eventName, handler);
      if (error) reject(error);
      else resolve(payload);
    }
    socket.on(eventName, handler);
  });
}

async function createGuest(name) {
  const response = await fetch(`${BASE_URL}/api/session/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, deviceKey: randomBytes(20).toString('hex') }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `Guest creation failed: ${JSON.stringify(body)}`);
  assert.ok(body.token, 'Guest session response did not contain a token');
  assert.ok(body.player?.id, 'Guest session response did not contain a player ID');
  return body;
}

async function connectPlayer(token) {
  const socket = io(BASE_URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    timeout: TIMEOUT_MS
  });
  try {
    const identity = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('Timed out waiting for socket authentication')), TIMEOUT_MS);
      const onAuthenticated = payload => finish(null, payload);
      const onConnectError = error => finish(new Error(`Socket authentication/connection failed: ${error?.message || error}`));
      function finish(error, payload) {
        clearTimeout(timer);
        socket.off('authenticated', onAuthenticated);
        socket.off('connect_error', onConnectError);
        if (error) reject(error);
        else resolve(payload);
      }
      socket.on('authenticated', onAuthenticated);
      socket.on('connect_error', onConnectError);
    });
    assert.ok(identity?.player?.id, 'Authenticated event did not include player identity');
    return socket;
  } catch (error) {
    socket.disconnect();
    throw error;
  }
}

async function getMatches(token) {
  const response = await fetch(`${BASE_URL}/api/matches?limit=5`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `Match history request failed: ${JSON.stringify(body)}`);
  return body.matches || [];
}

async function run() {
  const sockets = [];
  try {
  console.log(`Live multiplayer test target: ${BASE_URL}`);

  const healthResponse = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  assert.equal(healthResponse.status, 200, 'Server /health endpoint is not healthy');
  const health = await healthResponse.json();
  console.log(`✔ Server healthy (${health.version || 'version not reported'}; storage=${health.storage || 'not reported'})`);

  const [p1, p2] = await Promise.all([
    createGuest('LiveTestKnightA'),
    createGuest('LiveTestKnightB')
  ]);
  assert.notEqual(p1.player.id, p2.player.id, 'Test players unexpectedly share the same identity');

  let s1 = await connectPlayer(p1.token);
  let s2 = await connectPlayer(p2.token);
  sockets.push(s1, s2);
  console.log('✔ Two independently authenticated players connected');

  // Queue player A first so the server deterministically assigns A as White.
  const queued = waitFor(s1, 'matchmaking-queued');
  s1.emit('find-match', { timeControl: '5+0' });
  await queued;

  const joined1 = waitFor(s1, 'room-joined');
  const joined2 = waitFor(s2, 'room-joined');
  s2.emit('find-match', { timeControl: '5+0' });
  const [r1, r2] = await Promise.all([joined1, joined2]);

  assert.equal(r1.room, r2.room, 'Players were assigned to different rooms');
  assert.equal(r1.color, 'w', 'First queued player was not assigned White');
  assert.equal(r2.color, 'b', 'Second queued player was not assigned Black');
  assert.equal(r1.state?.fen, START_FEN, 'Game did not start from the standard chess position');
  console.log(`✔ Public matchmaking paired both players in ${r1.room} (White vs Black)`);

  const afterE4White = waitFor(s1, 'state', state => state.fen === AFTER_E4_FEN);
  const afterE4Black = waitFor(s2, 'state', state => state.fen === AFTER_E4_FEN);
  s1.emit('move', { room: r1.room, from: 'e2', to: 'e4' });
  const [stateE4White, stateE4Black] = await Promise.all([afterE4White, afterE4Black]);
  assert.equal(stateE4White.turn, 'b');
  assert.equal(stateE4Black.turn, 'b');
  assert.equal(stateE4White.clock?.activeColor, 'b', 'Black clock did not become active after White moved');
  console.log('✔ White e2-e4 accepted, broadcast to both clients, and clock switched to Black');

  const illegalMove = waitFor(s2, 'room-error', payload => /illegal move/i.test(payload?.message || ''));
  s2.emit('move', { room: r1.room, from: 'e7', to: 'e4' });
  await illegalMove;
  console.log('✔ Server rejected an illegal Black move');

  const wrongTurn = waitFor(s1, 'room-error', payload => /not your turn/i.test(payload?.message || ''));
  s1.emit('move', { room: r1.room, from: 'd2', to: 'd4' });
  await wrongTurn;
  console.log('✔ Server rejected an out-of-turn White move');

  const afterE5White = waitFor(s1, 'state', state => state.fen === AFTER_E5_FEN);
  const afterE5Black = waitFor(s2, 'state', state => state.fen === AFTER_E5_FEN);
  s2.emit('move', { room: r1.room, from: 'e7', to: 'e5' });
  const [stateE5White, stateE5Black] = await Promise.all([afterE5White, afterE5Black]);
  assert.equal(stateE5White.turn, 'w');
  assert.equal(stateE5Black.clock?.activeColor, 'w', 'White clock did not become active after Black moved');
  console.log('✔ Black e7-e5 accepted and clock switched back to White');

  s2.disconnect();
  await new Promise(resolve => setTimeout(resolve, 200));
  const resumedEvent = waitForEventOnFreshSocket(p2.token);
  const resumed = await resumedEvent;
  s2 = resumed.socket;
  sockets.push(s2);
  assert.equal(resumed.payload.room, r1.room, 'Reconnected player resumed a different room');
  assert.equal(resumed.payload.state?.fen, AFTER_E5_FEN, 'Reconnected player did not recover the latest board position');
  console.log('✔ Black reconnected and recovered the active room and exact board position');

  const ended1 = waitFor(s1, 'game-ended');
  const ended2 = waitFor(s2, 'game-ended');
  s1.emit('resign', { room: r1.room });
  const [result1, result2] = await Promise.all([ended1, ended2]);
  assert.equal(result1.winnerColor, 'b');
  assert.equal(result2.winnerColor, 'b');
  assert.equal(result1.rated, true);
  console.log('✔ Resignation ended the ranked game consistently for both clients');

  const matches = await getMatches(p1.token);
  const match = matches.find(item => item.id === r1.matchId);
  assert.ok(match, 'Completed game was not found in authenticated match history');
  assert.equal(match.result, '0-1');
  assert.equal(match.ratingChanges?.[p1.player.id], -16, 'White rating change was not the expected equal-rating loss');
  assert.equal(match.rankedXpAwards?.[p1.player.id], 50, 'White ranked XP award was not correct');
  console.log('✔ Match history, ranked result, rating change and XP award persisted');

  console.log('\nLIVE MULTIPLAYER TEST PASSED: auth, matchmaking, legal moves, clock switching, illegal/out-of-turn rejection, reconnect, resignation and persisted ranked result.');
  } finally {
    for (const socket of sockets) socket.disconnect();
  }
}

async function waitForEventOnFreshSocket(token) {
  const socket = io(BASE_URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    timeout: TIMEOUT_MS
  });
  try {
    const resumed = waitFor(socket, 'room-resumed');
    const connectionError = new Promise((_, reject) => {
      socket.once('connect_error', error => reject(new Error(`Reconnect failed: ${error?.message || error}`)));
    });
    const payload = await Promise.race([resumed, connectionError]);
    return { socket, payload };
  } catch (error) {
    socket.disconnect();
    throw error;
  }
}

run().catch(error => {
  console.error('\nLIVE MULTIPLAYER TEST FAILED:', error.stack || error.message || error);
  process.exitCode = 1;
});
