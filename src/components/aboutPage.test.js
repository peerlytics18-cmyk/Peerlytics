// PEER-38: the About page says only what the app does, names nobody, and keeps the rules the app
// must say out loud ("a signal, not proof"; no keystrokes; penalties only for the student responsible).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./AboutPage.jsx', import.meta.url), 'utf8');

test('the About page keeps the promises the app makes', () => {
  assert.match(source, /a signal, not proof/);
  assert.match(source, /never records your keystrokes/);
  assert.match(source, /only to the student who caused them, never to the whole group/);
  assert.match(source, /does not claim to know where pasted text came from/);
  assert.match(source, /to: \\?['"]?\/privacy|'\/privacy'/);
});

test('the About page names no person and invents no numbers of users', () => {
  assert.doesNotMatch(source, /@[a-z0-9.-]+\.[a-z]{2,}/i, 'no email addresses');
  assert.doesNotMatch(source, /\b(team members?|founded by|developed by|our team)\b/i);
  assert.doesNotMatch(source, /\b\d[\d,]* (students|users|institutions|colleges)\b/i);
});

test('it is linked from the login page and the footer', async () => {
  const login = await readFile(new URL('./Login.jsx', import.meta.url), 'utf8');
  const footer = await readFile(new URL('./VersionFooter.jsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../App.jsx', import.meta.url), 'utf8');
  assert.match(login, /to="\/about"/);
  assert.match(footer, /about`/);
  assert.match(app, /path="\/about" element={<AboutPage \/>}/);
});
