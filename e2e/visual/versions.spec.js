// Comments between students, earlier versions and the word goal (PEER-50) on the emulators.
// Needs live editing (VISUAL_LIVE=true): two students are in the document at once.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/versions-${name}.png`, animations: 'disabled' });

test.skip(process.env.VISUAL_LIVE !== 'true', 'Set VISUAL_LIVE=true to run the collab server.');

async function openReport(browser, email, errors) {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (err) => errors.push(`${email}: ${err.message}`));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick({ timeout: 20_000 });
  await page.getByText('Project report').first().dblclick({ timeout: 20_000 });
  await expect(page.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  return page;
}

/** The lecturer's word goal, as the backend copies it to a group. */
async function setGoal(min, max) {
  const int = (n) => ({ integerValue: String(n) });
  const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-peerlytics/databases/(default)/documents/groups/vis-group?updateMask.fieldPaths=wordGoal`;
  const body = { fields: { wordGoal: { mapValue: { fields: { min: int(min), max: int(max) } } } } };
  const res = await fetch(url, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  expect(res.ok).toBe(true);
}

test('comment on a classmate\'s section, then compare and restore a version', async ({ browser }) => {
  const errors = [];
  await setGoal(1000, 1500);
  const one = await openReport(browser, 'student@visual.test', errors);
  const docOne = one.locator('.pe-doc');
  await expect(one.locator('.pe-strip')).toContainText('of 1,000 to 1,500 words');
  await one.getByRole('button', { name: '+ Section' }).click();
  const tab = /^\d+\. Untitled section/;
  await expect(docOne).toHaveText('');
  await docOne.click();
  await one.keyboard.type('Rain shapes the valley every summer.');
  await one.keyboard.press('Enter');
  await one.keyboard.type('Farmers wait for it.');

  // Student two can't write in this section, but can comment on it and tag its owner.
  const two = await openReport(browser, 'student2@visual.test', errors);
  const docTwo = two.locator('.pe-doc');
  await two.getByRole('button', { name: tab }).last().click();
  await expect(docTwo).toContainText('Farmers wait for it.');
  await expect(docTwo).toHaveAttribute('contenteditable', 'false');
  await two.getByRole('button', { name: 'Comments' }).click();
  const panelTwo = two.getByRole('complementary', { name: 'Comments' });
  await expect(panelTwo.getByText('Select some words')).toBeVisible();
  await docTwo.getByText('Rain shapes').dblclick({ position: { x: 12, y: 10 } });
  await expect(panelTwo.locator('blockquote')).toHaveText('Rain');
  await panelTwo.getByLabel('Write a comment').fill('Which valley?');
  await panelTwo.getByLabel('Tag someone').selectOption('Student One');
  await expect(panelTwo.getByLabel('Write a comment')).toHaveValue(/@Student One/);
  await panelTwo.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(docTwo.locator('.pe-comment-mark')).toHaveText('Rain');
  await expect(panelTwo.locator('.pc-text strong')).toHaveText('@Student One');

  // Student one sees it, opens it from the text, answers and solves it.
  await expect(one.getByRole('button', { name: 'Comments (1)' })).toBeVisible();
  await docOne.locator('.pe-comment-mark').click();
  const panelOne = one.getByRole('complementary', { name: 'Comments' });
  await panelOne.getByRole('button', { name: 'Reply' }).click();
  await panelOne.getByLabel('Write a reply').fill('The Paro valley.');
  await panelOne.getByRole('button', { name: 'Reply' }).click();
  await expect(panelTwo).toContainText('The Paro valley.');
  await shot(one, 'comments');
  await panelOne.getByRole('button', { name: 'Mark as solved' }).click();
  await expect(docTwo.locator('.pe-comment-mark')).toHaveCount(0);
  await panelTwo.getByRole('button', { name: 'Solved (1)' }).click();
  await expect(panelTwo).toContainText('Solved by Student One');
  // The person tagged was told.
  await expect.poll(async () => {
    const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-peerlytics/databases/(default)/documents:runQuery`, {
      method: 'POST', headers: { Authorization: 'Bearer owner' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'notifications', allDescendants: true }] } }),
    });
    return JSON.stringify(await res.json());
  }).toContain('mentioned you in a comment');

  // A named version, then a bad edit, the comparison, and back again.
  await one.getByRole('button', { name: 'Versions' }).click();
  const versions = one.getByRole('complementary', { name: 'Versions' });
  await versions.getByLabel('Name for this version').fill('First draft');
  await versions.getByRole('button', { name: 'Save version' }).click();
  await expect(versions.getByRole('button', { name: /First draft/ })).toBeVisible();
  await docOne.getByText('Farmers wait').click({ clickCount: 3 });
  await one.keyboard.type('Nobody waits.');
  await versions.getByRole('button', { name: /First draft/ }).click();
  const compare = one.getByRole('dialog', { name: 'First draft' });
  await expect(compare.locator('.pv-diff del').first()).toContainText('Farmers');
  await expect(compare.locator('.pv-diff ins').first()).toContainText('Nobody');
  await shot(one, 'compare');
  await compare.getByRole('button', { name: 'Restore this version' }).click();
  await expect(versions).toContainText('Version restored.');
  await expect(docOne).toContainText('Farmers wait for it.');
  await expect(docOne).not.toContainText('Nobody waits.');
  await expect(docTwo).toContainText('Farmers wait for it.');
  await expect(versions.getByRole('button', { name: /Before an older version was restored/ })).toBeVisible();
  await shot(one, 'list');

  // Student two sees the versions of the section but can't put one back.
  await two.getByRole('button', { name: 'Versions' }).click();
  await two.getByRole('complementary', { name: 'Versions' }).getByRole('button', { name: /First draft/ }).click();
  await expect(two.getByRole('dialog', { name: 'First draft' })).toContainText('Only people who can write here');
  await expect(two.getByRole('button', { name: 'Restore this version' })).toHaveCount(0);
  await two.keyboard.press('Escape');
  await two.setViewportSize({ width: 390, height: 780 });
  await shot(two, 'phone');

  // The server knows that the restored words are not student one's new writing.
  await expect.poll(async () => {
    const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-peerlytics/databases/(default)/documents/collabAuthors`, { headers: { Authorization: 'Bearer owner' } });
    return JSON.stringify(await res.json());
  }, { timeout: 15_000 }).toContain('"restored"');
  expect(errors).toEqual([]);
});
