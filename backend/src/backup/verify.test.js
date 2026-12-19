// PEER-57: the monthly backup check compares a dump with the dump read back after restoring it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonical, checkSummary, compareDumps } from './verify.js';

const line = (o) => JSON.stringify(o);
const dump = (...rows) => `${rows.map(line).join('\n')}\n`;

test('field order does not matter; a value does', () => {
  assert.equal(canonical({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } }), canonical({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  assert.notEqual(canonical({ a: 1 }), canonical({ a: '1' }));
});

test('the same data read back passes, whatever the order of lines and fields', () => {
  const before = dump({ path: 'users/a', data: { name: 'A', at: { $ts: [5, 0] } } }, { path: 'groups/g/files/f', data: { n: 1 } }, { account: { uid: 'a', email: 'a@x.bt' } });
  const after = dump({ account: { email: 'a@x.bt', uid: 'a' } }, { path: 'groups/g/files/f', data: { n: 1 } }, { path: 'users/a', data: { at: { $ts: [5, 0] }, name: 'A' } });
  const r = compareDumps(before, after);
  assert.deepEqual(r, { same: true, docs: 2, accounts: 1, missing: 0, extra: 0, changed: 0, where: [] });
  assert.match(checkSummary(r, true), /^Backup check passed: 2 documents and 1 accounts/);
});

test('missing, extra and changed rows fail, naming only the top collections', () => {
  const before = dump({ path: 'users/a', data: { name: 'A' } }, { path: 'groups/g/files/f', data: { n: 1 } }, { account: { uid: 'a' } });
  const after = dump({ path: 'users/a', data: { name: 'B' } }, { path: 'reports/r', data: {} });
  const r = compareDumps(before, after);
  assert.deepEqual([r.same, r.missing, r.extra, r.changed, r.where], [false, 2, 1, 1, ['accounts', 'groups', 'reports', 'users']]);
  const text = checkSummary(r, true);
  assert.match(text, /^Backup check FAILED: 2 missing, 1 extra, 1 changed \(in accounts, groups, reports, users\)\.$/);
  assert.doesNotMatch(text, /users\/a|groups\/g/, 'no document paths in the public log');
  assert.match(checkSummary(compareDumps(before, before), false), /did not open again/);
});
