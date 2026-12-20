import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';

const projectId = 'demo-peerlytics';
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
let testEnvironment;

before(async () => {
  testEnvironment = await initializeTestEnvironment({ projectId, firestore: { rules } });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'groups/group-1'), {
      memberIds: ['student-1'],
      lecturerIds: ['lecturer-1'],
      submittedToLecturers: [],
    });
    await setDoc(doc(db, 'users/lecturer-1'), { role: 'lecturer' });
    await setDoc(doc(db, 'groups/group-1/files/file-1'), { name: 'draft' });
    await setDoc(doc(db, 'groups/group-1/versions/version-1'), { body: 'snapshot' });
  });
});

after(async () => {
  await testEnvironment?.cleanup();
});

test('allows a student member to read workspace files', async () => {
  const db = testEnvironment.authenticatedContext('student-1').firestore();
  await assertSucceeds(getDoc(doc(db, 'groups/group-1/files/file-1')));
});

test('denies an unrelated user access to workspace files', async () => {
  const db = testEnvironment.authenticatedContext('outsider').firestore();
  await assertFails(getDoc(doc(db, 'groups/group-1/files/file-1')));
});

test('allows a lecturer to read workspace files only after submission unlock', async () => {
  const db = testEnvironment.authenticatedContext('lecturer-1').firestore();
  await assertFails(getDoc(doc(db, 'groups/group-1/files/file-1')));

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'groups/group-1'), {
      memberIds: ['student-1'],
      lecturerIds: ['lecturer-1'],
      submittedToLecturers: ['lecturer-1'],
    });
  });

  await assertSucceeds(getDoc(doc(db, 'groups/group-1/files/file-1')));
});

// ——— Server deadline lock (step 1.6) ———

async function seedLockedGroup(locked) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const path of ['groups/lock-g/files/f2', 'documents/lock-new', 'groups/lock-g/versions/v9',
      'groups/lock-g/pasteEvents/p9', 'reports/late-r', 'submissions/late-s']) {
      await deleteDoc(doc(db, path));
    }
    await setDoc(doc(db, 'groups/lock-g'), {
      name: 'Lock test',
      memberIds: ['lock-stu'],
      lecturerIds: [],
      submittedToLecturers: [],
      deadline: '2026-10-20T18:00:00.000Z',
      ...(locked ? { locked: true, lockedBy: 'deadline' } : {}),
    });
    await setDoc(doc(db, 'groups/lock-g/files/f1'), { name: 'Report', submitted: false });
    await setDoc(doc(db, 'groups/lock-g/folders/d1'), { name: 'Folder' });
    await setDoc(doc(db, 'documents/lock-f1'), { fileId: 'lock-f1', groupId: 'lock-g', text: 'draft' });
  });
}

// setDoc with merge on an existing document is an update for the rules.
const update = (ref, data) => setDoc(ref, data, { merge: true });
const lockStudentDb = () => testEnvironment.authenticatedContext('lock-stu').firestore();

// Every write the locked tests deny is allowed here on the same unlocked group, so the lock
// flag is the only reason for those denials.
test('a member can edit workspace content before the lock', async () => {
  await seedLockedGroup(false);
  const db = lockStudentDb();
  await assertSucceeds(update(doc(db, 'groups/lock-g/files/f1'), { name: 'Report v2' }));
  await assertSucceeds(setDoc(doc(db, 'groups/lock-g/files/f2'), { name: 'new file', ownerId: 'lock-stu' }));
  await assertSucceeds(update(doc(db, 'groups/lock-g/folders/d1'), { name: 'renamed' }));
  await assertSucceeds(update(doc(db, 'documents/lock-f1'), { text: 'draft 2' }));
  await assertSucceeds(setDoc(doc(db, 'documents/lock-new'), { fileId: 'lock-new', groupId: 'lock-g', text: 'x' }));
  await assertSucceeds(setDoc(doc(db, 'groups/lock-g/versions/v9'), { fileId: 'f1', content: 'x' }));
  await assertSucceeds(setDoc(doc(db, 'groups/lock-g/pasteEvents/p9'), { fileId: 'f1', userId: 'lock-stu' }));
  await assertSucceeds(deleteDoc(doc(db, 'groups/lock-g/files/f1')));
});

test('a locked workspace is read-only: files, folders, documents, versions, paste events', async () => {
  await seedLockedGroup(true);
  const db = lockStudentDb();
  await assertSucceeds(getDoc(doc(db, 'groups/lock-g/files/f1')));
  await assertSucceeds(getDoc(doc(db, 'documents/lock-f1')));
  await assertFails(update(doc(db, 'groups/lock-g/files/f1'), { name: 'late edit' }));
  await assertFails(setDoc(doc(db, 'groups/lock-g/files/f2'), { name: 'new file', ownerId: 'lock-stu' }));
  await assertFails(deleteDoc(doc(db, 'groups/lock-g/files/f1')));
  await assertFails(update(doc(db, 'groups/lock-g/folders/d1'), { name: 'renamed' }));
  await assertFails(update(doc(db, 'documents/lock-f1'), { text: 'late edit' }));
  await assertFails(setDoc(doc(db, 'documents/lock-new'), { fileId: 'lock-new', groupId: 'lock-g', text: 'x' }));
  await assertFails(setDoc(doc(db, 'groups/lock-g/versions/v9'), { fileId: 'f1', content: 'x' }));
  await assertFails(setDoc(doc(db, 'groups/lock-g/pasteEvents/p9'), { fileId: 'f1', userId: 'lock-stu' }));
});

test('no client hands work in: reports and submissions come from the backend only', async () => {
  await seedLockedGroup(false);
  await testEnvironment.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'submissions/mine'), { workspaceId: 'lock-g', submittedBy: 'lock-stu', lecturerId: 'lock-lec', status: 'submitted' }));
  const db = lockStudentDb();
  await assertFails(setDoc(doc(db, 'reports/late-r'), { groupId: 'lock-g', userId: 'lock-stu' }));
  await assertFails(setDoc(doc(db, 'submissions/late-s'), { workspaceId: 'lock-g', submittedBy: 'lock-stu', status: 'submitted' }));
  await assertFails(update(doc(db, 'submissions/mine'), { documentContent: { text: 'better' } }));
  for (const fields of [{ submission: { status: 'done' } }, { recheck: null }, { submittedToLecturers: ['lock-lec'] }]) {
    await assertFails(update(doc(db, 'groups/lock-g'), fields));
  }
  // The lecturer marks it as reviewed, and changes nothing else.
  const lecturerDb = testEnvironment.authenticatedContext('lock-lec', { role: 'lecturer' }).firestore();
  await assertSucceeds(update(doc(lecturerDb, 'submissions/mine'), { status: 'reviewed', reviewedAt: serverTimestamp() }));
  await assertFails(update(doc(lecturerDb, 'submissions/mine'), { documentContent: { text: 'other' } }));
});

test('members cannot unlock a group or set the lock, claim or extension fields', async () => {
  await seedLockedGroup(true);
  const db = lockStudentDb();
  await assertFails(update(doc(db, 'groups/lock-g'), { locked: false }));
  await assertFails(update(doc(db, 'groups/lock-g'), { lockedAt: null }));
  await assertFails(update(doc(db, 'groups/lock-g'), { autoSubmit: { status: 'done' } }));
  await assertFails(update(doc(db, 'groups/lock-g'), { extendedDeadline: '2026-12-01T00:00:00Z' }));

  await seedLockedGroup(false);
  await assertFails(update(doc(db, 'groups/lock-g'), { locked: true }));
  await assertFails(update(doc(db, 'groups/lock-g'), { extendedDeadline: '2026-12-01T00:00:00Z' }));
  await assertSucceeds(update(doc(db, 'groups/lock-g'), { name: 'Renamed' }));
});

test('prevents deletion of immutable workspace versions', async () => {
  const db = testEnvironment.authenticatedContext('student-1').firestore();
  await assertFails(deleteDoc(doc(db, 'groups/group-1/versions/version-1')));
});

// ——— users/{uid}.role is written only by the backend (step 1.2) ———

async function seedUser(uid, data) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `users/${uid}`), data);
  });
}

test('allows a user to create their own profile without a role', async () => {
  const db = testEnvironment.authenticatedContext('new-user').firestore();
  await assertSucceeds(setDoc(doc(db, 'users/new-user'), { uid: 'new-user', name: 'New', classSection: '' }));
});

test('denies creating your own profile with any role', async () => {
  for (const role of ['student', 'lecturer', 'admin', 'superAdmin', 'collegeAdmin']) {
    const uid = `picker-${role}`;
    const db = testEnvironment.authenticatedContext(uid).firestore();
    await assertFails(setDoc(doc(db, `users/${uid}`), { uid, name: 'X', role }));
  }
});

test('denies creating a profile for someone else', async () => {
  const db = testEnvironment.authenticatedContext('student-1').firestore();
  await assertFails(setDoc(doc(db, 'users/someone-else'), { uid: 'someone-else', name: 'X' }));
});

test('denies changing or removing your own role', async () => {
  await seedUser('student-2', { uid: 'student-2', name: 'S', role: 'student' });
  const db = testEnvironment.authenticatedContext('student-2').firestore();
  for (const role of ['lecturer', 'admin', 'superAdmin', 'collegeAdmin']) {
    await assertFails(updateDoc(doc(db, 'users/student-2'), { role }));
  }
  await assertFails(updateDoc(doc(db, 'users/student-2'), { role: deleteField() }));
  await assertFails(setDoc(doc(db, 'users/student-2'), { uid: 'student-2', name: 'S' }));
});

