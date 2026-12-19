import test from 'node:test';
import assert from 'node:assert/strict';
import { dataFileName, SIGN_OUT_EVERYWHERE_TEXT } from './accountText.js';

test('the data file is named by the day', () => {
  assert.equal(dataFileName(Date.parse('2026-12-19T22:00:00Z')), 'peerlytics-my-data-2026-12-19.json');
});

test('signing out everywhere says honestly how long another open tab may last', () => {
  assert.match(SIGN_OUT_EVERYWHERE_TEXT, /up to an hour/);
});
