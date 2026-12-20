// PEER-57: the tour shows once per role, can be skipped or finished, is remembered on the
// profile, and Settings shows it again. PEER-64: new students and lecturers (the fixture accounts
// are made at run time, so they are new) get the animated welcome, the spotlight tour, the
// getting-started list and (PEER-69) the editor walkthrough; the super admin keeps the card tour.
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
  for (const uid of ['vis-student', 'vis-lecturer', 'vis-sadmin']) {
    await db.doc(`users/${uid}`).update({ toursSeen: FieldValue.delete(), onboarding: FieldValue.delete() });
  }
});

async function signIn(page, email) {
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
}

test('a new student gets the welcome and the spotlight tour once; Settings shows it again', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'student@visual.test');
  const tour = page.getByRole('dialog', { name: 'Welcome to Peerlytics' });
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(tour).toContainText('Join your class with a code');
  await page.screenshot({ path: `${OUT}/tour-student.png`, animations: 'disabled' });
  await tour.getByRole('button', { name: 'Show me around' }).click();

  // The spotlight: a "try it" step moves on when the real menu item is clicked.
  const join = page.getByRole('dialog', { name: 'Join your class' });
  await expect(join).toContainText('Try it: Click Modules');
  await expect(join).toContainText('Step 1 of 8');
  await expect(join.locator('.dc')).toHaveCount(1); // PEER-69: each card has its animation
  await expect(page.locator('.ob-ring')).toBeVisible();
  await page.screenshot({ path: `${OUT}/tour-spotlight.png`, animations: 'disabled' });
  await page.locator('[data-tour="nav-courses"]').click();
  const workspaces = page.getByRole('dialog', { name: 'Your group’s workspace' });
  await expect(workspaces).toBeVisible();
  await workspaces.getByRole('button', { name: 'Back' }).click();
  await expect(join).toBeVisible();
  // The arrow key moves on too, then Next to the end.
  await page.locator('.ob-card').getByRole('button', { name: 'Next' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(workspaces).toBeVisible();
  for (let i = 0; i < 5; i += 1) await page.locator('.ob-card').getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toContainText('Step 7 of 8');
  await page.locator('.ob-card').getByRole('button', { name: 'Next' }).click();
  // PEER-69: the tour ends on what to do next.
  const last = page.getByRole('dialog', { name: 'You’re all set' });
  await expect(last).toContainText('Step 8 of 8');
  await page.screenshot({ path: `${OUT}/tour-finish.png`, animations: 'disabled' });
  await last.getByRole('button', { name: 'Finish' }).click();
  await expect(page.locator('.ob-card')).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-student').get()).get('toursSeen.student')).toBe(true);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Workspaces' }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog', { name: 'Welcome to Peerlytics' })).toHaveCount(0);

  // The getting-started list, ticked from the fixture's real data. (The "try it" step opened
  // Modules, and the reload keeps that screen.)
  await page.getByRole('button', { name: 'Workspaces' }).first().click();
  const list = page.getByRole('region', { name: 'Getting started' });
  await expect(list).toBeVisible();
  await expect(list).toContainText('Get into a group (done)');
  await page.screenshot({ path: `${OUT}/tour-checklist.png`, animations: 'disabled' });

  // Opening a document offers the editor walkthrough once (PEER-69) and ticks the list.
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
  await page.getByText('Project report').first().dblclick();
  const invite = page.getByRole('complementary', { name: 'Editor tour' });
  await expect(invite).toContainText('New to the editor?', { timeout: 20_000 });
  await page.screenshot({ path: `${OUT}/tour-editor-invite.png`, animations: 'disabled' });
  await invite.getByRole('button', { name: 'Start the tour' }).click();
  await expect(invite).toHaveCount(0);
  const card = page.locator('.ob-card');
  await expect(page.getByRole('dialog', { name: 'Your document' })).toContainText('Editor tour · Start');
  await expect(page.locator('.ob-ring')).toBeVisible();
  await page.screenshot({ path: `${OUT}/tour-editor-1.png`, animations: 'disabled' });
  const seen = [];
  for (let i = 0; i < 40; i += 1) {
    seen.push(await card.locator('h2').textContent());
    if (seen.at(-1) === 'Type / for anything') await page.screenshot({ path: `${OUT}/tour-editor-slash.png`, animations: 'disabled' });
    if (seen.at(-1) === 'Download') await page.screenshot({ path: `${OUT}/tour-editor-download.png`, animations: 'disabled' });
    if (await card.getByRole('button', { name: 'Finish' }).isVisible()) break;
    await card.getByRole('button', { name: 'Next' }).click();
  }
  for (const title of ['Saved as you type', 'Headings', 'Type / for anything', 'What is recorded', 'That’s the editor']) expect(seen).toContain(title);
  await expect(card).toContainText('Editor tour button');
  // PEER-70: the last card opens the practice page; every task ticks as it is done.
  await card.getByRole('button', { name: 'Open the practice page' }).click();
  await expect(card).toHaveCount(0);
  const practice = page.getByRole('dialog', { name: 'Practice page' });
  await expect(practice).toContainText('Nothing on this page is saved');
  const tasks = practice.getByRole('complementary', { name: 'Practice tasks' });
  await expect(tasks).toContainText('0 of 6');
  const sheet = practice.getByRole('textbox', { name: 'Practice page' });
  // Select the first word with the keyboard: bold it, then make it a link.
  await sheet.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+Control+ArrowRight');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+Control+ArrowRight');
  await page.keyboard.press('Control+k');
  await page.locator('#pe-link-input').fill('https://example.org');
  await page.keyboard.press('Enter');
  await sheet.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('/h1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('My title');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/bul');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A point');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/check');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A task');
  await practice.locator('li[data-type="taskItem"] input[type="checkbox"]').first().check();
  await sheet.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  await expect(tasks).toContainText('6 of 6');
  await expect(tasks).toContainText('Well done');
  await page.screenshot({ path: `${OUT}/tour-practice.png`, animations: 'disabled' });
  await tasks.getByRole('button', { name: 'Back to my document' }).click();
  await expect(practice).toHaveCount(0);
  // Nothing from the practice page reached the real document.
  await expect(page.getByRole('textbox', { name: 'Document' })).not.toContainText('My title');
  // The button at the top starts it again; Escape closes it.
  await page.locator('[data-tour="doc-tour"]').click();
  await expect(page.getByRole('dialog', { name: 'Your document' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-student').get()).get('onboarding.editorTipsSeen')).toBe(true);
  await expect.poll(async () => (await db.doc('users/vis-student').get()).get('onboarding.steps') || []).toContain('opened');
  await page.goto('/dashboard?tab=projects');
  await expect(list).toContainText('Open your group’s document (done)', { timeout: 30_000 });

  // Settings → Appearance shows it again; Escape closes it and keeps it seen.
  await page.getByRole('button', { name: /^Profile settings/ }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(tour).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);

  // My progress (PEER-57) is in the menu and shows the fixture workspace's counts.
  await page.getByRole('button', { name: 'My progress' }).click();
  await expect(page.getByRole('heading', { name: 'My progress' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Totals' })).toContainText('30 h');
  await page.screenshot({ path: `${OUT}/tour-progress.png`, fullPage: true, animations: 'disabled' });
});

test('a new lecturer skips the welcome and hides the getting-started list', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'lecturer@college.test');
  const tour = page.getByRole('dialog', { name: 'Welcome to Peerlytics' });
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(tour).toContainText('Set assignments with groups');
  await tour.getByRole('button', { name: 'Skip for now' }).click();
  await expect(tour).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-lecturer').get()).get('toursSeen.lecturer')).toBe(true);

  const list = page.getByRole('region', { name: 'Getting started' });
  await expect(list).toContainText('Grade a hand-in');
  await list.getByRole('button', { name: 'Hide this list' }).click();
  await expect(list).toHaveCount(0);
  await expect.poll(async () => (await db.doc('users/vis-lecturer').get()).get('onboarding.checklistDone')).toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Workspaces' }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole('region', { name: 'Getting started' })).toHaveCount(0);
  await expect(tour).toHaveCount(0);
});

// PEER-71: the ? menu gives a tour of the screen that is open and the practice page.
test('the ? menu: a tour of this screen, and the practice page', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'student@visual.test');
  await expect(page.getByRole('button', { name: 'Workspaces' }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog', { name: 'Welcome to Peerlytics' })).toHaveCount(0); // seen in the first test
  await page.locator('[data-tour="nav-calendar"]').click();
  await page.getByRole('button', { name: 'Help and tours' }).click();
  const menu = page.getByRole('menu', { name: 'Help and tours' });
  await expect(menu.getByRole('menuitem')).toHaveText([/Tour of this screen/, /Editor practice page/, /Welcome tour/]);
  await page.screenshot({ path: `${OUT}/tour-help-menu.png`, animations: 'disabled' });
  await menu.getByRole('menuitem', { name: /Tour of this screen/ }).click();
  const card = page.locator('.ob-card');
  await expect(page.getByRole('dialog', { name: 'Calendar' })).toContainText('Screen tour');
  for (let i = 0; i < 10 && !(await card.getByRole('button', { name: 'Finish' }).isVisible()); i += 1) {
    await card.getByRole('button', { name: 'Next' }).click();
  }
  await expect(card).toContainText('Reminders');
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Help and tours' }).click();
  await menu.getByRole('menuitem', { name: /Editor practice page/ }).click();
  const practice = page.getByRole('dialog', { name: 'Practice page' });
  await expect(practice).toBeVisible();
  await practice.getByRole('button', { name: 'Close' }).click();
  await expect(practice).toHaveCount(0);
});

test('a lecturer is offered the marking tour once, on Submitted Work', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signIn(page, 'lecturer@college.test');
  await expect(page.getByRole('button', { name: 'Workspaces' }).first()).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-tour="nav-storage"]').click();
  const invite = page.getByRole('complementary', { name: 'Marking tour' });
  await expect(invite).toContainText('New to marking?');
  await invite.getByRole('button', { name: 'Start the tour' }).click();
  const card = page.locator('.ob-card');
  await expect(page.getByRole('dialog', { name: 'Submitted Work' })).toContainText('Marking tour');
  await page.screenshot({ path: `${OUT}/tour-marking.png`, animations: 'disabled' });
  const seen = [];
  for (let i = 0; i < 15; i += 1) {
    seen.push(await card.locator('h2').textContent());
    if (await card.getByRole('button', { name: 'Finish' }).isVisible()) break;
    await card.getByRole('button', { name: 'Next' }).click();
  }
  for (const title of ['The AI Report', 'Who wrote what', 'The suggested grade', 'Anonymous marking', 'That’s marking']) expect(seen).toContain(title);
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect.poll(async () => (await db.doc('users/vis-lecturer').get()).get('onboarding.markingSeen')).toBe(true);
  await page.goto('/dashboard?tab=storage');
  await expect(page.locator('.pl-content h1')).toHaveText('Submitted Work', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(invite).toHaveCount(0);
  // The ? menu still has it.
  await page.getByRole('button', { name: 'Help and tours' }).click();
  await expect(page.getByRole('menuitem', { name: /Marking tour/ })).toBeVisible();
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
