// Handing over a lecturer's classes and modules (PEER-41), end to end on the emulators:
//   npx firebase emulators:exec --only auth,firestore --project demo-peerlytics \
//     "node e2e/visual/fixtures.mjs && npx playwright test -c playwright.visual.config.js handover.spec.js"
// A college admin first gives the class and module of someone deleted before PEER-41 to a lecturer,
// then deletes a lecturer who owns a class: the dialog asks who takes over, and the new owner gets it.
// The people and classes are made here in the college admin's college, so other checks keep theirs.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

// firebase-admin is the backend's (as in fixtures.mjs); only the emulators are written to.
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const COLLEGE = 'vis-college';
const shot = (page, name) => page.screenshot({ path: `${OUT}/handover-${name}.png`, fullPage: true, animations: 'disabled' });

let db;

async function lecturer(uid, name) {
  const auth = getAuth();
  await auth.deleteUser(uid).catch(() => {});
  await auth.createUser({ uid, email: `${uid}@college.test`, password: PASSWORD, displayName: name, emailVerified: true });
  await auth.setCustomUserClaims(uid, { role: 'lecturer', collegeId: COLLEGE });
  await db.doc(`users/${uid}`).set({ uid, name, email: `${uid}@college.test`, role: 'lecturer', collegeId: COLLEGE });
}

async function classAndModule(id, owner, ownerName, className, code) {
  await db.doc(`classes/${id}`).set({ name: className, collegeId: COLLEGE, ownerId: owner, lecturerIds: [owner], lecturers: [{ uid: owner, name: ownerName }], studentCount: 0, joinEnabled: true });
  await db.doc(`classes/${id}/members/${owner}`).set({ name: ownerName, role: 'lecturer' });
  await db.doc(`courses/${id}-m`).set({ classId: id, className, code, title: 'Handover check', ownerId: owner, lecturerIds: [owner], lecturerName: ownerName });
}

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('handover.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  await lecturer('vis-ho-taker', 'Tashi Taker');
  await lecturer('vis-ho-leaver', 'Lhamo Leaver');
  await classAndModule('vis-ho-c1', 'vis-ho-leaver', 'Lhamo Leaver', '3IT', 'HO301');
  // Someone deleted before PEER-41: no account, but the class and module still name them.
  await db.doc('users/vis-ho-gone').delete();
  await classAndModule('vis-ho-c2', 'vis-ho-gone', 'Pema Gone', '4IT', 'HO401');
});

test('a college admin hands classes and modules to another lecturer', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('cadmin@college.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();

  // 1. What a deleted account left behind is listed and handed over.
  await page.getByRole('button', { name: 'Classes', exact: true }).click();
  const former = page.locator('.card', { hasText: 'Classes and modules without their lecturer' });
  await expect(former.getByRole('row', { name: /Pema Gone/ })).toContainText('HO401 Handover check');
  await shot(page, 'classes');
  await former.getByRole('row', { name: /Pema Gone/ }).getByRole('button', { name: 'Hand over' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Hand over' }).click();
  await expect(dialog.getByText('Choose who takes over their classes and modules.')).toBeVisible();
  await dialog.getByLabel('Who takes over their classes and modules').selectOption({ label: 'Tashi Taker (vis-ho-taker@college.test)' });
  await dialog.getByLabel('Reason (written to the audit log)').fill('Lecturer left before hand-over existed');
  await shot(page, 'hand-over-dialog');
  await dialog.getByRole('button', { name: 'Hand over' }).click();
  await expect(page.getByText('Tashi Taker now has Pema Gone’s classes and modules.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Pema Gone/ })).toHaveCount(0);
  expect((await db.doc('courses/vis-ho-c2-m').get()).get('ownerId')).toBe('vis-ho-taker');

  // The Modules screen lists modules (not groups), with their class and lecturer.
  await page.getByRole('button', { name: 'Modules', exact: true }).click();
  await expect(page.getByRole('row', { name: /HO401/ })).toContainText('Tashi Taker');
  await expect(page.getByRole('row', { name: /HO301/ })).toContainText('3IT');
  await shot(page, 'modules');

  // 2. Deleting a lecturer who owns a class asks who takes over.
  await page.getByRole('button', { name: 'Lecturers', exact: true }).click();
  await page.getByRole('row', { name: /Lhamo Leaver/ }).getByRole('button', { name: 'Delete account' }).click();
  const del = page.getByRole('dialog');
  await del.getByLabel('Reason (written to the audit log)').fill('Left the college');
  await del.getByLabel('Type vis-ho-leaver@college.test to confirm').fill('vis-ho-leaver@college.test');
  await del.getByRole('button', { name: 'Delete account' }).click();
  await expect(del.getByText('Choose who takes over their classes and modules.')).toBeVisible();
  await del.getByLabel('Who takes over their classes and modules').selectOption({ label: 'Tashi Taker (vis-ho-taker@college.test)' });
  await shot(page, 'delete-dialog');
  await del.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByText('Lhamo Leaver’s account is deleted.')).toBeVisible();
  const [klass, mod] = await Promise.all([db.doc('classes/vis-ho-c1').get(), db.doc('courses/vis-ho-c1-m').get()]);
  expect([klass.get('ownerId'), klass.get('lecturerIds'), mod.get('ownerId'), mod.get('lecturerName')]).toEqual(['vis-ho-taker', ['vis-ho-taker'], 'vis-ho-taker', 'Tashi Taker']);
});
