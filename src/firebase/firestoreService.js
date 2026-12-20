import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  getCountFromServer,
  addDoc,
  updateDoc,
  deleteField,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  getAggregateFromServer,
  count,
  documentId,
  startAfter,
  sum,
  serverTimestamp,
  increment,
  arrayUnion,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { getFirestoreDb } from './firestoreDb';
import { FREE_PEOPLE, lastMonths } from '../utils/billing.js';
import { normalizeRefs } from '../utils/citations.js';
import { normalizePageSetup } from '../utils/pageSetup.js';
import { logger } from '../utils/logger';
import { cleanPartNotes } from '../grading/grading.js';

function db() {
  const firestore = getFirestoreDb();
  if (!firestore) throw new Error('Firestore is not configured. Check VITE_FIREBASE_* in .env');
  return firestore;
}

// ——— Users ———

// No `role` here: the backend sets it as a custom claim and mirrors it (firestore.rules
// rejects a client-written role).
export async function createUserProfile({ uid, email, name, groupId, classSection }) {
  await setDoc(doc(db(), 'users', uid), {
    uid,
    email,
    name,
    classSection: classSection || '',
    groupId: groupId || null,
    createdAt: serverTimestamp(),
  });
}

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db(), 'users', uid));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

// Fetch multiple user profiles by uid (deduped). Since PEER-53 only the owner and super admins
// read a profile (firestore.rules), so for a lecturer these are skipped and the Reports view uses
// the class and name saved on each submission. Missing/denied docs are skipped. Returns a { uid: profile } map.
export async function getUsersByIds(uids = []) {
  const unique = [...new Set(uids.filter(Boolean))];
  const out = {};
  await Promise.all(
    unique.map(async (uid) => {
      try {
        const p = await getUserProfile(uid);
        if (p) out[uid] = p;
      } catch { /* skip unreadable */ }
    })
  );
  return out;
}

export async function updateUserProfile(uid, { email, classSection } = {}) {
  if (!uid) throw new Error('User ID required');
  await updateDoc(doc(db(), 'users', uid), {
    ...(email ? { email } : {}),
    // Allow setting class/section (students). undefined = leave unchanged.
    ...(classSection !== undefined ? { classSection } : {}),
    updatedAt: serverTimestamp(),
  });
  return getUserProfile(uid);
}

