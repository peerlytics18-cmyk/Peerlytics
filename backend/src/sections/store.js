// Sections of a document (PEER-32), decided here and not in the browser. Clients can read
// groups/{g}/files/{f}/sections but never write them (firestore.rules); the collab server
// reads them to decide who may write in each section's live document.
//
//   - a student member adds a section and owns it;
//   - anyone in the group may claim a section nobody owns;
//   - the owner (or anyone, while nobody owns it) renames, moves, deletes, hands over or
//     releases it, and sets its status; only an owner picks editors;
//   - nothing changes after the deadline, a submission or the lock;
//   - a lecturer who may read the workspace may only start the section list (init), which
//     copies the old tabs and gives nobody anything.
// Every change records who made it and when.
import { FieldValue } from 'firebase-admin/firestore';
import { toMillis } from '../../../src/utils/billing.js';
import {
  canManageSection,
  descendantIds,
  MAX_SECTION_EDITORS,
  MAX_SECTIONS,
  moveProblem,
} from '../../../src/utils/sections.js';
import { startingSections } from './legacy.js';

export class SectionError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code) => {
  throw new SectionError(status, code);
};

const MOVE_ERRORS = { NO_PARENT: [404, 'SECTION_NOT_FOUND'], INSIDE_ITSELF: [400, 'SECTION_INSIDE_ITSELF'], TOO_DEEP: [400, 'SECTION_TOO_DEEP'] };

/** Same name as collab/src/access.js documentName. */
export const liveDocumentName = (groupId, fileId, sectionId = null) =>
  `group:${groupId}:file:${fileId}${sectionId ? `:section:${sectionId}` : ''}`;

/** A section as the API returns it: plain JSON, dates as ISO strings. */
function plain(id, data) {
  const iso = (v) => (toMillis(v) != null ? new Date(toMillis(v)).toISOString() : null);
  return {
    id,
    title: data.title,
    parentId: data.parentId ?? null,
    order: data.order ?? 0,
    ownerId: data.ownerId ?? null,
    ownerName: data.ownerName ?? null,
    editorIds: data.editorIds || [],
    status: data.status || 'draft',
    updatedBy: data.updatedBy ?? null,
    updatedAt: iso(data.updatedAt),
  };
}

