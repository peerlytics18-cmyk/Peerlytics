// APA, cover page, contents, find and replace, and picture tools (PEER-48) on the emulators.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/tools-${name}.png`, animations: 'disabled' });
// A small green picture.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGOQnV4ARwxkcABs7gxxKq8Y6gAAAABJRU5ErkJggg==', 'base64');

test('APA, cover page, contents, find and replace, and pictures', async ({ page, context }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('student@visual.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick({ timeout: 20_000 });
  await page.getByText('Project report').first().dblclick({ timeout: 20_000 });
  const doc = page.locator('.pe-doc');
  await expect(doc).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await doc.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A river is a river.');

  // Find and replace, from the keyboard.
  await page.keyboard.press('Control+f');
  const find = page.getByRole('search', { name: 'Find and replace' });
  await find.getByLabel('Find', { exact: true }).fill('river');
  await expect(find.getByRole('status')).toHaveText(/^\d of 2$/);
  await find.getByLabel('Replace with').fill('stream');
  await shot(page, 'find');
  await find.getByRole('button', { name: 'Replace all' }).click();
  await expect(doc).toContainText('A stream is a stream.');
  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);

  // A picture: half width, on the left, with a caption.
  await page.locator('input[type="file"][accept^="image/png"]').setInputFiles({ name: 'rain.png', mimeType: 'image/png', buffer: PNG });
  const picture = doc.locator('img').last();
  await picture.click();
  await toolbar.getByLabel('Picture width').selectOption('50');
  await toolbar.getByRole('button', { name: 'Picture on the left' }).click();
  await toolbar.getByRole('button', { name: 'Add caption' }).click();
  await page.getByLabel('Caption', { exact: true }).fill('Rain in May');
  await page.getByRole('button', { name: 'Save caption' }).click();
  await expect(doc.locator('.pe-caption')).toHaveText('Figure #. Rain in May');
  await toolbar.getByRole('button', { name: 'Outline' }).click();
  await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: 'Introduction' }).click();

  const apa = page.getByRole('button', { name: /^APA/ });
  await apa.click();
  await expect(apa).toHaveText('APA ON');
  await expect(doc).toHaveCSS('font-family', /Times New Roman/);
  await shot(page, 'apa');

  await toolbar.getByRole('button', { name: 'Page setup' }).click();
  const dialog = page.getByRole('dialog', { name: 'Page setup' });
  await dialog.getByLabel('Cover page').check();
  await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Project report');
  await dialog.getByLabel(/Table of contents/).check();
  await shot(page, 'setup');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  const preview = page.getByLabel('Merge and preview');
  await expect(preview.locator('.doc-cover h1')).toHaveText('Project report');
  await expect(preview.getByRole('link', { name: 'Introduction' })).toBeVisible();
  await expect(preview.locator('.doc-caption')).toHaveText('Figure 1. Rain in May');
  const address = page.url();
  await preview.getByRole('link', { name: 'Introduction' }).click();
  expect(page.url()).toBe(address);
  await shot(page, 'preview');
  await preview.getByRole('button', { name: 'Print / Save as PDF' }).click();
  const html = await page.locator('iframe[title="Print preview"]').getAttribute('srcdoc');
  const paper = await context.newPage();
  await paper.setContent(html);
  writeFileSync(`${OUT}/tools-printed.pdf`, await paper.pdf({ preferCSSPageSize: true, printBackground: true }));
  const [download] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', { name: 'Download Word' }).click()]);
  await download.saveAs(`${OUT}/tools.docx`);
  // On a phone and in dark mode, nothing is wider than the screen.
  await preview.getByRole('button', { name: /Back to writing/ }).click();
  await doc.click();
  await page.keyboard.press('Control+f');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole('button', { name: /dark/i }).first().click();
  await shot(page, 'phone-dark');
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Leave the shared document as it was for the other specs.
  await page.setViewportSize({ width: 1400, height: 900 });
  await apa.click();
  await expect(apa).toHaveText('APA OFF');
  await toolbar.getByRole('button', { name: 'Page setup' }).click();
  await dialog.getByLabel('Cover page').uncheck();
  await dialog.getByLabel(/Table of contents/).uncheck();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});