/** Theme and language from the profile settings (PEER-35). Only the given ones change. */
export async function updateUserPreferences(uid, { theme, language } = {}) {
  if (!uid) throw new Error('User ID required');
  await updateDoc(doc(db(), 'users', uid), {
    ...(theme ? { theme } : {}),
    ...(language ? { language } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteUserProfile(uid) {
  if (!uid) throw new Error('User ID required');
  await deleteDoc(doc(db(), 'users', uid));
}

// ——— Groups ———
// New groups are made by the backend (api.createWorkspace), which keeps the free limit.

/**
 * The fields saved with every deadline: `deadline` as entered, `deadlineAt` as a timestamp (for
 * firestore.rules and the server's deadline job) and `locked`, which that job searches on.
 */
function deadlineFields(deadline) {
  return deadline
    ? { deadline, deadlineAt: Timestamp.fromDate(new Date(deadline)), locked: false }
    : { deadline: null, deadlineAt: null };
}

export function subscribeGroupsForUser(userId, callback) {
  if (!userId) return () => {};
  const userGroups = new Map();
  const lecturerGroups = new Map();

  const emit = () => {
    const merged = Array.from(new Map([...userGroups, ...lecturerGroups]).values());
    merged.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
    callback(merged);
  };

  const memberQuery = query(collection(db(), 'groups'), where('memberIds', 'array-contains', userId));
  const lecturerQuery = query(collection(db(), 'groups'), where('lecturerIds', 'array-contains', userId));

  const userUnsub = onSnapshot(
    memberQuery,
    (snap) => {
      userGroups.clear();
      snap.docs.forEach((d) => userGroups.set(d.id, { id: d.id, ...d.data() }));
      emit();
    },
    (err) => {
      logger.error('[subscribeGroupsForUser] member query', err);
    }
  );

  const lecturerUnsub = onSnapshot(
    lecturerQuery,
    (snap) => {
      lecturerGroups.clear();
      snap.docs.forEach((d) => lecturerGroups.set(d.id, { id: d.id, ...d.data() }));
      emit();
    },
    (err) => {
      logger.error('[subscribeGroupsForUser] lecturer query', err);
    }
  );

  return () => {
    userUnsub();
    lecturerUnsub();
  };
}

export async function getGroup(groupId) {
  const snap = await getDoc(doc(db(), 'groups', groupId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export function subscribeGroup(groupId, callback) {
  return onSnapshot(doc(db(), 'groups', groupId), (snap) => {
    callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  });
}

// ——— Members / analytics ———

export async function addGroupMember(groupId, { uid, name, role }) {
  if (!groupId || !uid) return;
  const groupRef = doc(db(), 'groups', groupId);
  const groupSnap = await getDoc(groupRef);
  const data = groupSnap.exists() ? groupSnap.data() : {};
  const memberIds = data.memberIds || [];
  const lecturerIds = data.lecturerIds || [];
  if (role === 'Lecturer' || role === 'lecturer') {
    if (!lecturerIds.includes(uid)) {
      await updateDoc(groupRef, { lecturerIds: [...lecturerIds, uid] });
    }
  } else if (!memberIds.includes(uid)) {
    const most = data.maxPeople ?? FREE_PEOPLE; // firestore.rules enforces the same limit
    if (memberIds.length >= most) throw new Error(`This workspace is full: it can have ${most} students.`);
    await updateDoc(groupRef, { memberIds: [...memberIds, uid] });
  }

  const memberRef = doc(db(), 'analytics', groupId, 'members', uid);
  const memberSnap = await getDoc(memberRef);
  if (!memberSnap.exists()) {
    await setDoc(memberRef, {
      uid,
      name,
      role: role || 'Member',
      edits: 0,
      timeSpent: 0,
      taskCompletion: 0,
      difficulty: 1,
      contributions: [0, 0, 0, 0, 0, 0],
      heatmap: [0, 0, 0, 0, 0, 0, 0],
    });
  }

}

/**
 * The bell (PEER-38): the newest notifications in the user's own inbox. Only the server writes
 * them (firestore.rules); callback(list, error).
 */
export function subscribeUserNotifications(userId, callback, max = 50) {
  if (!userId) return () => {};
  const q = query(
    collection(db(), 'users', userId, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(max)
  );
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })), null),
    (err) => {
      logger.error('[subscribeUserNotifications]', err.code, err.message);
      callback([], err);
    }
  );
}

/** Mark these notifications read in one write (Firestore takes up to 500). */
export async function markUserNotificationsRead(userId, ids) {
  for (let i = 0; i < ids.length; i += 450) {
    const batch = writeBatch(db());
    ids.slice(i, i + 450).forEach((id) => batch.update(doc(db(), 'users', userId, 'notifications', id), { read: true }));
    await batch.commit();
  }
}

/**
 * The sections of a document (PEER-32), live: callback([{ id, title, parentId, order, ownerId,
 * ownerName, editorIds, status }]). Only the backend writes them (src/api: sections*).
 * onError(err) when they can't be read (for example a lecturer before a submission).
 */
export function subscribeToSections(groupId, fileId, callback, onError) {
  if (!groupId || !fileId) return () => {};
  return onSnapshot(
    collection(db(), 'groups', groupId, 'files', fileId, 'sections'),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      logger.warn('[sections] could not read:', err?.code || err);
      onError?.(err);
    }
  );
}

async function notifyInvite(groupId, uid) {
  try {
    const { sendInviteNotice } = await import('../api');
    await sendInviteNotice(groupId, uid);
  } catch (err) {
    logger.warn('[invite] notification not sent:', err?.code || err?.message);
  }
}

// PEER-53: other people's profiles are not readable in the browser, so the server finds the
// account by email (and checks its role); the member then adds them as before.
async function findPersonByEmail(groupId, email, role) {
  const { findPerson } = await import('../api');
  try {
    return await findPerson(groupId, String(email || '').trim().toLowerCase(), role);
  } catch (err) {
    if (err?.code === 'NO_ACCOUNT' && role === 'lecturer') {
      throw new Error('No account found for that email. Their college admin must invite them as a lecturer first.');
    }
    throw new Error(err?.message || 'Could not look up that email.');
  }
}

export async function inviteMemberByEmail(groupId, email) {
  const person = await findPersonByEmail(groupId, email, 'student');
  await addGroupMember(groupId, { uid: person.uid, name: person.name, role: 'Student' });
  // PEER-38: the server writes the notification, after checking both people are in the workspace.
  // The person is added either way, so a failed notice is only logged.
  await notifyInvite(groupId, person.uid);
  return { uid: person.uid, name: person.name, role: 'Student' };
}

export async function inviteLecturerByEmail(groupId, email) {
  const person = await findPersonByEmail(groupId, email, 'lecturer');
  await addGroupMember(groupId, { uid: person.uid, name: person.name, role: 'Lecturer' });
  await notifyInvite(groupId, person.uid);
  return { uid: person.uid, name: person.name, role: 'Lecturer' };
}

export async function bumpMemberActivity(groupId, uid) {
  if (!groupId || !uid) return;
  const ref = doc(db(), 'analytics', groupId, 'members', uid);
  const snap = await getDoc(ref);
  const heatmap = snap.exists() ? [...(snap.data().heatmap || [0, 0, 0, 0, 0, 0, 0])] : [0, 0, 0, 0, 0, 0, 0];
  const day = new Date().getDay();
  heatmap[day] = (heatmap[day] || 0) + 1;
  const contributions = snap.exists()
    ? [...(snap.data().contributions || [0, 0, 0, 0, 0, 0])]
    : [0, 0, 0, 0, 0, 0];
  contributions[contributions.length - 1] = (contributions[contributions.length - 1] || 0) + 1;
  await setDoc(
    ref,
    {
      heatmap,
      contributions,
    },
    { merge: true }
  );
}

// `timestamp` is when the paste happened; events queued offline (src/collab) pass their own.
export async function savePasteEvent(groupId, { fileId, userId, userName, changeType, pasteRanges, contentSnippet, timestamp = Date.now() }) {
  await addDoc(collection(db(), 'groups', groupId, 'pasteEvents'), {
    fileId,
    userId,
    userName,
    changeType,
    pasteRanges,
    // Keep enough of the pasted text to highlight the WHOLE block (was 500 → only part
    // of long pastes was stored/highlighted). 20k chars is well within Firestore limits.
    contentSnippet: (contentSnippet || '').slice(0, 20000),
    timestamp,
    createdAt: serverTimestamp(),
  });
}

export function subscribePasteEvents(groupId, fileId, callback) {
  const q = query(collection(db(), 'groups', groupId, 'pasteEvents'), where('fileId', '==', fileId));
  return onSnapshot(q, (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    callback(list);
  });
}

export function subscribeGroupMembers(groupId, callback) {
  return onSnapshot(
    collection(db(), 'analytics', groupId, 'members'),
    (snap) => { callback(snap.docs.map((d) => ({ id: d.id, uid: d.id, ...d.data() }))); },
    (err) => logger.error('[subscribeGroupMembers]', err.code, err.message)
  );
}

export async function incrementMemberMetric(groupId, uid, { edits = 0, timeSpent = 0 }) {
  if (!groupId || !uid) return;
  const ref = doc(db(), 'analytics', groupId, 'members', uid);
  const payload = {};
  if (edits) payload.edits = increment(edits);
  if (timeSpent) payload.timeSpent = increment(timeSpent);
  if (Object.keys(payload).length) {
    await setDoc(ref, payload, { merge: true });
  }
}

// ——— Activity ———

export async function addActivity(groupId, { user, action }) {
  await addDoc(collection(db(), 'groups', groupId, 'activity'), {
    user,
    action,
    timestamp: Date.now(),
    createdAt: serverTimestamp(),
  });
}

export function subscribeActivity(groupId, callback, maxItems = 12) {
  const q = query(
    collection(db(), 'groups', groupId, 'activity'),
    orderBy('timestamp', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(q, (snap) => {
    callback(
      snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }))
    );
  });
}

// ——— Workspace folders & files ———

export function subscribeWorkspace(groupId, callback) {
  const foldersRef = collection(db(), 'groups', groupId, 'folders');
  const filesRef = collection(db(), 'groups', groupId, 'files');

  let folders = [];
  let files = [];
  const emit = () => {
    const folderList = [...folders].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const folderIds = new Set(folderList.map((f) => f.id));
    // Desktop model: a file lives at ROOT when it has no folderId (or its folder is gone).
    const merged = folderList.map((folder) => ({
      ...folder,
      files: files.filter((f) => f.folderId === folder.id),
    }));
    const rootFiles = files.filter((f) => !f.folderId || !folderIds.has(f.folderId));
    // `merged` keeps the legacy folder-nested shape (folder.files) for older callers;
    // the desktop Drive uses the array's `.folders` / `.rootFiles` props below.
    merged.folders = folderList.map((folder) => ({ ...folder, files: files.filter((f) => f.folderId === folder.id) }));
    merged.rootFiles = rootFiles;
    callback(merged);
  };

  const unsubFolders = onSnapshot(
    foldersRef,
    (snap) => { folders = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
    (err) => logger.error('[subscribeWorkspace] folders:', err.code, err.message)
  );

  const unsubFiles = onSnapshot(
    filesRef,
    (snap) => { files = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
    (err) => logger.error('[subscribeWorkspace] files:', err.code, err.message)
  );

  return () => {
    unsubFolders();
    unsubFiles();
  };
}

/**
 * No-op: workspaces no longer auto-create default folders ("Project Files" / "Resources").
 * Kept so existing callers don't break; users create their own folders via the Drive UI.
 */
export async function ensureWorkspaceFolders() {
  /* intentionally does nothing */
}

/** One file of a workspace, or null (missing, or not readable for this user). */
export async function getWorkspaceFile(groupId, fileId) {
  const snap = await getDoc(doc(db(), 'groups', groupId, 'files', fileId));
  return snap.exists() ? { ...snap.data(), id: snap.id } : null;
}

export async function saveWorkspaceFile(groupId, file) {
  if (!groupId || !file?.id) throw new Error('Missing workspace or file id');
  const { id, files: _nested, ...data } = file;
  await setDoc(
    doc(db(), 'groups', groupId, 'files', id),
    {
      ...data,
      id,
      groupId,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

// Who owns a file decides who may rename or delete it (firestore.rules), so saving never
// writes those fields: a member's autosave can't undo the owner's rename or a move.
// The page setup has its own save (savePageSetup), so an old copy can't overwrite a new one.
const OWNER_FIELDS = ['name', 'ownerId', 'ownerName', 'folderId', 'pageSetup', 'sources', 'notes'];

/**
 * Persist file metadata + document body. `create: true` makes a new file owned by `userId`;
 * otherwise only the content and edit times are written.
 */
export async function persistOpenFile(groupId, userId, file, { html = '', text = '', create = false } = {}) {
  if (!groupId || !file?.id) throw new Error('Missing workspace or file id');
  const base = create
    ? { ...file, ownerId: userId || null }
    : Object.fromEntries(Object.entries(file).filter(([key]) => !OWNER_FIELDS.includes(key)));
  const payload = {
    ...base,
    content: text ?? file.content ?? '',
    contentHtml: html ?? file.contentHtml ?? '',
    lastEditedAt: Date.now(),
  };
  // Body first: once the file is marked submitted, firestore.rules makes both read-only.
  if (file.type === 'document' || html || text) {
    await saveDocumentContent({
      fileId: file.id,
      userId: userId || file.lastEditedBy || 'unknown',
      groupId,
      html: html || '',
      text: text || '',
    });
  }
  await saveWorkspaceFile(groupId, payload);
  return payload;
}

/** Paper, margins, header, footer and page numbers of a document (PEER-47, utils/pageSetup.js). */
export async function savePageSetup(groupId, fileId, setup) {
  await updateDoc(doc(db(), 'groups', groupId, 'files', fileId), { pageSetup: normalizePageSetup(setup) });
}

/**
 * One source or footnote of a document (PEER-49, utils/citations.js), or null to delete it. Each is
 * its own field, so two members adding one at the same time don't overwrite each other.
 */
export async function saveRef(groupId, fileId, kind, id, value) {
  if (!['sources', 'notes'].includes(kind) || !/^[a-z0-9]{6,20}$/.test(id)) throw new Error('Unknown source or note');
  const clean = value == null ? null : normalizeRefs({ [kind]: { [id]: value } })[kind][id];
  if (value != null && !clean) throw new Error('A source needs a title and a note needs text');
  await updateDoc(doc(db(), 'groups', groupId, 'files', fileId), { [`${kind}.${id}`]: clean ?? deleteField() });
}

export async function deleteWorkspaceFile(groupId, fileId) {
  await deleteDoc(doc(db(), 'groups', groupId, 'files', fileId));
  await deleteDoc(doc(db(), 'documents', fileId)).catch(() => {});
}

/** Create (with `ownerId`) or rename a folder. The owner is written only when given. */
export async function saveWorkspaceFolder(groupId, folder) {
  await setDoc(
    doc(db(), 'groups', groupId, 'folders', folder.id),
    {
      id: folder.id,
      name: folder.name,
      order: folder.order ?? 99,
      ...(folder.ownerId ? { ownerId: folder.ownerId } : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function deleteWorkspaceFolder(groupId, folderId) {
  await deleteDoc(doc(db(), 'groups', groupId, 'folders', folderId));
}

// ——— Document content ———

export async function saveDocumentContent({ fileId, userId, groupId, html, text }) {
  await setDoc(
    doc(db(), 'documents', fileId),
    {
      fileId,
      userId,
      groupId,
      html: html || '',
      text: text || '',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function getDocumentContent(fileId) {
  const snap = await getDoc(doc(db(), 'documents', fileId));
  return snap.exists() ? snap.data() : null;
}

// ——— Versions ———

export async function saveDocumentVersion(groupId, fileId, version) {
  await addDoc(collection(db(), 'groups', groupId, 'versions'), {
    fileId,
    ...version,
    createdAt: serverTimestamp(),
  });
}

export function subscribeFileVersions(groupId, fileId, callback) {
  const q = query(collection(db(), 'groups', groupId, 'versions'), where('fileId', '==', fileId));
  return onSnapshot(q, (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    callback(list.slice(0, 25));
  });
}

// ——— Reports & submissions ———
// Read only: the backend writes them when work is handed in (backend/src/submissions).

export async function getReportByFileId(fileId) {
  const q = query(collection(db(), 'reports'), where('fileId', '==', fileId));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
}

export function subscribeReportsByGroup(groupId, callback) {
  const q = query(collection(db(), 'reports'), where('groupId', '==', groupId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      callback(list);
    },
    (err) => logger.error('[subscribeReportsByGroup]', err.code, err.message)
  );
}

// ——— Grades ———

// Persist a lecturer's grade decision. We store BOTH the AI-suggested grade and the lecturer's
// final grade, plus a MANDATORY reason whenever the final differs from the suggestion — this is
// the fairness/accountability trail (it surfaces in the admin dashboard so over-/under-grading
// can be reviewed). `lecturerId`/`lecturerName` record who made the decision.
export async function saveGradeOverride(groupId, memberId, grade, opts = {}) {
  const { suggestedGrade = null, reason = '', lecturerId = null, lecturerName = '', partNotes = {} } = opts;
  const isOverride = suggestedGrade != null && Number(grade) !== Number(suggestedGrade);
  await setDoc(doc(db(), 'groups', groupId, 'grades', String(memberId)), {
    memberId: String(memberId),
    grade,
    suggestedGrade,
    isOverride,
    overrideReason: isOverride ? String(reason || '') : '',
    lecturerId,
    lecturerName,
    // PEER-59: a short note per rubric part (src/grading/grading.js), shown to the student with the grade.
    partNotes: cleanPartNotes(partNotes),
    updatedAt: serverTimestamp(),
  });
  // The append-only override log (firestore.rules: groups/{groupId}/overrides).
  if (isOverride) {
    await addDoc(collection(db(), 'groups', groupId, 'overrides'), {
      memberId: String(memberId),
      grade,
      suggestedGrade,
      reason: String(reason || ''),
      lecturerId,
      lecturerName,
      createdAt: serverTimestamp(),
    });
  }
}

export async function clearGradeOverride(groupId, memberId) {
  await deleteDoc(doc(db(), 'groups', groupId, 'grades', String(memberId)));
}

export function subscribeGradeOverrides(groupId, callback) {
  return onSnapshot(
    collection(db(), 'groups', groupId, 'grades'),
    (snap) => {
      const map = {};
      // Keep the plain grade value under the member key for backward compatibility, and the
      // full decision record under `__records` so callers that need the reason/audit can read it.
      const records = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        const key = data.memberId || d.id;
        map[key] = data.grade;
        records[key] = data;
      });
      Object.defineProperty(map, '__records', { value: records, enumerable: false });
      callback(map);
    },
    (err) => {
      // PEER-59: a student can't read grades before the lecturer releases them.
      if (err.code !== 'permission-denied') logger.error('[subscribeGradeOverrides]', err.code, err.message);
      const empty = {};
      Object.defineProperty(empty, '__records', { value: {}, enumerable: false });
      callback(empty);
    }
  );
}

// ——— Admin oversight (read-only; gated by role:'admin' in Firestore rules) ———

// Every group in the system. Admins use this to audit grading across all lecturers/workspaces.
export async function getAllGroups() {
  const snap = await getDocs(collection(db(), 'groups'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Every user profile. Admins use this to resolve lecturer names and student classes.
export async function getAllUsers() {
  const snap = await getDocs(collection(db(), 'users'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Read every grade decision across all of a lecturer's / the system's groups — used by the
// admin dashboard to audit grading fairness. Returns flat records with group + override info.
export async function getAllGradeDecisions(groupIds = []) {
  const out = [];
  for (const gid of groupIds) {
    try {
      const snap = await getDocs(collection(db(), 'groups', gid, 'grades'));
      snap.docs.forEach((d) => out.push({ groupId: gid, ...d.data() }));
    } catch { /* skip groups we can't read */ }
  }
  return out;
}

// ——— Inline feedback (step 4.6) ———

// A lecturer's comment anchored to submitted text: quote = { exact, prefix, suffix }
// (src/feedback/anchors.js). firestore.rules allow it only on a submitted file.
export async function addInlineFeedback(groupId, { fileId, quote, comment, lecturerId, lecturerName }) {
  await addDoc(collection(db(), 'groups', groupId, 'feedback'), {
    fileId,
    quote: { exact: quote.exact, prefix: quote.prefix || '', suffix: quote.suffix || '' },
    comment,
    lecturerId,
    lecturerName: lecturerName || '',
    createdAt: serverTimestamp(),
  });
  // PEER-57: the server tells the group (one notification per document); a comment never fails for it.
  try {
    const { sendFeedbackNotice } = await import('../api');
    await sendFeedbackNotice(groupId, fileId);
  } catch (err) {
    logger.warn('[feedback] notification not sent:', err?.code || err?.message);
  }
}

/** PEER-61: the Monday email to lecturers, on or off. Own profile only (firestore.rules). */
export async function setWeeklyDigest(uid, on) {
  await setDoc(doc(db(), 'users', uid), { weeklyDigest: on === true }, { merge: true });
}

/** PEER-57: the first-time tour for this role was seen (or skipped). Own profile only (firestore.rules). */
export async function markTourSeen(uid, role) {
  await setDoc(doc(db(), 'users', uid), { toursSeen: { [role]: true } }, { merge: true });
}

/**
 * PEER-64: the first-time demo's progress (checklistDone, editorTipsSeen, steps). Own profile only
 * (firestore.rules); only known keys are written.
 */
export async function markOnboarding(uid, patch = {}) {
  const onboarding = {};
  if (patch.checklistDone === true) onboarding.checklistDone = true;
  if (patch.editorTipsSeen === true) onboarding.editorTipsSeen = true;
  if (patch.welcomeSeen === true) onboarding.welcomeSeen = true; // PEER-71
  if (patch.markingSeen === true) onboarding.markingSeen = true;
  if (Array.isArray(patch.steps)) onboarding.steps = patch.steps.filter((s) => typeof s === 'string').slice(0, 10);
  if (!Object.keys(onboarding).length) return;
  await setDoc(doc(db(), 'users', uid), { onboarding }, { merge: true });
}

/**
 * PEER-57: a student's own counts in each workspace, for My progress:
 * { [groupId]: { metrics, tasks: { assigned, done }, pastes, grade } }. Counts only: the paste
 * events are counted on the server, never downloaded. A workspace that can't be read is left out.
 */
export async function getMyProgress(uid, groupIds = []) {
  const out = {};
  await Promise.all(
    groupIds.map(async (gid) => {
      try {
        const [metrics, tasks, pastes, grade] = await Promise.all([
          getDoc(doc(db(), 'analytics', gid, 'members', uid)),
          getDocs(query(collection(db(), 'groups', gid, 'tasks'), where('assigneeId', '==', uid))),
          getCountFromServer(query(collection(db(), 'groups', gid, 'pasteEvents'), where('userId', '==', uid))).catch(() => null),
          getDoc(doc(db(), 'groups', gid, 'grades', uid)).catch(() => null),
        ]);
        out[gid] = {
          metrics: metrics.exists() ? metrics.data() : null,
          tasks: { assigned: tasks.size, done: tasks.docs.filter((d) => d.get('done') === true).length },
          pastes: pastes ? pastes.data().count : 0,
          grade: grade?.exists() ? grade.get('grade') : null,
        };
      } catch (err) {
        logger.warn('[getMyProgress]', gid, err?.code || err?.message);
      }
    })
  );
  return out;
}

/** PEER-57: every lecturer comment in a workspace, newest first, for the student's report. */
export function subscribeGroupInlineFeedback(groupId, callback) {
  return listen(query(collection(db(), 'groups', groupId, 'feedback'), orderBy('createdAt', 'desc'), limit(200)), callback, 'subscribeGroupInlineFeedback');
}

export function subscribeInlineFeedback(groupId, fileId, callback) {
  const q = query(collection(db(), 'groups', groupId, 'feedback'), where('fileId', '==', fileId));
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => logger.error('[subscribeInlineFeedback]', err.code, err.message)
  );
}

export async function deleteInlineFeedback(groupId, feedbackId) {
  await deleteDoc(doc(db(), 'groups', groupId, 'feedback', feedbackId));
}

// ——— Comments between students, and earlier versions (PEER-50) ———

const fileCol = (groupId, fileId, name) => collection(db(), 'groups', groupId, 'files', fileId, name);

/** Every comment and reply of a document. They are written through src/api (addComment, ...). */
export function subscribeComments(groupId, fileId, callback) {
  return onSnapshot(
    fileCol(groupId, fileId, 'comments'),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => logger.error('[subscribeComments]', err.code, err.message)
  );
}

/** The latest versions of one section, newest first. */
export function subscribeSnapshots(groupId, fileId, sectionId, max, callback, onError) {
  return onSnapshot(
    query(fileCol(groupId, fileId, 'snapshots'), where('sectionId', '==', sectionId), orderBy('at', 'desc'), limit(max)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      logger.error('[subscribeSnapshots]', err.code, err.message);
      onError?.(err);
    }
  );
}

/** Keep a version (src/versions/snapshots.js makeSnapshot). One with the same content is kept once. */
export async function saveSnapshot(groupId, fileId, { id, data, images }) {
  const ref = doc(fileCol(groupId, fileId, 'snapshots'), id);
  if ((await getDoc(ref)).exists()) return;
  for (const [imageId, src] of Object.entries(images)) {
    const picture = doc(fileCol(groupId, fileId, 'snapshotImages'), imageId);
    if (!(await getDoc(picture)).exists()) await setDoc(picture, { src, by: data.by });
  }
  await setDoc(ref, { ...data, at: serverTimestamp() });
}

/** The pictures of a version: { id: src }. */
export async function getSnapshotImages(groupId, fileId, ids) {
  const snaps = await Promise.all(ids.map((id) => getDoc(doc(fileCol(groupId, fileId, 'snapshotImages'), id))));
  return Object.fromEntries(snaps.filter((s) => s.exists()).map((s) => [s.id, s.get('src')]));
}

// ——— Notifications ———

export async function markUserNotificationRead(userId, notificationId) {
  await updateDoc(doc(db(), 'users', userId, 'notifications', notificationId), { read: true });
}

export async function deleteUserNotification(userId, notificationId) {
  await deleteDoc(doc(db(), 'users', userId, 'notifications', notificationId));
}

// ——— Workspace management ———

export async function updateWorkspace(workspaceId, data) {
  await updateDoc(doc(db(), 'groups', workspaceId), {
    ...data,
    ...('deadline' in data ? deadlineFields(data.deadline) : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteWorkspace(workspaceId) {
  await deleteDoc(doc(db(), 'groups', workspaceId));
}

export async function removeMember(workspaceId, userId, role) {
  const ref = doc(db(), 'groups', workspaceId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const data = snap.data();
  if (role === 'lecturer') {
    await updateDoc(ref, { lecturerIds: (data.lecturerIds || []).filter(id => id !== userId) });
  } else {
    await updateDoc(ref, { memberIds: (data.memberIds || []).filter(id => id !== userId) });
  }
}

export async function moveFileTo(workspaceId, fileId, targetFolderId) {
  await updateDoc(doc(db(), 'groups', workspaceId, 'files', fileId), {
    folderId: targetFolderId,
    updatedAt: serverTimestamp(),
  });
}

export async function renameWorkspaceFile(workspaceId, fileId, name) {
  await updateDoc(doc(db(), 'groups', workspaceId, 'files', fileId), {
    name,
    updatedAt: serverTimestamp(),
  });
}

export async function renameWorkspaceFolder(workspaceId, folderId, name) {
  await updateDoc(doc(db(), 'groups', workspaceId, 'folders', folderId), {
    name,
    updatedAt: serverTimestamp(),
  });
}

// ——— Real-time document content ———

export function subscribeDocumentContent(fileId, callback) {
  if (!fileId) return () => {};
  return onSnapshot(doc(db(), 'documents', fileId), (snap) => {
    callback(snap.exists() ? snap.data() : null);
  });
}

// ——— Presence ———

const PRESENCE_COLORS = ['#1D9E75','#4facfe','#f093fb','#ffc107','#e74c3c','#a29bfe','#00cec9','#fd79a8'];

export async function savePresence(workspaceId, userId, { displayName, fileId, fileName }) {
  const color = PRESENCE_COLORS[userId.charCodeAt(0) % PRESENCE_COLORS.length];
  await setDoc(doc(db(), 'groups', workspaceId, 'presence', userId), {
    displayName,
    color,
    fileId,
    fileName: fileName || null,
    lastSeen: serverTimestamp(),
  }, { merge: true });
}

export function subscribePresence(workspaceId, fileId, callback) {
  if (!workspaceId) return () => {};
  return onSnapshot(collection(db(), 'groups', workspaceId, 'presence'), (snap) => {
    const now = Date.now();
    const users = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(u => u.fileId === fileId && u.lastSeen && (now - u.lastSeen.toMillis()) < 45000);
    callback(users);
  });
}

export async function removePresence(workspaceId, userId) {
  await deleteDoc(doc(db(), 'groups', workspaceId, 'presence', userId)).catch(() => {});
}

// ——— Submissions v2 (file or folder) ———

function sortSubmissionsDesc(list) {
  return [...list].sort((a, b) => {
    const ta = a.submittedAt
      ? new Date(a.submittedAt).getTime()
      : a.createdAt?.toMillis?.() ?? a.createdAt ?? 0;
    const tb = b.submittedAt
      ? new Date(b.submittedAt).getTime()
      : b.createdAt?.toMillis?.() ?? b.createdAt ?? 0;
    return tb - ta;
  });
}

export function subscribeSubmissionsForLecturer(lecturerId, callback) {
  if (!lecturerId) return () => {};
  const q = query(
    collection(db(), 'submissions'),
    where('lecturerId', '==', lecturerId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(sortSubmissionsDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
    },
    (err) => {
      logger.error('[subscribeSubmissionsForLecturer]', err.code, err.message);
      callback([]);
    }
  );
}

/** Lecturer inbox: direct assignments + all submissions in their workspaces. */
export function subscribeInboxForLecturer(lecturerId, workspaceIds = [], callback) {
  if (!lecturerId) return () => {};
  const merged = {};
  const emit = () => callback(sortSubmissionsDesc(Object.values(merged)));

  const unsubs = [];

  const qDirect = query(
    collection(db(), 'submissions'),
    where('lecturerId', '==', lecturerId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  unsubs.push(
    onSnapshot(
      qDirect,
      (snap) => {
        snap.docs.forEach((d) => {
          merged[d.id] = { id: d.id, ...d.data() };
        });
        emit();
      },
      (err) => {
        logger.error('[inbox direct]', err.code, err.message);
        if (err.code === 'failed-precondition') {
          logger.error('[inbox direct] Missing Firestore index — run: firebase deploy --only firestore:indexes', err.message);
        }
      }
    )
  );

  const uniqueWs = [...new Set(workspaceIds.filter(Boolean))].slice(0, 12);
  uniqueWs.forEach((wsId) => {
    const qWs = query(
      collection(db(), 'submissions'),
      where('workspaceId', '==', wsId),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    unsubs.push(
      onSnapshot(
        qWs,
        (snap) => {
          snap.docs.forEach((d) => {
            const data = d.data();
            if (!data.lecturerId || data.lecturerId === lecturerId) {
              merged[d.id] = { id: d.id, ...data };
            }
          });
          emit();
        },
        (err) => {
          logger.error('[inbox workspace]', wsId, err.code, err.message);
          if (err.code === 'failed-precondition') {
            logger.error('[inbox workspace] Missing Firestore index — run: firebase deploy --only firestore:indexes', err.message);
          }
        }
      )
    );
  });

  return () => unsubs.forEach((u) => u());
}

export function subscribeSubmissionsForUser(userId, callback) {
  if (!userId) return () => {};
  const q = query(
    collection(db(), 'submissions'),
    where('submittedBy', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(q, (snap) => {
    callback(sortSubmissionsDesc(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
  });
}

export async function updateSubmissionStatus(submissionId, status) {
  await updateDoc(doc(db(), 'submissions', submissionId), { status, reviewedAt: serverTimestamp() });
}

/** Lecturer-only: remove a submission from storage. */
export async function deleteSubmission(submissionId) {
  if (!submissionId) return;
  await deleteDoc(doc(db(), 'submissions', submissionId));
}

// ——— College and super admin screens (src/admin) ———
// Read-only here: every change goes through the backend billing routes (src/api), which write
// with the Admin SDK and add the audit log entry. firestore.rules allow these reads only to
// super admins, and to a college admin for their own college.

function listen(ref, callback, label) {
  return onSnapshot(
    ref,
    (snap) => callback(snap.docs ? snap.docs.map((d) => ({ id: d.id, ...d.data() })) : snap.exists() ? { id: snap.id, ...snap.data() } : null),
    (err) => {
      logger.error(`[${label}]`, err.code, err.message);
      callback(snap0(ref), err);
    }
  );
}

// An empty value of the right shape when a listener fails, so screens show their empty state.
function snap0(ref) {
  return ref.type === 'document' ? null : [];
}

export const subscribeColleges = (callback) => listen(collection(db(), 'colleges'), callback, 'subscribeColleges');
export const subscribeCollege = (collegeId, callback) => listen(doc(db(), 'colleges', collegeId), callback, 'subscribeCollege');
/** "Register my institution": one person's request, and the open ones for a super admin. */
export const subscribeCollegeRequest = (uid, callback) => listen(doc(db(), 'collegeRequests', uid), callback, 'subscribeCollegeRequest');
export const subscribePendingRequests = (callback) =>
  listen(query(collection(db(), 'collegeRequests'), where('status', '==', 'pending')), callback, 'subscribePendingRequests');
export const subscribeCollegeSeats = (collegeId, callback) =>
  listen(collection(db(), 'colleges', collegeId, 'seats'), callback, 'subscribeCollegeSeats');

/** All plans for a super admin; only the ones on sale for a college admin (rules need the filter). */
export function subscribePlans(callback, { onSale = false } = {}) {
  const ref = onSale ? query(collection(db(), 'plans'), where('hidden', '==', false)) : collection(db(), 'plans');
  return listen(ref, callback, 'subscribePlans');
}

export const subscribeSubscriptions = (callback) => listen(collection(db(), 'subscriptions'), callback, 'subscribeSubscriptions');
export const subscribeSubscription = (collegeId, callback) =>
  listen(doc(db(), 'subscriptions', collegeId), callback, 'subscribeSubscription');

/** Every payment (super admin), newest first. */
export const subscribePayments = (callback) =>
  listen(query(collection(db(), 'payments'), orderBy('submittedAt', 'desc'), limit(1000)), callback, 'subscribePayments');

/** Only the payments waiting for a check, for the badge in the menu. */
export const subscribePendingPayments = (callback) =>
  listen(query(collection(db(), 'payments'), where('status', '==', 'pending')), callback, 'subscribePendingPayments');

/**
 * Money totals added up by Firestore, so no payment is downloaded: approved payments for each of
 * the last `months` months, and what is waiting. Needs the payments indexes.
 */
export async function getPaymentTotals({ months = 6, now = Date.now() } = {}) {
  const withStatus = (status, ...more) => query(collection(db(), 'payments'), where('status', '==', status), ...more);
  const [pending, ...approved] = await Promise.all([
    getAggregateFromServer(withStatus('pending'), { count: count(), total: sum('amount') }),
    ...lastMonths({ count: months, now }).map(async ({ month, start, end }) => {
      const inMonth = withStatus(
        'approved',
        where('reviewedAt', '>=', Timestamp.fromMillis(start)),
        where('reviewedAt', '<', Timestamp.fromMillis(end))
      );
      return { month, total: (await getAggregateFromServer(inMonth, { total: sum('amount') })).data().total };
    }),
  ]);
  return { months: approved, pendingCount: pending.data().count, pendingTotal: pending.data().total };
}

/**
 * The super admin's home (PEER-36): AI checks used this calendar month across every college (one
 * small read per college) and how many accounts there are (counted by Firestore).
 */
export async function getPlatformMonth(collegeIds = [], { now = Date.now() } = {}) {
  const key = new Date(now).toISOString().slice(0, 7);
  const [usage, users] = await Promise.all([
    Promise.all(collegeIds.map((id) => getDoc(doc(db(), 'usage', id, 'months', key)).then((s) => (s.exists() ? Number(s.get('checks')) || 0 : 0)))),
    getAggregateFromServer(collection(db(), 'users'), { count: count() }),
  ]);
  return { month: key, checks: usage.reduce((a, b) => a + b, 0), accounts: users.data().count };
}

/** Every payment, newest first, read once for the Reports screen (PEER-51) and its CSV. */
export async function getAllPayments() {
  const snap = await getDocs(query(collection(db(), 'payments'), orderBy('submittedAt', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** One college's payments (college admin); sorted by the caller. */
export const subscribeCollegePayments = (collegeId, callback) =>
  listen(query(collection(db(), 'payments'), where('collegeId', '==', collegeId)), callback, 'subscribeCollegePayments');

export const subscribePaymentSettings = (callback) =>
  listen(doc(db(), 'paymentSettings', 'current'), callback, 'subscribePaymentSettings');

/** The audit log, newest first (super admin). */
export const subscribeAuditLog = (callback, max = 500, { start = null, end = null } = {}) =>
  listen(
    query(
      collection(db(), 'auditLog'),
      ...(start != null ? [where('at', '>=', Timestamp.fromMillis(start))] : []),
      ...(end != null ? [where('at', '<', Timestamp.fromMillis(end))] : []),
      orderBy('at', 'desc'),
      limit(max)
    ),
    callback,
    'subscribeAuditLog'
  );

/** PEER-54: the latest feedback, newest first (super admin; firestore.rules). */
export const subscribeFeedback = (callback, max = 300) =>
  listen(query(collection(db(), 'feedback'), orderBy('createdAt', 'desc'), limit(max)), callback, 'subscribeFeedback');

// ——— PEER-56: the Users screen reads accounts in pages instead of all of them live ———
// Only queries that need no composite index: by id, by one field's value or one field's range.
const usersCol = () => collection(db(), 'users');
const asUsers = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

/** The next `size` accounts after the uid `after` (in uid order). */
export async function getUsersPage({ after = null, size = 100 } = {}) {
  const snap = await getDocs(query(usersCol(), orderBy(documentId()), ...(after ? [startAfter(after)] : []), limit(size)));
  return { users: asUsers(snap), last: snap.docs.at(-1)?.id ?? null, done: snap.size < size };
}

/** Every account of one institution. */
export const getUsersOfCollege = async (collegeId) => asUsers(await getDocs(query(usersCol(), where('collegeId', '==', collegeId))));

/** Every lecturer (for choosing who takes over a lecturer's classes). */
export const getAllLecturers = async () => asUsers(await getDocs(query(usersCol(), where('role', '==', 'lecturer'))));

/** One account again, after a change; null when it is gone. */
export async function getUserById(uid) {
  const snap = await getDoc(doc(db(), 'users', uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** How many accounts there are (counted by Firestore, one read). */
export const countUsers = async () => (await getAggregateFromServer(usersCol(), { count: count() })).data().count;

/**
 * Accounts whose email or name starts with `text` (at most 50 each). Emails are saved in lower
 * case; names as typed, so the name is tried as typed and with a capital first letter.
 */
export async function searchUsers(text) {
  const q = String(text || '').trim();
  if (q.length < 2) return [];
  const prefix = (field, value) => getDocs(query(usersCol(), where(field, '>=', value), where(field, '<=', `${value}\uf8ff`), limit(50)));
  const names = [...new Set([q, q[0].toUpperCase() + q.slice(1)])];
  const snaps = await Promise.all([prefix('email', q.toLowerCase()), ...names.map((n) => prefix('name', n))]);
  const byId = new Map();
  snaps.forEach((s) => asUsers(s).forEach((u) => byId.set(u.id, u)));
  return [...byId.values()];
}

export const subscribeAllUsers = (callback) => listen(collection(db(), 'users'), callback, 'subscribeAllUsers');

// ——— Tasks (PEER-43) ———
// groups/{g}/tasks/{id}. Members add and edit them while the workspace is open; only the person
// a task is given to marks it done, at the server's time (firestore.rules). See utils/tasks.js.

export function subscribeTasks(groupId, callback, onError) {
  return onSnapshot(
    collection(db(), 'groups', groupId, 'tasks'),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => {
      logger.error('[subscribeTasks]', err.code, err.message);
      onError?.(err);
    }
  );
}

export async function addTask(groupId, { title, assigneeId, assigneeName, user }) {
  return addDoc(collection(db(), 'groups', groupId, 'tasks'), {
    title,
    assigneeId,
    assigneeName: assigneeName || '',
    createdBy: user.uid,
    createdByName: user.name || '',
    createdAt: serverTimestamp(),
    done: false,
    doneAt: null,
    doneBy: null,
  });
}

export async function editTask(groupId, taskId, { title, assigneeId, assigneeName }) {
  return updateDoc(doc(db(), 'groups', groupId, 'tasks', taskId), { title, assigneeId, assigneeName: assigneeName || '' });
}

export async function setTaskDone(groupId, taskId, uid, done) {
  return updateDoc(doc(db(), 'groups', groupId, 'tasks', taskId), done
    ? { done: true, doneAt: serverTimestamp(), doneBy: uid }
    : { done: false, doneAt: null, doneBy: null });
}

export async function deleteTask(groupId, taskId) {
  return deleteDoc(doc(db(), 'groups', groupId, 'tasks', taskId));
}

// ——— Push tokens (PEER-43) ———
// users/{uid}/fcmTokens/{token}: this device's push token; only its owner reads or writes it.

export async function saveFcmToken(uid, token) {
  await setDoc(doc(db(), 'users', uid, 'fcmTokens', token), {
    token,
    createdAt: serverTimestamp(),
    device: String(globalThis.navigator?.userAgent || '').slice(0, 200),
  });
}

export async function deleteFcmToken(uid, token) {
  await deleteDoc(doc(db(), 'users', uid, 'fcmTokens', token));
}