test('allows updating your own profile fields other than role', async () => {
  await seedUser('student-3', { uid: 'student-3', name: 'S', role: 'student', classSection: '' });
  const db = testEnvironment.authenticatedContext('student-3').firestore();
  await assertSucceeds(updateDoc(doc(db, 'users/student-3'), { classSection: 'CS Year 2' }));
  // PEER-45: names change through the server, which keeps the 30 days.
  await assertFails(updateDoc(doc(db, 'users/student-3'), { name: 'Renamed' }));
  await assertFails(updateDoc(doc(db, 'users/student-3'), { nameChangedAt: null }));
});

// PEER-42: deleting an account goes through POST /api/account/delete (fresh sign-in, hand-over,
// class count), never a client delete, not even of your own profile or someone else's.
test('denies deleting any profile from the browser, your own included', async () => {
  await seedUser('student-5', { uid: 'student-5', name: 'S', role: 'student' });
  await assertFails(deleteDoc(doc(testEnvironment.authenticatedContext('student-5').firestore(), 'users/student-5')));
  await assertFails(deleteDoc(doc(testEnvironment.authenticatedContext('lecturer-1').firestore(), 'users/student-5')));
});

test('denies setting the role of another user', async () => {
  await seedUser('student-4', { uid: 'student-4', name: 'S', role: 'student', groupId: null });
  const db = testEnvironment.authenticatedContext('student-1').firestore();
  await assertFails(updateDoc(doc(db, 'users/student-4'), { role: 'lecturer' }));
  await assertFails(updateDoc(doc(db, 'users/student-4'), { role: 'lecturer', groupId: 'group-1' }));
});

// PEER-54: feedback is written by the server and read only by super admins.
test('only super admins read feedback, and nobody writes it from the browser', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'feedback/f1'), { uid: 'student-1', message: 'Hi' }));
  const as = (uid, token) => testEnvironment.authenticatedContext(uid, token).firestore();
  await assertSucceeds(getDoc(doc(as('boss', { role: 'superAdmin' }), 'feedback/f1')));
  await assertFails(getDoc(doc(as('student-1'), 'feedback/f1')));
  await assertFails(getDoc(doc(as('ca', { role: 'collegeAdmin', collegeId: 'c1' }), 'feedback/f1')));
  await assertFails(setDoc(doc(as('student-1'), 'feedback/f2'), { uid: 'student-1', message: 'Hi' }));
  await assertFails(updateDoc(doc(as('boss', { role: 'superAdmin' }), 'feedback/f1'), { status: 'done' }));
});

// PEER-53: names and emails are private: a profile is read by its owner and super admins only.
test('only the person and super admins read a profile; nobody lists them all', async () => {
  await seedUser('priv-stu', { uid: 'priv-stu', name: 'Private', email: 'p@x.bt', role: 'student' });
  const as = (uid, token) => (token ? testEnvironment.authenticatedContext(uid, token) : testEnvironment.authenticatedContext(uid)).firestore();
  await assertSucceeds(getDoc(doc(as('priv-stu'), 'users/priv-stu')));
  await assertSucceeds(getDoc(doc(as('boss', { role: 'superAdmin' }), 'users/priv-stu')));
  await assertFails(getDoc(doc(as('student-1'), 'users/priv-stu')));
  await assertFails(getDoc(doc(as('lecturer-1'), 'users/priv-stu')));
  await assertFails(getDoc(doc(as('ca', { role: 'collegeAdmin', collegeId: 'c1' }), 'users/priv-stu')));
  await assertFails(getDocs(query(collection(as('student-1'), 'users'), where('email', '==', 'p@x.bt'))));
  await assertFails(getDoc(doc(testEnvironment.unauthenticatedContext().firestore(), 'users/priv-stu')));
});

test('nobody sets another person\'s groupId any more', async () => {
  await seedUser('student-6', { uid: 'student-6', name: 'S', role: 'student', groupId: null });
  await assertFails(updateDoc(doc(testEnvironment.authenticatedContext('student-1').firestore(), 'users/student-6'), { groupId: 'group-1' }));
});

test('gives the superAdmin mirror the same read-only oversight as the legacy admin role', async () => {
  await seedUser('super-1', { uid: 'super-1', role: 'superAdmin' });
  await seedUser('legacy-admin', { uid: 'legacy-admin', role: 'admin' });
  for (const uid of ['super-1', 'legacy-admin']) {
    const db = testEnvironment.authenticatedContext(uid).firestore();
    await assertSucceeds(getDoc(doc(db, 'groups/group-1')));
  }
  const outsider = testEnvironment.authenticatedContext('outsider').firestore();
  await assertFails(getDoc(doc(outsider, 'groups/group-1')));
});

// ——— Step 1.8: membership, lecturer unlock, read-only submissions, create-once results ———

const ACC_CREATED = [
  'groups/acc-g/files/acc-new', 'groups/acc-g/versions/acc-v2', 'groups/acc-g/presence/acc-stu',
  'groups/acc-g/presence/acc-out', 'groups/acc-g/overrides/o1', 'groups/acc-g/grades/acc-stu',
  'groups/acc-new-g', 'reports/acc-r2', 'users/acc-stu/fcmTokens/tok-1', 'users/acc-stu/fcmTokens/tok-2',
];

async function seedAccess({ unlocked = false } = {}) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const path of ACC_CREATED) await deleteDoc(doc(db, path));
    await setDoc(doc(db, 'groups/acc-g'), {
      name: 'Access test',
      memberIds: ['acc-stu', 'acc-stu2'],
      lecturerIds: ['acc-lec'],
      submittedToLecturers: unlocked ? ['acc-lec'] : [],
    });
    await setDoc(doc(db, 'groups/acc-g/files/acc-open'), { name: 'Draft', submitted: false });
    await setDoc(doc(db, 'groups/acc-g/files/acc-done'), { name: 'Final', submitted: true });
    await setDoc(doc(db, 'documents/acc-open'), { fileId: 'acc-open', groupId: 'acc-g', text: 'draft' });
    await setDoc(doc(db, 'documents/acc-done'), { fileId: 'acc-done', groupId: 'acc-g', text: 'final' });
    await setDoc(doc(db, 'groups/acc-g/versions/acc-v1'), { fileId: 'acc-open', content: 'v1' });
    await setDoc(doc(db, 'groups/acc-g/pasteEvents/acc-p1'), { fileId: 'acc-open', userId: 'acc-stu' });
    await setDoc(doc(db, 'reports/acc-r1'), { groupId: 'acc-g', userId: 'acc-stu', scores: {} });
  });
}

// Roles come from the custom claim (docs/auth-contract.md); no users/{uid} doc is seeded here.
const as = (uid, role) => testEnvironment.authenticatedContext(uid, role ? { role } : {}).firestore();
const student = () => as('acc-stu', 'student');
const lecturer = () => as('acc-lec', 'lecturer');
const outsider = () => as('acc-out', 'student');
const ACC_CONTENT = ['groups/acc-g/files/acc-open', 'documents/acc-open', 'groups/acc-g/versions/acc-v1',
  'groups/acc-g/pasteEvents/acc-p1', 'reports/acc-r1'];

test('roles come from the custom claim; the claim wins over the profile mirror', async () => {
  await seedAccess();
  // A lecturer claim in memberIds still can't read content before submission.
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'groups/acc-g'), { memberIds: ['acc-stu', 'acc-stu2', 'claim-lec'] });
  });
  await assertFails(getDoc(doc(as('claim-lec', 'lecturer'), 'groups/acc-g/files/acc-open')));
  // A student claim reads even though an old profile says lecturer.
  await seedUser('acc-stu2', { uid: 'acc-stu2', role: 'lecturer' });
  await assertSucceeds(getDoc(doc(as('acc-stu2', 'student'), 'groups/acc-g/files/acc-open')));
  // No claim yet: the mirror still decides (pre-migration accounts).
  await assertFails(getDoc(doc(as('acc-stu2'), 'groups/acc-g/files/acc-open')));
});

test('only members read or write a workspace', async () => {
  await seedAccess();
  const db = outsider();
  await assertFails(getDoc(doc(db, 'groups/acc-g')));
  await assertFails(update(doc(db, 'groups/acc-g'), { name: 'hijacked' }));
  await assertFails(deleteDoc(doc(db, 'groups/acc-g')));
  for (const path of ACC_CONTENT) await assertFails(getDoc(doc(db, path)));
  await assertFails(setDoc(doc(db, 'groups/acc-g/files/acc-new'), { name: 'x' }));
  await assertFails(update(doc(db, 'documents/acc-open'), { text: 'x' }));
  await assertFails(setDoc(doc(db, 'groups/acc-g/versions/acc-v2'), { fileId: 'acc-open' }));
  await assertFails(setDoc(doc(db, 'groups/acc-g/presence/acc-out'), { online: true }));

  const member = student();
  await assertSucceeds(getDoc(doc(member, 'groups/acc-g')));
  for (const path of ACC_CONTENT) await assertSucceeds(getDoc(doc(member, path)));
  await assertSucceeds(setDoc(doc(member, 'groups/acc-g/files/acc-new'), { name: 'x', submitted: false, ownerId: 'acc-stu' }));
  await assertSucceeds(setDoc(doc(member, 'groups/acc-g/presence/acc-stu'), { online: true }));
});

