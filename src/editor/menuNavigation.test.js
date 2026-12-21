import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuIndex } from './menuNavigation.js';

test('menu navigation wraps and supports home and end', () => {
  assert.equal(menuIndex('ArrowDown', 2, 3), 0);
  assert.equal(menuIndex('ArrowUp', 0, 3), 2);
  assert.equal(menuIndex('ArrowUp', -1, 3), 2);
  assert.equal(menuIndex('Home', 1, 3), 0);
  assert.equal(menuIndex('End', 1, 3), 2);
  assert.equal(menuIndex('ArrowDown', 0, 0), -1);
});
