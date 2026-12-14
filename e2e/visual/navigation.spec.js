// Back and Forward, and deleting your own account (PEER-42), end to end on the emulators:
//   npx firebase emulators:exec --only auth,firestore --project demo-peerlytics \
//     "node e2e/visual/fixtures.mjs && npx playwright test -c playwright.visual.config.js navigation.spec.js"
// A student goes Modules → a module → its group's workspace and uses the browser's own Back and
// Forward buttons and the "Back to the module" button; every step must land on the previous
// screen, never outside Peerlytics. Then another student deletes their own account.
// Everything here is made by this file, so other checks keep their own data.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

// firebase-admin is the backend's (as in fixtures.mjs); only the emulators are written to.
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/navigation-${name}.png`, fullPage: true, animations: 'disabled' });
const STUDENT = { uid: 'vis-nav-student', email: 'nav-student@visual.test', name: 'Nav Student' };
const LEAVER = { uid: 'vis-nav-leaver', email: 'nav-leaver@visual.test', name: 'Leaving Student' };

// Module, class, assignment and group ids are UUIDs, as the API makes them.
let db;

async function student(a) {
  const auth = getAuth();
  await auth.deleteUser(a.uid).catch(() => {});
  await auth.createUser({ uid: a.uid, email: a.email, password: PASSWORD, displayName: a.name, emailVerified: true });
  await auth.setCustomUserClaims(a.uid, { role: 'student', collegeId: null });
  await db.doc(`users/${a.uid}`).set({ uid: a.uid, name: a.name, email: a.email, role: 'student' });
}

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('navigation.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  await student(STUDENT);
  await student(LEAVER);
  const deadline = new Date(Date.now() + 10 * 86_400_000);
  await db.doc('classes/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c01').set({ name: '2NV', collegeId: 'vis-paid', ownerId: 'vis-lecturer', lecturerIds: ['vis-lecturer'], lecturers: [{ uid: 'vis-lecturer', name: 'Lecturer One' }], studentCount: 2, joinEnabled: false, joinCode: 'NAVNAVNA', lecturerCode: 'NAVNAVNB' });
  for (const s of [STUDENT, LEAVER]) {
    await db.doc(`studentClasses/${s.uid}`).set({ classId: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c01' });
    await db.doc(`classes/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c01/members/${s.uid}`).set({ name: s.name, email: s.email, role: 'student' });
  }
  await db.doc('courses/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02').set({ classId: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c01', className: '2NV', code: 'NAV101', title: 'Navigation check', description: '', ownerId: 'vis-lecturer', lecturerIds: ['vis-lecturer'], lecturerName: 'Lecturer One' });
  await db.doc('assignments/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c03').set({
    courseId: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02', title: 'Route essay', brief: 'Write it together.', deadline: Timestamp.fromDate(deadline),
    rubric: { time: 0.25, edits: 0.25, writing: 0.25, tasks: 0.25 }, individual: false, groupCount: 1, groupSize: 4, joinOpen: true, joinCode: 'NAVNAVNC', collegeId: 'vis-paid',
  });
  await db.doc('groups/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c04').set({
    id: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c04', name: 'Group 1', groupNumber: 1, createdDate: new Date().toISOString(), deadline: deadline.toISOString(), deadlineAt: Timestamp.fromDate(deadline),
    locked: false, memberIds: [STUDENT.uid], memberNames: { [STUDENT.uid]: STUDENT.name }, maxPeople: 4, individual: false, lecturerIds: ['vis-lecturer'],
    submittedToLecturers: [], createdAt: Timestamp.now(), assignmentId: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c03', assignmentTitle: 'Route essay', courseId: '0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02', courseCode: 'NAV101', className: '2NV', collegeId: 'vis-paid',
  });
});

async function signIn(page, email) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
}

const moduleHeading = (page) => page.getByRole('heading', { level: 1, name: 'Navigation check' });

test('Back and Forward return to the previous screen, including the module you came from', async ({ page }) => {
  await signIn(page, STUDENT.email);
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('button', { name: 'Modules', exact: false }).first().click();
  await expect(page).toHaveURL(/[?&]tab=courses$/);
  await page.getByText('NAV101').first().click();
  await expect(page).toHaveURL(/tab=courses&course=0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02/);
  await expect(moduleHeading(page)).toBeVisible();

  await page.getByRole('tab', { name: 'Assignments' }).click();
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await expect(page).toHaveURL(/[?&]ws=0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c04$/);
  const backButton = page.getByRole('button', { name: 'Back to the module' });
  await expect(backButton).toBeVisible();
  await shot(page, 'workspace-with-back');

  // The browser's own Back button: the same module page, not the list or another site.
  await page.goBack();
  await expect(page).toHaveURL(/tab=courses&course=0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02/);
  await expect(moduleHeading(page)).toBeVisible();
  // Forward goes into the workspace again, still offering the way back.
  await page.goForward();
  await expect(page).toHaveURL(/[?&]ws=0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c04$/);
  await expect(backButton).toBeVisible();

  // The button does the same as the browser's Back.
  await backButton.click();
  await expect(page).toHaveURL(/tab=courses&course=0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c02/);
  await expect(moduleHeading(page)).toBeVisible();
  await shot(page, 'module-after-back');

  // Reloading a module's address opens that module.
  await page.reload();
  await expect(moduleHeading(page)).toBeVisible({ timeout: 20_000 });

  // Further Back: the Modules list, then the home screen, still inside Peerlytics.
  await page.goBack();
  await expect(page).toHaveURL(/[?&]tab=courses$/);
  await expect(moduleHeading(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('a student deletes their own account after typing their password again', async ({ page }) => {
  await signIn(page, LEAVER.email);
  await page.getByRole('button', { name: /^Profile settings for / }).first().click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const form = page.getByRole('form', { name: 'Delete my account' });
  await form.getByRole('button', { name: 'Delete my account' }).click();
  await expect(form.getByText('Type DELETE in capital letters.')).toBeVisible();
  await form.getByLabel('Your password', { exact: true }).fill('not-the-password');
  await form.getByLabel('Type DELETE to confirm').fill('DELETE');
  await form.getByRole('button', { name: 'Delete my account' }).click();
  await expect(form.getByText('Your current password is not right.')).toBeVisible();
  expect((await db.doc(`users/${LEAVER.uid}`).get()).exists).toBe(true);
  await form.getByLabel('Your password', { exact: true }).fill(PASSWORD);
  await shot(page, 'delete-account');
  await form.getByRole('button', { name: 'Delete my account' }).click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  await expect.poll(async () => (await db.doc(`users/${LEAVER.uid}`).get()).exists).toBe(false);
  await expect(getAuth().getUser(LEAVER.uid)).rejects.toMatchObject({ code: 'auth/user-not-found' });
  const klass = await db.doc('classes/0e4a1c2b-5d3f-4a6b-9c7d-1e2f3a4b5c01').get();
  expect(klass.get('studentCount')).toBe(1);
});
