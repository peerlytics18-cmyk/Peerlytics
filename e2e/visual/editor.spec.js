// The Peerlytics editor (PEER-31) on the Firebase emulators: toolbar formatting, the "/" menu,
// a table and a checklist are saved and come back after a reload.
// Runs after document-open.spec.js (files run in name order, one worker), which needs the
// fixture text untouched.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-peerlytics/databases/(default)/documents';

async function savedHtml(request) {
  const res = await request.get(`${FIRESTORE}/documents/vis-file`, { headers: { Authorization: 'Bearer owner' } });
  return (await res.json()).fields.html.stringValue;
}

async function openFile(page) {
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick({ timeout: 20_000 });
  await page.getByText('Project report').first().dblclick({ timeout: 20_000 });
  await expect(page.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
}

test('formatting, slash menu, table and checklist are saved', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('student@visual.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await openFile(page);

  // The document covers the whole app, like Google Docs.
  const shell = page.getByRole('dialog', { name: 'Project report' });
  await expect(shell).toBeVisible();
  await expect(shell.getByRole('heading', { name: 'Project report' })).toBeVisible();
  await expect(shell.getByRole('status').filter({ hasText: /All changes (saved|synced)/ }).first()).toBeVisible();
  const doc = page.locator('.pe-doc');
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
  await expect(toolbar).toBeVisible();

  // A new paragraph at the end, made bold with the toolbar.
  await doc.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Bold claim');
  await page.keyboard.press('Shift+Home');
  await toolbar.getByRole('button', { name: 'Bold' }).click();
  await expect(doc.locator('strong', { hasText: 'Bold claim' })).toBeVisible();

  // "/" menu: a heading, then a table.
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  await expect(page.getByRole('listbox', { name: 'Insert block' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/editor-slash.png`, animations: 'disabled' });
  await page.getByRole('listbox', { name: 'Insert block' }).getByRole('option', { name: /Heading 2/ }).click();
  await page.keyboard.type('Results');
  await expect(doc.locator('h2', { hasText: 'Results' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  await expect(doc.locator('table th')).toHaveCount(3);
  await page.keyboard.type('Member');
  await expect(toolbar.getByRole('button', { name: 'Add row below' })).toBeEnabled();

  // A checklist below the table, ticked.
  await page.keyboard.press('Control+End'); // the empty line left after the table
  await page.keyboard.type('[] Check references');
  await doc.locator('li[data-type="taskItem"] input[type="checkbox"]').check();
  await expect(doc.locator('li[data-type="taskItem"]')).toHaveAttribute('data-checked', 'true');
  await page.screenshot({ path: `${OUT}/editor.png`, animations: 'disabled' });

  await expect(shell.locator('.pe-pill')).toHaveText(/All changes (saved|synced)/, { timeout: 15_000 });
  // Saved to Firestore, and still there after a reload.
  await expect.poll(() => savedHtml(request), { timeout: 15_000 }).toContain('<strong>Bold claim</strong>');
  const html = await savedHtml(request);
  expect(html).toContain('<h2>Results</h2>');
  expect(html).toContain('<th><p>Member</p></th>');
  expect(html).toContain('data-checked="true"');
  // The address keeps the workspace and the file, so a reload reopens the document (PEER-35).
  expect(new URL(page.url()).searchParams.get('file')).toBe('vis-file');
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Project report' })).toBeVisible({ timeout: 30_000 });
  await expect(doc).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  await expect(doc.locator('strong', { hasText: 'Bold claim' })).toBeVisible();
  await expect(doc.locator('table th').first()).toHaveText('Member');
  await expect(doc.locator('li[data-type="taskItem"]')).toHaveAttribute('data-checked', 'true');

  // Merge & Preview (PEER-33): the whole document read-only, as it will be handed in.
  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  const preview = page.getByLabel('Merge and preview');
  await expect(preview.locator('.pe-preview-page')).toContainText('Bold claim');
  await expect(preview.locator('.pe-preview-page table th').first()).toHaveText('Member');
  await expect(preview.locator('.pe-preview-page [contenteditable]')).toHaveCount(0);
  await page.screenshot({ path: `${OUT}/preview.png`, animations: 'disabled' });
  // A Word file downloads from the preview.
  const [download] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', { name: 'Download Word' }).click()]);
  expect(download.suggestedFilename()).toBe('Project report.docx');
  // Print / Save as PDF lays the document out on its own page for the print dialog.
  await preview.getByRole('button', { name: 'Print / Save as PDF' }).click();
  const frame = page.frameLocator('iframe[title="Print preview"]');
  await expect(frame.locator('header h1')).toHaveText('Project report');
  await expect(frame.locator('main')).toContainText('Bold claim');
  await page.getByRole('button', { name: '← Back to writing' }).click();
  await expect(doc).toBeVisible();
  expect(errors).toEqual([]);
});
