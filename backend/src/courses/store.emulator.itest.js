// The class and module store against the Firestore emulator: npm run test:stores, from the repo
// root. Documents written here are test fixtures, not app data.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createCourseStore } from './store.js';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run this through `npm run test:stores` so the emulator is up.');

const person = (uid, role) => ({ uid, role, collegeId: 'cst', email: `${uid}@example.com`, name: uid.toUpperCase() });
const [lec1, lec2] = ['lec1', 'lec2'].map((u) => person(u, 'lecturer'));
const [stu1, stu2, stu3] = ['stu1', 'stu2', 'stu3'].map((u) => person(u, 'student'));
const code = (c) => (err) => err.code === c;
const DAY = 86_400_000;
const RUBRIC = { time: 0.1, edits: 0.2, writing: 0.5, tasks: 0.2 };

let db;
let store;
let clock = Date.now();

before(async () => {
  ({ db } = getAdmin());
  const project = process.env.GCLOUD_PROJECT || 'demo-peerlytics';
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('subscriptions/s1').set({ kind: 'semester', collegeId: 'cst', status: 'active', plan: { name: 'Semester' }, startsAt: new Date(0), endsAt: new Date(Date.UTC(2100, 0, 1)), seats: 4, studentsCounted: 0, wordsTotal: 10_000, wordsUsed: 0, wordsReserved: 0 });
  store = createCourseStore(db, { now: () => clock, covered: async (user) => user.uid !== 'lec-free' });
});

const GROUPS = { groupCount: 2, groupSize: 2 };
const oneOf = (results, errorCode) => {
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, errorCode);
};

test('ending an assignment closes joining and schedules open workspaces without deleting them', async () => {
  const owner = person('end-owner', 'lecturer');
  const klass = await store.createClass(owner, { name: 'ENDTEST', collegeRef: 'cst' });
  const module = await store.createCourse(owner, { classId: klass.id, code: 'END1', title: 'Course' });
  const assignment = await store.createAssignment(owner, module.id, {
    title: 'Work', brief: 'Write', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, groupCount: 2, groupSize: 2,
  });
  const ended = await store.updateAssignment(owner.uid, assignment.id, { terminate: true });
  assert.equal(ended.terminated, true);
  assert.equal(ended.joinOpen, false);
  assert.equal(Date.parse(ended.deadline), clock);
  const groups = await db.collection('groups').where('assignmentId', '==', assignment.id).get();
  assert.equal(groups.size, 2);
  for (const group of groups.docs) assert.equal(group.get('deadlineAt').toMillis(), clock);
  assert.equal((await db.doc(`assignments/${assignment.id}`).get()).exists, true);
});

test('deleting a class removes its unused modules, codes and memberships', async () => {
  const owner = person('delete-owner', 'lecturer');
  const student = person('delete-student', 'student');
  const klass = await store.createClass(owner, { name: 'DELETE1', collegeRef: 'cst' });
  const module = await store.createCourse(owner, { classId: klass.id, code: 'DEL1', title: 'Unused' });
  await store.postAnnouncement(owner, module.id, { body: 'Notice' });
  await store.joinClass(student, klass.joinCode);
  await store.deleteClass(owner.uid, klass.id);
  assert.equal((await db.doc(`classes/${klass.id}`).get()).exists, false);
  assert.equal((await db.doc(`courses/${module.id}`).get()).exists, false);
  assert.equal((await db.collection(`courses/${module.id}/announcements`).get()).empty, true);
  assert.equal((await db.doc(`studentClasses/${student.uid}`).get()).exists, false);
  assert.equal((await db.doc(`joinCodes/${klass.joinCode}`).get()).exists, false);
  assert.equal((await db.collection(`classes/${klass.id}/members`).get()).empty, true);
  await store.createClass(owner, { name: 'DELETE1', collegeRef: 'cst' });
});

