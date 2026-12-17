// Settings, the same screen for every role (PEER-45): its sections, a name change that asks first
// and then waits 30 days, and the box before logging out. The Auth emulator has no authenticator
// codes, so two-step sign-in is only opened here; src/utils/secondStep.test.js covers the codes.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/settings-${name}.png`, animations: 'disabled' });

const PEOPLE = [
  ['student', 'student2@visual.test', 'Student Two'],
  ['lecturer', 'lecturer@college.test', 'Lecturer One'],
  ['college-admin', 'cadmin@college.test', 'College Admin'],
  ['super-admin', 'sadmin@visual.test', 'Super Admin'],
];

async function openSettings(page, email) {
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: /^Profile settings for / }).first().click();
  return page.getByRole('dialog', { name: 'Settings' });
}

for (const [who, email] of PEOPLE) {
  test(`settings: ${who}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const settings = await openSettings(page, email);
    const own = who === 'student' || who === 'lecturer';
    await expect(settings.getByRole('tab')).toHaveText(['Profile', 'Security', 'Notifications', 'Appearance', ...(own ? ['Delete account'] : [])]);
    for (const tab of ['Profile', 'Security', 'Notifications', 'Appearance']) {
      await settings.getByRole('tab', { name: tab }).click();
      await shot(page, `${who}-${tab.toLowerCase()}`);
    }
    await page.setViewportSize({ width: 390, height: 780 });
    await settings.getByRole('tab', { name: 'Security' }).click();
    await shot(page, `${who}-phone`);
    // Escape closes the box on top only.
    await settings.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByRole('dialog', { name: 'First, check it’s you' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'First, check it’s you' })).toHaveCount(0);
    await expect(settings).toBeVisible();
  });
}

for (const [who, email, name] of [PEOPLE[0], PEOPLE[3]]) {
  test(`change name, then log out: ${who}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const settings = await openSettings(page, email);
    await settings.getByLabel('Your name', { exact: true }).fill(`${name} Dorji`);
    await settings.getByRole('button', { name: 'Change name' }).click();
    const ask = page.getByRole('alertdialog', { name: 'Change your name?' });
    await shot(page, `${who}-name-confirm`);
    await ask.getByRole('button', { name: 'Change name' }).click();
    await expect(settings.getByText(`Your name is now ${name} Dorji.`)).toBeVisible();
    await expect(settings.getByText(/You can change it again on/)).toBeVisible();
    await expect(settings.getByLabel('Your name', { exact: true })).toBeDisabled();
    await shot(page, `${who}-name-changed`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /log ?out|sign ?out/i }).first().click();
    await shot(page, `${who}-logout`);
    await page.getByRole('alertdialog', { name: 'Log out?' }).getByRole('button', { name: 'Log out' }).click();
    await page.waitForURL(/\/login/);
  });
}

test('blocked notifications: the steps go away once they are allowed', async ({ page }) => {
  // Headless Chrome always answers "denied", so the browser's answer is played here.
  await page.addInitScript(() => {
    globalThis.answer = 'denied';
    Object.defineProperty(globalThis.Notification, 'permission', { get: () => globalThis.answer });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const settings = await openSettings(page, PEOPLE[3][1]);
  await settings.getByRole('tab', { name: 'Notifications' }).click();
  await expect(settings.getByText('Blocked', { exact: true })).toBeVisible();
  await expect(settings.getByRole('listitem')).toHaveCount(3);
  await shot(page, 'push-blocked');
  await page.setViewportSize({ width: 390, height: 780 });
  await shot(page, 'push-blocked-phone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    globalThis.answer = 'granted';
    globalThis.dispatchEvent(new Event('focus')); // back from the browser's settings
  });
  await expect(settings.getByRole('button', { name: 'Turn on' })).toBeVisible();
  await expect(settings.getByRole('listitem')).toHaveCount(0);
  await shot(page, 'push-allowed');
});
