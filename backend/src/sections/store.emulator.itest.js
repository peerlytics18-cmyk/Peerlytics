// Sections against the Firestore emulator. Run from the repo root: npm run test:stores
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import * as Y from 'yjs';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createSectionStore, liveDocumentName } from './store.js';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Run this through `npm run test:stores` so the emulator is up.');
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';

const A = { uid: 'stu-a', role: 'student', email: 'a@x.test' };
const B = { uid: 'stu-b', role: 'student', email: 'b@x.test' };
const OUT = { uid: 'stu-out', role: 'student', email: 'o@x.test' };
const LEC = { uid: 'lec', role: 'lecturer', email: 'l@x.test' };
let db;
let store;
let clock;

before(() => {
  ({ db } = getAdmin());
  store = createSectionStore(db, { now: () => clock });
});
beforeEach(async () => {
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
  clock = Date.UTC(2026, 11, 1);
  await db.doc('users/stu-a').set({ name: 'Student A' });
  await db.doc('users/stu-b').set({ name: 'Student B' });
  await db.doc('groups/g1').set({
    memberIds: ['stu-a', 'stu-b'],
    lecturerIds: ['lec'],
    submittedToLecturers: [],
    locked: false,
    deadlineAt: new Date(Date.UTC(2026, 11, 20)),
  });
  await db.doc('groups/g1/files/f1').set({ name: 'Report', type: 'document', submitted: false });
});

const sectionDoc = (id) => db.doc(`groups/g1/files/f1/sections/${id}`);
const read = async (id) => (await sectionDoc(id).get()).data();
const ids = async () => (await db.collection('groups/g1/files/f1/sections').get()).docs.map((d) => d.id).sort();

test('the list starts once with one section, even when two members open the file together', async () => {
  const [one, two] = await Promise.all([store.init(A, 'g1', 'f1'), store.init(B, 'g1', 'f1')]);
  assert.deepEqual(await ids(), ['default']);
  assert.deepEqual(one.sections.map((s) => s.id), ['default']);
  assert.deepEqual(two.sections.map((s) => s.id), ['default']);
  const first = await read('default');
  assert.equal(first.title, 'Section 1');
  assert.equal(first.ownerId, null);
});

test('the old document tabs become the sections, owned by nobody', async () => {
  const old = new Y.Doc();
  old.getArray('tabs').push([
    new Y.Map(Object.entries({ id: 'default', title: 'Intro', parentId: null, order: 0 })),
    new Y.Map(Object.entries({ id: 'k2', title: 'Method', parentId: null, order: 1 })),
  ]);
  await db.collection('collabDocs').doc(liveDocumentName('g1', 'f1')).set({ state: Buffer.from(Y.encodeStateAsUpdate(old)) });
  const { sections } = await store.init(A, 'g1', 'f1');
  assert.deepEqual(sections.map((s) => [s.id, s.title, s.ownerId]), [['default', 'Intro', null], ['k2', 'Method', null]]);
});

test('outsiders are refused; a lecturer may start the list only after a submission', async () => {
  await assert.rejects(store.init(OUT, 'g1', 'f1'), { code: 'GROUP_NOT_FOUND' });
  await assert.rejects(store.init(LEC, 'g1', 'f1'), { code: 'GROUP_NOT_FOUND' });
  await db.doc('groups/g1').update({ submittedToLecturers: ['lec'] });
  assert.equal((await store.init(LEC, 'g1', 'f1')).sections.length, 1);
  await assert.rejects(store.create(LEC, 'g1', 'f1', { title: 'Mine' }), { code: 'GROUP_NOT_FOUND' });
  await assert.rejects(store.init(A, 'g1', 'nope'), { code: 'ITEM_NOT_FOUND' });
});

test('a new section belongs to whoever adds it, within the depth limit', async () => {
  await store.init(A, 'g1', 'f1');
  const { section } = await store.create(A, 'g1', 'f1', { title: 'Method' });
  assert.deepEqual([section.ownerId, section.ownerName, section.order, section.status], ['stu-a', 'Student A', 1, 'draft']);
  const sub = (await store.create(A, 'g1', 'f1', { title: 'Sampling', parentId: section.id })).section;
  const subsub = (await store.create(A, 'g1', 'f1', { title: 'Villages', parentId: sub.id })).section;
  await assert.rejects(store.create(A, 'g1', 'f1', { title: 'Too deep', parentId: subsub.id }), { code: 'SECTION_TOO_DEEP' });
  await assert.rejects(store.create(A, 'g1', 'f1', { title: 'Lost', parentId: 'gone' }), { code: 'SECTION_NOT_FOUND' });
});

