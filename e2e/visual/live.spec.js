// Live editing with the Peerlytics editor, on the Firebase emulators, through the API's /collab:
//   VISUAL_LIVE=true npm run test:visual      (after `cd collab && npm ci`)
// Two students write in the same document, see each other's cursor, and the text is still
// there after a reload. A section one of them adds is theirs: the other can read it, not write.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;

test.skip(process.env.VISUAL_LIVE !== 'true', 'Set VISUAL_LIVE=true to run the collab server.');

async function openReport(browser, email, errors) {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (err) => errors.push(`${email}: ${err.message}`));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await openFile(page);
  return page;
}

async function openFile(page) {
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick({ timeout: 20_000 });
  await page.getByText('Project report').first().dblclick({ timeout: 20_000 });
  await expect(page.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
}

async function toLineEnd(page) {
  await page.waitForTimeout(200);
  await page.keyboard.press('End');
  await page.waitForTimeout(200);
}

test('two students write together', async ({ browser }) => {
  const errors = [];
  const one = await openReport(browser, 'student@visual.test', errors);
  const docOne = one.locator('.pe-doc');
  // The text saved by the old sync is copied into the live document once.
  await expect(docOne).toContainText('This report describes how our group planned');

  const two = await openReport(browser, 'student2@visual.test', errors);
  const docTwo = two.locator('.pe-doc');
  await expect(docTwo).toContainText('This report describes how our group planned');

  await docOne.getByText('This report describes').click();
  await toLineEnd(one);
  await one.keyboard.press('Enter');
  await one.keyboard.type('Written by student one.');
  await expect(docTwo).toContainText('Written by student one.');
  // Student two sees where student one is typing.
  await expect(two.locator('.pe-remote-cursor-label', { hasText: 'Student' }).first()).toBeVisible();

  await docTwo.getByText('Written by student one.').click();
  await toLineEnd(two);
  await two.keyboard.press('Enter');
  await two.keyboard.type('Answered by student two.');
  await expect(docOne).toContainText('Answered by student two.');
  // The section tab shows who else is writing in it.
  await expect(one.locator('.pe-tab.is-active .pe-tab-sub')).toContainText('Student Two editing');
  // A new section made by one student appears for the other (PEER-32).
  await one.getByRole('button', { name: '+ Section' }).click();
  await expect(two.getByRole('button', { name: /^\d+\. Untitled section/ })).toBeVisible();
  await expect(one.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true');
  await one.locator('.pe-doc').click();
  await one.keyboard.type('Only student one writes here.');
  await one.getByRole('button', { name: /^1\./ }).click();
  await expect(docOne).toContainText('Answered by student two.');
  await one.screenshot({ path: `${OUT}/live.png`, animations: 'disabled' });

  // Undo only takes back this student's own typing.
  await two.keyboard.press('Control+z');
  await expect(docOne).not.toContainText('Answered by student two.');
  await expect(docOne).toContainText('Written by student one.');
  await two.keyboard.press('Control+y');
  await expect(docOne).toContainText('Answered by student two.');

  // Student one owns the new section: student two reads it but cannot write in it.
  await two.getByRole('button', { name: /^\d+\. Untitled section/ }).click();
  await expect(docTwo).toContainText('Only student one writes here.');
  await expect(two.locator('.pe-section-note')).toContainText('owns “Untitled section”');
  await expect(docTwo).toHaveAttribute('contenteditable', 'false');
  await two.getByRole('button', { name: /^1\./ }).click();
  await expect(docTwo).toHaveAttribute('contenteditable', 'true');

  // Merge & Preview joins both sections, with their owners and what is left to do.
  await one.getByRole('button', { name: 'Merge & Preview' }).click();
  const preview = one.getByLabel('Merge and preview');
  await expect(preview.locator('.pe-preview-toc li')).toHaveCount(2);
  await expect(preview.locator('.pe-preview-toc')).toContainText('You');
  await expect(preview.locator('.pe-preview-page')).toContainText('Answered by student two.');
  await expect(preview.locator('.pe-preview-page')).toContainText('Only student one writes here.');
  await expect(preview.locator('.pe-preview-warn')).toContainText('not marked Done');
  await one.screenshot({ path: `${OUT}/live-preview.png`, animations: 'disabled' });
  await one.getByRole('button', { name: '← Back to writing' }).click();

  await one.waitForTimeout(1500); // the collab server saves after a short pause
  await two.close();
  // Several times, because a page that loads from the cache starts the editor sooner.
  for (let i = 0; i < 4; i += 1) {
    await one.reload(); // the address keeps the file, so the document reopens by itself (PEER-35)
    await expect(one.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
    await expect(docOne).toContainText('Written by student one.');
    await expect(docOne).toContainText('Answered by student two.');
    // Nothing was copied in twice.
    await expect(docOne.getByText('This report describes how our group planned')).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});
