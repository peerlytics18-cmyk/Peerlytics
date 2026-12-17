// Comments students leave for each other in a document (PEER-50). Clients read them and never
// write them (firestore.rules): the server puts the real author and time on each one and tells
// the people it names.
//
//   - a student member of the group comments on words of the text, and replies;
//   - any of them marks a thread as solved or opens it again;
//   - only its author changes a comment's words or deletes it; a thread goes with its replies;
//   - nothing changes after the deadline, a submission or the lock.
// Lecturers never see them, also not after hand-in: they are the group's own notes.
import { FieldValue } from 'firebase-admin/firestore';
import { toMillis } from '../../../src/utils/billing.js';
import { MAX_COMMENTS } from '../../../src/utils/comments.js';
import { inbox, notice } from '../notifications/notice.js';

export class CommentError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code) => {
  throw new CommentError(status, code);
};

/** @param {FirebaseFirestore.Firestore} db */
export function createCommentStore(db, { now = Date.now } = {}) {
  const fileRef = (groupId, fileId) => db.collection('groups').doc(groupId).collection('files').doc(fileId);
  const commentsRef = (groupId, fileId) => fileRef(groupId, fileId).collection('comments');

  async function open(tx, user, groupId, fileId) {
    const [g, f, me] = await Promise.all([
      tx.get(db.collection('groups').doc(groupId)),
      tx.get(fileRef(groupId, fileId)),
      tx.get(db.collection('users').doc(user.uid)),
    ]);
    const group = g.exists ? g.data() : null;
    if (!group || user.role !== 'student' || !(group.memberIds || []).includes(user.uid)) fail(404, 'GROUP_NOT_FOUND');
    if (!f.exists || (f.get('type') && f.get('type') !== 'document')) fail(404, 'ITEM_NOT_FOUND');
    const deadline = toMillis(group.deadlineAt);
    if (group.locked === true || f.get('submitted') === true || (deadline != null && deadline <= now())) fail(409, 'DOCUMENT_CLOSED');
    return { group, fileName: f.get('name') || 'a document', myName: (me.exists && me.get('name')) || user.email?.split('@')[0] || 'Member' };
  }

  const one = async (tx, groupId, fileId, id) => {
    const snap = await tx.get(commentsRef(groupId, fileId).doc(id));
    if (!snap.exists) fail(404, 'COMMENT_NOT_FOUND');
    return { ref: snap.ref, data: snap.data() };
  };

  return {
    /** A thread ({ quote, sectionId, text, mentions }) or a reply ({ parentId, text, mentions }). Returns { id }. */
    async create(user, groupId, fileId, { parentId = null, sectionId = null, quote = null, text, mentions = [] }) {
      return db.runTransaction(async (tx) => {
        const { group, fileName, myName } = await open(tx, user, groupId, fileId);
        const all = (await tx.get(commentsRef(groupId, fileId).select('parentId', 'by'))).docs.map((d) => ({ id: d.id, ...d.data() }));
        if (all.length >= MAX_COMMENTS) fail(409, 'TOO_MANY_COMMENTS');
        const thread = parentId ? all.find((c) => c.id === parentId && !c.parentId) : null;
        if (parentId && !thread) fail(404, 'COMMENT_NOT_FOUND');
        const member = (uid) => uid !== user.uid && group.memberIds.includes(uid);
        const named = [...new Set(mentions)].filter(member);
        const ref = commentsRef(groupId, fileId).doc();
        tx.create(ref, {
          parentId,
          ...(parentId ? {} : { sectionId, quote, resolved: false, resolvedBy: null, resolvedByName: null, resolvedAt: null }),
          text,
          mentions: named,
          by: user.uid,
          byName: myName,
          at: FieldValue.serverTimestamp(),
        });
        if (thread) tx.update(commentsRef(groupId, fileId).doc(parentId), { resolved: false, resolvedBy: null, resolvedByName: null, resolvedAt: null });
        const tell = (uid, message) =>
          tx.create(inbox(db, uid).doc(), notice({ type: 'comment', message, actor: { uid: user.uid, name: myName }, link: { view: 'workspace', groupId, fileId } }));
        named.forEach((uid) => tell(uid, `mentioned you in a comment on "${fileName}"`));
        if (thread) {
          const others = new Set([thread.by, ...all.filter((c) => c.parentId === parentId).map((c) => c.by)]);
          [...others].filter((uid) => member(uid) && !named.includes(uid)).forEach((uid) => tell(uid, `replied to a comment on "${fileName}"`));
        }
        return { id: ref.id };
      });
    },

    /** { text } by its author, or { resolved } on a thread by any member. */
    async update(user, groupId, fileId, id, { text, resolved }) {
      return db.runTransaction(async (tx) => {
        const { myName } = await open(tx, user, groupId, fileId);
        const { ref, data } = await one(tx, groupId, fileId, id);
        const change = {};
        if (text !== undefined) {
          if (data.by !== user.uid) fail(403, 'NOT_COMMENT_AUTHOR');
          Object.assign(change, { text, editedAt: FieldValue.serverTimestamp() });
        }
        if (resolved !== undefined) {
          if (data.parentId) fail(400, 'INVALID_BODY');
          Object.assign(change, resolved
            ? { resolved: true, resolvedBy: user.uid, resolvedByName: myName, resolvedAt: FieldValue.serverTimestamp() }
            : { resolved: false, resolvedBy: null, resolvedByName: null, resolvedAt: null });
        }
        tx.update(ref, change);
        return { id };
      });
    },

    async remove(user, groupId, fileId, id) {
      return db.runTransaction(async (tx) => {
        await open(tx, user, groupId, fileId);
        const { ref, data } = await one(tx, groupId, fileId, id);
        if (data.by !== user.uid) fail(403, 'NOT_COMMENT_AUTHOR');
        const replies = data.parentId ? [] : (await tx.get(commentsRef(groupId, fileId).where('parentId', '==', id))).docs;
        // A transaction takes 500 writes; a document has at most MAX_COMMENTS comments.
        replies.slice(0, 499).forEach((d) => tx.delete(d.ref));
        tx.delete(ref);
        return { deleted: 1 + replies.length };
      });
    },
  };
}
