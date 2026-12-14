// PEER-44: the headers don't repeat what Profile settings already has (theme, language) or what
// the name chip already says (the role).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the dashboard header has no theme or language button', () => {
  const app = read('./peerlytics-app.jsx');
  const header = app.slice(app.indexOf('{/* NAVBAR */}'), app.indexOf('{/* LOGOUT CONFIRMATION */}'));
  assert.ok(header.length > 100, 'header found');
  assert.doesNotMatch(header, /LanguageButton|ThemeButton|toggleThemeSaved/);
  assert.match(header, /<SignOutButton /);
});

test('the admin header has no role badge or theme button, and signs out like the dashboard', () => {
  const shell = read('../admin/AdminShell.jsx');
  const header = shell.slice(shell.indexOf('<header className="top">'), shell.indexOf('</header>'));
  assert.ok(header.length > 50, 'header found');
  assert.doesNotMatch(header, /role-tag|onToggleDark|'Dark'|>Logout</);
  assert.match(header, /<SignOutButton label="Log out"/);
});

test('the header buttons are only the menu and sign-out ones', () => {
  const exported = [...read('./HeaderButtons.jsx').matchAll(/export function (\w+)/g)].map((m) => m[1]);
  assert.deepEqual(exported.sort(), ['MenuButton', 'SignOutButton']);
});