test('clients never create a workspace: the backend does, and keeps the free limit', async () => {
  await seedAccess();
  const base = { name: 'New', memberIds: ['acc-stu'], lecturerIds: [], submittedToLecturers: [] };
  await assertFails(setDoc(doc(student(), 'groups/acc-new-g'), base));
  await assertFails(setDoc(doc(lecturer(), 'groups/acc-new-g'), { ...base, memberIds: [], lecturerIds: ['acc-lec'] }));
});

test('a free workspace stops at 5 students, and the limit is the server\'s', async () => {
  await seedAccess();
  const people = (n) => ['acc-stu', ...Array.from({ length: n - 1 }, (_, i) => `p${i}`)];
  const ref = doc(student(), 'groups/acc-g');
  await assertSucceeds(update(ref, { memberIds: people(5) }));
  await assertFails(update(ref, { memberIds: people(6) }));
  await assertFails(update(ref, { maxPeople: 50 }));
  await assertFails(update(ref, { ownerId: 'acc-stu' }));
  await testEnvironment.withSecurityRulesDisabled((context) => updateDoc(doc(context.firestore(), 'groups/acc-g'), { maxPeople: 10, memberIds: people(12) }));
  await assertSucceeds(update(ref, { memberIds: people(11) })); // over the limit, but shrinking
  await assertFails(update(ref, { memberIds: people(12) }));
});

test('nobody unlocks a workspace for a lecturer from the browser', async () => {
  await seedAccess();
  // The old hole: any signed-in user adding themselves as a lecturer of any group.
  await assertFails(update(doc(as('acc-out', 'lecturer'), 'groups/acc-g'), {
    lecturerIds: arrayUnion('acc-out'), submittedToLecturers: arrayUnion('acc-out'),
  }));
  await assertFails(update(doc(as('acc-out', 'lecturer'), 'groups/acc-g'), { lecturerIds: arrayUnion('acc-out') }));
  await assertFails(update(doc(lecturer(), 'groups/acc-g'), { submittedToLecturers: arrayUnion('acc-lec') }));
  await assertFails(update(doc(student(), 'groups/acc-g'), { submittedToLecturers: arrayUnion('acc-lec') }));
  await seedAccess({ unlocked: true });
  await assertFails(update(doc(student(), 'groups/acc-g'), { submittedToLecturers: arrayRemove('acc-lec') }));
  await assertFails(update(doc(student(), 'groups/acc-g'), { submittedToLecturers: [] }));
});

test('a lecturer reads workspace content and results only after submission, and never writes content', async () => {
  await seedAccess();
  let db = lecturer();
  await assertSucceeds(getDoc(doc(db, 'groups/acc-g')));
  for (const path of ACC_CONTENT) await assertFails(getDoc(doc(db, path)));

  await seedAccess({ unlocked: true });
  db = lecturer();
  for (const path of ACC_CONTENT) await assertSucceeds(getDoc(doc(db, path)));
  await assertFails(update(doc(db, 'groups/acc-g/files/acc-open'), { name: 'lecturer edit' }));
  await assertFails(update(doc(db, 'documents/acc-open'), { text: 'lecturer edit' }));
  await assertFails(setDoc(doc(db, 'groups/acc-g/versions/acc-v2'), { fileId: 'acc-open' }));
});

test('a submitted file and its document are read-only, and only the backend marks it', async () => {
  await seedAccess();
  const db = student();
  await assertSucceeds(getDoc(doc(db, 'documents/acc-done')));
  await assertFails(update(doc(db, 'groups/acc-g/files/acc-done'), { name: 'renamed' }));
  await assertFails(update(doc(db, 'groups/acc-g/files/acc-done'), { submitted: false }));
  await assertFails(deleteDoc(doc(db, 'groups/acc-g/files/acc-done')));
  await assertFails(update(doc(db, 'documents/acc-done'), { text: 'after submit' }));
  await assertFails(deleteDoc(doc(db, 'documents/acc-done')));
  await assertSucceeds(update(doc(db, 'documents/acc-open'), { text: 'final text' }));
  await assertFails(update(doc(db, 'groups/acc-g/files/acc-open'), { submitted: true }));
  await assertFails(setDoc(doc(db, 'groups/acc-g/files/acc-new'), { name: 'x', submitted: true }));
});

test('a document body cannot be moved to another group', async () => {
  await seedAccess();
  await assertFails(update(doc(student(), 'documents/acc-open'), { groupId: 'lock-g' }));
});

test('version history is append-only', async () => {
  await seedAccess();
  const db = student();
  await assertSucceeds(setDoc(doc(db, 'groups/acc-g/versions/acc-v2'), { fileId: 'acc-open', content: 'v2' }));
  await assertFails(update(doc(db, 'groups/acc-g/versions/acc-v1'), { content: 'rewritten' }));
  await assertFails(deleteDoc(doc(db, 'groups/acc-g/versions/acc-v1')));
});

test('analysis results (reports) are never written by a client', async () => {
  await seedAccess({ unlocked: true });
  const db = student();
  await assertFails(setDoc(doc(db, 'reports/acc-r2'), { groupId: 'acc-g', userId: 'acc-stu2' }));
  await assertFails(setDoc(doc(db, 'reports/acc-r2'), { groupId: 'acc-g', userId: 'acc-stu' }));
  await assertFails(update(doc(db, 'reports/acc-r1'), { suggestedGrade: 10 }));
  await assertFails(deleteDoc(doc(db, 'reports/acc-r1')));
  await assertFails(update(doc(lecturer(), 'reports/acc-r1'), { suggestedGrade: 1 }));
  await assertFails(deleteDoc(doc(lecturer(), 'reports/acc-r1')));
});

test('overrides are a separate append-only log: who, when and why', async () => {
  const override = (extra = {}) => ({
    memberId: 'acc-stu', grade: 6, suggestedGrade: 8, reason: 'Late section', lecturerId: 'acc-lec',
    lecturerName: 'Dr L', createdAt: serverTimestamp(), ...extra,
  });
  await seedAccess();
  await assertFails(setDoc(doc(lecturer(), 'groups/acc-g/overrides/o1'), override())); // before submission

  await seedAccess({ unlocked: true });
  const db = lecturer();
  await assertFails(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override({ reason: '  ' })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override({ lecturerId: 'someone-else' })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override({ grade: 11 })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override({ createdAt: Timestamp.fromMillis(0) })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override({ extra: 'field' })));
  await assertFails(setDoc(doc(student(), 'groups/acc-g/overrides/o1'), override({ lecturerId: 'acc-stu' })));
  await assertSucceeds(setDoc(doc(db, 'groups/acc-g/overrides/o1'), override()));
  await assertFails(update(doc(db, 'groups/acc-g/overrides/o1'), { reason: 'changed my mind' }));
  await assertFails(deleteDoc(doc(db, 'groups/acc-g/overrides/o1')));
  await assertSucceeds(getDoc(doc(student(), 'groups/acc-g/overrides/o1')));
  await assertFails(getDoc(doc(outsider(), 'groups/acc-g/overrides/o1')));
});

test('a grade records the lecturer who set it', async () => {
  await seedAccess({ unlocked: true });
  const grade = { memberId: 'acc-stu', grade: 7, suggestedGrade: 7, isOverride: false, overrideReason: '' };
  await assertFails(setDoc(doc(lecturer(), 'groups/acc-g/grades/acc-stu'), { ...grade, lecturerId: 'someone-else' }));
  await assertSucceeds(setDoc(doc(lecturer(), 'groups/acc-g/grades/acc-stu'), { ...grade, lecturerId: 'acc-lec' }));
  await assertFails(setDoc(doc(student(), 'groups/acc-g/grades/acc-stu'), { ...grade, lecturerId: 'acc-stu' }));
});

test('PEER-59: students read grades and overrides only once they are released', async () => {
  await seedAccess({ unlocked: true });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'groups/acc-g/grades/acc-stu'), { grade: 7, lecturerId: 'acc-lec' });
    await setDoc(doc(db, 'groups/acc-g/overrides/o-rel'), { grade: 7, lecturerId: 'acc-lec' });
    await updateDoc(doc(db, 'groups/acc-g'), { gradesReleased: false });
  });
  for (const path of ['groups/acc-g/grades/acc-stu', 'groups/acc-g/overrides/o-rel']) {
    await assertFails(getDoc(doc(student(), path)));
    await assertSucceeds(getDoc(doc(lecturer(), path)));
  }
  // Nobody releases them from the browser, nor hides them again.
  await assertFails(updateDoc(doc(student(), 'groups/acc-g'), { gradesReleased: true }));
  await assertFails(updateDoc(doc(lecturer(), 'groups/acc-g'), { gradesReleased: true }));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'groups/acc-g'), { gradesReleased: true });
  });
  await assertFails(updateDoc(doc(lecturer(), 'groups/acc-g'), { gradesReleased: false }));
  // PEER-65: anonymous marking changes only through the server (the assignment), never from a browser.
  await assertFails(updateDoc(doc(lecturer(), 'groups/acc-g'), { anonymousMarking: false }));
  await assertFails(updateDoc(doc(student(), 'groups/acc-g'), { anonymousMarking: false }));
  await assertSucceeds(getDoc(doc(student(), 'groups/acc-g/grades/acc-stu')));
  await assertSucceeds(getDoc(doc(student(), 'groups/acc-g/overrides/o-rel')));
});

