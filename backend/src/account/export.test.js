// PEER-60: "Download my data" holds your own records only, and grades only once released.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { exportAccount } from './export.js';

const AT = new Date('2026-12-01T10:00:00Z');

function seed() {
  return fakeFirestore({
    'users/me': { name: 'Pema', email: 'pema@x.bt', role: 'student', classSection: '1IT', createdAt: AT, secretField: 'never' },
    'users/me/notifications/n1': { type: 'info', message: 'hello', actorName: 'Dr Tashi', read: false, createdAt: AT },
    'users/me/fcmTokens/t1': { token: 'device-token' },
    'studentClasses/me': { classId: 'k1', name: '1IT' },
    'groups/g1': { name: 'Group 1', assignmentTitle: 'Essay', memberIds: ['me', 'other'], memberNames: { me: 'Pema', other: 'Dorji' }, submittedToLecturers: ['lec'], gradesReleased: true, deadlineAt: AT },
    'groups/g2': { name: 'Group 2', memberIds: ['me'], submittedToLecturers: ['lec'], gradesReleased: false },
    'groups/g3': { name: 'Not mine', memberIds: ['other'] },
    'analytics/g1/members/me': { edits: 40, timeSpent: 55 },
    'analytics/g1/members/other': { edits: 99, timeSpent: 99 },
    'groups/g1/tasks/t1': { assigneeId: 'me', title: 'Intro', done: true },
    'groups/g1/tasks/t2': { assigneeId: 'other', title: 'Theirs', done: false },
    'groups/g1/pasteEvents/p1': { userId: 'me', fileId: 'f1', changeType: 'paste', contentSnippet: 'my paste', createdAt: AT },
    'groups/g1/pasteEvents/p2': { userId: 'other', contentSnippet: 'their paste' },
    'groups/g1/grades/me': { grade: 8, partNotes: { writing: 'Clear' }, overrideReason: 'Good sources', updatedAt: AT },
    'groups/g1/grades/other': { grade: 5 },
    'groups/g1/overrides/o1': { memberId: 'me', grade: 8, suggestedGrade: 7, reason: 'Good sources', createdAt: AT },
    'groups/g2/grades/me': { grade: 3 },
    'submissions/s1': { userId: 'me', workspaceId: 'g1', fileName: 'Report', status: 'submitted', createdAt: AT },
    'reports/r1': { userId: 'me', groupId: 'g1', fileName: 'Report', createdAt: AT, analytics: [{ uid: 'other', edits: 99 }] },
    'feedback/f1': { uid: 'me', kind: 'idea', message: 'Dark mode please', status: 'new', createdAt: AT },
    'feedback/f2': { uid: 'other', kind: 'problem', message: 'not mine', status: 'new' },
  });
}

test('the export has your own records, in plain JSON', async () => {
  const out = await exportAccount(seed(), 'me', { now: () => AT.getTime() });
  assert.equal(out.exportedAt, AT.toISOString());
  assert.deepEqual(out.profile.name, 'Pema');
  assert.equal(out.profile.createdAt, AT.toISOString());
  assert.equal(out.profile.secretField, undefined);
  assert.equal(out.pushDevices, 1);
  assert.deepEqual(out.class, { classId: 'k1', name: '1IT' });
  assert.deepEqual(out.workspaces.map((w) => w.id).sort(), ['g1', 'g2']);
  const g1 = out.workspaces.find((w) => w.id === 'g1');
  assert.deepEqual(g1.writing, { edits: 40, minutes: 55, lastActive: null });
  assert.deepEqual(g1.tasks.map((t) => t.title), ['Intro']);
  assert.deepEqual(g1.pasteEvents.map((p) => p.pastedText), ['my paste']);
  assert.deepEqual(g1.grade, { grade: 8, partNotes: { writing: 'Clear' }, note: 'Good sources', updatedAt: AT.toISOString() });
  assert.equal(g1.gradeChanges.length, 1);
  assert.equal(g1.memberCount, 2);
  assert.ok(!JSON.stringify(out).includes('Dorji'), 'no other member is named');
  assert.ok(!JSON.stringify(out).includes('device-token'));
  assert.deepEqual(out.handIns.map((s) => s.workspaceId), ['g1']);
  assert.deepEqual(out.reports, [{ id: 'r1', groupId: 'g1', fileName: 'Report', at: AT.toISOString() }]);
  assert.deepEqual(out.notifications.map((n) => n.from), ['Dr Tashi']);
  assert.deepEqual(out.feedbackSent.map((f) => f.message), ['Dark mode please']);
});

test('a grade that is not released yet stays out', async () => {
  const out = await exportAccount(seed(), 'me');
  const g2 = out.workspaces.find((w) => w.id === 'g2');
  assert.deepEqual([g2.gradesReleased, g2.grade, g2.gradeChanges], [false, null, []]);
});
