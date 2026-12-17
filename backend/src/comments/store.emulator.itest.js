// Comments against the Firestore emulator. Run from the repo root: npm run test:stores
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createCommentStore } from './store.js';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Run this through `npm run test:stores` so the emulator is up.');
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';
const [A, B, C, OUT] = ['a', 'b', 'c', 'out'].map((uid) => ({ uid, role: 'student', email: `${uid}@x.test` }));
const LEC = { uid: 'lec', role: 'lecturer' };
const quote = { exact: 'rain', prefix: '', suffix: '' };
const code = (c) => (err) => err.code === c;
let db;
let store;
let clock;

before(() => {
  ({ db } = getAdmin());
  store = createCommentStore(db, { now: () => clock });
});
beforeEach(async () => {
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
  clock = Date.UTC(2026, 11, 1);
  await db.doc('users/a').set({ name: 'Pema' });
  await db.doc('groups/g').set({ memberIds: ['a', 'b', 'c'], lecturerIds: ['lec'], submittedToLecturers: ['lec'], locked: false, deadlineAt: new Date(Date.UTC(2026, 11, 20)) });
  await db.doc('groups/g/files/f').set({ name: 'Report', type: 'document', submitted: false });
});
const all = async () => (await db.collection('groups/g/files/f/comments').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const inboxOf = async (uid) => (await db.collection(`users/${uid}/notifications`).get()).docs.map((d) => d.data());

test('a comment has its real author; only tagged members of the group are told', async () => {
  const { id } = await store.create(A, 'g', 'f', { quote, sectionId: 's1', text: '@Dorji why?', mentions: ['b', 'b', 'a', 'out'] });
  const [c] = await all();
  assert.deepEqual([c.id, c.by, c.byName, c.mentions, c.sectionId, c.resolved, c.parentId], [id, 'a', 'Pema', ['b'], 's1', false, null]);
  const [n] = await inboxOf('b');
  assert.deepEqual([n.type, n.actorName, n.message, n.link], ['comment', 'Pema', 'mentioned you in a comment on "Report"', { view: 'workspace', groupId: 'g', fileId: 'f' }]);
  for (const uid of ['a', 'c', 'out']) assert.equal((await inboxOf(uid)).length, 0);
});

test('a reply tells the others in the thread once and opens a solved thread again', async () => {
  const { id } = await store.create(A, 'g', 'f', { quote, text: 'Q' });
  await store.create(B, 'g', 'f', { parentId: id, text: 'R' });
  await store.update(C, 'g', 'f', id, { resolved: true });
  assert.equal((await all()).find((c) => c.id === id).resolvedBy, 'c');
  await store.create(C, 'g', 'f', { parentId: id, text: 'Wait', mentions: ['b'] });
  assert.deepEqual((await inboxOf('a')).map((n) => n.message), Array(2).fill('replied to a comment on "Report"'));
  assert.deepEqual((await inboxOf('b')).map((n) => n.message), ['mentioned you in a comment on "Report"']);
  const thread = (await all()).find((c) => c.id === id);
  assert.deepEqual([thread.resolved, thread.resolvedBy], [false, null]);
  const reply = (await all()).find((c) => c.text === 'R');
  await assert.rejects(store.create(A, 'g', 'f', { parentId: reply.id, text: 'x' }), code('COMMENT_NOT_FOUND'));
  await assert.rejects(store.update(A, 'g', 'f', reply.id, { resolved: true }), code('INVALID_BODY'));
});

test('only the author edits or deletes; a thread goes with its replies', async () => {
  const { id } = await store.create(A, 'g', 'f', { quote, text: 'Q' });
  await store.create(B, 'g', 'f', { parentId: id, text: 'R' });
  await store.create(B, 'g', 'f', { quote, text: 'Other' });
  await assert.rejects(store.update(B, 'g', 'f', id, { text: 'x' }), code('NOT_COMMENT_AUTHOR'));
  await assert.rejects(store.remove(B, 'g', 'f', id), code('NOT_COMMENT_AUTHOR'));
  await store.update(A, 'g', 'f', id, { text: 'Q2' });
  assert.equal((await all()).find((c) => c.id === id).text, 'Q2');
  assert.deepEqual(await store.remove(A, 'g', 'f', id), { deleted: 2 });
  assert.deepEqual((await all()).map((c) => c.text), ['Other']);
});

test('outsiders and lecturers never comment, and nobody does once the document is closed', async () => {
  const { id } = await store.create(A, 'g', 'f', { quote, text: 'Q' });
  for (const who of [OUT, LEC, { ...A, role: 'lecturer' }]) await assert.rejects(store.create(who, 'g', 'f', { quote, text: 'x' }), code('GROUP_NOT_FOUND'));
  clock = Date.UTC(2026, 11, 21);
  await assert.rejects(store.create(A, 'g', 'f', { quote, text: 'x' }), code('DOCUMENT_CLOSED'));
  clock = Date.UTC(2026, 11, 1);
  await db.doc('groups/g/files/f').update({ submitted: true });
  await assert.rejects(store.remove(A, 'g', 'f', id), code('DOCUMENT_CLOSED'));
});
