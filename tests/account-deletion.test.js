import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteFirebaseIdentity, verifyFirebaseIdToken } from '../server/firebase-rest.js';
import { purgePlayerData } from '../server/purge-player-data.js';

const validIdToken = `x.${'a'.repeat(120)}.y`;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
  };
}

test('Firebase ID token validation returns only the identity fields needed by the app', async () => {
  const user = await verifyFirebaseIdToken(validIdToken, {
    apiKey: 'test-key',
    fetchImpl: async (url, init) => {
      assert.match(String(url), /accounts:lookup/);
      assert.equal(init.method, 'POST');
      assert.equal(JSON.parse(init.body).idToken, validIdToken);
      return jsonResponse(200, { users: [{ localId: 'firebase-uid-1', email: 'Player@Example.com', emailVerified: true, displayName: 'Player One' }] });
    },
  });
  assert.deepEqual(user, {
    uid: 'firebase-uid-1',
    email: 'player@example.com',
    emailVerified: true,
    displayName: 'Player One',
  });
});

test('Firebase ID token validation rejects invalid tokens', async () => {
  await assert.rejects(
    verifyFirebaseIdToken(validIdToken, {
      apiKey: 'test-key',
      fetchImpl: async () => jsonResponse(400, { error: { message: 'INVALID_ID_TOKEN' } }),
    }),
    error => error.statusCode === 401
  );
});

test('Firebase deletion removes RTDB data before deleting Auth identity', async () => {
  const calls = [];
  const result = await deleteFirebaseIdentity(validIdToken, 'firebase-uid-1', {
    apiKey: 'test-key',
    databaseUrl: 'https://example-default-rtdb.asia-southeast1.firebasedatabase.app',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), method: init.method });
      if (String(url).includes('accounts:lookup')) {
        return jsonResponse(200, { users: [{ localId: 'firebase-uid-1', email: 'player@example.com' }] });
      }
      if (String(url).includes('accounts:delete')) return jsonResponse(200, { localId: 'firebase-uid-1' });
      return jsonResponse(200, null);
    },
  });
  assert.equal(result.uid, 'firebase-uid-1');
  assert.equal(calls[1].method, 'DELETE');
  assert.match(calls[1].url, /\/users\/firebase-uid-1\.json\?auth=/);
  assert.match(calls[2].url, /accounts:delete/);
  assert.equal(calls[2].method, 'POST');
});

test('Firebase deletion refuses to delete a different linked UID', async () => {
  await assert.rejects(
    deleteFirebaseIdentity(validIdToken, 'another-uid', {
      apiKey: 'test-key',
      databaseUrl: 'https://example-default-rtdb.asia-southeast1.firebasedatabase.app',
      fetchImpl: async () => jsonResponse(200, { users: [{ localId: 'firebase-uid-1' }] }),
    }),
    error => error.statusCode === 403
  );
});

test('player purge removes player, device mappings, match records and saved rooms', () => {
  const store = {
    players: { p1: { id: 'p1' }, p2: { id: 'p2' } },
    devices: { digest1: 'p1', digest2: 'p2' },
    matches: [
      { white: { id: 'p1' }, black: { id: 'p2' }, pgn: 'private-to-p1' },
      { white: { id: 'p2' }, black: { id: 'p3' }, pgn: 'unrelated' },
    ],
    rooms: {
      r1: { players: [{ id: 'p1' }, { id: 'p2' }] },
      r2: { players: [{ id: 'p2' }] },
    },
  };
  const result = purgePlayerData(store, 'p1');
  assert.deepEqual(result, {
    removedPlayer: true,
    removedDeviceMappings: 1,
    removedMatches: 1,
    removedStoredRooms: 1,
  });
  assert.deepEqual(Object.keys(store.players), ['p2']);
  assert.deepEqual(store.devices, { digest2: 'p2' });
  assert.equal(store.matches.length, 1);
  assert.deepEqual(Object.keys(store.rooms), ['r2']);
});


test('Firebase deletion does not delete Auth when profile subtree deletion fails', async () => {
  let authDeleteCalled = false;
  await assert.rejects(
    deleteFirebaseIdentity(validIdToken, 'firebase-uid-1', {
      apiKey: 'test-key',
      databaseUrl: 'https://example-default-rtdb.asia-southeast1.firebasedatabase.app',
      fetchImpl: async (url, init) => {
        if (String(url).includes('accounts:lookup')) {
          return jsonResponse(200, { users: [{ localId: 'firebase-uid-1' }] });
        }
        if (init.method === 'DELETE') return jsonResponse(403, { error: { message: 'PERMISSION_DENIED' } });
        if (String(url).includes('accounts:delete')) authDeleteCalled = true;
        return jsonResponse(200, {});
      },
    }),
    /PERMISSION_DENIED/
  );
  assert.equal(authDeleteCalled, false);
});

test('Firebase verification fails closed when the server API key is not configured', async () => {
  await assert.rejects(
    verifyFirebaseIdToken(validIdToken, { apiKey: '', fetchImpl: async () => jsonResponse(200, {}) }),
    error => error.statusCode === 503
  );
});