test('PEER-61: a lecturer turns their own weekly email off, nobody else\'s', async () => {
  await seedAccess();
  await assertSucceeds(setDoc(doc(lecturer(), 'users/acc-lec'), { weeklyDigest: false }, { merge: true }));
  await assertFails(setDoc(doc(lecturer(), 'users/acc-stu'), { weeklyDigest: false }, { merge: true }));
});

test('PEER-64: people save their own first-time demo progress, nobody else\'s', async () => {
  await seedAccess();
  const onboarding = { checklistDone: true, editorTipsSeen: true, steps: ['class'] };
  await assertSucceeds(setDoc(doc(student(), 'users/acc-stu'), { onboarding }, { merge: true }));
  await assertFails(setDoc(doc(student(), 'users/acc-lec'), { onboarding }, { merge: true }));
});

test('users read and write only their own fcmTokens', async () => {
  await seedAccess();
  const token = { platform: 'web', createdAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(student(), 'users/acc-stu/fcmTokens/tok-1'), token));
  await assertSucceeds(getDoc(doc(student(), 'users/acc-stu/fcmTokens/tok-1')));
  await assertFails(setDoc(doc(outsider(), 'users/acc-stu/fcmTokens/tok-2'), token));
  await assertFails(getDoc(doc(lecturer(), 'users/acc-stu/fcmTokens/tok-1')));
  await assertSucceeds(deleteDoc(doc(student(), 'users/acc-stu/fcmTokens/tok-1')));
});

// ——— Step 2.2: Yjs state is the collab server's only ———

test('no client reads or writes collabDocs, not even a member of the group', async () => {
  await seedAccess();
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'collabDocs/group:acc-g:file:acc-open'), { state: 'x' });
  });
  await assertFails(getDoc(doc(student(), 'collabDocs/group:acc-g:file:acc-open')));
  await assertFails(setDoc(doc(student(), 'collabDocs/group:acc-g:file:acc-open'), { state: 'y' }));
  await assertFails(setDoc(doc(student(), 'collabDocs/group:acc-g:file:acc-new'), { state: 'y' }));
});

test('no client reads or writes collabAuthors, not even a member or a lecturer (PEER-40)', async () => {
  await seedAccess({ unlocked: true });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'collabAuthors/group:acc-g:file:acc-open'), { clients: { 1: { uid: 'x' } } });
  });
  await assertFails(getDoc(doc(student(), 'collabAuthors/group:acc-g:file:acc-open')));
  await assertFails(setDoc(doc(student(), 'collabAuthors/group:acc-g:file:acc-open'), { clients: {} }));
  await assertFails(getDoc(doc(lecturer(), 'collabAuthors/group:acc-g:file:acc-open')));
});

// ——— Step 4.6: extensions are the server's; inline feedback on submitted files ———

test('clients cannot write an extension or read the audit log', async () => {
  await seedAccess({ unlocked: true });
  await assertFails(update(doc(lecturer(), 'groups/acc-g'), { extension: { reason: 'self-made' } }));
  await assertFails(update(doc(lecturer(), 'groups/acc-g'), { extendedDeadline: '2026-12-01T00:00:00Z' }));
  await assertFails(getDoc(doc(lecturer(), 'auditLog/any')));
  await assertFails(setDoc(doc(lecturer(), 'auditLog/new'), { action: 'deadline.extended' }));
});

const feedbackDoc = (extra = {}) => ({
  fileId: 'acc-done',
  quote: { exact: 'final', prefix: '', suffix: '' },
  comment: 'Cite the source here.',
  lecturerId: 'acc-lec',
  lecturerName: 'Dr L',
  createdAt: serverTimestamp(),
  ...extra,
});

test('a lecturer comments on submitted text only, after the submission reached them', async () => {
  await seedAccess();
  await assertFails(setDoc(doc(lecturer(), 'groups/acc-g/feedback/fb1'), feedbackDoc())); // not unlocked
  await seedAccess({ unlocked: true });
  const db = lecturer();
  await assertFails(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc({ fileId: 'acc-open' }))); // not submitted
  await assertFails(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc({ lecturerId: 'someone' })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc({ comment: '  ' })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc({ quote: { exact: '', prefix: '', suffix: '' } })));
  await assertFails(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc({ extra: 1 })));
  await assertFails(setDoc(doc(student(), 'groups/acc-g/feedback/fb1'), feedbackDoc({ lecturerId: 'acc-stu' })));
  await assertSucceeds(setDoc(doc(db, 'groups/acc-g/feedback/fb1'), feedbackDoc()));
});

test('the group reads feedback but cannot change it; the author edits or deletes', async () => {
  await seedAccess({ unlocked: true });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'groups/acc-g/feedback/fb2'), { ...feedbackDoc(), createdAt: new Date() });
  });
  await assertSucceeds(getDoc(doc(student(), 'groups/acc-g/feedback/fb2')));
  await assertFails(getDoc(doc(outsider(), 'groups/acc-g/feedback/fb2')));
  await assertFails(update(doc(student(), 'groups/acc-g/feedback/fb2'), { comment: 'nope' }));
  await assertFails(deleteDoc(doc(student(), 'groups/acc-g/feedback/fb2')));
  await assertFails(update(doc(as('acc-lec2', 'lecturer'), 'groups/acc-g/feedback/fb2'), { comment: 'x' }));
  await assertFails(update(doc(lecturer(), 'groups/acc-g/feedback/fb2'), { quote: { exact: 'moved', prefix: '', suffix: '' } }));
  await assertSucceeds(update(doc(lecturer(), 'groups/acc-g/feedback/fb2'), { comment: 'Cite the 2023 report.' }));
  await assertSucceeds(deleteDoc(doc(lecturer(), 'groups/acc-g/feedback/fb2')));
});

// ——— Billing and colleges (backend/src/billing): clients read, only the backend writes ———

const claims = (uid, extra) => testEnvironment.authenticatedContext(uid, extra).firestore();
const superAdmin = () => claims('bill-sa', { role: 'superAdmin' });
const collegeAdmin = (collegeId = 'col-a') => claims('bill-ca', { role: 'collegeAdmin', collegeId });
const BILLING_DOCS = {
  'colleges/col-a': { name: 'College A', emailDomain: 'a.edu.bt', adminUids: ['bill-ca'] },
  'colleges/col-b': { name: 'College B', emailDomain: 'b.edu.bt', adminUids: [] },
  'colleges/col-a/seats/bill-lec': { uid: 'bill-lec' },
  'lecturerInvites/new@a.edu.bt': { email: 'new@a.edu.bt', collegeId: 'col-a' },
  'collegeRequests/bill-req': { uid: 'bill-req', name: 'New School', status: 'pending' },
  'plans/plan-on': { name: 'On sale', price: 100, hidden: false },
  'plans/plan-off': { name: 'Hidden', price: 100, hidden: true },
  'subscriptions/col-a': { collegeId: 'col-a', status: 'active' },
  'subscriptions/col-b': { collegeId: 'col-b', status: 'active' },
  'payments/pay-a': { collegeId: 'col-a', status: 'pending', journalNo: 'JN1' },
  'payments/pay-b': { collegeId: 'col-b', status: 'pending', journalNo: 'JN2' },
  'paymentSettings/current': { bank: 'Bank of Bhutan', graceDays: 7 },
  'usage/col-a/months/2026-11': { total: 3 },
  'usage/col-b/months/2026-11': { total: 9 },
  'auditLog/entry-1': { action: 'Payment approved', actorUid: 'bill-sa' },
};

async function seedBilling() {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [path, data] of Object.entries(BILLING_DOCS)) await setDoc(doc(db, path), data);
  });
}

test('a superAdmin reads every billing collection and the audit log', async () => {
  await seedBilling();
  for (const path of Object.keys(BILLING_DOCS)) await assertSucceeds(getDoc(doc(superAdmin(), path)));
});

test('a collegeAdmin reads only their own college, its seats, invites, plan, payments and usage', async () => {
  await seedBilling();
  const db = collegeAdmin();
  for (const path of ['colleges/col-a', 'colleges/col-a/seats/bill-lec', 'lecturerInvites/new@a.edu.bt',
    'subscriptions/col-a', 'payments/pay-a', 'usage/col-a/months/2026-11', 'paymentSettings/current', 'plans/plan-on']) {
    await assertSucceeds(getDoc(doc(db, path)));
  }
  for (const path of ['colleges/col-b', 'subscriptions/col-b', 'payments/pay-b', 'usage/col-b/months/2026-11',
    'plans/plan-off', 'auditLog/entry-1', 'collegeRequests/bill-req']) {
    await assertFails(getDoc(doc(db, path)));
  }
});

test('a collegeAdmin without the collegeId claim reads no college data', async () => {
  await seedBilling();
  const db = claims('bill-ca2', { role: 'collegeAdmin' });
  for (const path of ['colleges/col-a', 'subscriptions/col-a', 'payments/pay-a', 'usage/col-a/months/2026-11']) {
    await assertFails(getDoc(doc(db, path)));
  }
});

