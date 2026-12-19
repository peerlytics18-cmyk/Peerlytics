// PEER-57: the tour shows once per role, can be skipped or finished, is remembered on the
// profile, and Settings shows it again.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
let db;

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('tour.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
});
test.afterAll(async () => {
  for (const uid of ['vis-student', 'vis-sadmin']) await db.doc(`users/${uid}`).update({ toursSeen: FieldValue.delete() });
});

async function signIn(page, email) {
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
}

test('a student goes through the tour once; Settings shows it again', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'student@visual.test');
  const tour = page.getByRole('dialog', { name: 'Welcome to Peerlytics' });
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(tour).toContainText('Step 1 of 5');
  await page.screenshot({ path: `${OUT}/tour-student.png`, animations: 'disabled' });
  await tour.getByRole('button', { name: 'Next' }).click();
  const join = page.getByRole('dialog', { name: 'Join your class' });
  await join.getByRole('button', { name: 'Back' }).click();
  await expect(tour).toContainText('Step 1 of 5');
  for (let i = 0; i < 4; i += 1) await page.getByRole('dialog').getByRole('button', { name: 'Next' }).click();
  const last = page.getByRole('dialog', { name: 'Hand in and see your grade' });
  await expect(last.getByRole('button', { name: 'Skip the tour' })).toHaveCount(0);
  await last.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-student').get()).get('toursSeen.student')).toBe(true);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Workspaces' }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog', { name: 'Welcome to Peerlytics' })).toHaveCount(0);

  // Settings → Appearance shows it again; closing it keeps it seen.
  await page.getByRole('button', { name: /^Profile settings/ }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(tour).toBeVisible();
  await tour.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(tour).toHaveCount(0);

  // My progress (PEER-57) is in the menu and shows the fixture workspace's counts.
  await page.getByRole('button', { name: 'My progress' }).click();
  await expect(page.getByRole('heading', { name: 'My progress' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Totals' })).toContainText('30 h');
  await page.screenshot({ path: `${OUT}/tour-progress.png`, fullPage: true, animations: 'disabled' });
});

test('a super admin skips the tour, and it stays away', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'sadmin@visual.test');
  const tour = page.getByRole('dialog', { name: 'Welcome to Peerlytics' });
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(tour).toContainText('Step 1 of 4');
  await tour.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(tour).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-sadmin').get()).get('toursSeen.superAdmin')).toBe(true);
  await page.reload();
  await page.waitForTimeout(2500);
  await expect(page.getByRole('dialog', { name: 'Welcome to Peerlytics' })).toHaveCount(0);
});
