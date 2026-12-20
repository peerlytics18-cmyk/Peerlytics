// Fonts, spacing and page setup in the editor (PEER-47) on the Firebase emulators: what is set is
// saved, comes back after a reload, shows in Merge & Preview and reaches the printed pages.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { pickDownload } from './downloads.mjs';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-peerlytics/databases/(default)/documents';
const shot = (page, name) => page.screenshot({ path: `${OUT}/page-${name}.png`, animations: 'disabled' });

async function stored(request, path) {
  const res = await request.get(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return (await res.json()).fields;
}

test('fonts, spacing, margins, header, footer and page numbers', async ({ page, context, request }) => {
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
  await page.keyboard.press('Enter'); // a second one leaves a list
  await page.keyboard.type('Styled paragraph');
  await page.keyboard.press('Shift+Home');
  await toolbar.getByLabel('Font', { exact: true }).selectOption('Georgia');
  await toolbar.getByRole('button', { name: 'Line and paragraph spacing' }).click();
  await page.getByLabel('Line spacing').selectOption('2');
  await page.getByLabel('Space before').selectOption('24');
  await shot(page, 'spacing');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Line spacing')).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'More indent' }).click();
  await toolbar.getByRole('button', { name: 'Start on a new page' }).click();
  const styled = doc.locator('[data-page-break="true"]', { hasText: 'Styled paragraph' });
  await expect(styled).toHaveCSS('margin-left', '48px');
  await expect(styled.locator('span')).toHaveCSS('font-family', /Georgia/);
  await expect(page.locator('.pe-breakline')).toHaveCount(1);

  await toolbar.getByRole('button', { name: 'Page setup' }).click();
  const dialog = page.getByRole('dialog', { name: 'Page setup' });
  await dialog.getByLabel('Margins', { exact: true }).selectOption('custom');
  await dialog.getByLabel('Left (cm)').fill('9');
  await expect(dialog.getByText('Margins can be 1 to 5 cm.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByLabel('Left (cm)').fill('3.5');
  await dialog.getByLabel('Header', { exact: true }).fill('CTE101 "Report" <1>');
  await dialog.getByLabel('Footer', { exact: true }).fill('Group 1');
  await dialog.getByLabel('Page numbers').selectOption('footer');
  await dialog.getByLabel('Style', { exact: true }).selectOption('page-n-of-total');
  await shot(page, 'setup');
  await page.setViewportSize({ width: 390, height: 780 });
  await shot(page, 'setup-phone');
  await page.setViewportSize({ width: 1400, height: 900 });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Header: CTE101 "Report" <1>/ })).toBeVisible();
  await expect.poll(() => doc.evaluate((el) => Math.round(parseFloat(globalThis.getComputedStyle(el).paddingLeft)))).toBe(132);
  await page.locator('.workspace-editor-canvas').evaluate((el) => el.scrollTo(0, 0));
  await shot(page, 'editor');
  expect((await stored(request, 'groups/vis-group/files/vis-file')).pageSetup.mapValue.fields.footer.stringValue).toBe('Group 1');

  // Typing afterwards saves the text and leaves the page setup alone.
  await doc.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' and more');
  await expect.poll(async () => (await stored(request, 'documents/vis-file')).html.stringValue, { timeout: 15_000 }).toContain('and more');
  await page.reload();
  await expect(doc).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Footer: Group 1/ })).toBeVisible();
  await expect(doc.locator('[data-page-break="true"]')).toHaveCSS('margin-top', '32px');

  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  const preview = page.getByLabel('Merge and preview');
  await expect(preview.getByLabel('Header')).toHaveText('CTE101 "Report" <1>');
  await shot(page, 'preview');
  await pickDownload(preview, page, 'pdf');
  const html = await page.locator('iframe[title="Print preview"]').getAttribute('srcdoc');
  const paper = await context.newPage();
  await paper.setContent(html);
  writeFileSync(`${OUT}/page-printed.pdf`, await paper.pdf({ preferCSSPageSize: true, printBackground: true }));
  expect(errors).toEqual([]);
});
