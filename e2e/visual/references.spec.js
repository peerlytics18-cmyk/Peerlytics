// Citations, footnotes and equations (PEER-49) on the emulators.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/refs-${name}.png`, animations: 'disabled' });

test('cite a source, add a footnote and an equation', async ({ page, context }) => {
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
  await page.keyboard.type('Rain shapes the valley ');

  // The first source: the form opens by itself, and shows the entry as it is typed.
  await toolbar.getByRole('button', { name: 'Cite a source' }).click();
  const add = page.getByRole('dialog', { name: 'Add a source' });
  await add.getByLabel(/^Authors/).fill('Dorji, Karma\nLhamo, Pema');
  await add.getByLabel(/^Year/).fill('2023');
  await add.getByLabel('Title', { exact: true }).fill('Rain in the east');
  await add.getByLabel(/^Journal/).fill('Journal of Rain');
  await add.getByLabel(/^Volume/).fill('12');
  await expect(add.getByText('Dorji, K., & Lhamo, P. (2023).')).toBeVisible();
  await shot(page, 'source');
  await add.getByRole('button', { name: 'Save source' }).click();
  const cite = page.getByRole('dialog', { name: 'Cite a source' });
  await cite.getByLabel('Page (if needed)').fill('4');
  await expect(cite.getByRole('status')).toContainText('(Dorji & Lhamo, 2023, p. 4)');
  await shot(page, 'cite');
  await cite.getByRole('button', { name: 'Insert citation' }).click();
  await expect(doc).toContainText('Rain shapes the valley (Dorji & Lhamo, 2023, p. 4)');

  // A footnote, then typing goes on after it.
  await toolbar.getByRole('button', { name: 'Footnote' }).click();
  await page.getByLabel('Text of the footnote').fill('Measured in May.');
  await page.getByRole('button', { name: 'Save footnote' }).click();
  await page.keyboard.type(' and more.');
  await expect(doc).toContainText('p. 4)* and more.');
  await doc.locator('.pe-fn').last().click();
  await expect(page.getByLabel('Text of the footnote')).toHaveValue('Measured in May.');
  await page.keyboard.press('Escape');

  // An equation from the "/" menu, on its own line.
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/equation');
  await page.keyboard.press('Enter');
  const eq = page.getByRole('dialog', { name: 'Add an equation' });
  await eq.getByLabel('Equation (LaTeX)').fill('\\bar{x} = \\frac{');
  await expect(eq.getByRole('button', { name: 'Insert equation' })).toBeDisabled();
  await eq.getByLabel('Equation (LaTeX)').fill('\\bar{x} = \\frac{1}{n} \\sum_{i=1}^{n} x_{i}');
  await expect(eq.locator('math mfrac')).toBeVisible();
  await shot(page, 'equation');
  await eq.getByRole('button', { name: 'Insert equation' }).click();
  await expect(doc.locator('.pe-eq math')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('After.');
  await shot(page, 'editor');

  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  const preview = page.getByLabel('Merge and preview');
  await expect(preview.locator('sup.doc-note').last()).toHaveText('1');
  await expect(preview.locator('.doc-note-text')).toHaveText('1. Measured in May.');
  await expect(preview.locator('.doc-ref')).toHaveText('Dorji, K., & Lhamo, P. (2023). Rain in the east. Journal of Rain, 12.');
  await expect(preview.locator('.doc-eq-block math')).toBeVisible();
  const address = page.url();
  await preview.getByRole('link', { name: /Dorji & Lhamo, 2023/ }).click();
  expect(page.url()).toBe(address);
  await shot(page, 'preview');
  await preview.getByRole('button', { name: 'Print / Save as PDF' }).click();
  const html = await page.locator('iframe[title="Print preview"]').getAttribute('srcdoc');
  const paper = await context.newPage();
  await paper.setContent(html);
  writeFileSync(`${OUT}/refs-printed.pdf`, await paper.pdf({ preferCSSPageSize: true, printBackground: true }));
  const [download] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', { name: 'Download Word' }).click()]);
  await download.saveAs(`${OUT}/refs.docx`);

  // Saved: everything is there after a reload. Backspace takes the whole equation.
  await page.getByRole('button', { name: '← Back to writing' }).click();
  // "... is editing" is only shown once nothing is waiting to sync (docStatus.js).
  await expect(page.getByRole('status').getByText(/All changes (saved|synced)|(is|are) editing/).or(page.locator('.pe-pill-saved, .pe-pill-editing')).first()).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(doc.locator('.pe-eq math')).toBeVisible({ timeout: 30_000 });
  await expect(doc.locator('.pe-cite').last()).toHaveAttribute('title', /Dorji, K\., & Lhamo, P\./);
  // PEER-57: IEEE in Page setup numbers the citation and the reference list; then back to APA.
  const setStyle = async (label) => {
    await toolbar.getByRole('button', { name: 'Page setup' }).click();
    const setup = page.getByRole('dialog', { name: 'Page setup' });
    await setup.getByLabel('Reference style').selectOption({ label });
    await setup.getByRole('button', { name: 'Save' }).click();
    await expect(setup).toHaveCount(0);
  };
  await setStyle('IEEE');
  await expect(doc.locator('.pe-cite').last()).toHaveText('[1, p. 4]');
  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  await expect(preview.locator('.doc-ref')).toHaveText('[1] K. Dorji and P. Lhamo, “Rain in the east,” Journal of Rain, vol. 12, 2023.');
  await shot(page, 'preview-ieee');
  await page.getByRole('button', { name: '← Back to writing' }).click();
  await expect(doc).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  await setStyle('APA 7');
  await expect(doc.locator('.pe-cite').last()).toHaveText('(Dorji & Lhamo, 2023, p. 4)');
  await doc.getByText('After.').click();
  await page.keyboard.press('Home');
  // A paragraph's break and indents (left by another spec) go first, then the lines join.
  for (let i = 0; i < 6 && (await doc.locator('.pe-eq').count()); i += 1) await page.keyboard.press('Backspace');
  await expect(doc.locator('.pe-eq')).toHaveCount(0);
  await expect(doc.getByText('After.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 780 });
  // PEER-55: on a phone the reference tools are under "More tools".
  await toolbar.getByRole('button', { name: 'More tools' }).click();
  await toolbar.getByRole('button', { name: 'Cite a source' }).click();
  await shot(page, 'phone');
  expect(errors).toEqual([]);
});