/** @param {FirebaseFirestore.Firestore} db */
export function createSectionStore(db, { now = Date.now } = {}) {
  const groupRef = (groupId) => db.collection('groups').doc(groupId);
  const fileRef = (groupId, fileId) => groupRef(groupId).collection('files').doc(fileId);
  const sectionsRef = (groupId, fileId) => fileRef(groupId, fileId).collection('sections');

  /** The group and file, after checking who asks. `write`: the document must still be open. */
  async function open(tx, user, groupId, fileId, { write }) {
    const [g, f, me] = await Promise.all([
      tx.get(groupRef(groupId)),
      tx.get(fileRef(groupId, fileId)),
      tx.get(db.collection('users').doc(user.uid)),
    ]);
    const group = g.exists ? g.data() : null;
    const student = user.role === 'student' && (group?.memberIds || []).includes(user.uid);
    const reader = user.role === 'lecturer' && (group?.lecturerIds || []).includes(user.uid) && (group?.submittedToLecturers || []).includes(user.uid);
    if (!group || !(student || (reader && !write))) fail(404, 'GROUP_NOT_FOUND');
    // Only documents have sections (older files may have no type).
    if (!f.exists || (f.get('type') && f.get('type') !== 'document')) fail(404, 'ITEM_NOT_FOUND');
    if (write) {
      const deadline = toMillis(group.deadlineAt);
      if (group.locked === true || f.get('submitted') === true || (deadline != null && deadline <= now())) fail(409, 'DOCUMENT_CLOSED');
    }
    const sections = (await tx.get(sectionsRef(groupId, fileId))).docs.map((d) => ({ id: d.id, ...d.data() }));
    return { group, sections, myName: (me.exists && me.get('name')) || user.email || 'Member' };
  }

  const stamp = (user) => ({ updatedBy: user.uid, updatedAt: FieldValue.serverTimestamp() });

  return {
    /**
     * Start the file's section list once: its old document tabs, or one section with all its
     * text. Two members opening the file together get the same list. Returns { sections }.
     */
    async init(user, groupId, fileId) {
      const old = await db.collection('collabDocs').doc(liveDocumentName(groupId, fileId)).get();
      const state = old.exists && old.get('state') ? new Uint8Array(old.get('state')) : null;
      return db.runTransaction(async (tx) => {
        const { sections } = await open(tx, user, groupId, fileId, { write: false });
        if (sections.length) return { sections: sections.map((s) => plain(s.id, s)) };
        const made = startingSections(state).map((s) => ({
          ...s,
          ownerId: null,
          ownerName: null,
          editorIds: [],
          status: 'draft',
          createdBy: user.uid,
          createdAt: FieldValue.serverTimestamp(),
          ...stamp(user),
        }));
        for (const { id, ...data } of made) tx.create(sectionsRef(groupId, fileId).doc(id), data);
        return { sections: made.map(({ id, ...data }) => plain(id, { ...data, updatedAt: now() })) };
      });
    },

    /** A new section, owned by the student who adds it. Returns { section }. */
    async create(user, groupId, fileId, { title, parentId = null }) {
      return db.runTransaction(async (tx) => {
        const { sections, myName } = await open(tx, user, groupId, fileId, { write: true });
        if (!sections.length) fail(409, 'NO_SECTIONS');
        if (sections.length >= MAX_SECTIONS) fail(409, 'TOO_MANY_SECTIONS');
        const problem = moveProblem(sections, null, parentId);
        if (problem) fail(...MOVE_ERRORS[problem]);
        const siblings = sections.filter((s) => (s.parentId ?? null) === parentId);
        const ref = sectionsRef(groupId, fileId).doc();
        const data = {
          title,
          parentId,
          order: siblings.length ? Math.max(...siblings.map((s) => s.order ?? 0)) + 1 : 0,
          ownerId: user.uid,
          ownerName: myName,
          editorIds: [],
          status: 'draft',
          createdBy: user.uid,
          createdAt: FieldValue.serverTimestamp(),
          ...stamp(user),
        };
        tx.create(ref, data);
        return { section: plain(ref.id, { ...data, updatedAt: now() }) };
      });
    },

    /**
     * Change a section: { title, status, move: { parentId, index }, ownerId, editorIds }, any
     * of them. ownerId is the caller to claim, another member to hand over, or null to release.
     * Returns { section }.
     */
    async update(user, groupId, fileId, sectionId, patch) {
      return db.runTransaction(async (tx) => {
        const { group, sections, myName } = await open(tx, user, groupId, fileId, { write: true });
        const section = sections.find((s) => s.id === sectionId);
        if (!section) fail(404, 'SECTION_NOT_FOUND');
        const members = group.memberIds || [];
        const claiming = patch.ownerId === user.uid && !section.ownerId;
        const managing = ['title', 'status', 'move', 'editorIds'].some((k) => patch[k] !== undefined) || (patch.ownerId !== undefined && !claiming);
        if (managing && !canManageSection(user.uid, section)) fail(403, 'NOT_SECTION_OWNER');

        const changes = {};
        if (patch.title !== undefined) changes.title = patch.title;
        if (patch.status !== undefined) changes.status = patch.status;

        let ownerId = section.ownerId ?? null;
        if (patch.ownerId !== undefined && patch.ownerId !== ownerId) {
          ownerId = patch.ownerId;
          if (ownerId && !members.includes(ownerId)) fail(400, 'NOT_A_GROUP_MEMBER');
          let ownerName = null;
          if (ownerId === user.uid) ownerName = myName;
          else if (ownerId) {
            const profile = await tx.get(db.collection('users').doc(ownerId));
            ownerName = (profile.exists && profile.get('name')) || 'Member';
          }
          // A new owner picks their own editors.
          Object.assign(changes, { ownerId, ownerName, editorIds: [] });
        }
        if (patch.editorIds !== undefined) {
          if (!ownerId) fail(409, 'SECTION_NOT_OWNED');
          const editors = [...new Set(patch.editorIds)].filter((id) => id !== ownerId);
          if (editors.length > MAX_SECTION_EDITORS) fail(400, 'INVALID_BODY');
          if (editors.some((id) => !members.includes(id))) fail(400, 'NOT_A_GROUP_MEMBER');
          changes.editorIds = editors;
        }

        const ref = (id) => sectionsRef(groupId, fileId).doc(id);
        if (patch.move) {
          const parentId = patch.move.parentId ?? null;
          const problem = moveProblem(sections, sectionId, parentId);
          if (problem) fail(...MOVE_ERRORS[problem]);
          const siblings = sections
            .filter((s) => (s.parentId ?? null) === parentId && s.id !== sectionId)
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));
          siblings.splice(Math.max(0, Math.min(patch.move.index, siblings.length)), 0, section);
          siblings.forEach((s, order) => {
            if (s.id === sectionId) changes.order = order;
            else if ((s.order ?? 0) !== order) tx.update(ref(s.id), { order });
          });
          changes.parentId = parentId;
        }

        tx.update(ref(sectionId), { ...changes, ...stamp(user) });
        return { section: plain(sectionId, { ...section, ...changes, updatedBy: user.uid, updatedAt: now() }) };
      });
    },

    /**
     * Delete a section with its sub-sections and their text, if the caller may manage every one
     * of them. A document keeps at least one section. Returns { deleted: [ids] }.
     */
    async remove(user, groupId, fileId, sectionId) {
      return db.runTransaction(async (tx) => {
        const { sections } = await open(tx, user, groupId, fileId, { write: true });
        const section = sections.find((s) => s.id === sectionId);
        if (!section) fail(404, 'SECTION_NOT_FOUND');
        const doomed = [sectionId, ...descendantIds(sections, sectionId)];
        if (doomed.some((id) => !canManageSection(user.uid, sections.find((s) => s.id === id)))) fail(403, 'NOT_SECTION_OWNER');
        if (doomed.length >= sections.length) fail(409, 'LAST_SECTION');
        for (const id of doomed) {
          tx.delete(sectionsRef(groupId, fileId).doc(id));
          tx.delete(db.collection('collabDocs').doc(liveDocumentName(groupId, fileId, id)));
        }
        return { deleted: doomed };
      });
    },
  };
}
