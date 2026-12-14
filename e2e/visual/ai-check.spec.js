// The AI check of one document without a plan, on the Firebase emulators (npm run test:visual):
// a student reads the notices and pays, a super admin approves, the check becomes ready. It only
// checks; the free workspace still can't submit.
// VISUAL_AI=false runs the other half: the notice while AI checking is switched off.
import { test, expect } from '@playwright/test';

const OFF = process.env.VISUAL_AI === 'false';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/ai-check-${name}.png`, animations: 'disabled' });

async function signIn(page, email) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill('visual-check-only');
  await page.locator('button[type="submit"]').click();
}

async function openDocument(page) {
  await signIn(page, 'student@visual.test');
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick();
  await page.getByText('Project report').first().dblclick();
}

test('AI checking is off: the notice is shown and nothing can be paid', async ({ page }) => {
  test.skip(!OFF, 'Run with VISUAL_AI=false');
  await openDocument(page);
  await page.getByRole('button', { name: 'AI check: unavailable' }).click();
  const box = page.getByRole('dialog', { name: 'AI check' });
  await expect(box.getByText('AI checking is not available right now.')).toBeVisible();
  await expect(box.getByText("Please don't pay now.")).toBeVisible();
  await expect(box.getByRole('button', { name: /^Pay/ })).toHaveCount(0);
  await shot(page, 'off');
});

test('a student pays for one check and a super admin approves it', async ({ page, browser }) => {
  test.skip(OFF, 'Needs AI checking on');
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, 'sadmin@visual.test');
  const menu = (name) => admin.locator('.pl-admin nav').getByRole('button', { name }).click();
  await menu(/^Payment settings/);
  for (const [label, value] of [['Account name', 'Peerlytics'], ['Account number', '200 123 456'], ['Bank', 'Bank of Bhutan'], ['Verification message', 'Within one working day.'], ['Refund policy', 'Within 7 days.']]) {
    await admin.getByLabel(label, { exact: true }).fill(value);
  }
  await expect(admin.getByLabel(/Price of one AI check/)).toHaveValue('100');
  // PEER-36: a new account number is typed twice; a different second copy is refused.
  await admin.getByLabel('Type the account number again').fill('200 123 457');
  await admin.getByRole('button', { name: 'Save settings' }).click();
  await expect(admin.getByText('Type the same account number again.')).toBeVisible();
  await admin.getByLabel('Type the account number again').fill('200-123-456');
  await admin.getByRole('button', { name: 'Save settings' }).click();
  await expect(admin.getByText('Payment settings saved.')).toBeVisible();

  await openDocument(page);
  await page.getByRole('button', { name: 'AI check', exact: true }).click();
  const box = page.getByRole('dialog', { name: 'AI check' });
  await expect(box.getByText('The AI check needs a plan.')).toBeVisible();
  await expect(box.getByText('Approval takes about 30 minutes to 1 hour.')).toBeVisible();
  await expect(box.getByText('It is a check only. It cannot be used to submit the work.')).toBeVisible();
  await shot(page, 'offer');
  await box.getByRole('button', { name: 'Pay Nu. 100' }).click();
  await box.getByRole('button', { name: 'Send for approval' }).click();
  await expect(box.getByText('Enter 100, the price of one check.')).toBeVisible();
  await box.getByLabel('Journal number').fill('JN77700011');
  await box.getByLabel('Amount paid (Nu.)').fill('100');
  await box.getByLabel('Payment app').selectOption({ index: 1 });
  await box.getByText('I have paid, and the details are correct.').click();
  await shot(page, 'pay');
  await box.getByRole('button', { name: 'Send for approval' }).click();
  await expect(box.getByText('Your payment is being checked.')).toBeVisible();
  await shot(page, 'waiting');

  await menu(/^Verify payments/);
  await admin.getByRole('button', { name: 'Check', exact: true }).click(); // PEER-36: the check panel
  await expect(admin.getByRole('dialog').getByText('One writing and AI check of "Project report" (no submission)')).toBeVisible();
  await shot(admin, 'approve');
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve the AI check' }).click();

  // The open window changes by itself. No AI key is set here, so the try fails and is not counted.
  const ready = box.getByText('One check of "Project report" is ready.');
  await expect(ready).toBeVisible({ timeout: 15_000 });
  await expect(box.getByRole('button', { name: /submit/i })).toHaveCount(0);
  await shot(page, 'ready');
  await box.getByRole('button', { name: 'Check writing and AI' }).click();
  await expect(box.getByText('this try was not counted')).toBeVisible({ timeout: 20_000 });
  await expect(ready).toBeVisible();
  // Paying did not make the free workspace one that can submit.
  await expect(page.getByText('Free workspace: writing only')).toBeVisible();
});
