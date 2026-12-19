// PEER-65 on the emulators: while a handed-in group is marked anonymously, the lecturer's marking
// screens show "Student A" ... and never a name; releasing the grades brings the names back.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const NAMES = /Student (One|Two)/;
let db;

async function signIn(browser, email) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/dashboard/, { timeout: 20_000 });
  return { context, page };
}

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('anonymous-marking.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  const html = '<h2>Introduction</h2><p>This report describes how our group planned and built the project.</p>';
  const { buildSubmissionReport } = await import('../../backend/services/reportGenerator.js');
  const report = buildSubmissionReport({ text: html.replace(/<[^>]+>/g, ' '), ai: { aiAvailable: false }, plagiarism: { plagiarismScore: 0, flaggedSegments: [] } });
  await db.doc('reports/vis-anon-report').set({
    ...JSON.parse(JSON.stringify(report)),
    groupId: 'vis-group', userId: 'vis-student', studentName: 'Student One', fileId: 'vis-file', fileName: 'Project report',
    documentContent: { html }, updatedAt: '2026-12-02T09:00:00.000Z',
  });
  // As a hand-in leaves it; anonymous marking is on by default (no field).
  await db.doc('groups/vis-group').update({ gradesReleased: false });
});

test.afterAll(async () => {
  await db.doc('reports/vis-anon-report').delete();
  for (const uid of ['vis-student', 'vis-student2']) await db.doc(`users/${uid}/notifications/grades_vis-group`).delete();
  await db.doc('groups/vis-group').update({ gradesReleased: FieldValue.delete(), gradesReleasedAt: FieldValue.delete(), gradesReleasedBy: FieldValue.delete() });
});

test('marking screens show labels, never names, until the grades are released', async ({ browser }) => {
  const { context, page } = await signIn(browser, 'lecturer@college.test');

  // Submitted Work: who handed it in is a label.
  await page.getByRole('button', { name: 'Submitted Work' }).first().click();
  await expect(page.getByText(/From: Student [A-Z]{1,2} ·/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(NAMES)).toHaveCount(0);
  await page.screenshot({ path: `${OUT}/anonymous-submitted.png`, fullPage: true, animations: 'disabled' });

  // Grading: the note says so, and both students are letters.
  await page.getByRole('button', { name: 'Workspaces' }).first().click();
  await page.getByText('Visual check workspace').first().click();
  await page.getByRole('button', { name: 'Grading' }).first().click();
  await expect(page.getByText('Anonymous marking.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Student [AB]$/)).toHaveCount(2);
  await expect(page.getByText(NAMES)).toHaveCount(0);
  await expect(page.getByLabel(/Hide names while grading/)).toHaveCount(0);
  await page.screenshot({ path: `${OUT}/anonymous-grading.png`, fullPage: true, animations: 'disabled' });

  // AI Report and Analysis: no names either.
  await page.getByRole('button', { name: 'AI Report' }).first().click();
  await expect(page.getByText(/Submitted by Student [A-Z]{1,2}\b/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(NAMES)).toHaveCount(0);
  await page.getByRole('button', { name: 'Analysis' }).first().click();
  await expect(page.getByRole('heading', { name: 'Contribution & Fairness' })).toBeVisible();
  await expect(page.getByText(NAMES)).toHaveCount(0);

  // Releasing brings the names back.
  await page.getByRole('button', { name: 'Grading' }).first().click();
  await page.getByRole('button', { name: 'Release grades' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Release grades' }).click();
  await expect(page.getByTestId('grades-released')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Student One', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Anonymous marking.')).toHaveCount(0);
  await context.close();
});