test('deleting a class with assignments leaves its records intact', async () => {
  const owner = person('protected-owner', 'lecturer');
  const klass = await store.createClass(owner, { name: 'PROTECT1', collegeRef: 'cst' });
  const module = await store.createCourse(owner, { classId: klass.id, code: 'PRO1', title: 'Course' });
  const assignment = await store.createAssignment(owner, module.id, {
    title: 'Work', brief: 'Write', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, individual: true,
  });
  await assert.rejects(store.deleteClass(owner.uid, klass.id), code('CLASS_NOT_EMPTY'));
  assert.equal((await db.doc(`classes/${klass.id}`).get()).exists, true);
  assert.equal((await db.doc(`courses/${module.id}`).get()).exists, true);
  assert.equal((await db.doc(`assignments/${assignment.id}`).get()).exists, true);
});

describe('classes and modules on Firestore', () => {
  let it1;
  let ee1;
  let course;
  let assignment;

  test('a lecturer makes classes; a name is used once per college', async () => {
    it1 = await store.createClass(lec1, { name: '1IT', collegeRef: 'cst' });
    ee1 = await store.createClass(lec2, { name: '1EE', collegeRef: 'cst' });
    assert.match(it1.joinCode, /^[A-HJKMNP-Z2-9]{8}$/);
    assert.equal(it1.isOwner, true);
    await assert.rejects(store.createClass(lec2, { name: '1IT', collegeRef: 'cst' }), code('CLASS_NAME_TAKEN'));
    const other = await store.createClass(lec2, { name: '1IT', collegeRef: 'other' });
    await store.deleteClass('lec2', other.id);
    const again = await store.createClass(lec2, { name: '1IT', collegeRef: 'other' }); // the name is free again
    await store.deleteClass('lec2', again.id);
  });

  test('two lecturers adding the same class at once make one', async () => {
    const results = await Promise.allSettled([lec1, lec2].map((l) => store.createClass(l, { name: '9ZZ', collegeRef: 'cst' })));
    oneOf(results, 'CLASS_NAME_TAKEN');
    const made = results.find((r) => r.status === 'fulfilled').value;
    await store.deleteClass(results[0].status === 'fulfilled' ? 'lec1' : 'lec2', made.id);
  });

  test('a student is in one class only, even when two joins race', async () => {
    oneOf(await Promise.allSettled([store.joinClass(stu1, it1.joinCode), store.joinClass(stu1, ee1.joinCode)]), 'ALREADY_IN_CLASS');
    const [mine] = await store.listClasses('stu1');
    if (mine.name !== '1IT') {
      await store.removeClassMember('lec2', ee1.id, 'stu1');
      await store.joinClass(stu1, it1.joinCode);
    }
    const again = await store.joinClass(stu1, it1.joinCode); // harmless
    assert.equal(again.name, '1IT');
    assert.equal(again.studentCount, 1);
    assert.equal('joinCode' in again || 'lecturerCode' in again, false, 'students never see the codes');
  });

  test('PEER-43: a student leaves their class and can join another', async () => {
    await assert.rejects(store.leaveClass('stu1', ee1.id), code('CLASS_NOT_FOUND'));
    await store.leaveClass('stu1', it1.id);
    assert.deepEqual(await store.listClasses('stu1'), []);
    assert.equal((await db.doc(`classes/${it1.id}`).get()).get('studentCount'), 0);
    assert.equal((await db.doc(`classes/${it1.id}/members/stu1`).get()).exists, false);
    await assert.rejects(store.leaveClass('stu1', it1.id), code('CLASS_NOT_FOUND'));
    assert.equal((await store.joinClass(stu1, it1.joinCode)).studentCount, 1);
  });

  test('lecturers join many classes, with the lecturer code only', async () => {
    await assert.rejects(store.joinClass(lec2, it1.joinCode), code('JOIN_CODE_INVALID'));
    await assert.rejects(store.joinClass(stu2, it1.lecturerCode), code('JOIN_CODE_INVALID'));
    await assert.rejects(store.joinClass(stu2, '../../X'), code('JOIN_CODE_INVALID'));
    await store.joinClass(lec2, it1.lecturerCode);
    assert.deepEqual((await store.listClasses('lec2')).map((c) => c.name), ['1EE', '1IT']);
  });

  test('joining can be turned off and the codes replaced', async () => {
    await store.updateClass('lec1', it1.id, { joinEnabled: false });
    await assert.rejects(store.joinClass(stu2, it1.joinCode), code('JOINING_CLOSED'));
    const changed = await store.updateClass('lec1', it1.id, { joinEnabled: true, newCodes: true });
    assert.notEqual(changed.joinCode, it1.joinCode);
    await assert.rejects(store.joinClass(stu2, it1.joinCode), code('JOIN_CODE_INVALID'));
    await store.joinClass(stu2, changed.joinCode);
    await assert.rejects(store.updateClass('lec-none', it1.id, { joinEnabled: false }), code('CLASS_NOT_FOUND'));
  });

  test('a module is seen by its class and its lecturer, and nobody else', async () => {
    await store.joinClass(stu3, ee1.joinCode);
    course = await store.createCourse(lec1, { classId: it1.id, code: 'cte101', title: 'Programming', description: '' });
    assert.equal(course.code, 'CTE101');
    assert.equal(course.className, '1IT');
    assert.deepEqual((await store.listCourses('stu1')).map((c) => c.id), [course.id]);
    assert.deepEqual(await store.listCourses('stu3'), []);
    assert.deepEqual(await store.listCourses('lec2'), [], 'in the class, but not teaching this module');
    await assert.rejects(store.getCourse('stu3', course.id), code('COURSE_NOT_FOUND'));
    await assert.rejects(store.createCourse(lec1, { classId: ee1.id, code: 'XX', title: 'Nope' }), code('CLASS_NOT_FOUND'));
  });

  test('announcements and assignments come from the module lecturer', async () => {
    await store.postAnnouncement(lec1, course.id, { body: 'Welcome\nBring a laptop' });
    await assert.rejects(store.postAnnouncement(lec2, course.id, { body: 'x' }), code('COURSE_NOT_FOUND'));
    await assert.rejects(store.createAssignment(lec2, course.id, { title: 'x', brief: 'x', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, ...GROUPS }), code('COURSE_NOT_FOUND'));
    const body = { title: 'Report', brief: 'Write it', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, ...GROUPS };
    await assert.rejects(store.createAssignment({ ...lec1, uid: 'lec-free' }, course.id, body), code('PLAN_NEEDED'));
    assignment = await store.createAssignment(lec1, course.id, body);
    const page = await store.getCourse('stu1', course.id);
    assert.equal(page.announcements[0].authorName, 'LEC1');
    const { joinCode, ...shown } = assignment;
    assert.match(joinCode, /^[A-HJKMNP-Z2-9]{8}$/);
    assert.deepEqual(page.assignments, [shown], 'students do not see the code');
    assert.deepEqual((await store.getCourse('lec1', course.id)).assignments, [assignment]);
    // PEER-41: only the module's own lecturers get its controls, and only its owner may delete it.
    assert.deepEqual([page.teaches, page.isOwner], [false, false]);
    const mine = await store.getCourse('lec1', course.id);
    assert.deepEqual([mine.teaches, mine.isOwner], [true, true]);
    assert.equal(page.nextAssignment.title, 'Report');
    assert.deepEqual(page.members.map((m) => [m.name, m.role]), [['LEC1', 'lecturer'], ['STU1', 'student'], ['STU2', 'student']]);
    assert.equal(JSON.stringify(page.members).includes('@'), false, 'no email addresses');
  });

  const groups = async () => (await store.getCourse('lec1', course.id)).groups;
  const people = async () => (await groups()).map((g) => g.members.map((m) => m.uid));
  const outsider = (n) => person(`out${n}`, 'student'); // has the code, is in no class

  test('an assignment comes with its empty groups', async () => {
    const made = await groups();
    assert.deepEqual(made.map((g) => [g.name, g.status, g.members]), [['Group 1', 'open', []], ['Group 2', 'open', []]]);
    const live = (await db.doc(`groups/${made[0].id}`).get()).data();
    assert.deepEqual([live.lecturerIds, live.memberIds, live.maxPeople, live.locked], [['lec1'], [], 2, false]);
    assert.equal(live.deadlineAt.toDate().toISOString(), assignment.deadline);
  });

  test('a classmate joins from the module; others need the code', async () => {
    const [g1, g2] = await groups();
    await store.joinGroup(stu1, assignment.id, { groupId: g1.id });
    await store.joinGroup(stu1, assignment.id, { groupId: g1.id }); // harmless
    await assert.rejects(store.joinGroup(stu1, assignment.id, { groupId: g2.id }), code('ALREADY_IN_GROUP'));
    await assert.rejects(store.joinGroup(outsider(1), assignment.id, { groupId: g1.id }), code('ASSIGNMENT_NOT_FOUND'));
    await assert.rejects(store.joinGroup(outsider(1), assignment.id, { groupId: g1.id, code: 'ABCDEFGH' }), code('JOIN_CODE_INVALID'));
    await assert.rejects(store.joinGroup(outsider(1), assignment.id, { groupId: 'no-such', code: assignment.joinCode }), code('GROUP_NOT_FOUND'));
    assert.equal((await db.doc('users/stu1').get()).get('groupId'), g1.id);
    assert.equal((await db.doc(`analytics/${g1.id}/members/stu1`).get()).get('name'), 'STU1');
  });

  test('one box takes both kinds of code', async () => {
    const seen = await store.useCode(outsider(1), assignment.joinCode);
    assert.deepEqual([seen.kind, seen.title, seen.courseCode, seen.groupSize], ['assignment', 'Report', 'CTE101', 2]);
    assert.deepEqual(seen.groups.map((g) => g.members.map((m) => m.name)), [['STU1'], []]);
    assert.equal('joinCode' in seen, false);
    await assert.rejects(store.useCode(lec2, assignment.joinCode), code('JOIN_CODE_INVALID'));
    await assert.rejects(store.joinClass(outsider(1), assignment.joinCode), code('JOIN_CODE_INVALID'));
    assert.equal((await store.useCode(stu3, ee1.joinCode)).kind, 'class');
  });

  test('the last place goes to one student when two ask at once', async () => {
    const [g1] = await groups();
    const join = (n) => store.joinGroup(outsider(n), assignment.id, { groupId: g1.id, code: assignment.joinCode });
    oneOf(await Promise.allSettled([join(1), join(2)]), 'GROUP_FULL');
    assert.equal((await people())[0].length, 2);
  });

  test('one student asking for two groups at once gets one', async () => {
    const [, g2] = await groups();
    const g3 = await store.addGroup(lec1, assignment.id);
    assert.equal(g3.name, 'Group 3');
    const join = (groupId) => store.joinGroup(outsider(5), assignment.id, { groupId, code: assignment.joinCode });
    oneOf(await Promise.allSettled([join(g2.id), join(g3.id)]), 'ALREADY_IN_GROUP');
    assert.equal((await people()).flat().filter((uid) => uid === 'out5').length, 1);
  });

  test('joining can be closed and the code replaced', async () => {
    const [, g2] = await groups();
    await assert.rejects(store.updateAssignment('lec2', assignment.id, { joinOpen: false }), code('ASSIGNMENT_NOT_FOUND'));
    await store.updateAssignment('lec1', assignment.id, { joinOpen: false });
    await assert.rejects(store.joinGroup(stu2, assignment.id, { groupId: g2.id }), code('GROUPS_CLOSED'));
    const changed = await store.updateAssignment('lec1', assignment.id, { joinOpen: true, newCode: true });
    await assert.rejects(store.useCode(stu2, assignment.joinCode), code('JOIN_CODE_INVALID'));
    assignment = changed;
  });

  test('the lecturer moves a student, or takes them out', async () => {
    const [g1, g2, g3] = await groups();
    const free = [g2, g3].find((g) => g.members.length === 0);
    await assert.rejects(store.moveStudent(lec2, assignment.id, 'stu1', free.id), code('ASSIGNMENT_NOT_FOUND'));
    await assert.rejects(store.moveStudent(lec1, assignment.id, 'nobody', free.id), code('MEMBER_NOT_FOUND'));
    await assert.rejects(store.moveStudent(lec1, assignment.id, 'out5', g1.id), code('GROUP_FULL'));
    await store.moveStudent(lec1, assignment.id, 'stu1', free.id);
    assert.deepEqual((await groups()).find((g) => g.id === free.id).members, [{ uid: 'stu1', name: 'STU1' }]);
    assert.equal((await people())[0].includes('stu1'), false);
    assert.equal((await db.doc('users/stu1').get()).get('groupId'), free.id);
    assert.equal((await db.doc(`analytics/${g1.id}/members/stu1`).get()).exists, false, 'no work there, so no trace');
    const notes = await db.collection('users/stu1/notifications').get();
    assert.equal(notes.size, 1);
    const [note] = notes.docs.map((d) => d.data());
    assert.deepEqual([note.type, note.actorName, note.link], ['moved', 'LEC1', { view: 'workspace', groupId: free.id }], 'PEER-38: who moved them, and to where');
    await store.moveStudent(lec1, assignment.id, 'out5', null);
    assert.equal((await people()).flat().includes('out5'), false);
    await store.joinGroup(outsider(5), assignment.id, { groupId: g1.id, code: assignment.joinCode }); // the place is free again
  });

  test('a subscription has seats for so many students, each counted once (PEER-73)', async () => {
    const used = async () => (await db.doc('subscriptions/s1').get()).get('studentsCounted');
    assert.equal(await used(), 3, 'stu1, out5 and out1 or out2, however often they moved');
    const extra = await store.addGroup(lec1, assignment.id);
    const join = (n) => store.joinGroup(outsider(n), assignment.id, { groupId: extra.id, code: assignment.joinCode });
    oneOf(await Promise.allSettled([join(7), join(8)]), 'STUDENT_LIMIT');
    assert.equal(await used(), 4);
    await db.doc('subscriptions/s1').update({ seats: 50 });
  });

  test('a student with work in a group leaves a record of it', async () => {
    const [g1, ...rest] = await groups();
    await db.doc(`analytics/${g1.id}/members/out5`).update({ edits: 12 });
    const to = rest.find((g) => g.members.length < 2);
    await store.moveStudent(lec1, assignment.id, 'out5', to.id);
    assert.equal((await db.doc(`analytics/${g1.id}/members/out5`).get()).get('edits'), 12);
  });

  test('individual work: no groups to pick; each student starts their own workspace once', async () => {
    const body = { title: 'Essay', brief: 'On your own', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, individual: true };
    const solo = await store.createAssignment(lec1, course.id, body);
    assert.deepEqual([solo.individual, solo.groupCount, solo.groupSize], [true, 0, 1]);
    const ofSolo = async (uid) => (await store.getCourse(uid, course.id)).groups.filter((g) => g.assignmentId === solo.id);
    assert.deepEqual(await ofSolo('lec1'), [], 'nothing is made before students start');

    const mine = await store.joinGroup(stu2, solo.id, {});
    assert.deepEqual([mine.name, mine.individual, mine.members.map((m) => m.uid)], ['STU2', true, ['stu2']]);
    const live = (await db.doc(`groups/${mine.id}`).get()).data();
    assert.deepEqual([live.memberIds, live.maxPeople, live.individual, live.collegeId, live.assignmentId, live.lecturerIds], [['stu2'], 1, true, 'cst', solo.id, ['lec1']]);
    assert.ok((await db.doc(`analytics/${mine.id}/members/stu2`).get()).exists);
    assert.equal((await store.joinGroup(stu2, solo.id, { groupId: 'ignored' })).id, mine.id, 'starting twice opens the same one');

    // Two tries at once make one workspace.
    const both = await Promise.all([1, 2].map(() => store.joinGroup(outsider(9), solo.id, { code: solo.joinCode })));
    assert.equal(both[0].id, both[1].id);
    await assert.rejects(store.joinGroup(outsider(10), solo.id, {}), code('ASSIGNMENT_NOT_FOUND'));

    // Students see only their own workspace; the lecturer sees all of them.
    assert.deepEqual((await ofSolo('lec1')).map((g) => g.name).sort(), ['OUT9', 'STU2']);
    assert.deepEqual((await ofSolo('stu2')).map((g) => g.name), ['STU2']);
    assert.deepEqual((await store.useCode(outsider(9), solo.joinCode)).groups.map((g) => g.name), ['OUT9']);

    await assert.rejects(store.addGroup(lec1, solo.id), code('INDIVIDUAL_ASSIGNMENT'));
    await assert.rejects(store.moveStudent(lec1, solo.id, 'stu2', null), code('INDIVIDUAL_ASSIGNMENT'));
    await store.updateAssignment('lec1', solo.id, { joinOpen: false });
    await assert.rejects(store.joinGroup(outsider(11), solo.id, { code: solo.joinCode }), code('GROUPS_CLOSED'));
  });

  test('nothing about groups changes after the deadline', async () => {
    const [g1] = (await groups()).filter((g) => g.assignmentId === assignment.id);
    clock += 2 * DAY;
    await assert.rejects(store.joinGroup(stu2, assignment.id, { groupId: g1.id }), code('DEADLINE_PASSED'));
    await assert.rejects(store.addGroup(lec1, assignment.id), code('DEADLINE_PASSED'));
    await assert.rejects(store.moveStudent(lec1, assignment.id, 'stu1', null), code('DEADLINE_PASSED'));
    assert.equal((await store.listCourses('stu1'))[0].nextAssignment, null);
  });

  test('who may be removed, and when a class may be deleted', async () => {
    await assert.rejects(store.removeClassMember('lec2', it1.id, 'lec1'), code('CLASS_OWNER_STAYS'));
    await assert.rejects(store.deleteClass('lec1', it1.id), code('CLASS_NOT_EMPTY'));
    await assert.rejects(store.deleteClass('lec2', it1.id), code('FORBIDDEN'));
    await assert.rejects(store.removeClassMember('lec1', it1.id, 'stu3'), code('MEMBER_NOT_FOUND'));
    await store.removeClassMember('lec1', it1.id, 'stu1');
    assert.deepEqual(await store.listCourses('stu1'), [], 'a removed student loses the modules');
    assert.ok((await people()).flat().includes('stu1'), 'their group still lists them');
    await store.joinClass(stu1, ee1.joinCode); // and can now join another class
    const extra = await store.createCourse(lec2, { classId: it1.id, code: 'x1', title: 'Other' });
    await assert.rejects(store.removeClassMember('lec2', it1.id, 'lec2'), code('TEACHES_MODULES'));
    await db.doc(`courses/${extra.id}`).delete();
    await store.removeClassMember('lec2', it1.id, 'lec2'); // leaving
    assert.deepEqual((await store.listClasses('lec2')).map((c) => c.name), ['1EE']);
    assert.deepEqual((await store.listClassMembers('lec1', it1.id)).map((m) => [m.uid, m.role]), [['lec1', 'lecturer'], ['stu2', 'student']]);
  });
});

