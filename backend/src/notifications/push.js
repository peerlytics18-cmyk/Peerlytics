// PEER-43: push notifications, behind the push_enabled flag (off by default). Every notice is
// still written only to the person's inbox (notice.js); this relay watches new inbox notices and
// sends each one to the devices the person turned push on for (users/{uid}/fcmTokens, written
// by the browser in src/notifications/push.js). The bell stays the record; a push is a copy.
// Tokens that no longer work are deleted. One API process sends (Render runs one).
import { getMessaging } from 'firebase-admin/messaging';

const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** The app's address for links in a push: APP_URL, else the first CORS origin. */
export function appUrl(env = process.env) {
  const raw = env.APP_URL || String(env.CORS_ORIGIN || '').split(',')[0];
  const url = String(raw || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//.test(url) ? url : '';
}

/** Where a click on the push goes: the dashboard address for the notice's link (cleanLink shape). */
export function pushLink(link, base) {
  if (!base) return '';
  if (link?.view === 'workspace' && link.groupId) {
    const q = new URLSearchParams({ ws: link.groupId, ...(link.fileId ? { file: link.fileId } : {}) });
    return `${base}/dashboard?${q}`;
  }
  if (link?.view === 'submitted') return `${base}/dashboard?tab=storage`;
  return `${base}/dashboard`;
}

/** The FCM message for one notice (without the token). */
export function pushMessage(data, base) {
  const who = data?.actorName ? `${data.actorName} ` : '';
  const body = `${who}${String(data?.message || '')}`.slice(0, 240);
  const link = pushLink(data?.link, base);
  return {
    notification: { title: 'Peerlytics', body },
    data: { link },
    webpush: link ? { fcmOptions: { link } } : undefined,
  };
}

/** Sends one notice to every device of `uid`; deletes tokens FCM says are gone. Never throws. */
export async function sendPush({ db, messaging, uid, data, base, log = console.warn }) {
  try {
    const snap = await db.collection('users').doc(uid).collection('fcmTokens').get();
    const tokens = snap.docs.map((d) => d.get('token')).filter((t) => typeof t === 'string' && t);
    if (!tokens.length) return { sent: 0, removed: 0 };
    const res = await messaging.sendEachForMulticast({ tokens, ...pushMessage(data, base) });
    const dead = res.responses
      .map((r, i) => (!r.success && DEAD_TOKEN.has(r.error?.code) ? snap.docs[i].ref : null))
      .filter(Boolean);
    await Promise.all(dead.map((ref) => ref.delete()));
    return { sent: res.successCount, removed: dead.length };
  } catch (err) {
    log(`⚠ Push not sent: ${err.message}`);
    return { sent: 0, removed: 0 };
  }
}

/** users/{uid}/notifications/{id} -> uid; null for any other path. */
export function inboxOwner(path) {
  const m = /^users\/([^/]+)\/notifications\/[^/]+$/.exec(String(path || ''));
  return m ? m[1] : null;
}

/**
 * Watches notices made from now on and pushes them while `enabled()` says so. Returns a stop
 * function, or null when it can't run (no Admin SDK).
 */
export function startPushRelay({ db, messaging = getMessaging(), enabled, base = appUrl(), now = new Date(), log = console.warn } = {}) {
  if (!db) return null;
  const query = db.collectionGroup('notifications').where('createdAt', '>', now);
  return query.onSnapshot(
    async (snap) => {
      const added = snap.docChanges().filter((c) => c.type === 'added');
      if (!added.length || !(await enabled().catch(() => false))) return;
      for (const change of added) {
        const uid = inboxOwner(change.doc.ref.path);
        if (uid) await sendPush({ db, messaging, uid, data: change.doc.data(), base, log });
      }
    },
    (err) => log(`⚠ Push relay stopped: ${err.message}`)
  );
}

/** Starts the relay in the API process (server.js). Off without Admin credentials. */
export async function startPush({ getClients, flag } = {}) {
  const [{ getAdmin }, { getFlag }] = await Promise.all([import('../auth/firebaseAdmin.js'), import('../flags/index.js')]);
  const admin = (getClients ?? getAdmin)();
  if (!admin) return null;
  return startPushRelay({ db: admin.db, messaging: getMessaging(), enabled: () => (flag ?? getFlag)('push_enabled') });
}
