// PEER-53: every role's main screens work on the built site under the Content Security Policy,
// and the browser reports no blocked script, style, connection or frame.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';

async function open(browser, email) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const blocked = [];
  // The page reports each refusal as an event; console messages catch the ones from frames.
  await page.addInitScript(() => {
    globalThis.__cspBlocked = [];
    globalThis.document.addEventListener('securitypolicyviolation', (e) => {
      globalThis.__cspBlocked.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  const check = async () => {
    const fromPage = await page.evaluate(() => globalThis.__cspBlocked);
    expect([...fromPage, ...blocked]).toEqual([]);
  };
  return { page, context, check };
}

test('the policy is sent with the page', async ({ request }) => {
  const res = await request.get('/');
  expect(res.headers()['content-security-policy']).toContain("script-src 'self'");
});

test('a student opens a workspace and its document, with live editing', async ({ browser }) => {
  const { page, context, check } = await open(browser, 'student@visual.test');
  await expect(page.getByRole('heading', { name: 'My Workspaces' })).toBeVisible({ timeout: 60_000 });
  await page.getByText('Visual check workspace').first().click();
  await page.waitForTimeout(1200);
  await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
  await page.getByText('Project report').first().dblclick();
  await expect(page.getByText('All changes synced')).toBeVisible({ timeout: 60_000 });
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type(' CSP check.');
  await page.getByRole('button', { name: 'Merge & Preview' }).click();
  await page.waitForTimeout(1500);
  await check();
  await context.close();
});

test('a lecturer opens grading and analysis', async ({ browser }) => {
  const { page, context, check } = await open(browser, 'lecturer@college.test');
  await expect(page.getByRole('heading', { name: 'My Workspaces' })).toBeVisible({ timeout: 60_000 });
  for (const tab of ['Analysis', 'Grading', 'Reports']) {
    await page.getByRole('button', { name: tab, exact: true }).first().click();
    await page.waitForTimeout(1500);
  }
  await check();
  await context.close();
});

test('the admins open their homes', async ({ browser }) => {
  for (const email of ['cadmin@college.test', 'sadmin@visual.test']) {
    const { page, context, check } = await open(browser, email);
    await expect(page.locator('.pl-admin')).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    await check();
    await context.close();
  }
});