describe('PEER-37: editing and deleting modules, announcements, assignments and groups', () => {
  const lec = person('lec9', 'lecturer');
  const other = person('lec8', 'lecturer');
  const noCollege = { ...person('lec7', 'lecturer'), collegeId: null }; // no plan places to count
  const stu = { ...person('stu9', 'student'), collegeId: null };
  const work = (extra = {}) => ({ title: 'Lab', brief: 'Do it', deadline: new Date(clock + DAY).toISOString(), rubric: RUBRIC, ...GROUPS, ...extra });
  const auditOf = async (action) => (await db.collection('auditLog').where('action', '==', action).get()).docs.map((d) => d.data());
  const page = () => store.getCourse('lec9', mod.id);
  let cls;
  let mod;

  test('a module is edited, and its code follows onto its assignments and groups', async () => {
    cls = await store.createClass(lec, { name: '5IT', collegeRef: 'cst' });
    mod = await store.createCourse(lec, { classId: cls.id, code: 'net101', title: 'Networks' });
    const a = await store.createAssignment(lec, mod.id, work());
    const changed = await store.updateCourse(lec, mod.id, { code: 'net102', description: 'Layers' });
    assert.deepEqual([changed.code, changed.title, changed.description], ['NET102', 'Networks', 'Layers']);
    assert.equal((await db.doc(`assignments/${a.id}`).get()).get('courseCode'), 'NET102');
    const { groups } = await page();
    assert.equal(groups.length, 2);
    for (const g of groups) assert.equal((await db.doc(`groups/${g.id}`).get()).get('courseCode'), 'NET102');
    // PEER-43: every group keeps the assignment's weights for the suggested grade.
    const weights = (await db.doc(`assignments/${a.id}`).get()).get('rubric');
    for (const g of groups) assert.deepEqual((await db.doc(`groups/${g.id}`).get()).get('rubric'), weights);
    await assert.rejects(store.updateCourse(other, mod.id, { title: 'Mine now' }), code('COURSE_NOT_FOUND'));
  });

  test('announcements are edited and deleted by the module lecturer only', async () => {
    const ann = await store.postAnnouncement(lec, mod.id, { body: 'Room 3' });
    await assert.rejects(store.editAnnouncement(other, mod.id, ann.id, { body: 'x' }), code('COURSE_NOT_FOUND'));
    await assert.rejects(store.deleteAnnouncement(other, mod.id, ann.id), code('COURSE_NOT_FOUND'));
    const edited = await store.editAnnouncement(lec, mod.id, ann.id, { body: 'Room 4' });
    assert.equal(edited.body, 'Room 4');
    const [shown] = (await page()).announcements;
    assert.deepEqual([shown.body, shown.editedAt, shown.authorName], ['Room 4', edited.editedAt, 'LEC9']);
    await store.deleteAnnouncement(lec, mod.id, ann.id);
    assert.deepEqual((await page()).announcements, []);
    await assert.rejects(store.deleteAnnouncement(lec, mod.id, ann.id), code('ANNOUNCEMENT_NOT_FOUND'));
  });

  test('a new title reaches every group; an empty group goes and its number is used again', async () => {
    const [a] = (await page()).assignments;
    await store.updateAssignment('lec9', a.id, { wordGoal: { min: 1000, max: 1500 } });
    const goals = async () => (await db.collection('groups').where('assignmentId', '==', a.id).get()).docs.map((d) => d.get('wordGoal'));
    assert.ok((await goals()).length > 1 && (await goals()).every((g) => g.min === 1000 && g.max === 1500));
    assert.equal((await store.updateAssignment('lec9', a.id, { wordGoal: null })).wordGoal, null);
    assert.ok((await goals()).every((g) => g === null));
    // PEER-65: anonymous marking is on by default, shown on the assignment, and follows onto its groups.
    const marks = async () => (await db.collection('groups').where('assignmentId', '==', a.id).get()).docs.map((d) => d.get('anonymousMarking'));
    assert.equal(a.anonymousMarking, true);
    assert.ok((await marks()).every((m) => m === true));
    assert.equal((await store.updateAssignment('lec9', a.id, { anonymousMarking: false })).anonymousMarking, false);
    assert.ok((await marks()).every((m) => m === false));
    await store.updateAssignment('lec9', a.id, { anonymousMarking: true });
    const updated = await store.updateAssignment('lec9', a.id, { title: 'Lab 1', brief: 'New brief' });
    assert.deepEqual([updated.title, updated.brief], ['Lab 1', 'New brief']);
    let { groups } = await page();
    assert.deepEqual(groups.map((g) => g.assignmentTitle), ['Lab 1', 'Lab 1']);
    await assert.rejects(store.deleteGroup(other, a.id, groups[0].id), code('ASSIGNMENT_NOT_FOUND'));
    await store.deleteGroup(lec, a.id, groups[0].id);
    await assert.rejects(store.deleteGroup(lec, a.id, groups[1].id), code('LAST_GROUP'));
    await assert.rejects(store.deleteGroup(lec, a.id, groups[0].id), code('GROUP_NOT_FOUND'));
    assert.equal((await store.addGroup(lec, a.id)).name, 'Group 1');
    ({ groups } = await page());
    assert.deepEqual(groups.map((g) => g.name), ['Group 1', 'Group 2']);
    assert.equal((await db.doc(`assignments/${a.id}`).get()).get('groupCount'), 2);
    const [entry] = await auditOf('Group removed');
    assert.deepEqual([entry.collegeIds, entry.actorUid, entry.target], [['cst'], 'lec9', 'NET102 · Lab 1 · Group 1']);
  });

  test('a module with an assignment stays; an assignment nobody started goes with its groups', async () => {
    await assert.rejects(store.deleteCourse(lec, mod.id), code('COURSE_NOT_EMPTY'));
    const { assignments: [a], groups } = await page();
    const joinCode = (await db.doc(`assignments/${a.id}`).get()).get('joinCode');
    await db.doc(`groups/${groups[0].id}/notifications/n1`).set({ message: 'left over' });
    await assert.rejects(store.deleteAssignment(other, a.id), code('ASSIGNMENT_NOT_FOUND'));
    await store.deleteAssignment(lec, a.id);
    assert.equal((await db.doc(`assignments/${a.id}`).get()).exists, false);
    assert.equal((await db.doc(`joinCodes/${joinCode}`).get()).exists, false);
    for (const g of groups) assert.equal((await db.doc(`groups/${g.id}`).get()).exists, false);
    assert.equal((await db.doc(`groups/${groups[0].id}/notifications/n1`).get()).exists, false);
    const [entry] = await auditOf('Assignment deleted');
    assert.deepEqual([entry.collegeIds, entry.details.groups], [['cst'], 2]);
  });

  test('only the lecturer who made a module deletes it, with its announcements', async () => {
    await store.postAnnouncement(lec, mod.id, { body: 'Bye' });
    await assert.rejects(store.deleteCourse(other, mod.id), code('COURSE_NOT_FOUND'));
    await store.deleteCourse(lec, mod.id);
    assert.equal((await db.doc(`courses/${mod.id}`).get()).exists, false);
    assert.equal((await db.collection(`courses/${mod.id}/announcements`).get()).size, 0);
    assert.equal((await auditOf('Module deleted'))[0].target, '5IT · NET102 Networks');
    await store.deleteClass('lec9', cls.id); // the class is empty again
  });

  test('work a student started is never deleted', async () => {
    const c = await store.createClass(noCollege, { name: '6IT', collegeRef: null });
    const m = await store.createCourse(noCollege, { classId: c.id, code: 'x2', title: 'Other' });
    const a = await store.createAssignment(noCollege, m.id, work());
    const [g1] = (await store.getCourse('lec7', m.id)).groups;
    await store.joinGroup(stu, a.id, { groupId: g1.id, code: a.joinCode });
    await assert.rejects(store.deleteGroup(noCollege, a.id, g1.id), code('GROUP_NOT_EMPTY'));
    await assert.rejects(store.deleteAssignment(noCollege, a.id), code('STUDENTS_STARTED'));
    await db.doc(`groups/${g1.id}`).update({ submittedToLecturers: ['lec7'] });
    await assert.rejects(store.deleteAssignment(noCollege, a.id), code('WORK_HANDED_IN'));
    const own = await store.createAssignment(noCollege, m.id, work({ individual: true }));
    await assert.rejects(store.deleteGroup(noCollege, own.id, g1.id), code('INDIVIDUAL_ASSIGNMENT'));
    await store.deleteAssignment(noCollege, own.id); // nobody started it yet
    assert.equal((await db.doc(`groups/${g1.id}`).get()).exists, true);
  });
});
