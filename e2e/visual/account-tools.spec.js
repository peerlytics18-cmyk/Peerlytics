// PEER-60 on the emulators: the editor's keyboard shortcuts (Ctrl + /), "Download my data" and
// "Sign out on all devices" in Settings.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
// Its own account, so revoking its sign-ins leaves the other specs alone.
const ME = { uid: 'vis-signout', email: 'signout@visual.test', name: 'Sign Out', role: 'student' };

async function signIn(page, email) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/dashboard/, { timeout: 20_000 });
}

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('account-tools.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  await getAuth().createUser({ uid: ME.uid, email: ME.email, password: PASSWORD, displayName: ME.name, emailVerified: true }).catch((err) => {
    if (err.code !== 'auth/uid-already-exists') throw err;
  });
  await getAuth().setCustomUserClaims(ME.uid, { role: ME.role, collegeId: null });
  await getFirestore().doc(`users/${ME.uid}`).set({ uid: ME.uid, email: ME.email, name: ME.name, role: ME.role, createdAt: new Date('2026-12-01T09:00:00Z') });
});

test('Ctrl + / lists the editor shortcuts', async ({ page }) => {
  await signIn(page, 'student@visual.test');
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
  await page.getByText('Project report').first().dblclick();
  const doc = page.locator('.ProseMirror').first();
  await expect(doc).toBeVisible({ timeout: 20_000 });
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  // Live editing may still be joining and rebuild the editor, so press again until it opens.
  await expect(async () => {
    await doc.click();
    await page.keyboard.press('Control+/');
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  await expect(dialog.getByText('Heading 2')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Type at the start of a line' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/editor-shortcuts.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The toolbar button opens the same list.
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(dialog).toBeVisible();
});

test('download my data, then sign out on all devices', async ({ page }) => {
  await signIn(page, ME.email);
  await page.getByRole('button', { name: /^Profile settings for / }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const download = page.waitForEvent('download');
  await settings.getByRole('button', { name: 'Download my data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^peerlytics-my-data-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(data.profile).toMatchObject({ uid: ME.uid, email: ME.email, name: ME.name, role: 'student' });
  expect(Array.isArray(data.workspaces)).toBe(true);

  await settings.getByRole('tab', { name: 'Security' }).click();
  await settings.getByRole('button', { name: 'Sign out everywhere' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Sign out on all devices?' });
  await expect(confirm).toContainText('up to an hour');
  await page.screenshot({ path: `${OUT}/settings-sign-out-everywhere.png`, animations: 'disabled' });
  await confirm.getByRole('button', { name: 'Sign out everywhere' }).click();
  await page.waitForURL(/login/, { timeout: 20_000 });
  const user = await getAuth().getUser(ME.uid);
  expect(Date.parse(user.tokensValidAfterTime)).toBeGreaterThan(Date.now() - 60_000);
});
