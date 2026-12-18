import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedbackError, filterFeedback } from './feedback.js';

test('feedback needs 5 to 2000 characters, like the server', () => {
  assert.equal(feedbackError('  hi  '), 'Write a few words first.');
  assert.equal(feedbackError('x'.repeat(2001)), 'Keep it under 2000 characters.');
  assert.equal(feedbackError('Works well'), '');
});

test('the list shows new ones first by default, and filters by kind and pilot', () => {
  const list = [
    { id: 1, kind: 'problem', status: 'new', pilot: true },
    { id: 2, kind: 'idea', status: 'done', pilot: false },
    { id: 3, kind: 'idea' },
  ];
  assert.deepEqual(filterFeedback(list).map((f) => f.id), [1, 3]);
  assert.deepEqual(filterFeedback(list, { status: 'all', kind: 'idea' }).map((f) => f.id), [2, 3]);
  assert.deepEqual(filterFeedback(list, { status: 'all', pilot: 'pilot' }).map((f) => f.id), [1]);
});
