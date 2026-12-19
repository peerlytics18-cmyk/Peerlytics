// PEER-59 on the emulators: a student's grade stays hidden until the lecturer releases it; the
// lecturer can grade without names and leave a note per rubric part.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const NOTE = 'Clear sections and good sources (visual check).';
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
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('grade-release.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  const html = '<h2>Introduction</h2><p>This report describes how our group planned and built the project.</p>';
  const { buildSubmissionReport } = await import('../../backend/services/reportGenerator.js');
  const report = buildSubmissionReport({ text: html.replace(/<[^>]+>/g, ' '), ai: { aiAvailable: false }, plagiarism: { plagiarismScore: 0, flaggedSegments: [] } });
  await db.doc('reports/vis-grade-report').set({
    ...JSON.parse(JSON.stringify(report)),
    groupId: 'vis-group', userId: 'vis-student', fileId: 'vis-file', fileName: 'Project report',
    documentContent: { html }, updatedAt: '2026-12-02T09:00:00.000Z',
  });
  await db.doc('groups/vis-group/grades/vis-student').set({
    memberId: 'vis-student', grade: 7, suggestedGrade: null, isOverride: false, overrideReason: '',
    lecturerId: 'vis-lecturer', lecturerName: 'Lecturer One', partNotes: { writing: NOTE },
    updatedAt: Timestamp.fromDate(new Date('2026-12-03T09:00:00Z')),
  });
  // As the hand-in leaves it. PEER-65: anonymous marking is off here, so the old "hide names"
  // box is checked; anonymous-marking.spec.js covers it on.
  await db.doc('groups/vis-group').update({ gradesReleased: false, anonymousMarking: false });
});

test.afterAll(async () => {
  await db.doc('reports/vis-grade-report').delete();
  await db.doc('groups/vis-group/grades/vis-student').delete();
  await db.doc('users/vis-student/notifications/grades_vis-group').delete();
  await db.doc('users/vis-student2/notifications/grades_vis-group').delete();
  await db.doc('groups/vis-group').update({ gradesReleased: FieldValue.delete(), gradesReleasedAt: FieldValue.delete(), gradesReleasedBy: FieldValue.delete(), anonymousMarking: FieldValue.delete() });
});

test('grades reach the student only after the lecturer releases them', async ({ browser }) => {
  // The student: no grade, and the report says why.
  let s = await signIn(browser, 'student@visual.test');
  await s.page.getByRole('button', { name: 'AI Report' }).first().click();
  await expect(s.page.getByText('Your lecturer hasn’t released grades yet.')).toBeVisible({ timeout: 20_000 });
  await expect(s.page.getByText('7/10')).toHaveCount(0);
  await s.page.screenshot({ path: `${OUT}/grade-not-released.png`, fullPage: true, animations: 'disabled' });
  await s.context.close();

  // The lecturer: hide names, see the note, release.
  const l = await signIn(browser, 'lecturer@college.test');
  await l.page.getByRole('button', { name: 'Workspaces', exact: false }).first().click();
  await l.page.getByText('Visual check workspace').first().click();
  await l.page.getByRole('button', { name: 'Grading', exact: false }).first().click();
  await expect(l.page.getByText('Students can’t see these grades yet')).toBeVisible({ timeout: 20_000 });
  await l.page.getByLabel(/Hide names while grading/).check();
  // Graded students keep their name; the others are letters by roster position.
  await expect(l.page.getByText('Student One', { exact: true })).toBeVisible();
  await expect(l.page.getByText('Student Two', { exact: true })).toHaveCount(0);
  await expect(l.page.getByText(/^Student [AB]$/)).toHaveCount(1);
  await expect(l.page.getByText(NOTE)).toBeVisible();
  await l.page.screenshot({ path: `${OUT}/grading-release.png`, fullPage: true, animations: 'disabled' });
  await l.page.getByRole('button', { name: 'Release grades' }).click();
  await l.page.getByRole('alertdialog').getByRole('button', { name: 'Release grades' }).click();
  await expect(l.page.getByTestId('grades-released')).toBeVisible({ timeout: 20_000 });
  await l.page.getByLabel(/Hide names while grading/).uncheck();
  await l.context.close();

  // The student again: the grade and the note.
  s = await signIn(browser, 'student@visual.test');
  await s.page.getByRole('button', { name: 'AI Report' }).first().click();
  await expect(s.page.getByText('7/10')).toBeVisible({ timeout: 20_000 });
  await expect(s.page.getByText(NOTE)).toBeVisible();
  await s.page.screenshot({ path: `${OUT}/grade-released.png`, fullPage: true, animations: 'disabled' });
  await s.context.close();
});
