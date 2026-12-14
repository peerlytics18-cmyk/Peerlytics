import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canWriteSection, decideAccess, documentName, parseDocumentName } from './access.js';

const group = { memberIds: ['stu'], lecturerIds: ['lec'], submittedToLecturers: [] };
const file = { name: 'Report', submitted: false };

test('document names round-trip and reject anything else', () => {
  assert.equal(documentName('g1', 'file-1'), 'group:g1:file:file-1');
  assert.deepEqual(parseDocumentName('group:g1:file:file-1'), { groupId: 'g1', fileId: 'file-1', sectionId: null });
  assert.equal(documentName('g1', 'f1', 's_2'), 'group:g1:file:f1:section:s_2');
  assert.deepEqual(parseDocumentName('group:g1:file:f1:section:s_2'), { groupId: 'g1', fileId: 'f1', sectionId: 's_2' });
  for (const bad of ['', 'g1/file-1', 'group:g1', 'group:../x:file:y', 'group:g1:file:f1:extra', 'group:g1:file:f1:section:', 'group:g1:file:f1:section:a/b', null]) {
    assert.equal(parseDocumentName(bad), null, String(bad));
  }
});

test('a student member writes', () => {
  assert.deepEqual(decideAccess({ uid: 'stu', role: 'student', group, file }), { allow: true, readOnly: false });
  // Accounts without a role yet are treated like students only if they are members.
  assert.deepEqual(decideAccess({ uid: 'stu', role: null, group, file }), { allow: true, readOnly: false });
});

test('the deadline makes a document read-only, with or without the lock', () => {
  const at = (ms) => ({ ...group, deadlineAt: { toMillis: () => ms } });
  assert.equal(decideAccess({ uid: 'stu', role: 'student', group: at(1000), file, now: 999 }).readOnly, false);
  assert.equal(decideAccess({ uid: 'stu', role: 'student', group: at(1000), file, now: 1000 }).readOnly, true);
});

test('a submitted file or a locked workspace is read-only for students', () => {
  assert.deepEqual(decideAccess({ uid: 'stu', role: 'student', group, file: { submitted: true } }), { allow: true, readOnly: true });
  assert.deepEqual(decideAccess({ uid: 'stu', role: 'student', group: { ...group, locked: true }, file }), { allow: true, readOnly: true });
});

test('a lecturer reads only after a student submitted to them, never writes', () => {
  assert.deepEqual(decideAccess({ uid: 'lec', role: 'lecturer', group, file }), { allow: false, reason: 'NOT_SUBMITTED' });
  const submitted = { ...group, submittedToLecturers: ['lec'] };
  assert.deepEqual(decideAccess({ uid: 'lec', role: 'lecturer', group: submitted, file }), { allow: true, readOnly: true });
  // A lecturer listed in memberIds still gets the lecturer rule.
  const inMembers = { ...group, memberIds: ['stu', 'lec'] };
  assert.equal(decideAccess({ uid: 'lec', role: 'lecturer', group: inMembers, file }).allow, false);
});

test('outsiders, missing workspaces and missing files are refused', () => {
  assert.equal(decideAccess({ uid: 'other', role: 'student', group, file }).reason, 'NOT_A_MEMBER');
  assert.equal(decideAccess({ uid: 'other', role: 'superAdmin', group, file }).reason, 'NOT_A_MEMBER');
  assert.equal(decideAccess({ uid: 'stu', role: 'student', group: null, file }).reason, 'NO_WORKSPACE');
  assert.equal(decideAccess({ uid: 'stu', role: 'student', group, file: null }).reason, 'NO_FILE');
  assert.equal(decideAccess({ uid: null, group, file }).reason, 'NO_TOKEN');
});

test('anyone writes in a section nobody owns; an owned one only its owner and editors', () => {
  assert.equal(canWriteSection('stu', { ownerId: null }), true);
  assert.equal(canWriteSection('stu', {}), true);
  assert.equal(canWriteSection('stu', { ownerId: 'stu' }), true);
  assert.equal(canWriteSection('stu', { ownerId: 'other' }), false);
  assert.equal(canWriteSection('stu', { ownerId: 'other', editorIds: ['stu'] }), true);
  assert.equal(canWriteSection('stu', { ownerId: 'other', editorIds: 'stu' }), false);
  // A deleted section, or no user, writes nothing.
  assert.equal(canWriteSection('stu', null), false);
  assert.equal(canWriteSection(null, { ownerId: null }), false);
});
