// Filters on the admin reports (PEER-51), end to end on the emulators: the super admin's Reports,
// and the college admin's Usage and Activity log. The payments and counts are made here and taken
// away again, so the other checks keep their empty screens.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/filters-${name}.png`, fullPage: true, animations: 'disabled' });
const today = new Date();
/** The 10th, some months ago (or today's month on its first day, so it is never in the future). */
const ago = (months) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months, months ? 10 : 1, 9));
const key = (months) => ago(months).toISOString().slice(0, 7);

const payment = (months, status, amount, college, plan, method) => ({
  status, amount, plan: { id: plan, name: plan }, method, payerName: 'Check payer', journalNo: `JN${months}${amount}`, reference: 'PL-TEST',
  collegeId: college, collegeName: college === 'vis-college' ? 'Visual Check College' : 'Second Check School',
  submittedAt: ago(months), ...(status === 'pending' ? {} : { reviewedAt: ago(months) }),
});
const DOCS = {
  'payments/vis-f1': payment(0, 'approved', 25000, 'vis-college', 'Check plan large', 'mBoB'),
  'payments/vis-f2': payment(2, 'approved', 9000, 'vis-second', 'Check plan small', 'mPAY'),
  'payments/vis-f3': payment(0, 'pending', 7000, 'vis-second', 'Check plan small', 'mPAY'),
  'payments/vis-f4': payment(3, 'rejected', 400, 'vis-college', 'Check plan large', 'mBoB'),
  'payments/vis-f5': payment(20, 'approved', 1000, 'vis-college', 'Check plan large', 'mBoB'),
  [`usage/vis-college/months/${key(0)}`]: { checks: 12, checked: 9, unchecked: 1, byLecturer: { 'vis-left-a': 12 } },
  [`usage/vis-college/months/${key(1)}`]: { checks: 30, checked: 20, unchecked: 2, byLecturer: { 'vis-left-a': 10, 'vis-left-b': 20 } },
  'auditLog/vis-f-old': { at: ago(6), action: 'Old check entry', target: 'Long ago', actorName: 'Check', reason: '', collegeIds: ['vis-college'] },
  'auditLog/vis-f-new': { at: ago(0), action: 'New check entry', target: 'This month', actorName: 'Check', reason: '', collegeIds: ['vis-college'] },
};
const PEOPLE = { 'vis-left-a': 'Karma Check', 'vis-left-b': 'Pema Check' };

let db;
test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('admin-filters.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  for (const [path, data] of Object.entries(DOCS)) await db.doc(path).set(data);
  for (const [uid, name] of Object.entries(PEOPLE)) await db.doc(`users/${uid}`).set({ uid, name, email: `${uid}@college.test`, role: 'lecturer', collegeId: 'vis-college' });
});
test.afterAll(async () => {
  for (const path of [...Object.keys(DOCS), ...Object.keys(PEOPLE).map((uid) => `users/${uid}`)]) await db.doc(path).delete();
});

async function open(page, email, screen, { dark = false, width = 1400 } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((t) => localStorage.setItem('peerlytics-theme', t), dark ? 'dark' : 'light');
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill('visual-check-only');
  await page.locator('button[type="submit"]').click();
  await page.locator('.pl-admin nav').getByRole('button', { name: screen, exact: true }).click();
}
const kpi = (page, label) => page.locator('.kpi').filter({ hasText: label }).locator('.v');
const fits = async (page) => expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);

async function csv(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  return (await readFile(await file.path(), 'utf8')).trim().split('\n');
}

test('super admin: one set of filters drives the numbers, charts, list and CSV', async ({ page }) => {
  await open(page, 'sadmin@visual.test', 'Reports');
  await expect(kpi(page, 'Approved money')).toContainText('34,000');
  await expect(page.locator('tbody tr', { hasText: 'Check payer' })).toHaveCount(4);
  await shot(page, 'reports');

  await page.getByLabel('Institution').selectOption({ label: 'Second Check School' });
  await expect(kpi(page, 'Approved money')).toContainText('9,000');
  await expect(kpi(page, 'Payments waiting')).toHaveText('1');
  await page.getByRole('button', { name: /^Pending/ }).click();
  expect(await csv(page)).toHaveLength(2); // the heading and the one payment shown
  await shot(page, 'reports-narrowed');

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(kpi(page, 'Approved money')).toContainText('34,000');
  await page.getByLabel('Period').selectOption('all');
  await expect(kpi(page, 'Approved money')).toContainText('35,000');
  await expect(page.getByRole('heading', { name: 'Approved money by year' })).toBeVisible();

  await page.getByLabel('Period').selectOption('custom');
  await page.getByLabel('From').fill('2020-01-02');
  await page.getByLabel('To', { exact: true }).fill('2020-01-03');
  await expect(page.getByText('No matching payments')).toBeVisible();
});

test('college admin: usage for longer periods and one lecturer', async ({ page }) => {
  await open(page, 'cadmin@college.test', 'Usage');
  await expect(kpi(page, 'AI checks')).toHaveText('12');
  await page.getByLabel('Period').selectOption('3m');
  await expect(kpi(page, 'AI checks')).toHaveText('42');
  await expect(page.getByRole('heading', { name: 'By month' })).toBeVisible();
  await shot(page, 'usage');
  await page.getByLabel('Lecturer').selectOption({ label: 'Pema Check' });
  await expect(kpi(page, 'AI checks for Pema Check')).toHaveText('20');
  expect(await csv(page)).toHaveLength(2);
  // Pema has none this month, and stays chosen.
  await page.getByLabel('Period').selectOption(key(0));
  await expect(page.getByText('No AI checks for Pema Check in this period')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(kpi(page, 'AI checks')).toHaveText('12');
});

test('college admin: the activity log by date', async ({ page }) => {
  await open(page, 'cadmin@college.test', 'Activity log');
  await expect(page.locator('.audit')).toContainText('New check entry');
  await page.getByLabel('To', { exact: true }).fill(ago(5).toISOString().slice(0, 10));
  await expect(page.locator('.audit')).toContainText('Old check entry');
  await expect(page.locator('.audit')).not.toContainText('New check entry');
  await shot(page, 'activity');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.audit')).toContainText('New check entry');
});

for (const [who, email, screen] of [['reports', 'sadmin@visual.test', 'Reports'], ['usage', 'cadmin@college.test', 'Usage'], ['activity', 'cadmin@college.test', 'Activity log']]) {
  test(`${who} filters on a phone, dark`, async ({ page }) => {
    await open(page, email, screen, { dark: true, width: 390 });
    await expect(page.locator('.filters')).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, `${who}-phone-dark`);
    await fits(page);
  });
}
