import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schema } from './schema.js';
import { buildKeymap } from './plugins.js';
import { OTHER_KEYS, SHORTCUT_GROUPS, keyParts } from './shortcuts.js';

test('every listed shortcut is really bound in the editor', () => {
  const bound = new Set([...Object.keys(buildKeymap(schema, null)), ...OTHER_KEYS]);
  for (const { items } of SHORTCUT_GROUPS) {
    for (const [key, label] of items) assert.ok(bound.has(key), `${label} (${key}) is not bound`);
  }
});

test('keys read as Ctrl on Windows and ⌘ on a Mac', () => {
  assert.deepEqual(keyParts('Mod-Shift-b'), ['Ctrl', 'Shift', 'B']);
  assert.deepEqual(keyParts('Mod-Alt-1', true), ['⌘', 'Option', '1']);
  assert.deepEqual(keyParts('Shift-Enter'), ['Shift', 'Enter']);
  assert.deepEqual(keyParts('Mod-]'), ['Ctrl', ']']);
  assert.deepEqual(keyParts('/'), ['/']);
});
