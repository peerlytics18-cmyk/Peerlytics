// Classes and modules end to end, on the Firebase emulators:
//   npm run test:visual
// A lecturer sets an assignment with its groups; a student signs up from its one link without
// choosing a role, verifies their email, takes a place in a group and opens its workspace. Then
// an individual assignment: no groups, and the student starts their own workspace.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const PASSWORD = 'visual-check-only';
const OUT = `visual-shots/${process.env.SHOT_DIR || 'latest'}`;
const shot = (page, name) => page.screenshot({ path: `${OUT}/classes-${name}.png`, fullPage: true, animations: 'disabled' });

test('an assignment, from its link to a place in a group', async ({ page: lecturer, browser, request }) => {
  await lecturer.setViewportSize({ width: 1400, height: 900 });
  await lecturer.goto('/login');
  await lecturer.getByPlaceholder('your@email.com').fill('lecturer@college.test');
  await lecturer.getByPlaceholder('Enter password').fill(PASSWORD);
  await lecturer.locator('button[type="submit"]').click();
  await lecturer.getByRole('button', { name: 'Modules' }).click();
  await lecturer.getByLabel('Class name').fill('1 it');
  await lecturer.getByRole('button', { name: 'Create class' }).click();
  await expect(lecturer.getByRole('heading', { name: '1IT' })).toBeVisible();
  await lecturer.getByLabel('Class name').fill('4EE');
  await lecturer.getByRole('button', { name: 'Create class' }).click();
  await expect(lecturer.getByRole('heading', { name: '4EE' })).toBeVisible();

  await lecturer.getByLabel('Class', { exact: true }).selectOption({ label: '1IT' });
  await lecturer.getByLabel('Module code').fill('cte101');
  await lecturer.getByLabel('Module title').fill('Programming');
  await lecturer.getByRole('button', { name: 'Add module' }).click();
  await lecturer.getByRole('button', { name: 'Open Programming (1IT)' }).click();
  // PEER-37: the module and its announcements are edited and deleted in place.
  await lecturer.getByRole('button', { name: 'Edit module' }).click();
  await lecturer.getByRole('textbox', { name: 'Description (optional)' }).fill('Programming in pairs.');
  await lecturer.getByRole('button', { name: 'Save changes' }).click();
  await expect(lecturer.getByText('Programming in pairs.')).toBeVisible();
  await lecturer.getByRole('textbox', { name: 'New announcement' }).fill('Lab in room 3');
  await lecturer.getByRole('button', { name: 'Post announcement' }).click();
  await lecturer.getByRole('button', { name: 'Edit', exact: true }).click();
  await lecturer.locator('textarea').last().fill('Lab in room 4');
  await lecturer.getByRole('button', { name: 'Save changes' }).click();
  await expect(lecturer.getByText(/edited/)).toBeVisible();
  await shot(lecturer, 'lecturer-module-overview');
  await lecturer.getByRole('button', { name: 'Delete', exact: true }).click();
  await lecturer.getByRole('button', { name: 'Delete for sure?' }).click();
  await expect(lecturer.getByText('Announcement deleted.')).toBeVisible();
  await lecturer.getByRole('tab', { name: 'Assignments' }).click();
  await lecturer.getByLabel('Assignment title').fill('Group report');
  await lecturer.getByLabel('Instructions').fill('Write a report together.');
  await lecturer.getByLabel('Deadline date').fill(`01/12/${new Date().getFullYear() + 1}`);
  await lecturer.getByLabel('Time (24-hour').fill('17:00');
  await lecturer.getByLabel('Fewest words').fill('1,000');
  await lecturer.getByLabel('Most words').fill('1500');
  await lecturer.getByLabel('Number of groups').fill('12');
  await lecturer.getByLabel('Students in each group').fill('2');
  await expect(lecturer.getByText('12 groups of 2: 24 places.')).toBeVisible();
  await lecturer.getByRole('button', { name: 'Create assignment' }).click();
  await expect(lecturer.getByRole('heading', { name: 'Group report' })).toBeVisible();
  await expect(lecturer.getByText('Length: 1,000 to 1,500 words')).toBeVisible();
  await expect(lecturer.getByText('0 of 24 places taken')).toBeVisible();
  await shot(lecturer, 'lecturer-module');
  const code = (await lecturer.locator('.font-mono').first().textContent()).trim();
  await lecturer.getByRole('button', { name: 'All modules' }).click();
  await expect(lecturer.getByText('Next: Group report')).toBeVisible();
  await shot(lecturer, 'lecturer');


  // ── The student, in another browser ──
  const student = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const email = `new-${Date.now()}@visual.test`;
  await student.goto(`/join/${code}`);
  await expect(student.getByLabel('Code from your lecturer (optional)')).toHaveValue(code);
  await student.getByLabel('Name', { exact: true }).fill('New Student');
  await student.getByLabel('Email', { exact: true }).fill(email);
  await student.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await student.getByLabel('Confirm password', { exact: true }).fill(PASSWORD);
  await shot(student, 'signup');
  await student.getByRole('button', { name: 'Create account' }).click();
  await expect(student.getByRole('heading', { name: 'Check your email' })).toBeVisible({ timeout: 20_000 });
  await expect(student.getByRole('button', { name: /Resend email .[0-9]+s.$/ })).toBeDisabled();
  await shot(student, 'check-email');
  await student.getByRole('button', { name: "I've verified my email" }).click();
  await expect(student.getByText('not verified yet')).toBeVisible();

  await expect(async () => {
    const { oobCodes } = await (await request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-peerlytics/oobCodes')).json();
    const link = oobCodes.filter((c) => c.email === email && c.requestType === 'VERIFY_EMAIL').at(-1)?.oobLink;
    expect(link).toBeTruthy();
    await request.get(link);
  }).toPass();
  await student.getByRole('button', { name: "I've verified my email" }).click();

  // No role to choose: the account is set up and the code is waiting.
  await expect(student.getByLabel('Code from your lecturer')).toHaveValue(code, { timeout: 20_000 });
  await shot(student, 'join');
  await student.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(student.getByRole('heading', { name: 'Group report' })).toBeVisible();
  await shot(student, 'pick-group');
  await student.getByRole('button', { name: 'Join Group 10', exact: true }).click();
  await expect(student.getByText('Group 10').first()).toBeVisible();
  await shot(student, 'workspace');
  await student.reload();
  // PEER-42: a reload reopens the workspace named in the address, so go to the list from there.
  // PEER-56: after a reload the dashboard is fetched on its own, so allow it longer.
  await student.getByRole('button', { name: 'Workspaces', exact: true }).click({ timeout: 20_000 });
  await expect(student.getByText(/create unlimited free workspaces/)).toBeVisible({ timeout: 20_000 });
  await expect(student.getByText('Group 10').first()).toBeVisible();

  // The lecturer sees the place taken and moves the student, but has no way into the workspace.
  // PEER-42: a reload keeps the screen in the address (Modules here), so open the home screen.
  await lecturer.goto('/dashboard');
  // PEER-37: the lecturer's home starts with their classes, work to review and deadlines.
  await expect(lecturer.getByRole('heading', { name: 'Your teaching' })).toBeVisible();
  await expect(lecturer.getByText('Group report').first()).toBeVisible();
  await shot(lecturer, 'lecturer-home');
  await lecturer.getByRole('button', { name: 'Modules' }).click();
  await lecturer.getByRole('button', { name: 'Open Programming (1IT)' }).click();
  await lecturer.getByRole('tab', { name: 'Assignments' }).click();
  await expect(lecturer.getByText('1 of 24 places taken')).toBeVisible();
  await lecturer.getByRole('tab', { name: 'Groups' }).click();
  await lecturer.getByLabel('Move New Student to').selectOption({ label: 'Group 3' });
  await expect(lecturer.getByText('New Student was moved.')).toBeVisible();
  const group3 = lecturer.getByRole('listitem').filter({ hasText: 'Group 3' }).first();
  await expect(group3.getByText('New Student')).toBeVisible();
  await shot(lecturer, 'lecturer-groups');
  // PEER-57: the lecturer downloads the module's grades as a CSV file.
  await lecturer.getByRole('tab', { name: 'Grades' }).click();
  const download = lecturer.waitForEvent('download');
  await lecturer.getByRole('button', { name: 'Download grades (CSV)' }).click();
  const csvFile = await download;
  expect(csvFile.suggestedFilename()).toMatch(/^grades-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync(await csvFile.path(), 'utf8');
  expect(csv).toContain('Student,Assignment,Group,Handed in,Final grade (out of 10)');
  expect(csv).toMatch(/New Student,Group report,Group 3,No,Not graded/);
  await lecturer.getByRole('tab', { name: 'Groups' }).click();
  // An empty group can be removed; an assignment a student started cannot be deleted.
  await lecturer.getByRole('button', { name: 'Remove group Group 12' }).click();
  await lecturer.getByRole('button', { name: 'Remove for sure?' }).click();
  await expect(lecturer.getByText('Group 12 was removed.')).toBeVisible();
  await lecturer.getByRole('tab', { name: 'Assignments' }).click();
  await expect(lecturer.getByText('1 of 22 places taken')).toBeVisible();
  await expect(lecturer.getByRole('button', { name: 'Delete assignment' })).toHaveCount(0);
  // PEER-59: the assignment overview counts who started; nothing is handed in yet.
  await lecturer.getByRole('button', { name: 'Show progress' }).click();
  await expect(lecturer.getByTestId('overview-summary')).toHaveText('0 of 1 handed in · 0 of 1 students graded · 0 released');
  await expect(lecturer.getByRole('region', { name: 'Not started yet' })).toContainText('New Student');
  await shot(lecturer, 'assignment-overview');
  await lecturer.getByRole('button', { name: 'Hide progress' }).click();
  await lecturer.getByRole('tab', { name: 'Groups' }).click();
  await expect(lecturer.getByRole('button', { name: 'Open workspace' })).toHaveCount(0);

  // ── The student writes in Group 3 and hands it in; the server takes it from there ──
  await student.reload();
  // PEER-38: the bell says who moved them, and when.
  await student.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  const studentBell = student.getByRole('dialog', { name: 'Notifications' });
  await expect(studentBell.getByText(/Lecturer One\s*put you in "Group 3"/)).toBeVisible();
  await expect(studentBell.getByText(/Group · Just now|Group · \d+ min ago/)).toBeVisible();
  await shot(student, 'notifications');
  await student.keyboard.press('Escape');
  await expect(studentBell).toHaveCount(0);
  await student.getByText('Group 3').first().click();
  await student.getByRole('button', { name: '+ New file' }).click();
  await student.locator('input[placeholder]').last().fill('Group essay');
  await student.keyboard.press('Enter');
  // With live editing a new document takes typing once it has loaded.
  await expect(student.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  await student.locator('.ProseMirror').first().click();
  await student.keyboard.type('Hydropower gives Bhutan most of its electricity and much of its income.');
  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(student.getByText('Your group submits once.')).toBeVisible();
  await shot(student, 'submit');
  await student.getByRole('button', { name: 'Submit for the group' }).click();
  // No AI service is set up in this check, so the work goes through without one.
  await expect(student.getByText('Submission Analysis Report')).toBeVisible({ timeout: 30_000 });
  await student.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(student.getByRole('button', { name: 'Submitted', exact: true })).toBeDisabled();
  // The open document covers the whole app (docs/editor.md); close it to use the menu.
  await student.getByRole('button', { name: '← Close' }).click();
  await shot(student, 'submitted');

  // PEER-38: the hand-in reaches the lecturer's bell; pressing it opens Submitted Work.
  await lecturer.getByRole('button', { name: /^Notifications, \d+ unread$/ }).click();
  const lecturerBell = lecturer.getByRole('dialog', { name: 'Notifications' });
  await lecturerBell.getByRole('tab', { name: /Unread/ }).click();
  // PEER-65: marked anonymously (the default), so the notice names the group, not the student.
  await expect(lecturerBell.getByText(/"Group essay" was handed in by Group \d+\./)).toBeVisible({ timeout: 15_000 });
  await expect(lecturerBell.getByText(/New Student/)).toHaveCount(0);
  await shot(lecturer, 'notifications');
  await lecturerBell.getByText(/"Group essay" was handed in/).click();
  await expect(lecturerBell).toHaveCount(0);
  // The workspace is open now too, and its hidden file list also says "Group essay".
  await lecturer.getByText('Group essay').filter({ visible: true }).first().click();
  await lecturer.getByRole('button', { name: 'AI Report' }).first().click();
  await expect(lecturer.getByText('AI Evaluation Unavailable').or(lecturer.getByText(/AI evaluation unavailable/i)).first()).toBeVisible();
  await shot(lecturer, 'report');
  await lecturer.getByRole('button', { name: 'Grading' }).first().click();
  await expect(lecturer.getByText('no grade is suggested')).toBeVisible();
  await lecturer.getByRole('button', { name: 'Set grade' }).first().click();
  await lecturer.locator('input[type="number"]').last().fill('8');
  await lecturer.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(lecturer.getByText('Grade saved')).toBeVisible();
  await shot(lecturer, 'graded');

  // ── Individual work: no groups to set or pick; each student gets their own workspace ──
  await lecturer.getByRole('button', { name: 'Modules' }).click();
  await lecturer.getByRole('button', { name: 'Open Programming (1IT)' }).click();
  await lecturer.getByRole('tab', { name: 'Assignments' }).click();
  await lecturer.getByLabel('Assignment title').fill('Solo essay');
  await lecturer.getByLabel('Instructions').fill('Write your own essay.');
  // This time the deadline is picked: a calendar for the day, a chooser for the time.
  await lecturer.getByRole('button', { name: 'Choose a date' }).click();
  const calendar = lecturer.getByRole('dialog', { name: 'Choose a date' });
  await expect(calendar.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  await calendar.getByRole('button', { name: 'Next month' }).click();
  const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 15);
  const day = `15/${String(next.getMonth() + 1).padStart(2, '0')}/${next.getFullYear()}`;
  await shot(lecturer, 'date-picker');
  await calendar.locator(`[data-day="${day}"]`).click();
  await expect(calendar).toHaveCount(0);
  await expect(lecturer.getByLabel('Deadline date')).toHaveValue(day);
  await lecturer.getByRole('button', { name: 'Choose a time' }).click();
  const clock = lecturer.getByRole('dialog', { name: 'Choose a time' });
  await clock.getByRole('button', { name: '16', exact: true }).click();
  await shot(lecturer, 'time-picker');
  await clock.getByRole('button', { name: '30', exact: true }).click();
  await expect(lecturer.getByLabel('Time (24-hour')).toHaveValue('16:30');
  await lecturer.getByLabel('Individual', { exact: true }).check();
  await expect(lecturer.getByLabel('Number of groups')).toHaveCount(0);
  await expect(lecturer.getByText('Each student works alone in their own workspace')).toBeVisible();
  await lecturer.getByRole('button', { name: 'Create assignment' }).click();
  const soloCard = lecturer.getByRole('listitem').filter({ has: lecturer.getByRole('heading', { name: 'Solo essay' }) });
  await expect(soloCard.getByText('Students started: 0')).toBeVisible();
  await expect(soloCard.getByRole('button', { name: 'Add a group' })).toHaveCount(0);
  await shot(lecturer, 'individual-lecturer');
  const soloCode = (await soloCard.locator('.font-mono').first().textContent()).trim();

  await student.getByRole('button', { name: 'Modules' }).click();
  await student.getByLabel('Code from your lecturer').fill(soloCode);
  await student.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(student.getByRole('heading', { name: 'Solo essay' })).toBeVisible();
  await expect(student.getByText('This is individual work. You get your own workspace')).toBeVisible();
  await shot(student, 'individual-start');
  await student.getByRole('button', { name: 'Start my work' }).click();
  await expect(student.getByText('Your workspace for this assignment is ready.')).toBeVisible();
  await student.getByRole('button', { name: '+ New file' }).click();
  await student.locator('input[placeholder]').last().fill('My essay');
  await student.keyboard.press('Enter');
  // With live editing a new document takes typing once it has loaded.
  await expect(student.locator('.pe-doc')).toHaveAttribute('contenteditable', 'true', { timeout: 30_000 });
  await student.locator('.ProseMirror').first().click();
  await student.keyboard.type('Rivers in Bhutan feed farms, towns and the hydropower plants.');
  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(student.getByText('You submit once.')).toBeVisible();
  await shot(student, 'individual-submit');
  await student.getByRole('button', { name: 'Submit my work' }).click();
  await expect(student.getByText('Submission Analysis Report')).toBeVisible({ timeout: 30_000 });

  await lecturer.reload();
  await lecturer.getByRole('button', { name: 'Modules' }).click();
  await lecturer.getByRole('button', { name: 'Open Programming (1IT)' }).click();
  await lecturer.getByRole('tab', { name: 'Assignments' }).click();
  await expect(soloCard.getByText('Students started: 1 · 1 of 1 submitted')).toBeVisible();
});

test('modules in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(() => localStorage.setItem('peerlytics-theme', 'dark'));
  await page.goto('/login');
  await page.getByPlaceholder('your@email.com').fill('lecturer@college.test');
  await page.getByPlaceholder('Enter password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: 'Modules' }).click();
  await page.getByRole('heading', { name: 'My classes' }).waitFor();
  await page.waitForTimeout(800);
  await shot(page, 'lecturer-dark');
});

for (const [who, email] of [['student', 'student@visual.test'], ['admin', 'sadmin@visual.test']]) {
  test(`change password: ${who}`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/login');
    await page.getByPlaceholder('your@email.com').fill(email);
    await page.getByPlaceholder('Enter password').fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    // The same Settings screen for every role (PEER-45).
    await page.getByRole('button', { name: /^Profile settings for / }).first().click();
    await page.getByRole('tab', { name: 'Security' }).click();
    const form = page.getByRole('form', { name: 'Change password' });
    await form.getByLabel('Current password', { exact: true }).fill('wrong-one');
    await form.getByLabel('New password', { exact: true }).fill('Another-one-22');
    await form.getByLabel('Confirm new password', { exact: true }).fill('Another-one-22');
    await form.getByRole('button', { name: 'Change password' }).click();
    await page.getByRole('button', { name: 'Yes, change it' }).click();
    await expect(form.getByText(/Your current password is not right\./)).toBeVisible();
    await shot(page, `password-${who}`);
  });
}
