// Screenshots of every role's screens against the Firebase emulators (npm run test:visual).
// SHOT_DIR names the output folder, e.g. "before" and "after", so the student and lecturer
// screens can be compared across a change (e2e/visual/compare.mjs). The admin screens are
// taken at 1400px and 390px, light and dark.
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
// Outside test-results/, which Playwright empties at the start of every run.
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const FIXED_NOW = new Date('2026-12-08T10:00:00Z');

async function signIn(page, email, { dark = false, width = 1400 } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript((theme) => localStorage.setItem('peerlytics-theme', theme), dark ? 'dark' : 'light');
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/dashboard/, { timeout: 20_000 });
  await page.waitForTimeout(1500);
}

async function shot(page, name) {
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled', caret: 'hide' });
}

async function clickNav(page, label) {
  await page.getByRole('button', { name: label, exact: false }).first().click();
  await page.waitForTimeout(700);
}

// A phone (390px): the student's workspaces, editor and Modules page (PEER-43).
test('student screens on a phone', async ({ page }) => {
  await signIn(page, 'student@visual.test', { width: 390 });
  await shot(page, 'phone-student-projects');
  await page.getByText('Visual check workspace').first().click();
  await page.waitForTimeout(1200);
  await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
  await page.getByText('Project report').first().dblclick();
  await page.waitForTimeout(1500);
  await shot(page, 'phone-student-editor');
  // PEER-55: the main tools fit; the rest open below with "More tools".
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
  await expect(toolbar.getByRole('button', { name: 'Bold' })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Insert table' })).toBeHidden();
  const box = await toolbar.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await toolbar.getByRole('button', { name: 'More tools' }).click();
  await expect(toolbar.getByRole('button', { name: 'Insert table' })).toBeVisible();
  await shot(page, 'phone-student-editor-more');
  await toolbar.getByRole('button', { name: 'Fewer tools' }).click();
  await page.getByRole('button', { name: '← Close' }).click();
  // The sidebar is behind the menu button on a phone, and closes once a screen is picked.
  await page.getByRole('button', { name: 'Open the menu' }).click();
  await shot(page, 'phone-student-menu');
  await clickNav(page, 'Modules');
  await expect(page.getByRole('button', { name: 'Open the menu' })).toBeVisible();
  await shot(page, 'phone-student-courses');
  const width = await page.evaluate(() => globalThis.document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});

for (const dark of [false, true]) {
  const theme = dark ? 'dark' : 'light';

  test(`student screens (${theme})`, async ({ page }) => {
    await signIn(page, 'student@visual.test', { dark });
    await shot(page, `student-projects-${theme}`);
    await page.getByText('Visual check workspace').first().click();
    await page.waitForTimeout(1200);
    await shot(page, `student-files-${theme}`);
    await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
    await page.getByText('Project report').first().dblclick();
    await page.waitForTimeout(1500);
    await shot(page, `student-editor-${theme}`);
    // An open document covers the whole app (docs/editor.md); close it to use the menu.
    await page.getByRole('button', { name: '← Close' }).click();
    for (const [label, name] of [['Submitted Work', 'submitted'], ['AI Report', 'ai-report'], ['Calendar', 'calendar'], ['Modules', 'courses']]) {
      await clickNav(page, label);
      await shot(page, `student-${name}-${theme}`);
    }
  });

  test(`lecturer screens (${theme})`, async ({ page }) => {
    await signIn(page, 'lecturer@college.test', { dark });
    await shot(page, `lecturer-projects-${theme}`);
    for (const [label, name] of [['Modules', 'courses'], ['Submitted Work', 'submitted'], ['Calendar', 'calendar']]) {
      await clickNav(page, label);
      await shot(page, `lecturer-${name}-${theme}`);
    }
    await clickNav(page, 'Workspaces');
    await page.getByText('Visual check workspace').first().click();
    await page.waitForTimeout(1200);
    await shot(page, `lecturer-files-${theme}`);
    for (const [label, name] of [['Analysis', 'analysis'], ['AI Report', 'ai-report'], ['Grading', 'grading'], ['Reports', 'reports']]) {
      await clickNav(page, label);
      await shot(page, `lecturer-${name}-${theme}`);
    }
  });
}

const ADMIN_SCREENS = {
  collegeAdmin: { email: 'cadmin@college.test', screens: ['Overview', 'Lecturers', 'Classes', 'Modules', 'Plan', 'Usage', 'Activity log'] },
  superAdmin: {
    email: 'sadmin@visual.test',
    screens: ['Overview', 'Verify payments', 'Subscriptions', 'Plans', 'Payment settings', 'Institutions', 'Pilot testing', 'Users', 'Reports', 'Audit log', 'Grading oversight'],
  },
};

for (const [role, { email, screens }] of Object.entries(ADMIN_SCREENS)) {
  for (const width of [1400, 390]) {
    for (const dark of [false, true]) {
      const theme = dark ? 'dark' : 'light';
      test(`${role} screens ${width}px (${theme})`, async ({ page }) => {
        test.skip(process.env.SHOT_ADMIN !== 'true', 'admin screens: set SHOT_ADMIN=true');
        await signIn(page, email, { dark, width });
        await expect(page.locator('.pl-admin')).toBeVisible();
        for (const label of screens) {
          await page.locator('.pl-admin nav').getByRole('button', { name: label, exact: true }).click();
          await page.waitForTimeout(900);
          await shot(page, `${role}-${label.toLowerCase().replace(/\s+/g, '-')}-${width}-${theme}`);
        }
        // PEER-38: admins have the bell too.
        await page.locator('.pl-admin .top').getByRole('button', { name: /^Notifications/ }).click();
        const panel = page.getByRole('dialog', { name: 'Notifications' });
        await expect(panel).toBeVisible();
        const box = await panel.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await shot(page, `${role}-notifications-${width}-${theme}`);
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
      });
    }
  }
}

// PEER-38: the public About page, linked from the login page.
for (const dark of [false, true]) {
  const theme = dark ? 'dark' : 'light';
  test(`about page (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.addInitScript((t) => localStorage.setItem('peerlytics-theme', t), theme);
    await page.goto('/login');
    await page.getByRole('link', { name: 'About Peerlytics' }).click();
    await expect(page.getByRole('heading', { name: 'About Peerlytics' })).toBeVisible();
    await expect(page.getByText('is a signal, not proof')).toBeVisible();
    await shot(page, `about-${theme}`);
    await page.getByRole('link', { name: 'Read the privacy notice' }).click();
    await expect(page.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  });
}
