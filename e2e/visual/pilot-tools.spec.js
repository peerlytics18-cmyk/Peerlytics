// PEER-54 on the emulators: a student sends feedback and a super admin reads and handles it, the
// super admin's test email says email is not set up, and a pilot's admin adds students from a list.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/pilot-tools-${name}.png`, fullPage: true, animations: 'disabled' });
const MESSAGE = 'The deadline reminder came late (visual check).';
let db;

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('pilot-tools.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  await db.doc('colleges/vis-college').update({ pilot: true });
});
test.afterAll(async () => {
  await db.doc('colleges/vis-college').update({ pilot: false });
  for (const email of ['csv-one@pilot.test', 'csv-two@pilot.test']) await db.doc(`lecturerInvites/${email}`).delete();
  for (const d of (await db.collection('feedback').get()).docs) await d.ref.delete();
});

async function signIn(browser, email) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  return { page, context };
}

test('a student sends feedback; the super admin reads it and marks it handled', async ({ browser }) => {
  const student = await signIn(browser, 'student@visual.test');
  await student.page.getByRole('button', { name: 'Send feedback' }).click();
  const dialog = student.page.getByRole('dialog', { name: 'Send feedback' });
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Write a few words first.');
  await dialog.getByLabel('An idea').check();
  await dialog.getByLabel('Your feedback').fill(MESSAGE);
  await shot(student.page, 'send');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(student.page.getByRole('dialog', { name: 'Thank you' })).toBeVisible();
  await student.context.close();

  const admin = await signIn(browser, 'sadmin@visual.test');
  await admin.page.locator('.pl-admin nav').getByRole('button', { name: 'Feedback', exact: true }).click();
  const item = admin.page.locator('li', { hasText: MESSAGE });
  await expect(item).toContainText('Student One');
  await expect(item).toContainText('Idea');
  await shot(admin.page, 'list');
  await item.getByRole('button', { name: 'Mark handled' }).click();
  await expect(admin.page.getByText('No new feedback')).toBeVisible();
  await admin.page.getByLabel('Status').selectOption('done');
  await expect(admin.page.locator('li', { hasText: MESSAGE })).toContainText('Handled');

  await admin.page.locator('.pl-admin nav').getByRole('button', { name: 'Overview', exact: true }).click();
  await admin.page.getByRole('button', { name: 'Send a test email' }).click();
  await expect(admin.page.getByText('Email is not set up')).toBeVisible();
  await shot(admin.page, 'email');
  await admin.context.close();
});

test('a pilot admin adds students from a pasted list, and sees what was skipped', async ({ browser }) => {
  const { page, context } = await signIn(browser, 'cadmin@college.test');
  await page.locator('.pl-admin nav').getByRole('button', { name: 'Students', exact: true }).click();
  await page.getByRole('button', { name: 'Add from a list' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add students from a list' });
  await dialog.getByLabel('Or paste the list').fill('email\ncsv-one@pilot.test\nnot an address\nCSV-TWO@pilot.test\ncsv-one@pilot.test');
  await expect(dialog).toContainText('2 ready');
  await expect(dialog).toContainText('2 skipped');
  await shot(page, 'csv');
  await dialog.getByRole('button', { name: 'Add 2 students' }).click();
  await expect(page.getByRole('dialog', { name: 'Students added' })).toContainText('2 of 2 added');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('csv-two@pilot.test')).toBeVisible();
  await context.close();
});
