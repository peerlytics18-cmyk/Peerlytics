// PEER-56: the sign-in page must not download Firestore (most of Firebase's code). Only
// firestoreDb.js imports it, and the code the sign-in page runs loads firestoreService on demand.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('the Firebase setup file and the sign-in code do not import Firestore', () => {
  assert.doesNotMatch(src('firebase/config.js'), /from 'firebase\/firestore'/);
  assert.doesNotMatch(src('firebase/authService.js'), /^import[^;]*from '\.\/firestoreService'/m);
  assert.match(src('firebase/firestoreDb.js'), /from 'firebase\/firestore'/);
});

test('only the sign-in page is imported directly; the dashboard and other pages are lazy', () => {
  const app = src('App.jsx');
  assert.match(app, /^import Login from '\.\/components\/Login';/m);
  for (const page of ['peerlytics-app', 'Signup', 'AboutPage', 'PrivacyNotice', 'RegisterInstitution']) {
    assert.match(app, new RegExp(`lazy\\(\\(\\) => import\\('\\./components/${page}'\\)\\)`), page);
    assert.doesNotMatch(app, new RegExp(`^import \\w+ from '\\./components/${page}'`, 'm'), page);
  }
});
