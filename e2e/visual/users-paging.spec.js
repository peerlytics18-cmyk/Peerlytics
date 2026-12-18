// PEER-56: the super admin's Users screen reads accounts 100 at a time. With 130 more accounts:
// the first page, "Load 100 more", a search that finds an account not loaded yet, and an
// institution that loads all of its own.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const MANY = 130;
const uid = (i) => `zz-page-${String(i).padStart(3, '0')}`;
let db;

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('users-paging.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  const batch = db.batch();
  for (let i = 0; i < MANY; i += 1) {
    batch.set(db.doc(`users/${uid(i)}`), { name: `Paged Person ${i}`, email: `paged${i}@paging.test`, role: 'student', ...(i === 129 ? { collegeId: 'vis-college' } : {}) });
  }
  await batch.commit();
});
test.afterAll(async () => {
  const batch = db.batch();
  for (let i = 0; i < MANY; i += 1) batch.delete(db.doc(`users/${uid(i)}`));
  await batch.commit();
});

test('accounts load in pages; search and institutions reach the ones not loaded', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('sadmin@visual.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.locator('.pl-admin nav').getByRole('button', { name: 'Users', exact: true }).click();

  const count = page.locator('p.hint[aria-live="polite"]');
  await expect(count).toContainText('100 shown of');
  await expect(page.getByRole('button', { name: 'Load 100 more' })).toBeVisible();
  // The last account (uid order) is not loaded yet, but search finds it on the server.
  await expect(page.getByText('paged129@paging.test')).toHaveCount(0);
  await page.getByPlaceholder('Search by name or email').fill('paged129@');
  await expect(page.getByText('paged129@paging.test')).toBeVisible();
  await page.getByPlaceholder('Search by name or email').fill('');

  await page.getByRole('button', { name: 'Load 100 more' }).click();
  await expect(page.getByRole('button', { name: 'Load 100 more' })).toHaveCount(0);
  const total = Number((await count.textContent()).match(/of (\d+) accounts/)[1]);
  await expect(count).toContainText(`${total} shown of ${total} accounts`);

  // An institution shows only its own accounts.
  await page.reload();
  await page.locator('.pl-admin nav').getByRole('button', { name: 'Users', exact: true }).click();
  await page.locator('select', { has: page.locator('option[value="vis-college"]') }).first().selectOption('vis-college');
  await expect(page.getByText('paged129@paging.test')).toBeVisible();
  await expect(page.getByText('paged5@paging.test')).toHaveCount(0);
});
