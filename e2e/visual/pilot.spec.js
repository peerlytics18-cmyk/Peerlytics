// A pilot test from start to end on the emulators (PEER-52): a super admin starts one, the invited
// person accepts and becomes its admin, adds a lecturer and a student, the student signs in and is in
// it, and removing the pilot takes the accounts away. Then the test payments are deleted.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/pilot-${name}.png`, fullPage: true, animations: 'disabled' });
const NAME = 'Pilot Check School';
const PEOPLE = { admin: 'pilot-admin@pilot.test', lecturer: 'pilot-lecturer@pilot.test', student: 'pilot-student@pilot.test' };

let db;
const account = async (email) => getAuth().getUserByEmail(email).catch(() => null);
const signUp = (email, name) => getAuth().createUser({ email, password: PASSWORD, displayName: name, emailVerified: true });

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('pilot.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  await db.doc('payments/pilot-test').set({ status: 'approved', amount: 700, collegeName: 'Test', submittedAt: new Date(), reviewedAt: new Date(), plan: { id: 'x', name: 'Test' } });
});
test.afterAll(async () => {
  await db.doc('payments/pilot-test').delete();
});

async function signIn(browser, email, { width = 1400, dark = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript((t) => localStorage.setItem('peerlytics-theme', t), dark ? 'dark' : 'light');
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  return page;
}
const nav = (page, label) => page.locator('.pl-admin nav').getByRole('button', { name: label, exact: true });

test('a pilot from start to removal', async ({ browser }) => {
  const boss = await signIn(browser, 'sadmin@visual.test');
  await nav(boss, 'Pilot testing').click();
  await boss.getByRole('button', { name: 'Start a pilot' }).click();
  await boss.getByLabel('Institution name').fill(NAME);
  await boss.getByLabel('Admin’s email address').fill(PEOPLE.admin);
  await shot(boss, 'start');
  await boss.getByRole('button', { name: 'Start pilot', exact: true }).click();
  await expect(boss.getByRole('dialog', { name: 'The pilot is ready' })).toBeVisible();
  await boss.getByRole('button', { name: 'Done' }).click();
  await expect(boss.getByText(`Waiting for ${PEOPLE.admin}`)).toBeVisible();

  // The invited person signs up and is the admin straight away.
  await signUp(PEOPLE.admin, 'Pilot Admin');
  const admin = await signIn(browser, PEOPLE.admin);
  await expect(nav(admin, 'Students')).toBeVisible({ timeout: 20_000 });
  await nav(admin, 'Lecturers').click();
  await admin.getByRole('button', { name: 'Invite lecturer' }).click();
  await admin.getByLabel('Official email address').fill(PEOPLE.lecturer);
  await admin.getByRole('button', { name: 'Send invitation' }).click();
  await expect(admin.getByRole('cell', { name: PEOPLE.lecturer })).toBeVisible();
  await nav(admin, 'Students').click();
  await admin.getByRole('button', { name: 'Add student' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Add a student' });
  await dialog.getByLabel('Email address').fill(PEOPLE.student);
  await dialog.getByRole('button', { name: 'Add student' }).click();
  await expect(dialog.getByRole('status')).toContainText('is added');
  await shot(admin, 'add-student');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await signUp(PEOPLE.lecturer, 'Pilot Lecturer');
  await signUp(PEOPLE.student, 'Pilot Student');
  const lecturer = await signIn(browser, PEOPLE.lecturer);
  await lecturer.waitForURL(/dashboard/, { timeout: 20_000 });
  const student = await signIn(browser, PEOPLE.student, { width: 390 });
  await student.waitForURL(/dashboard/, { timeout: 20_000 });
  await expect.poll(async () => (await db.collectionGroup('students').get()).docs.some((d) => d.get('email') === PEOPLE.student), { timeout: 20_000 }).toBe(true);
  await nav(admin, 'Overview').click();
  await nav(admin, 'Students').click();
  await expect(admin.getByRole('heading', { name: 'Students (1)' })).toBeVisible();
  await shot(admin, 'students');

  await nav(boss, 'Overview').click();
  await nav(boss, 'Pilot testing').click();
  await expect(boss.getByRole('heading', { name: 'Lecturers (1)' })).toBeVisible();
  await expect(boss.getByText(PEOPLE.lecturer)).toBeVisible();
  await shot(boss, 'running');
  const phone = await signIn(browser, 'sadmin@visual.test', { width: 390, dark: true });
  await nav(phone, 'Pilot testing').click();
  await expect(phone.getByRole('heading', { name: NAME })).toBeVisible();
  await shot(phone, 'phone-dark');
  expect(await phone.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await boss.getByRole('button', { name: 'Remove', exact: true }).click();
  await boss.getByLabel(/^Reason/).fill('The pilot is over');
  await boss.getByRole('button', { name: 'Remove everything' }).click();
  await expect(boss.getByText('Type the name exactly as shown.')).toBeVisible();
  await boss.getByLabel(`Type ${NAME} to confirm`).fill(NAME);
  await shot(boss, 'remove');
  await boss.getByRole('button', { name: 'Remove everything' }).click();
  await expect(boss.getByText('No pilots')).toBeVisible({ timeout: 30_000 });
  for (const email of Object.values(PEOPLE)) expect(await account(email), email).toBeNull();

  await boss.getByRole('button', { name: /^Delete \d+ payment/ }).click();
  await boss.getByLabel(/^Reason/).fill('All of it was testing');
  await boss.getByLabel('Type DELETE to confirm').fill('DELETE');
  await boss.getByRole('button', { name: 'Delete payments' }).click();
  await expect(boss.getByText('Reports shows no revenue')).toBeVisible();
  expect((await db.doc('payments/pilot-test').get()).exists).toBe(false);
});
