// Every notification is written here, by the server (PEER-38). Clients can't create them
// (firestore.rules); they can only mark their own read or delete them. Each person has one inbox:
// users/{uid}/notifications, which the bell reads.
import { FieldValue } from 'firebase-admin/firestore';
import { cleanLink, noticeType } from '../../../src/utils/notificationLinks.js';

const actorName = (actor) => {
  const name = actor?.name || actor?.email?.split('@')[0];
  return name ? String(name).slice(0, 100) : null;
};

/**
 * The document for one notification. `actor` is who did it ({ uid, name }), if anyone; then
 * `message` goes on from their name ("put you in Group 2"), and the bell shows the name first.
 */
export function notice({ type, message, actor = null, link = null }) {
  return {
    type: noticeType(type),
    message: String(message).slice(0, 500),
    actorName: actorName(actor),
    actorUid: actor?.uid ?? null,
    link: cleanLink(link),
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  };
}

export const inbox = (db, uid) => db.collection('users').doc(uid).collection('notifications');

/** Super admins, read before a transaction's writes so they can be told about something new. */
export async function superAdminIds(db, reader = { get: (q) => q.get() }) {
  const snap = await reader.get(db.collection('users').where('role', '==', 'superAdmin'));
  return snap.docs.map((d) => d.id);
}
