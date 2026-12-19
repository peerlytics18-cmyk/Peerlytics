// Submitting against the Firestore emulator. Run from the repo root: npm run test:stores
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import * as Y from 'yjs';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { liveSource } from '../collab/liveSource.js';
import { createSubmissionStore, LEASE_MS } from './store.js';

process.env.FLAG_AI_CHECKS_AVAILABLE = 'true'; // off by default

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Run this through `npm run test:stores` so the emulator is up.');
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';

const NOW = Date.UTC(2026, 10, 15, 12);
const DAY = 86_400_000;
const TEXT = 'Our group report on renewable energy in Bhutan and its hydropower future.';
const pema = { uid: 'stu-1', name: 'Pema', classSection: '1IT' };
const lecturer = { uid: 'lec-1', name: 'Lecturer' };
let db;
let calls;
let clock;
let answer;

before(() => { ({ db } = getAdmin()); });
beforeEach(async () => {
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
  calls = [];
  clock = NOW;
  answer = () => ({ report: { id: 'x', scores: { aiUsageScore: 12, plagiarismScore: 5 }, aiEvaluation: 'available', aiDetectionAvailable: true, writingAnalysisAvailable: true, feedback: { summary: 'ok' } } });
  await db.doc('subscriptions/cst').set({ status: 'active', startsAt: new Date(NOW - DAY), endsAt: new Date(NOW + 30 * DAY), students: 50, aiPerMonth: 10 });
  await db.doc('groups/g1').set({
    name: 'Group 1', memberIds: ['stu-1', 'stu-2'], lecturerIds: ['lec-1'], submittedToLecturers: [], locked: false,
    deadlineAt: new Date(NOW + DAY), collegeId: 'cst', assignmentId: 'as-1',
  });
  await db.doc('groups/g1/folders/fo1').set({ id: 'fo1', name: 'Report' });
  for (const [id, name] of [['f1', 'Intro'], ['f2', 'Method']]) {
    await db.doc(`groups/g1/files/${id}`).set({ id, name, type: 'document', folderId: 'fo1', submitted: false });
    await db.doc(`documents/${id}`).set({ fileId: id, groupId: 'g1', html: `<p>${TEXT}</p>`, text: TEXT });
  }
  await db.collection('groups/g1/pasteEvents').add({ fileId: 'f2', userId: 'stu-2', userName: 'Dorji', changeType: 'paste-large', contentSnippet: 'hydropower future', timestamp: 1 });
});

const store = (source) => createSubmissionStore(db, {
  source,
  now: () => clock,
  log: () => {},
  analyze: async (input, options) => { calls.push({ input, options }); return answer(); },
});
const submit = (what = { type: 'file', id: 'f1' }, user = pema, group = 'g1') => store().submit(user, group, what);
const read = async (path) => (await db.doc(path).get()).data();

test('a file: the server reads the saved text and writes the report, the submission and the unlock', async () => {
  const { report } = await submit();
  assert.equal(calls[0].input.text, TEXT);
  assert.equal(report.id, 'sub_g1_f1');
  const saved = await read('reports/sub_g1_f1');
  assert.deepEqual([saved.userId, saved.aiScore, saved.documentContent.text], ['stu-1', 12, TEXT]);
  const sub = await read('submissions/sub_g1_f1');
  assert.deepEqual([sub.lecturerId, sub.submittedByName, sub.classSection, sub.reportId], ['lec-1', 'Pema', '1IT', 'sub_g1_f1']);
  const g = await read('groups/g1');
  assert.deepEqual([g.submittedToLecturers, g.submission.status, g.submission.name, g.locked], [['lec-1'], 'done', 'Intro', false]);
  // PEER-59: students see the grades only once the lecturer releases them.
  assert.equal(g.gradesReleased, false);
  assert.equal((await read('groups/g1/files/f1')).submitted, true);
  const { checks, checked } = await read('usage/cst/months/2026-11');
  assert.deepEqual([checks, checked], [1, 1]);
});