test('students and lecturers read no billing data; a lecturer may read their own seat', async () => {
  await seedBilling();
  for (const db of [claims('bill-stu', { role: 'student' }), claims('bill-lec', { role: 'lecturer', collegeId: 'col-a' })]) {
    for (const path of ['colleges/col-a', 'lecturerInvites/new@a.edu.bt', 'plans/plan-on', 'subscriptions/col-a',
      'payments/pay-a', 'paymentSettings/current', 'usage/col-a/months/2026-11', 'auditLog/entry-1']) {
      await assertFails(getDoc(doc(db, path)));
    }
  }
  await assertSucceeds(getDoc(doc(claims('bill-lec', { role: 'lecturer' }), 'colleges/col-a/seats/bill-lec')));
  await assertFails(getDoc(doc(claims('bill-other', { role: 'lecturer' }), 'colleges/col-a/seats/bill-lec')));
});

test('PEER-72: journal-number keys are for the backend only, even for a superAdmin', async () => {
  await testEnvironment.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'paymentJournals/JN1'), { paymentId: 'pay-a', collegeId: 'col-a' }));
  for (const db of [superAdmin(), collegeAdmin(), claims('bill-stu', { role: 'student' })]) {
    await assertFails(getDoc(doc(db, 'paymentJournals/JN1')));
    await assertFails(setDoc(doc(db, 'paymentJournals/JN9'), { paymentId: 'x' }));
  }
});

test('only the person who asked, and a superAdmin, read a registration request', async () => {
  await seedBilling();
  const own = claims('bill-req', { role: 'student' });
  await assertSucceeds(getDoc(doc(own, 'collegeRequests/bill-req')));
  await assertFails(setDoc(doc(own, 'collegeRequests/bill-req'), { status: 'approved' }, { merge: true }));
  await assertFails(getDoc(doc(claims('bill-stu', { role: 'student' }), 'collegeRequests/bill-req')));
});

test('no client writes billing data or the audit log, not even a superAdmin', async () => {
  await seedBilling();
  for (const db of [superAdmin(), collegeAdmin(), claims('bill-lec', { role: 'lecturer' })]) {
    for (const path of Object.keys(BILLING_DOCS)) {
      await assertFails(setDoc(doc(db, path), { status: 'approved' }, { merge: true }));
      await assertFails(deleteDoc(doc(db, path)));
    }
    await assertFails(setDoc(doc(db, 'payments/new-pay'), { collegeId: 'col-a', status: 'approved' }));
    await assertFails(setDoc(doc(db, 'auditLog/new-entry'), { action: 'Payment approved' }));
  }
});

test('a collegeAdmin never reads student documents, reports, submissions or grades, even as a group member', async () => {
  await seedAccess({ unlocked: true });
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await updateDoc(doc(db, 'groups/acc-g'), { memberIds: ['acc-stu', 'acc-stu2', 'bill-ca'] });
    await setDoc(doc(db, 'groups/acc-g/grades/acc-stu'), { grade: 7, lecturerId: 'acc-lec' });
    await setDoc(doc(db, 'groups/acc-g/overrides/o-ca'), { grade: 7, lecturerId: 'acc-lec' });
    await setDoc(doc(db, 'analytics/acc-g/members/acc-stu'), { edits: 3 });
    await setDoc(doc(db, 'submissions/ca-sub'), { workspaceId: 'acc-g', submittedBy: 'acc-stu', lecturerId: 'acc-lec' });
  });
  const db = collegeAdmin();
  for (const path of [...ACC_CONTENT, 'documents/acc-done', 'groups/acc-g/grades/acc-stu', 'groups/acc-g/overrides/o-ca',
    'analytics/acc-g/members/acc-stu', 'submissions/ca-sub']) {
    await assertFails(getDoc(doc(db, path)));
  }
  await assertFails(setDoc(doc(db, 'documents/acc-open'), { fileId: 'acc-open', groupId: 'acc-g', text: 'x' }));
  // The student members still read their own work.
  await assertSucceeds(getDoc(doc(student(), 'documents/acc-open')));
  await assertSucceeds(getDoc(doc(student(), 'groups/acc-g/grades/acc-stu')));
});

test('users cannot set their own collegeId or suspended flag', async () => {
  await seedUser('self-1', { uid: 'self-1', name: 'Me' });
  const db = as('self-1', 'lecturer');
  await assertFails(update(doc(db, 'users/self-1'), { collegeId: 'col-a' }));
  await assertFails(update(doc(db, 'users/self-1'), { suspended: false }));
  await assertSucceeds(update(doc(db, 'users/self-1'), { theme: 'dark' }));
  await assertFails(setDoc(doc(as('self-2', 'lecturer'), 'users/self-2'), { name: 'X', collegeId: 'col-a' }));
});

test('email domains are private to the backend', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'collegeDomains/cst.edu.bt'), { collegeId: 'col-a', name: 'CST' });
  });
  for (const db of [testEnvironment.unauthenticatedContext().firestore(), superAdmin()]) {
    await assertFails(getDoc(doc(db, 'collegeDomains/cst.edu.bt')));
    await assertFails(setDoc(doc(db, 'collegeDomains/evil.edu'), { collegeId: 'col-a', name: 'Fake' }));
  }
});

test("a module group's assignment and deadline are the server's; its members keep the rest", async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const base = { name: 'Team', memberIds: ['mod-stu'], lecturerIds: ['mod-lec'], submittedToLecturers: [], deadline: '2027-01-01T00:00:00Z' };
    await setDoc(doc(context.firestore(), 'groups/mod-g'), { ...base, assignmentId: 'as-1', courseId: 'co-1' });
    await setDoc(doc(context.firestore(), 'groups/free-g'), base);
  });
  const db = testEnvironment.authenticatedContext('mod-stu', { role: 'student' }).firestore();
  await assertFails(update(doc(db, 'groups/mod-g'), { deadline: '2028-01-01T00:00:00Z' }));
  await assertFails(update(doc(db, 'groups/mod-g'), { assignmentId: 'as-2' }));
  // Places are the server's: nobody lets a friend in, leaves, or deletes the group.
  await assertFails(update(doc(db, 'groups/mod-g'), { memberIds: ['mod-stu', 'friend'] }));
  await assertFails(update(doc(db, 'groups/mod-g'), { memberIds: [] }));
  await assertFails(update(doc(db, 'groups/mod-g'), { lecturerIds: ['mod-lec', 'someone'] }));
  await assertFails(update(doc(db, 'groups/mod-g'), { memberNames: { 'mod-stu': 'Other' } }));
  await assertFails(deleteDoc(doc(db, 'groups/mod-g')));
  await assertFails(update(doc(db, 'groups/mod-g'), { submittedToLecturers: arrayUnion('mod-lec') }));
  await assertFails(update(doc(db, 'groups/free-g'), { assignmentId: 'as-1' }));
  await assertFails(setDoc(doc(db, 'groups/mod-new'), { name: 'X', memberIds: ['mod-stu'], lecturerIds: [], submittedToLecturers: [], assignmentId: 'as-1' }));
  // PEER-35: an assignment's groups keep the course's names; a group of their own is renamed.
  await assertFails(update(doc(db, 'groups/mod-g'), { name: 'Renamed' }));
  await assertSucceeds(update(doc(db, 'groups/free-g'), { name: 'Renamed' }));
  await assertSucceeds(update(doc(db, 'groups/free-g'), deadlineOf(Date.now() + HOUR)));
});

// ——— The deadline itself, without waiting for the server job ———

const HOUR = 3600_000;
const deadlineOf = (ms) => ({ deadline: new Date(ms).toISOString(), deadlineAt: Timestamp.fromMillis(ms), locked: false });

async function seedDeadlineGroup(fields) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const path of ['groups/dl-g/files/new', 'groups/dl-g/folders/new', 'groups/dl-g/versions/new',
      'groups/dl-g/pasteEvents/new', 'documents/dl-new']) await deleteDoc(doc(db, path));
    await setDoc(doc(db, 'groups/dl-g'), { name: 'Team', memberIds: ['dl-stu'], lecturerIds: ['dl-lec'], submittedToLecturers: [], ...fields });
    await setDoc(doc(db, 'groups/dl-g/files/f1'), { name: 'Essay', submitted: false });
    await setDoc(doc(db, 'groups/dl-g/folders/d1'), { name: 'Folder' });
    await setDoc(doc(db, 'documents/dl-f1'), { fileId: 'dl-f1', groupId: 'dl-g', text: 'draft' });
  });
}

const deadlineStudent = () => testEnvironment.authenticatedContext('dl-stu', { role: 'student' }).firestore();

// Every student write the deadline stops. Creates and updates first, the deletes last.
const studentWrites = (db) => [
  () => setDoc(doc(db, 'groups/dl-g/files/new'), { name: 'new', ownerId: 'dl-stu' }),
  () => update(doc(db, 'groups/dl-g/files/f1'), { name: 'edited' }),
  () => setDoc(doc(db, 'groups/dl-g/folders/new'), { name: 'new', ownerId: 'dl-stu' }),
  () => update(doc(db, 'groups/dl-g/folders/d1'), { name: 'edited' }),
  () => setDoc(doc(db, 'groups/dl-g/versions/new'), { fileId: 'f1', content: 'x' }),
  () => setDoc(doc(db, 'groups/dl-g/pasteEvents/new'), { fileId: 'f1', userId: 'dl-stu' }),
  () => setDoc(doc(db, 'documents/dl-new'), { fileId: 'dl-new', groupId: 'dl-g', text: 'x' }),
  () => update(doc(db, 'documents/dl-f1'), { text: 'edited' }),
  () => deleteDoc(doc(db, 'documents/dl-f1')),
  () => deleteDoc(doc(db, 'groups/dl-g/files/f1')),
  () => deleteDoc(doc(db, 'groups/dl-g/folders/d1')),
];

