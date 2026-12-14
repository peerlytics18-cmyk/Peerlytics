import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDarkTheme, readTheme } from './theme.js';

test('stored values from older versions still read the same', () => {
  assert.equal(readTheme('dark'), 'dark');
  assert.equal(readTheme('light'), 'light');
  assert.equal(readTheme('system'), 'system');
  assert.equal(readTheme(null), 'light');
  assert.equal(readTheme('purple'), 'light');
});

test('system follows the device; light and dark do not', () => {
  assert.equal(isDarkTheme('system', true), true);
  assert.equal(isDarkTheme('system', false), false);
  assert.equal(isDarkTheme('dark', false), true);
  assert.equal(isDarkTheme('light', true), false);
});
