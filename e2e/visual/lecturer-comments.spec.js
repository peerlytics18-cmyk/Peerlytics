// PEER-57 on the emulators: the comments a lecturer left on handed-in text show on the student's
// report, and "Show in the document" opens that document.
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const COMMENT = 'Say which part each person planned (visual check).';
let db;

test.beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('lecturer-comments.spec.js only runs against the emulators.');
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-peerlytics' });
  db = getFirestore();
  const html = '<h2>Introduction</h2><p>This report describes how our group planned and built the project.</p>';
  // A report as the server makes it when AI checking is off (backend/services/reportGenerator.js).
  const { buildSubmissionReport } = await import('../../backend/services/reportGenerator.js');
  const report = buildSubmissionReport({ text: html.replace(/<[^>]+>/g, ' '), ai: { aiAvailable: false }, plagiarism: { plagiarismScore: 0, flaggedSegments: [] } });
  await db.doc('reports/vis-report').set({
    ...JSON.parse(JSON.stringify(report)),
    groupId: 'vis-group',
    userId: 'vis-student',
    fileId: 'vis-file',
    fileName: 'Project report',
    documentContent: { html },
    updatedAt: '2026-12-02T09:00:00.000Z',
  });
  await db.doc('groups/vis-group/feedback/vis-comment').set({
    fileId: 'vis-file',
    quote: { exact: 'how our group planned', prefix: 'describes ', suffix: ' and built' },
    comment: COMMENT,
    lecturerId: 'vis-lecturer',
    lecturerName: 'Lecturer One',
    createdAt: Timestamp.fromDate(new Date('2026-12-03T09:00:00Z')),
  });
});
test.afterAll(async () => {
  await db.doc('reports/vis-report').delete();
  await db.doc('groups/vis-group/feedback/vis-comment').delete();
});

test('a student reads the lecturer’s comments with the report and opens the document', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('student@visual.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: 'AI Report' }).first().click();
  const box = page.getByRole('region', { name: 'Your lecturer’s comments on your writing' });
  await expect(box).toContainText(COMMENT, { timeout: 20_000 });
  await expect(box).toContainText('“how our group planned”');
  await expect(box).toContainText('Lecturer One');
  await page.screenshot({ path: `${OUT}/lecturer-comments-report.png`, fullPage: true, animations: 'disabled' });
  await box.getByRole('button', { name: 'Show in the document' }).click();
  await expect(page.locator('.ProseMirror')).toContainText('how our group planned', { timeout: 20_000 });
  await context.close();
});