test('students write until the deadline', async () => {
  await seedDeadlineGroup(deadlineOf(Date.now() + HOUR));
  for (const write of studentWrites(deadlineStudent())) await assertSucceeds(write());
});

test('after the deadline no student write gets in, even though the job has not locked the group', async () => {
  await seedDeadlineGroup(deadlineOf(Date.now() - HOUR));
  const db = deadlineStudent();
  for (const write of studentWrites(db)) await assertFails(write());
  await assertFails(deleteDoc(doc(db, 'groups/dl-g')));
  await assertSucceeds(getDoc(doc(db, 'documents/dl-f1')));
  await assertSucceeds(getDoc(doc(db, 'groups/dl-g/files/f1')));
});

test('an extension reopens writing until the new deadline, and then closes it', async () => {
  const original = new Date(Date.now() - 2 * HOUR).toISOString();
  const extendedTo = (ms) => ({ ...deadlineOf(ms), deadline: original, extendedDeadline: new Date(ms).toISOString() });
  await seedDeadlineGroup(extendedTo(Date.now() + HOUR));
  for (const write of studentWrites(deadlineStudent())) await assertSucceeds(write());
  await seedDeadlineGroup(extendedTo(Date.now() - HOUR));
  for (const write of studentWrites(deadlineStudent())) await assertFails(write());
});

test('a locked group stays closed whatever its deadline says', async () => {
  await seedDeadlineGroup({ ...deadlineOf(Date.now() + HOUR), locked: true });
  for (const write of studentWrites(deadlineStudent())) await assertFails(write());
});

test('a group from before deadlineAt, or with no deadline, still relies on the lock flag', async () => {
  await seedDeadlineGroup({ deadline: '2026-01-01T00:00' });
  await assertSucceeds(update(doc(deadlineStudent(), 'documents/dl-f1'), { text: 'edited' }));
  await seedDeadlineGroup({ deadline: null, deadlineAt: null, locked: false });
  await assertSucceeds(update(doc(deadlineStudent(), 'documents/dl-f1'), { text: 'edited' }));
});

test('members move a deadline only before it passes, and always with its timestamp', async () => {
  const later = deadlineOf(Date.now() + 5 * HOUR);
  const ref = () => doc(deadlineStudent(), 'groups/dl-g');

  await seedDeadlineGroup(deadlineOf(Date.now() + HOUR));
  await assertFails(update(ref(), { deadline: later.deadline, deadlineAt: deleteField() }));
  await assertFails(update(ref(), { deadlineAt: 'tomorrow' }));
  await assertFails(update(ref(), { deadline: null }));
  await assertSucceeds(update(ref(), later));
  await assertSucceeds(update(ref(), { deadline: null, deadlineAt: null }));

  await seedDeadlineGroup(deadlineOf(Date.now() - HOUR));
  await assertFails(update(ref(), later));
  await assertFails(update(ref(), { deadline: null, deadlineAt: null }));

  await seedDeadlineGroup({ ...deadlineOf(Date.now() + HOUR), extendedDeadline: new Date(Date.now() + HOUR).toISOString() });
  await assertFails(update(ref(), later));

  await seedDeadlineGroup({ ...deadlineOf(Date.now() + HOUR), assignmentId: 'as-1' });
  await assertFails(update(ref(), later));
});

test('a client may only start the lock field as false', async () => {
  const ref = () => doc(deadlineStudent(), 'groups/dl-g');
  await seedDeadlineGroup({ deadline: '2026-01-01T00:00' });
  await assertFails(update(ref(), { locked: true }));
  await assertFails(update(ref(), { deadline: '2028-01-01T00:00', deadlineAt: Timestamp.fromMillis(Date.now() + HOUR) }));
  await assertSucceeds(update(ref(), deadlineOf(Date.now() + HOUR)));
  await assertFails(update(ref(), { locked: true }));
  await assertFails(update(ref(), { locked: deleteField() }));
});

// ——— Firebase-only data model (docs/firestore-model.md) ———

const MODEL_ROLES = () => [
  superAdmin(),
  collegeAdmin(),
  claims('model-lec', { role: 'lecturer', collegeId: 'col-a' }),
  claims('model-stu', { role: 'student', collegeId: 'col-a' }),
];

test('licences: read by super admins and that college\'s admin, written by no client', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    for (const id of ['col-a', 'col-b']) {
      await setDoc(doc(context.firestore(), `colleges/${id}`), { name: id });
      await setDoc(doc(context.firestore(), `colleges/${id}/licences/l1`), { plan: 'standard', seats: 5 });
    }
  });
  await assertSucceeds(getDoc(doc(superAdmin(), 'colleges/col-b/licences/l1')));
  await assertSucceeds(getDocs(collection(collegeAdmin(), 'colleges/col-a/licences')));
  await assertFails(getDoc(doc(collegeAdmin(), 'colleges/col-b/licences/l1')));
  const [, , lecturer, student] = MODEL_ROLES();
  await assertFails(getDoc(doc(lecturer, 'colleges/col-a/licences/l1')));
  await assertFails(getDoc(doc(student, 'colleges/col-a/licences/l1')));
  for (const db of MODEL_ROLES()) {
    await assertFails(setDoc(doc(db, 'colleges/col-a/licences/l2'), { plan: 'standard', seats: 500 }));
    await assertFails(update(doc(db, 'colleges/col-a/licences/l1'), { seats: 500 }));
    await assertFails(deleteDoc(doc(db, 'colleges/col-a/licences/l1')));
  }
});

test('classes, modules, assignments and the "taken" records are closed to every client', async () => {
  const paths = [
    'classes/c1', 'classes/c1/members/model-stu', 'courses/m1', 'courses/m1/announcements/a1',
    'assignments/as1', 'assignments/as1/members/model-stu',
    'classNames/k1', 'joinCodes/ABCDEFGH', 'studentClasses/model-stu', 'collegeSlugs/cst',
  ];
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    for (const path of paths) await setDoc(doc(context.firestore(), path), { ownerId: 'model-lec', uid: 'model-stu' });
  });
  for (const db of MODEL_ROLES()) {
    for (const path of paths) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(update(doc(db, path), { changed: true }));
      await assertFails(deleteDoc(doc(db, path)));
      await assertFails(setDoc(doc(db, `${path}-new`), { uid: 'model-stu' }));
    }
  }
});

test('analysisResults are write-once and never created by a client; read like a report', async () => {
  const seed = (submittedToLecturers) =>
    testEnvironment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'groups/ar-g'), { memberIds: ['model-stu'], lecturerIds: ['model-lec'], submittedToLecturers });
      await setDoc(doc(context.firestore(), 'analysisResults/ar-1'), { groupId: 'ar-g', aiScore: 10 });
    });
  await seed([]);
  const [, , lecturer, student] = MODEL_ROLES();
  await assertSucceeds(getDoc(doc(student, 'analysisResults/ar-1')));
  await assertFails(getDoc(doc(lecturer, 'analysisResults/ar-1')));
  await assertFails(getDoc(doc(claims('model-other', { role: 'student' }), 'analysisResults/ar-1')));
  await assertFails(getDoc(doc(collegeAdmin(), 'analysisResults/ar-1')));
  await seed(['model-lec']);
  await assertSucceeds(getDoc(doc(lecturer, 'analysisResults/ar-1')));
  for (const db of MODEL_ROLES()) {
    await assertFails(setDoc(doc(db, 'analysisResults/ar-2'), { groupId: 'ar-g', aiScore: 0 }));
    await assertFails(update(doc(db, 'analysisResults/ar-1'), { aiScore: 0 }));
    await assertFails(deleteDoc(doc(db, 'analysisResults/ar-1')));
  }
});

test("a document's paid AI check is set by the backend only, and protects the document and workspace from being deleted", async () => {
  const put = (check) => testEnvironment.withSecurityRulesDisabled(async (context) => {
    const open = ['pending', 'ready', 'running'].includes(check?.status) ? 1 : 0;
    await setDoc(doc(context.firestore(), 'groups/paid-g'), { memberIds: ['model-stu'], lecturerIds: [], collegeId: null, ...(check ? { paidChecks: { f1: check }, openChecks: open } : {}) });
    await setDoc(doc(context.firestore(), 'groups/paid-g/files/f1'), { name: 'Essay' });
    await setDoc(doc(context.firestore(), 'groups/paid-g/files/f2'), { name: 'Notes' });
  });
  const student = claims('model-stu', { role: 'student' });
  await put(null);
  await assertFails(update(doc(student, 'groups/paid-g'), { paidChecks: { f1: { status: 'ready' } } }));
  await assertFails(update(doc(student, 'groups/paid-g'), { openChecks: 0 }));
  await put({ status: 'used', paymentId: 'p1' });
  await assertFails(update(doc(student, 'groups/paid-g'), { paidChecks: { f1: { status: 'ready' } } }));
  await assertFails(setDoc(doc(student, 'groups/paid-g/aiChecks/p1'), { scores: {} }));
  await assertFails(getDoc(doc(student, 'groups/paid-g/aiChecks/p1')));
  for (const status of ['pending', 'ready', 'running']) {
    await put({ status });
    await assertFails(deleteDoc(doc(student, 'groups/paid-g/files/f1')));
    await assertFails(deleteDoc(doc(student, 'groups/paid-g')));
    await assertSucceeds(deleteDoc(doc(student, 'groups/paid-g/files/f2')));
  }
  await put({ status: 'used' });
  await assertSucceeds(deleteDoc(doc(student, 'groups/paid-g/files/f1')));
  await assertSucceeds(deleteDoc(doc(student, 'groups/paid-g')));
  await put(null);
  await assertSucceeds(deleteDoc(doc(student, 'groups/paid-g')));
});

