// PEER-61: an accessibility check (axe-core, WCAG 2.1 A and AA) over the main screens of every
// role, on the emulators. Serious and critical findings fail the test; the full list is written
// to visual-shots/<dir>/a11y.json.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const found = [];
const checked = [];

async function signIn(page, email) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'light'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/dashboard/, { timeout: 20_000 });
  await page.waitForTimeout(1500);
}

async function check(page, screen) {
  await page.waitForTimeout(800);
  const { violations, passes } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  checked.push({ screen, rulesPassed: passes.length, findings: violations.length });
  for (const v of violations) {
    found.push({ screen, id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })) });
  }
}

const nav = (page, name) => page.getByRole('button', { name, exact: false }).first().click();

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/a11y.json`, JSON.stringify({ checked, found }, null, 2));
});

test('public pages', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  for (const path of ['/login', '/signup', '/forgot-password', '/about', '/privacy', '/register-institution']) {
    await page.goto(path);
    await check(page, path);
  }
});

test('student screens', async ({ page }) => {
  await signIn(page, 'student@visual.test');
  await check(page, 'student: workspaces');
  for (const [label, screen] of [['Modules', 'modules'], ['AI Report', 'my report'], ['My progress', 'my progress'], ['Calendar', 'calendar']]) {
    await nav(page, label);
    await check(page, `student: ${screen}`);
  }
  await nav(page, 'Workspaces');
  await page.getByText('Visual check workspace').first().click();
  await page.getByText('Report', { exact: true }).first().dblclick().catch(() => {});
  await page.getByText('Project report').first().dblclick();
  await expect(page.locator('.ProseMirror').first()).toBeVisible({ timeout: 20_000 });
  await check(page, 'student: editor');
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /^Profile settings for / }).first().click();
  await check(page, 'student: settings');
});

test('lecturer screens', async ({ page }) => {
  await signIn(page, 'lecturer@college.test');
  await check(page, 'lecturer: home');
  for (const [label, screen] of [['Modules', 'modules'], ['Submitted Work', 'submitted'], ['Calendar', 'calendar']]) {
    await nav(page, label);
    await check(page, `lecturer: ${screen}`);
  }
  await nav(page, 'Workspaces');
  await page.getByText('Visual check workspace').first().click();
  for (const [label, screen] of [['Analysis', 'analysis'], ['AI Report', 'ai report'], ['Grading', 'grading'], ['Reports', 'reports']]) {
    await nav(page, label);
    await check(page, `lecturer: ${screen}`);
  }
});

test('admin screens', async ({ page }) => {
  await signIn(page, 'sadmin@visual.test');
  await check(page, 'super admin: overview');
  for (const label of ['Institutions', 'Users', 'Audit log']) {
    await nav(page, label);
    await check(page, `super admin: ${label.toLowerCase()}`);
  }
});

test('college admin screens', async ({ page }) => {
  await signIn(page, 'cadmin@college.test');
  await check(page, 'college admin: overview');
});

test('no serious or critical findings', () => {
  const bad = found.filter((f) => f.impact === 'serious' || f.impact === 'critical');
  expect(bad.map((f) => `${f.screen}: ${f.id} (${f.impact}) ${f.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
});