test('claiming, handing over and releasing', async () => {
  await store.init(A, 'g1', 'f1');
  // Anyone claims a section nobody owns.
  await store.update(B, 'g1', 'f1', 'default', { ownerId: 'stu-b' });
  assert.equal((await read('default')).ownerName, 'Student B');
  // Nobody else can claim it now, or rename it.
  await assert.rejects(store.update(A, 'g1', 'f1', 'default', { ownerId: 'stu-a' }), { code: 'NOT_SECTION_OWNER' });
  await assert.rejects(store.update(A, 'g1', 'f1', 'default', { title: 'Mine' }), { code: 'NOT_SECTION_OWNER' });
  // The owner adds an editor; an editor writes but does not manage.
  await store.update(B, 'g1', 'f1', 'default', { editorIds: ['stu-a', 'stu-b', 'stu-a'] });
  assert.deepEqual((await read('default')).editorIds, ['stu-a']);
  await assert.rejects(store.update(A, 'g1', 'f1', 'default', { status: 'done' }), { code: 'NOT_SECTION_OWNER' });
  await assert.rejects(store.update(B, 'g1', 'f1', 'default', { editorIds: ['stu-out'] }), { code: 'NOT_A_GROUP_MEMBER' });
  // Handing over: only to a member, and the new owner starts with no editors.
  await assert.rejects(store.update(B, 'g1', 'f1', 'default', { ownerId: 'stu-out' }), { code: 'NOT_A_GROUP_MEMBER' });
  await store.update(B, 'g1', 'f1', 'default', { ownerId: 'stu-a' });
  const handed = await read('default');
  assert.deepEqual([handed.ownerId, handed.ownerName, handed.editorIds, handed.updatedBy], ['stu-a', 'Student A', [], 'stu-b']);
  // Releasing leaves it to everyone; editors need an owner.
  await store.update(A, 'g1', 'f1', 'default', { ownerId: null });
  assert.equal((await read('default')).ownerId, null);
  await assert.rejects(store.update(A, 'g1', 'f1', 'default', { editorIds: ['stu-b'] }), { code: 'SECTION_NOT_OWNED' });
});

test('moving puts a section at its place among its new siblings', async () => {
  await store.init(A, 'g1', 'f1');
  const two = (await store.create(A, 'g1', 'f1', { title: 'Two' })).section;
  const three = (await store.create(A, 'g1', 'f1', { title: 'Three' })).section;
  await store.update(A, 'g1', 'f1', three.id, { move: { parentId: null, index: 0 } });
  assert.deepEqual([(await read(three.id)).order, (await read('default')).order, (await read(two.id)).order], [0, 1, 2]);
  await store.update(A, 'g1', 'f1', two.id, { move: { parentId: three.id, index: 0 } });
  assert.equal((await read(two.id)).parentId, three.id);
  await assert.rejects(store.update(A, 'g1', 'f1', three.id, { move: { parentId: two.id, index: 0 } }), { code: 'SECTION_INSIDE_ITSELF' });
});

test('deleting takes the sub-sections and their text, only with every owner\'s say', async () => {
  await store.init(A, 'g1', 'f1');
  const mine = (await store.create(A, 'g1', 'f1', { title: 'Mine' })).section;
  const theirs = (await store.create(B, 'g1', 'f1', { title: 'Theirs', parentId: mine.id })).section;
  await assert.rejects(store.remove(A, 'g1', 'f1', mine.id), { code: 'NOT_SECTION_OWNER' });
  await assert.rejects(store.remove(A, 'g1', 'f1', theirs.id), { code: 'NOT_SECTION_OWNER' });

  await db.collection('collabDocs').doc(liveDocumentName('g1', 'f1', theirs.id)).set({ state: Buffer.from([1]) });
  assert.deepEqual((await store.remove(B, 'g1', 'f1', theirs.id)).deleted, [theirs.id]);
  assert.equal((await db.collection('collabDocs').doc(liveDocumentName('g1', 'f1', theirs.id)).get()).exists, false);
  await store.remove(A, 'g1', 'f1', mine.id);
  await assert.rejects(store.remove(A, 'g1', 'f1', 'default'), { code: 'LAST_SECTION' });
  assert.deepEqual(await ids(), ['default']);
});

test('nothing changes after the deadline, a submission or the lock', async () => {
  await store.init(A, 'g1', 'f1');
  const closedBy = [
    () => { clock = Date.UTC(2026, 11, 21); },
    () => db.doc('groups/g1/files/f1').update({ submitted: true }),
    () => db.doc('groups/g1').update({ locked: true }),
  ];
  for (const close of closedBy) {
    await close();
    await assert.rejects(store.create(A, 'g1', 'f1', { title: 'Late' }), { code: 'DOCUMENT_CLOSED' });
    await assert.rejects(store.update(A, 'g1', 'f1', 'default', { ownerId: 'stu-a' }), { code: 'DOCUMENT_CLOSED' });
    clock = Date.UTC(2026, 11, 1);
    await db.doc('groups/g1/files/f1').update({ submitted: false });
    await db.doc('groups/g1').update({ locked: false });
  }
  // Reading the list still works after the deadline.
  clock = Date.UTC(2026, 11, 21);
  assert.equal((await store.init(B, 'g1', 'f1')).sections.length, 1);
});