test('a payment for a single check is not readable by a college admin', async () => {
  await testEnvironment.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'payments/check-1'), { kind: 'check', collegeId: '', status: 'pending' }));
  await assertFails(getDoc(doc(collegeAdmin(), 'payments/check-1')));
  await assertFails(getDoc(doc(claims('ca-none', { role: 'collegeAdmin' }), 'payments/check-1')));
});

test('sections of a document are read by the group and written by nobody but the backend (PEER-32)', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'groups/sec-g'), { memberIds: ['sec-stu'], lecturerIds: ['lecturer-1'], submittedToLecturers: [] });
    await setDoc(doc(db, 'groups/sec-g/files/f1'), { name: 'Report' });
    await setDoc(doc(db, 'groups/sec-g/files/f1/sections/s1'), { title: 'Method', ownerId: 'someone-else', editorIds: [] });
  });
  const path = 'groups/sec-g/files/f1/sections/s1';
  const member = testEnvironment.authenticatedContext('sec-stu').firestore();
  await assertSucceeds(getDoc(doc(member, path)));
  await assertSucceeds(getDocs(collection(member, 'groups/sec-g/files/f1/sections')));
  // Making yourself the owner, adding a section or deleting one is refused.
  await assertFails(updateDoc(doc(member, path), { ownerId: 'sec-stu' }));
  await assertFails(setDoc(doc(member, 'groups/sec-g/files/f1/sections/s2'), { title: 'Mine', ownerId: 'sec-stu' }));
  await assertFails(deleteDoc(doc(member, path)));
  // Outsiders don't read them; a lecturer only after a submission, and never writes.
  await assertFails(getDoc(doc(testEnvironment.authenticatedContext('outsider').firestore(), path)));
  const lecturer = testEnvironment.authenticatedContext('lecturer-1', { role: 'lecturer' }).firestore();
  await assertFails(getDoc(doc(lecturer, path)));
  await testEnvironment.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), 'groups/sec-g'), { submittedToLecturers: ['lecturer-1'] })
  );
  await assertSucceeds(getDoc(doc(lecturer, path)));
  await assertFails(updateDoc(doc(lecturer, path), { title: 'Graded' }));
});

// ---- PEER-35: renaming and deleting belong to whoever made the workspace, folder or file.

async function seedOwned() {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'groups/own-g'), { name: 'Ours', ownerId: 'own-a', memberIds: ['own-a', 'own-b'], lecturerIds: [], submittedToLecturers: [], locked: false });
    await setDoc(doc(db, 'groups/own-old'), { name: 'Old', memberIds: ['own-a', 'own-b'], lecturerIds: [], submittedToLecturers: [], locked: false });
    await setDoc(doc(db, 'groups/own-course'), { name: 'Group 1', ownerId: 'own-a', assignmentId: 'as1', memberIds: ['own-a', 'own-b'], lecturerIds: [], submittedToLecturers: [], locked: false });
    for (const [user, role] of [['own-a', 'student'], ['own-b', 'student']]) await setDoc(doc(db, `users/${user}`), { role });
    await setDoc(doc(db, 'groups/own-g/files/fa'), { name: 'A\'s file', ownerId: 'own-a', submitted: false });
    await setDoc(doc(db, 'groups/own-g/files/fold'), { name: 'Older file', submitted: false });
    await setDoc(doc(db, 'groups/own-g/folders/da'), { name: 'A\'s folder', ownerId: 'own-a' });
  });
}
const ownDb = (uid) => testEnvironment.authenticatedContext(uid, { role: 'student' }).firestore();

test('only the owner renames or deletes a workspace; older ones stay open to members', async () => {
  await seedOwned();
  await assertFails(update(doc(ownDb('own-b'), 'groups/own-g'), { name: 'Taken over' }));
  await assertFails(deleteDoc(doc(ownDb('own-b'), 'groups/own-g')));
  await assertSucceeds(update(doc(ownDb('own-a'), 'groups/own-g'), { name: 'Our report' }));
  await assertFails(update(doc(ownDb('own-a'), 'groups/own-g'), { name: '   ' }));
  await assertFails(update(doc(ownDb('own-a'), 'groups/own-g'), { name: 'x'.repeat(101) }));
  await assertFails(update(doc(ownDb('own-b'), 'groups/own-old'), { ownerId: 'own-b' }), 'nobody claims an owner-less workspace');
  await assertSucceeds(update(doc(ownDb('own-b'), 'groups/own-old'), { name: 'Old, renamed' }));
  // A member can still do what members do, like adding people, without being the owner.
  await assertSucceeds(update(doc(ownDb('own-b'), 'groups/own-g'), { memberIds: ['own-a', 'own-b', 'own-c'] }));
  await assertSucceeds(deleteDoc(doc(ownDb('own-a'), 'groups/own-g')));
});

test('an assignment group keeps the course\'s name, even for its owner', async () => {
  await seedOwned();
  await assertFails(update(doc(ownDb('own-a'), 'groups/own-course'), { name: 'Renamed' }));
  await assertFails(deleteDoc(doc(ownDb('own-a'), 'groups/own-course')));
});

test('every member writes in a file, but only its maker renames or deletes it', async () => {
  await seedOwned();
  const b = ownDb('own-b');
  await assertSucceeds(update(doc(b, 'groups/own-g/files/fa'), { lastEditedBy: 'B', content: 'more text' }));
  await assertFails(update(doc(b, 'groups/own-g/files/fa'), { name: 'B renamed it' }));
  await assertFails(update(doc(b, 'groups/own-g/files/fa'), { ownerId: 'own-b' }));
  await assertFails(deleteDoc(doc(b, 'groups/own-g/files/fa')));
  await assertFails(update(doc(b, 'groups/own-g/folders/da'), { name: 'B renamed it' }));
  await assertFails(deleteDoc(doc(b, 'groups/own-g/folders/da')));
  await assertSucceeds(update(doc(b, 'groups/own-g/files/fold'), { name: 'Older file, renamed' }), 'no owner: any member');

  const a = ownDb('own-a');
  await assertSucceeds(update(doc(a, 'groups/own-g/files/fa'), { name: 'A renamed it' }));
  await assertSucceeds(update(doc(a, 'groups/own-g/folders/da'), { name: 'A renamed the folder' }));
  await assertSucceeds(deleteDoc(doc(a, 'groups/own-g/files/fa')));
  await assertSucceeds(deleteDoc(doc(a, 'groups/own-g/folders/da')));
});

test('a new file or folder belongs to whoever makes it, never to someone else', async () => {
  await seedOwned();
  const b = ownDb('own-b');
  await assertSucceeds(setDoc(doc(b, 'groups/own-g/files/fb'), { name: 'B\'s file', ownerId: 'own-b', submitted: false }));
  await assertFails(setDoc(doc(b, 'groups/own-g/files/fc'), { name: 'Forged', ownerId: 'own-a', submitted: false }));
  await assertFails(setDoc(doc(b, 'groups/own-g/files/fd'), { name: 'No owner', submitted: false }));
  await assertSucceeds(setDoc(doc(b, 'groups/own-g/folders/db'), { name: 'B\'s folder', ownerId: 'own-b' }));
  await assertFails(setDoc(doc(b, 'groups/own-g/folders/dc'), { name: '', ownerId: 'own-b' }));
});