test('a folder hands in all its files as one check, and keeps who pasted what', async () => {
  await submit({ type: 'folder', id: 'fo1' });
  assert.equal(calls.length, 1);
  assert.match(calls[0].input.text, /# Intro[\s\S]*# Method/);
  assert.deepEqual(calls[0].input.pasteEvents.map((p) => p.userId), ['stu-2']);
  for (const id of ['f1', 'f2']) assert.equal((await read(`groups/g1/files/${id}`)).submitted, true);
  assert.equal((await read('submissions/sub_g1_fo1')).folderName, 'Report');
});

test('a group submits once, even when two members press the button together', async () => {
  const results = await Promise.allSettled([submit(), submit({ type: 'file', id: 'f2' }, { uid: 'stu-2', name: 'Dorji' })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(calls.length, 1);
  await assert.rejects(submit({ type: 'file', id: 'f2' }), { code: 'ALREADY_SUBMITTED' });
});

test('a free workspace, an outsider and a late group are refused before any analysis', async () => {
  await db.doc('groups/free').set({ memberIds: ['stu-1'], lecturerIds: ['lec-1'], collegeId: null });
  await assert.rejects(submit(undefined, pema, 'free'), { code: 'FREE_WORKSPACE' });
  await assert.rejects(submit(undefined, { uid: 'other', name: 'X' }), { code: 'GROUP_NOT_FOUND' });
  clock = NOW + DAY;
  await assert.rejects(submit(), { code: 'SUBMIT_TOO_LATE' });
  assert.equal(calls.length, 0);
  assert.equal((await db.collection('reports').get()).size, 0);
});

test('nothing written, or a missing file, is refused and the group can try again', async () => {
  await db.doc('documents/f1').update({ text: 'hi', html: '<p>hi</p>' });
  await assert.rejects(submit(), { code: 'NOTHING_TO_SUBMIT' });
  await assert.rejects(submit({ type: 'file', id: 'nope' }), { code: 'ITEM_NOT_FOUND' });
  await submit({ type: 'file', id: 'f2' });
});

test('a run that crashed can be started again after a while, not at once', async () => {
  await db.doc('groups/g1').update({ submission: { status: 'running', startedAtMs: NOW - 1000 } });
  await assert.rejects(submit(), { code: 'SUBMIT_RUNNING' });
  clock = NOW + LEASE_MS;
  await submit();
});

test('when the plan has ended, or the analysis breaks, the work still goes through', async () => {
  answer = () => { throw new Error('service down'); };
  const { report } = await submit();
  assert.equal(report.aiEvaluation, 'unavailable');
  assert.equal((await read('usage/cst/months/2026-11')).checks, 0, 'a check that gave nothing is not used up');

  await db.doc('groups/g1').update({ submission: null });
  await db.doc('subscriptions/cst').update({ endsAt: new Date(NOW - DAY) });
  calls = [];
  await submit({ type: 'file', id: 'f2' });
  assert.equal(calls.length, 0);
  assert.equal((await read('reports/sub_g1_f2')).aiEvaluation, 'unavailable');
});

test('at the monthly limit the work goes through without the AI, and says why', async () => {
  await db.doc('subscriptions/cst').update({ aiPerMonth: 0 });
  const { report } = await submit();
  assert.equal(calls.length, 0);
  assert.match(report.aiUnavailableMessage, /used its AI checks for this month/);
  assert.deepEqual((await read('groups/g1')).submittedToLecturers, ['lec-1']);
  await assert.rejects(store().recheck(lecturer, 'g1', 'sub_g1_f1'), { code: 'AI_LIMIT' });
  await db.doc('subscriptions/cst').update({ aiPerMonth: 1 });
  await store().recheck(lecturer, 'g1', 'sub_g1_f1'); // the refused try did not use up the re-check
});

test('a lecturer re-checks once; the old report stays and a failed try is not counted', async () => {
  await assert.rejects(store().recheck(lecturer, 'g1', 'sub_g1_f1'), { code: 'NOT_SUBMITTED' });
  await submit();
  await assert.rejects(store().recheck({ uid: 'lec-2' }, 'g1', 'sub_g1_f1'), { code: 'GROUP_NOT_FOUND' });

  const good = answer;
  answer = () => ({ report: { id: 'y', aiEvaluation: 'unavailable', scores: {}, feedback: {} } });
  await assert.rejects(store().recheck(lecturer, 'g1', 'sub_g1_f1'), { code: 'ANALYSIS_UNAVAILABLE' });
  answer = good;
  const { report } = await store().recheck(lecturer, 'g1', 'sub_g1_f1');
  assert.equal(report.recheckOf, 'sub_g1_f1');
  assert.equal(calls.at(-1).input.text, TEXT);
  assert.ok(await read('reports/sub_g1_f1'));
  assert.equal((await read('submissions/sub_g1_f1')).reportId, 'sub_g1_f1_recheck');
  await assert.rejects(store().recheck(lecturer, 'g1', 'sub_g1_f1_recheck'), { code: 'ALREADY_RECHECKED' });
});

test('no re-check without a running plan, or of another group\'s report', async () => {
  await submit();
  await db.doc('reports/other').set({ groupId: 'g2' });
  await assert.rejects(store().recheck(lecturer, 'g1', 'other'), { code: 'REPORT_NOT_FOUND' });
  await db.doc('subscriptions/cst').update({ status: 'revoked' });
  await assert.rejects(store().recheck(lecturer, 'g1', 'sub_g1_f1'), { code: 'PLAN_ENDED' });
});

// ── a document's paid check (billing/singleChecks.js): check only, never handing in ──

const withCheck = (status, fileId = 'f1', extra = {}) =>
  db.doc('groups/g1').update({ ...extra, paidChecks: { [fileId]: { status, paymentId: 'pay-1' } }, openChecks: ['pending', 'ready', 'running'].includes(status) ? 1 : 0 });
const freeWith = (status, fileId) => withCheck(status, fileId, { collegeId: null });
const paidStatus = async (fileId = 'f1') => (await read('groups/g1')).paidChecks[fileId].status;
const checkOnly = (fileId = 'f1', user = pema) => store().checkOnly(user, 'g1', { fileId });

test('check only: only that document is analysed, the report is kept, nothing is handed in, and it works once', async () => {
  await freeWith('ready');
  const { report } = await checkOnly();
  assert.equal(report.scores.aiUsageScore, 12);
  assert.deepEqual([calls.length, calls[0].input.text, calls[0].input.fileId], [1, TEXT, 'f1']);
  assert.equal((await read('groups/g1/aiChecks/pay-1')).checkedByName, 'Pema');
  const g = await read('groups/g1');
  assert.deepEqual([g.paidChecks.f1.status, g.openChecks, g.submission, g.submittedToLecturers], ['used', 0, undefined, []]);
  assert.equal((await db.collection('reports').get()).size + (await db.collection('submissions').get()).size, 0);
  assert.equal((await read('groups/g1/files/f1')).submitted, false);
  await assert.rejects(checkOnly(), { code: 'NO_PAID_CHECK' });
  // The check is for f1 only.
  await assert.rejects(checkOnly('f2'), { code: 'NO_PAID_CHECK' });
});

test('a paid check never lets a free workspace hand in, and handing in never uses it', async () => {
  await freeWith('ready');
  await assert.rejects(submit(), { code: 'FREE_WORKSPACE' });
  await freeWith('used');
  await assert.rejects(submit(), { code: 'FREE_WORKSPACE' });
  assert.equal(calls.length, 0);
});

test('a group with a plan hands in on the plan, and the paid check of a document stays', async () => {
  await withCheck('ready');
  await submit();
  assert.equal(await paidStatus(), 'ready');
  assert.equal((await read('usage/cst/months/2026-11')).checks, 1);
  // Without plan checks left, the work goes through without AI; the paid check is still not used.
  await db.doc('subscriptions/cst').update({ status: 'revoked' });
  await db.doc('groups/g2').set({ name: 'G2', memberIds: ['stu-1'], lecturerIds: [], collegeId: 'cst', deadlineAt: new Date(NOW + DAY), paidChecks: { f9: { status: 'ready', paymentId: 'pay-9' } } });
  await db.doc('groups/g2/files/f9').set({ id: 'f9', name: 'Mine', type: 'document' });
  await db.doc('documents/f9').set({ html: `<p>${TEXT}</p>`, text: TEXT });
  const { report } = await submit({ type: 'file', id: 'f9' }, pema, 'g2');
  assert.notEqual(report.aiEvaluation, 'available');
  assert.equal((await read('groups/g2')).paidChecks.f9.status, 'ready');
});

test('the paid check is not used up unless both the writing and the AI answered', async () => {
  await freeWith('ready');
  answer = () => ({ report: { id: 'y', aiEvaluation: 'unavailable', scores: {}, feedback: {} } });
  await assert.rejects(checkOnly(), { code: 'ANALYSIS_UNAVAILABLE' });
  answer = () => ({ report: { id: 'y', aiDetectionAvailable: true, writingAnalysisAvailable: false, scores: {}, feedback: {} } });
  await assert.rejects(checkOnly(), { code: 'ANALYSIS_UNAVAILABLE' });
  answer = () => { throw new Error('service down'); };
  await assert.rejects(checkOnly());
  assert.equal(await paidStatus(), 'ready');
  assert.equal((await read('groups/g1')).openChecks, 1);
});

test('two members checking at once pay for one analysis; outsiders, folders and unpaid documents get none', async () => {
  await freeWith('ready');
  const results = await Promise.allSettled([1, 2].map(() => checkOnly()));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(calls.length, 1);
  await assert.rejects(checkOnly('f1', { uid: 'other', name: 'X' }), { code: 'GROUP_NOT_FOUND' });
  await assert.rejects(checkOnly('fo1'), { code: 'ITEM_NOT_FOUND' });
  await freeWith('pending');
  await assert.rejects(checkOnly(), { code: 'NO_PAID_CHECK' });
});

test('while the AI is switched off, nothing is called or counted and work still goes through', async () => {
  process.env.FLAG_AI_CHECKS_AVAILABLE = 'false';
  try {
    await withCheck('ready');
    await assert.rejects(checkOnly(), { code: 'AI_OFF' });
    const { report } = await submit();
    assert.match(report.aiUnavailableMessage, /AI checking is not available right now/);
    assert.deepEqual([calls.length, await paidStatus()], [0, 'ready']);
    assert.equal((await read('usage/cst/months/2026-11')).checks, undefined);
  } finally {
    process.env.FLAG_AI_CHECKS_AVAILABLE = 'true';
  }
});

// ---- PEER-34: the text comes from the live documents, frozen while it is handed in.

const LIVE = 'What the group really wrote together in the live document, about rivers in Bhutan.';
function liveState(paragraphs) {
  const doc = new Y.Doc();
  doc.getXmlFragment('default').insert(0, paragraphs.map((text) => {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText(text)]);
    return p;
  }));
  return Buffer.from(Y.encodeStateAsUpdate(doc));
}
const storeLive = (name, paragraphs) => db.doc(`collabDocs/${name}`).set({ state: liveState(paragraphs), updatedAt: new Date() });

/** The real source (collabDocs) with a record of what was frozen, sealed and thawed. */
function watchedSource() {
  const real = liveSource(db, null);
  const events = [];
  return {
    events,
    read: real.read,
    authors: real.authors,
    freezeFile: (g, f) => {
      events.push(`freeze ${f}`);
      return { thaw: () => events.push(`thaw ${f}`), seal: () => events.push(`seal ${f}`) };
    },
  };
}

test('PEER-49: the sources and footnotes the text uses are frozen with it, and (PEER-57) the style', async () => {
  const cited = { type: 'book', title: 'Rain', year: '2023' };
  await db.doc('groups/g1/files/f1').update({ 'sources.aaaaaa': { ...cited, evil: 'x' }, 'sources.bbbbbb': { type: 'book', title: 'Not cited' }, 'notes.cccccc': 'See page 4', pageSetup: { citeStyle: 'ieee' } });
  await db.doc('documents/f1').set({ html: '<p>Rain falls on the hills <a href="#cite-aaaaaa">(Rain, 2023)</a><a href="#fn-cccccc">*</a></p>', text: 'Rain falls on the hills (Rain, 2023)*' });
  const { report } = await store().submit(pema, 'g1', { type: 'file', id: 'f1' });
  const expected = { sources: { aaaaaa: cited }, notes: { cccccc: 'See page 4' }, style: 'ieee' };
  assert.deepEqual(report.references, expected);
  assert.deepEqual((await read('submissions/sub_g1_f1')).references, expected);
});

test('the live text is handed in, not the copy a browser saved', async () => {
  await storeLive('group:g1:file:f1', [LIVE]);
  await db.doc('documents/f1').set({ html: '<p>A different text a browser saved.</p>', text: 'A different text a browser saved, long enough.' });
  const source = watchedSource();
  const { report } = await store(source).submit(pema, 'g1', { type: 'file', id: 'f1', tabs: [{ id: 'x', title: 'Forged', depth: 0, wordCount: 9 }] });
  assert.equal(calls[0].input.text, LIVE);
  assert.equal(report.documentContent.html, `<p>${LIVE}</p>`);
  assert.equal((await read('submissions/sub_g1_f1')).documentContent.text, LIVE);
  assert.equal(report.tabs, undefined, 'tabs sent by the browser are ignored');
  assert.deepEqual(source.events, ['freeze f1', 'seal f1']);
});

test('PEER-40: who wrote which text is frozen on the report and the submission, from collabAuthors', async () => {
  const doc = new Y.Doc();
  doc.clientID = 4242;
  const para = new Y.XmlElement('paragraph');
  doc.getXmlFragment('default').insert(0, [para]);
  para.insert(0, [new Y.XmlText(LIVE)]);
  await db.doc('collabDocs/group:g1:file:f1').set({ state: Buffer.from(Y.encodeStateAsUpdate(doc)), updatedAt: new Date() });
  await db.doc('collabAuthors/group:g1:file:f1').set({ clients: { 4242: { uid: 'stu-2', from: 1000, to: 2000, chars: LIVE.length, bulk: 0 } } });
  await db.doc('users/stu-2').set({ name: 'Dorji', role: 'student' }, { merge: true });
  const { report } = await store(watchedSource()).submit(pema, 'g1', { type: 'file', id: 'f1' });
  // Pema handed it in, but Dorji wrote it.
  assert.deepEqual(report.authorship.authors.map((a) => [a.uid, a.name, a.chars]), [['stu-2', 'Dorji', LIVE.length]]);
  assert.deepEqual(report.authorship.blocks, [{ n: LIVE.length, section: 0, runs: [0, LIVE.length], from: 1000, to: 2000, origin: 0 }]);
  assert.deepEqual((await read('submissions/sub_g1_f1')).authorship, report.authorship);
});

test('sections are handed in from their own documents, with who wrote what frozen on the report', async () => {
  await db.doc('groups/g1/files/f1/sections/default').set({ title: 'Introduction', order: 0, parentId: null, ownerId: 'stu-1', ownerName: 'Pema', editorIds: [], status: 'done' });
  await db.doc('groups/g1/files/f1/sections/m').set({ title: 'Method', order: 1, parentId: null, ownerId: 'stu-2', ownerName: 'Dorji', editorIds: ['stu-1'], status: 'review' });
  await storeLive('group:g1:file:f1:section:default', ['Why the rivers of Bhutan matter to everyone.']);
  await storeLive('group:g1:file:f1:section:m', ['We asked ten villages about their water.']);
  await store(watchedSource()).submit(pema, 'g1', { type: 'file', id: 'f1' });
  assert.equal(calls[0].input.text, 'Introduction\nWhy the rivers of Bhutan matter to everyone.\n\nMethod\nWe asked ten villages about their water.');
  assert.deepEqual(calls[0].input.tabs.map((t) => [t.id, t.title, t.wordCount]), [['default', 'Introduction', 8], ['m', 'Method', 7]]);
  assert.deepEqual((await read('reports/sub_g1_f1')).sections.map((x) => x.id), ['default', 'm']);
  const frozen = (await read('submissions/sub_g1_f1')).sections;
  assert.deepEqual(frozen.map((s) => [s.id, s.ownerName, s.editorIds, s.status]), [['default', 'Pema', [], 'done'], ['m', 'Dorji', ['stu-1'], 'review']]);
});

test('a refused hand-in unfreezes the file; a folder freezes every file in it', async () => {
  await storeLive('group:g1:file:f1', ['hi']);
  const source = watchedSource();
  await assert.rejects(store(source).submit(pema, 'g1', { type: 'file', id: 'f1' }), { code: 'NOTHING_TO_SUBMIT' });
  assert.deepEqual(source.events, ['freeze f1', 'thaw f1']);

  source.events.length = 0;
  await store(source).submit(pema, 'g1', { type: 'folder', id: 'fo1' });
  assert.deepEqual(source.events.sort(), ['freeze f1', 'freeze f2', 'seal f1', 'seal f2']);
});

test('a live document that can\'t be read falls back to the saved copy instead of failing', async () => {
  const source = watchedSource();
  const broken = { ...source, read: async () => { throw new Error('read failed'); } };
  await store(broken).submit(pema, 'g1', { type: 'file', id: 'f1' });
  assert.equal(calls[0].input.text, TEXT);
  assert.deepEqual(source.events, ['freeze f1', 'seal f1']);
});
