import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textDocument } from './textImport.js';

test('text imports preserve text and format paragraphs', () => {
  assert.deepEqual(textDocument('Notes.TXT', 'A & B\r\n\r\n<C>'), {
    name: 'Notes', content: 'A & B\r\n\r\n<C>', contentHtml: '<p>A &amp; B</p><p>&lt;C&gt;</p>',
  });
});