test('PEER-38: only the server sends notifications; the owner marks them read or deletes them', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/student-1/notifications/n1'), { type: 'moved', message: 'put you in Group 2', link: { view: 'workspace', groupId: 'group-1' }, read: false });
    await setDoc(doc(db, 'users/student-1/notifications/n2'), { type: 'info', message: 'x', read: false });
    await setDoc(doc(db, 'groups/group-1/notifications/g1'), { lecturerId: 'lecturer-1', message: 'old', read: false });
  });
  const me = testEnvironment.authenticatedContext('student-1').firestore();
  const other = testEnvironment.authenticatedContext('outsider').firestore();
  const lecturer = testEnvironment.authenticatedContext('lecturer-1').firestore();

  // Nobody writes into someone else's inbox, or their own, or a group's.
  await assertFails(setDoc(doc(other, 'users/student-1/notifications/fake'), { message: 'Click here', link: { view: 'url', href: 'https://evil.example' }, read: false }));
  await assertFails(setDoc(doc(me, 'users/student-1/notifications/mine'), { message: 'hi', read: false }));
  await assertFails(setDoc(doc(lecturer, 'users/student-1/notifications/l1'), { message: 'hi', read: false }));
  await assertFails(setDoc(doc(me, 'groups/group-1/notifications/fake'), { message: 'hi', read: false }));

  // The owner reads and marks read, but can't rewrite the message or the link.
  await assertSucceeds(getDoc(doc(me, 'users/student-1/notifications/n1')));
  await assertFails(getDoc(doc(other, 'users/student-1/notifications/n1')));
  await assertFails(updateDoc(doc(me, 'users/student-1/notifications/n1'), { link: { view: 'admin', screen: 'sa-queue' } }));
  await assertFails(updateDoc(doc(me, 'users/student-1/notifications/n1'), { read: true, message: 'changed' }));
  await assertFails(updateDoc(doc(other, 'users/student-1/notifications/n1'), { read: true }));
  await assertSucceeds(updateDoc(doc(me, 'users/student-1/notifications/n1'), { read: true }));
  await assertFails(deleteDoc(doc(other, 'users/student-1/notifications/n2')));
  await assertSucceeds(deleteDoc(doc(me, 'users/student-1/notifications/n2')));

  // An old group notice can only be marked read.
  await assertFails(updateDoc(doc(me, 'groups/group-1/notifications/g1'), { message: 'changed' }));
  await assertSucceeds(updateDoc(doc(me, 'groups/group-1/notifications/g1'), { read: true }));
});

// ——— Group tasks (PEER-43) ———

async function seedTaskGroup({ locked = false } = {}) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'groups/task-g'), {
      memberIds: ['task-a', 'task-b'], lecturerIds: ['lecturer-1'], submittedToLecturers: [],
      ...(locked ? { locked: true, lockedBy: 'deadline' } : {}),
    });
    await setDoc(doc(db, 'users/task-a'), { role: 'student' });
    await setDoc(doc(db, 'users/task-b'), { role: 'student' });
    await setDoc(doc(db, 'groups/task-g/tasks/t1'), {
      title: 'Intro', assigneeId: 'task-a', assigneeName: 'A', createdBy: 'task-b', createdByName: 'B',
      createdAt: Timestamp.now(), done: false, doneAt: null, doneBy: null,
    });
  });
}
const taskDb = (uid) => testEnvironment.authenticatedContext(uid).firestore();
const newTask = (uid, extra = {}) => ({
  title: 'Method', assigneeId: 'task-a', assigneeName: 'A', createdBy: uid, createdByName: 'X',
  createdAt: serverTimestamp(), done: false, doneAt: null, doneBy: null, ...extra,
});

test('PEER-43: a member adds a task for a member, made by them at the server time', async () => {
  await seedTaskGroup();
  await assertSucceeds(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n1'), newTask('task-b')));
  // Not for an outsider, not in someone else's name, not already done, not for a non-member.
  await assertFails(setDoc(doc(taskDb('outsider'), 'groups/task-g/tasks/n2'), newTask('outsider')));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n3'), newTask('task-a')));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n4'), newTask('task-b', { done: true, doneAt: serverTimestamp(), doneBy: 'task-b' })));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n5'), newTask('task-b', { assigneeId: 'outsider' })));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n6'), newTask('task-b', { title: '   ' })));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n7'), newTask('task-b', { createdAt: Timestamp.fromMillis(0) })));
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n8'), newTask('task-b', { extra: 1 })));
});

test('only the person given a task marks it done, at the server time', async () => {
  await seedTaskGroup();
  const done = { done: true, doneAt: serverTimestamp(), doneBy: 'task-b' };
  await assertFails(updateDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/t1'), done));
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { done: true, doneAt: Timestamp.fromMillis(0), doneBy: 'task-a' }));
  await assertSucceeds(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { done: true, doneAt: serverTimestamp(), doneBy: 'task-a' }));
  // A done task keeps its title and person, and its creator can't delete it.
  await assertFails(updateDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/t1'), { title: 'Other' }));
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { assigneeId: 'task-b', assigneeName: 'B' }));
  await assertFails(deleteDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/t1')));
  // Undoing it clears the time.
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { done: false }));
  await assertSucceeds(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { done: false, doneAt: null, doneBy: null }));
});

test('members rename and pass on open tasks; only the creator deletes one', async () => {
  await seedTaskGroup();
  await assertSucceeds(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { title: 'Introduction', assigneeId: 'task-b', assigneeName: 'B' }));
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { createdBy: 'task-a' }));
  await assertFails(deleteDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1')));
  await assertSucceeds(deleteDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/t1')));
});

test('after the deadline nobody changes tasks; lecturers read them only after hand-in', async () => {
  await seedTaskGroup({ locked: true });
  await assertFails(setDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/n9'), newTask('task-b')));
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1'), { done: true, doneAt: serverTimestamp(), doneBy: 'task-a' }));
  await assertFails(deleteDoc(doc(taskDb('task-b'), 'groups/task-g/tasks/t1')));
  await assertSucceeds(getDoc(doc(taskDb('task-a'), 'groups/task-g/tasks/t1')));
  await assertFails(getDoc(doc(taskDb('lecturer-1'), 'groups/task-g/tasks/t1')));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'groups/task-g'), { submittedToLecturers: ['lecturer-1'] });
  });
  await assertSucceeds(getDoc(doc(taskDb('lecturer-1'), 'groups/task-g/tasks/t1')));
  await assertFails(updateDoc(doc(taskDb('lecturer-1'), 'groups/task-g/tasks/t1'), { title: 'x' }));
});

test('nobody sets an assignment group\'s rubric from the browser', async () => {
  await seedTaskGroup();
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g'), { rubric: { time: 0, edits: 0, writing: 0, tasks: 1 } }));
});

test('PEER-43: a push token is written and read only by its owner', async () => {
  const mine = doc(testEnvironment.authenticatedContext('push-a').firestore(), 'users/push-a/fcmTokens/tok-1');
  await assertSucceeds(setDoc(mine, { token: 'tok-1', createdAt: serverTimestamp(), device: 'test' }));
  await assertSucceeds(getDoc(mine));
  const theirs = doc(testEnvironment.authenticatedContext('push-b').firestore(), 'users/push-a/fcmTokens/tok-1');
  await assertFails(getDoc(theirs));
  await assertFails(setDoc(theirs, { token: 'x' }));
  await assertSucceeds(deleteDoc(mine));
});

test('PEER-50: the group reads its comments, nobody writes them, and lecturers never see them', async () => {
  await seedTaskGroup();
  const path = 'groups/task-g/files/f1/comments/c1';
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), { by: 'task-a', text: 'Hi' });
    await updateDoc(doc(context.firestore(), 'groups/task-g'), { submittedToLecturers: ['lecturer-1'] });
  });
  await assertSucceeds(getDoc(doc(taskDb('task-b'), path)));
  await assertFails(getDoc(doc(taskDb('lecturer-1'), path)));
  await assertFails(getDoc(doc(taskDb('outsider'), path)));
  await assertFails(setDoc(doc(taskDb('task-a'), 'groups/task-g/files/f1/comments/c2'), { by: 'task-a', text: 'x' }));
  await assertFails(updateDoc(doc(taskDb('task-a'), path), { text: 'x' }));
  await assertFails(deleteDoc(doc(taskDb('task-a'), path)));
});

test('PEER-50: a member keeps versions under their own name; nobody changes one', async () => {
  await seedTaskGroup();
  const version = (by, extra = {}) => ({ sectionId: 'default', kind: 'auto', name: '', html: '<p>Hi</p>', text: 'Hi', words: 1, by, byName: 'A', at: serverTimestamp(), ...extra });
  const at = (uid, id = 'v1') => doc(taskDb(uid), `groups/task-g/files/f1/snapshots/${id}`);
  await assertSucceeds(setDoc(at('task-a'), version('task-a')));
  await assertSucceeds(getDoc(at('task-b')));
  await assertFails(getDoc(at('lecturer-1')));
  await assertFails(setDoc(at('task-a'), version('task-a', { html: '<p>Other</p>' })));
  await assertFails(deleteDoc(at('task-a')));
  for (const [uid, data] of [
    ['task-b', version('task-a')], ['outsider', version('outsider')], ['task-b', version('task-b', { at: Timestamp.fromMillis(0) })],
    ['task-b', version('task-b', { kind: 'x' })], ['task-b', version('task-b', { extra: 1 })], ['task-b', version('task-b', { html: 'x'.repeat(600_001) })],
  ]) await assertFails(setDoc(at(uid, 'v2'), data));
  const image = (uid, id, data) => setDoc(doc(taskDb(uid), `groups/task-g/files/f1/snapshotImages/${id}`), data);
  const hash = 'a'.repeat(64);
  await assertSucceeds(image('task-a', hash, { src: 'data:image/png;base64,AAAA', by: 'task-a' }));
  await assertFails(image('task-a', hash, { src: 'data:image/png;base64,BBBB', by: 'task-a' }));
  await assertFails(image('task-a', 'b'.repeat(64), { src: 'https://x.test/a.png', by: 'task-a' }));
  await seedTaskGroup({ locked: true });
  await assertFails(setDoc(at('task-a', 'v3'), version('task-a')));
});

test('PEER-50: the word goal of an assignment is not changed from the browser', async () => {
  await seedTaskGroup();
  await assertFails(updateDoc(doc(taskDb('task-a'), 'groups/task-g'), { wordGoal: { min: 1, max: 2 } }));
});
