import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingReportMessage } from './missingReport.js';

const NOW = Date.parse('2026-12-14T10:00:00Z');

test('PEER-43: with nothing selected the page says where to choose a submission', () => {
  const m = missingReportMessage(null, NOW);
  assert.equal(m.title, 'No submission selected');
  assert.match(m.body, /Submitted Work/);
});

test('a report that is named, or a hand-in from the last minutes, is still being written', () => {
  assert.equal(missingReportMessage({ reportId: 'r1', submittedAt: '2026-01-01T00:00:00Z' }, NOW).waiting, true);
  assert.equal(missingReportMessage({ submittedAt: '2026-12-14T09:55:00Z' }, NOW).waiting, true);
});

test('an older hand-in without a report says so and points to grading by hand', () => {
  const m = missingReportMessage({ submittedAt: '2026-12-01T09:00:00Z' }, NOW);
  assert.equal(m.waiting, false);
  assert.match(m.body, /Grading/);
  assert.equal(missingReportMessage({}, NOW).waiting, false);
});
