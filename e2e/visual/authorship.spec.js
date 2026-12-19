// Who wrote what (PEER-40), end to end on the emulators with live editing:
//   VISUAL_LIVE=true npx playwright test -c playwright.visual.config.js e2e/visual/authorship.spec.js
// Two students write in one document, one of them hands it in, and the lecturer sees the whole
// document coloured by who actually wrote each paragraph. The workspace is made here, so the
// other checks keep their own.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

// firebase-admin is the backend's (as in fixtures.mjs); only the emulators are written to.
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const GROUP = 'vis-authors';
const FILE = 'vis-authors-file';
const ONE = 'Hydropower gives Bhutan most of its electricity and much of its income.';
const TWO = 'Glacial lakes upstream are a risk the plants have to plan for.';

test.skip(process.env.VISUAL_LIVE !== 'true', 'Set VISUAL_LIVE=true to run the collab server.');

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('authorship.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  const db = getFirestore();
  const at = Timestamp.fromDate(new Date('2026-12-01T09:00:00Z'));
  const deadline = new Date(Date.now() + 14 * 86_400_000);
  await db.doc(`groups/${GROUP}`).set({
    id: GROUP,
    name: 'Authorship check',
    collegeId: 'vis-paid',
    createdDate: '2026-12-01T09:00:00.000Z',
    deadline: deadline.toISOString().slice(0, 16),
    deadlineAt: Timestamp.fromDate(deadline),
    locked: false,
    memberIds: ['vis-student', 'vis-student2'],
    lecturerIds: ['vis-lecturer'],
    submittedToLecturers: [],
    createdAt: at,
  });
  await db.doc(`groups/${GROUP}/files/${FILE}`).set({
    id: FILE,
    name: 'Shared essay',
    type: 'document',
    folderId: null,
    createdBy: 'Student One',
    lastEditedBy: 'Student One',
    createdAt: at,
    updatedAt: at,
  });
});

async function signIn(browser, email, errors, viewport = { width: 1400, height: 900 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', (err) => errors.push(`${email}: ${err.message}`));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  return page;
}

async function openEssay(page) {
  await page.getByText('Authorship check').first().click();
  await page.getByText('Shared essay').filter({ visible: true }).first().dblclick({ timeout: 20_000 });
  await expect(page.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
}

test('the lecturer sees who actually wrote each paragraph', async ({ browser }) => {
  const errors = [];
  const one = await signIn(browser, 'student@visual.test', errors);
  await openEssay(one);
  await one.locator('.pe-doc').click();
  await one.keyboard.type(ONE);

  const two = await signIn(browser, 'student2@visual.test', errors);
  await openEssay(two);
  await expect(two.locator('.pe-doc')).toContainText(ONE);
  await two.locator('.pe-doc').getByText(ONE).click();
  await two.keyboard.press('End');
  await two.keyboard.press('Enter');
  await two.keyboard.type(TWO);
  await expect(one.locator('.pe-doc')).toContainText(TWO);
  await two.waitForTimeout(2500); // the collab server stores who wrote what after a short pause
  await two.close();

  // Student one hands in the whole document, including student two's paragraph.
  await one.getByRole('button', { name: 'Submit', exact: true }).click();
  await one.getByRole('button', { name: 'Submit for the group' }).click();
  await expect(one.getByText('Submission Analysis Report')).toBeVisible({ timeout: 30_000 });

  const lecturer = await signIn(browser, 'lecturer@college.test', errors);
  await lecturer.getByRole('button', { name: /^Notifications, \d+ unread$/ }).click();
  const bell = lecturer.getByRole('dialog', { name: 'Notifications' });
  // PEER-65: marked anonymously, so the notice names the group, not the student.
  await bell.getByText(/"Shared essay" was handed in by /).click({ timeout: 15_000 });
  await lecturer.getByText('Shared essay').filter({ visible: true }).first().click();
  await lecturer.getByRole('button', { name: 'AI Report' }).first().click();
  await lecturer.getByRole('button', { name: 'Who wrote what' }).click();

  const view = lecturer.getByRole('dialog', { name: /Who wrote what/ });
  const legend = view.locator('.pl-legend').first();
  // PEER-65: until the grades are released the writers are labels, never names.
  await expect(legend).toContainText('Student A');
  await expect(legend).toContainText('Student B');
  await expect(view).not.toContainText(/Student (One|Two)/);
  // Each paragraph is coloured by its writer, not by who handed it in.
  await expect(view.locator('.pl-auth')).toHaveCount(2);
  await expect(view.locator('.pl-auth[data-a="0"]')).toHaveText(ONE);
  await expect(view.locator('.pl-auth[data-a="1"]')).toHaveText(TWO);
  await view.getByText(TWO).click();
  const detail = view.locator('.pl-detail');
  await expect(detail.locator('.pl-legend')).toContainText(/Student [AB]/);
  await expect(detail.locator('.pl-legend')).not.toContainText(/Student (One|Two)/);
  await expect(detail).toContainText('Started by');
  await lecturer.screenshot({ path: `${OUT}/authorship-lecturer.png`, animations: 'disabled' });

  // Off: the document as handed in, with nothing added.
  await view.getByRole('switch', { name: 'Highlight by student' }).uncheck();
  await expect(view.locator('.pl-auth')).toHaveCount(0);
  await expect(view.locator('.pl-review-page')).toContainText(TWO);
  await view.getByRole('switch', { name: 'Highlight by student' }).check();

  await lecturer.setViewportSize({ width: 390, height: 844 });
  await lecturer.screenshot({ path: `${OUT}/authorship-lecturer-390.png`, fullPage: true, animations: 'disabled' });
  await view.getByRole('button', { name: 'Close' }).click();
  await expect(view).toHaveCount(0);
  expect(errors).toEqual([]);
});
