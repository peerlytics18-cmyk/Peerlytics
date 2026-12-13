// Opening and closing a document without typing must leave it as it was: same saved text and
// no edit counted. Runs with the classic sync, and with live editing when VISUAL_LIVE=true.
import { test, expect } from '@playwright/test';

const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-peerlytics/databases/(default)/documents';
const TEXT = 'This report describes how our group planned';

async function saved(request) {
  const read = async (path) => (await (await request.get(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } })).json()).fields;
  const [body, member] = [await read('documents/vis-file'), await read('analytics/vis-group/members/vis-student')];
  return { html: body.html.stringValue, edits: Number(member.edits.integerValue ?? member.edits.doubleValue) };
}

test('opening and closing a document changes nothing', async ({ page, request }) => {
  const before = await saved(request);
  expect(before.html).toContain(TEXT);

  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('student@visual.test');
  await page.getByPlaceholder('Enter password').fill('visual-check-only');
  await page.locator('button[type="submit"]').click();
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick();
  const open = () => page.getByText('Project report').first().dblclick();
  const close = page.getByRole('button', { name: '← Close' });

  // Closed straight away, before the text has loaded.
  await open();
  await close.click();
  await page.waitForTimeout(2500); // autosave waits 1.2 s
  expect(await saved(request)).toEqual(before);

  // Read for a while, then closed.
  await open();
  await expect(page.getByText(TEXT)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  expect(await saved(request)).toEqual(before);
  await close.click();
  await page.waitForTimeout(1500);
  expect(await saved(request)).toEqual(before);
});
