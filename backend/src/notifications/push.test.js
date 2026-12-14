// PEER-43: push copies of notices. FCM and Firestore are stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appUrl, inboxOwner, pushLink, pushMessage, sendPush } from './push.js';

const BASE = 'https://peerlytics.example';

test('the app address comes from APP_URL, else the first CORS origin', () => {
  assert.equal(appUrl({ APP_URL: 'https://a.example/' }), 'https://a.example');
  assert.equal(appUrl({ CORS_ORIGIN: 'https://b.example,https://c.example' }), 'https://b.example');
  assert.equal(appUrl({ CORS_ORIGIN: '*' }), '');
});

test('a push opens the screen the notice points at, inside the app', () => {
  assert.equal(pushLink({ view: 'workspace', groupId: 'g1', fileId: 'f1' }, BASE), `${BASE}/dashboard?ws=g1&file=f1`);
  assert.equal(pushLink({ view: 'submitted', groupId: 'g1' }, BASE), `${BASE}/dashboard?tab=storage`);
  assert.equal(pushLink(null, BASE), `${BASE}/dashboard`);
  assert.equal(pushLink(null, ''), '');
  const m = pushMessage({ actorName: 'Sonam', message: 'put you in "Group 3"', link: { view: 'workspace', groupId: 'g3' } }, BASE);
  assert.equal(m.notification.body, 'Sonam put you in "Group 3"');
  assert.equal(m.webpush.fcmOptions.link, `${BASE}/dashboard?ws=g3`);
});

test('only inbox notices are pushed, to their owner', () => {
  assert.equal(inboxOwner('users/u1/notifications/n1'), 'u1');
  assert.equal(inboxOwner('groups/g1/notifications/n1'), null);
});

function fakeDb(tokens) {
  const deleted = [];
  const docs = tokens.map((t, i) => ({ get: () => t, ref: { delete: async () => deleted.push(i) } }));
  return {
    deleted,
    collection: () => ({ doc: () => ({ collection: () => ({ get: async () => ({ docs }) }) }) }),
  };
}

test('sends to every device and forgets tokens FCM says are gone', async () => {
  const db = fakeDb(['t1', 't2', 't3']);
  const sent = [];
  const messaging = {
    sendEachForMulticast: async (msg) => {
      sent.push(msg);
      return {
        successCount: 1,
        responses: [
          { success: true },
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
          { success: false, error: { code: 'messaging/internal-error' } },
        ],
      };
    },
  };
  const out = await sendPush({ db, messaging, uid: 'u1', data: { message: 'Hi' }, base: BASE });
  assert.deepEqual(sent[0].tokens, ['t1', 't2', 't3']);
  assert.deepEqual(out, { sent: 1, removed: 1 });
  assert.deepEqual(db.deleted, [1]);
});

test('no devices: nothing is sent; an FCM failure never throws', async () => {
  let called = false;
  assert.deepEqual(await sendPush({ db: fakeDb([]), messaging: { sendEachForMulticast: async () => { called = true; } }, uid: 'u', data: {}, base: BASE }), { sent: 0, removed: 0 });
  assert.equal(called, false);
  const logs = [];
  const out = await sendPush({ db: fakeDb(['t']), messaging: { sendEachForMulticast: async () => { throw new Error('down'); } }, uid: 'u', data: {}, base: BASE, log: (m) => logs.push(m) });
  assert.deepEqual(out, { sent: 0, removed: 0 });
  assert.match(logs[0], /down/);
});
