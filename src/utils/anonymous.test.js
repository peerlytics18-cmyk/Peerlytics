import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNKNOWN_MEMBER,
  isAnonymous,
  labelsFor,
  letters,
  maskActivity,
  maskGroup,
  maskMembers,
  maskReport,
  maskSubmission,
  namerFor,
  shortCode,
} from './anonymous.js';

const group = {
  id: 'group-1',
  memberIds: ['u1', 'u2', 'u3'],
  memberNames: { u1: 'Tashi Dorji', u2: 'Pema Wangmo', u3: 'Karma Lhamo' },
  gradesReleased: false,
};

test('anonymous from hand-in until release, unless the lecturer turned it off', () => {
  assert.equal(isAnonymous(group), true);
  assert.equal(isAnonymous({ ...group, anonymousMarking: true }), true);
  assert.equal(isAnonymous({ ...group, anonymousMarking: false }), false);
  assert.equal(isAnonymous({ ...group, gradesReleased: true }), false);
  // Not handed in yet (no field), and older hand-ins without the field, show names.
  assert.equal(isAnonymous({ ...group, gradesReleased: undefined }), false);
  assert.equal(isAnonymous(null), false);
});

test('labels are letters in a scrambled, stable order, one per member', () => {
  const a = labelsFor(group);
  const b = labelsFor({ ...group, memberIds: ['u3', 'u1', 'u2'] });
  assert.deepEqual([...a.entries()].sort(), [...b.entries()].sort());
  assert.deepEqual([...a.values()].sort(), ['Student A', 'Student B', 'Student C']);
  // Another group orders the same people differently, so a letter says nothing on its own.
  const orders = new Set(['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].map((id) => [...labelsFor({ ...group, id }).keys()].join()));
  assert.ok(orders.size > 1);
  assert.equal(letters(0), 'A');
  assert.equal(letters(25), 'Z');
  assert.equal(letters(26), 'AA');
});

test('individual work gets a code from the workspace, so students never share a label', () => {
  const one = labelsFor({ id: 'own-a1-u1', individual: true, memberIds: ['u1'] });
  const two = labelsFor({ id: 'own-a1-u2', individual: true, memberIds: ['u2'] });
  assert.match(one.get('u1'), /^Student [A-Z2-9]{4}$/);
  assert.notEqual(one.get('u1'), two.get('u2'));
  assert.equal(shortCode('own-a1-u1'), shortCode('own-a1-u1'));
  const named = { id: 'own-a1-u1', individual: true, name: 'Tashi Dorji', memberIds: ['u1'], gradesReleased: false };
  assert.equal(maskGroup(named).name, one.get('u1'));
  assert.equal(maskGroup({ ...named, gradesReleased: true }).name, 'Tashi Dorji');
  assert.equal(maskGroup({ ...group, name: 'Group 2' }).name, 'Group 2');
});

test('the namer finds people by uid or by name and never lets an unknown name through', () => {
  const nameOf = namerFor(group);
  const labels = labelsFor(group);
  assert.equal(nameOf('u1', 'Tashi Dorji'), labels.get('u1'));
  assert.equal(nameOf(null, 'pema wangmo'), labels.get('u2'));
  assert.equal(nameOf('Karma Lhamo', 'Karma Lhamo'), labels.get('u3')); // versions keyed by name
  assert.equal(nameOf('u9', 'Someone Else'), UNKNOWN_MEMBER);
  assert.equal(nameOf(labels.get('u1'), labels.get('u1')), labels.get('u1')); // masking twice is harmless
  assert.equal(namerFor({ ...group, gradesReleased: true })('u1', 'Tashi Dorji'), 'Tashi Dorji');
});

test('a report keeps no name: student, flags, attribution, pastes, versions, sections, authorship', () => {
  const nameOf = namerFor(group);
  const l = labelsFor(group);
  const report = maskReport({
    userId: 'u1',
    studentName: 'Tashi Dorji',
    flaggedContent: [{ authorId: 'u2', authorName: 'Pema Wangmo', authorInitials: 'PW', text: 'x' }, { text: 'no author' }],
    authorAttribution: {
      u2: { userId: 'u2', name: 'Pema Wangmo', initials: 'PW', aiShare: 40 },
      'name:pema wangmo': { userId: 'u2', name: 'Pema Wangmo', initials: 'PW', aiShare: 40 },
    },
    pasteEvents: [{ userId: 'u3', userName: 'Karma Lhamo', words: 20 }],
    versionHistory: [{ author: 'Tashi Dorji', content: 'a' }],
    sections: [{ title: 'Intro', ownerId: 'u2', ownerName: 'Pema Wangmo' }, { title: 'Free' }],
    authorship: { version: 1, blocks: [], authors: [{ uid: 'u3', name: 'Karma Lhamo' }] },
  }, nameOf);
  const text = JSON.stringify(report);
  for (const name of ['Tashi', 'Pema', 'Karma']) assert.ok(!text.includes(name), name);
  assert.equal(report.studentName, l.get('u1'));
  assert.equal(report.flaggedContent[0].authorName, l.get('u2'));
  assert.equal(report.flaggedContent[1].authorName, undefined);
  assert.equal(report.authorAttribution[`name:${l.get('u2').toLowerCase()}`].aiShare, 40);
  assert.equal(report.pasteEvents[0].userName, l.get('u3'));
  assert.equal(report.versionHistory[0].author, l.get('u1'));
  assert.equal(report.sections[0].ownerName, l.get('u2'));
  assert.equal(report.sections[1].ownerName, undefined);
  assert.equal(report.authorship.authors[0].name, l.get('u3'));
});

test('submissions, the roster and the activity log use the same labels', () => {
  const nameOf = namerFor(group);
  const l = labelsFor(group);
  const sub = maskSubmission({ submittedBy: 'u1', submittedByName: 'Tashi Dorji', pasteEvents: [{ userId: 'u2', userName: 'Pema Wangmo' }] }, nameOf);
  assert.equal(sub.submittedByName, l.get('u1'));
  assert.equal(sub.pasteEvents[0].userName, l.get('u2'));
  const [m] = maskMembers([{ id: 'u3', name: 'Karma Lhamo', fullName: 'Karma Lhamo', email: 'k@x.bt', edits: 4 }], nameOf);
  assert.deepEqual(m, { id: 'u3', name: l.get('u3'), fullName: l.get('u3'), email: '', edits: 4 });
  const log = maskActivity([{ user: 'Pema Wangmo', action: 'edited' }, { user: 'System', action: 'handed in' }], nameOf);
  assert.deepEqual(log.map((e) => e.user), [l.get('u2'), 'System']);
  // Not anonymous: nothing changes.
  const open = namerFor({ ...group, anonymousMarking: false });
  assert.equal(maskSubmission({ submittedBy: 'u1', submittedByName: 'Tashi Dorji' }, open).submittedByName, 'Tashi Dorji');
});
