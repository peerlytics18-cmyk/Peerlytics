import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CSV_MAX, parseStudentCsv, splitCsvLine } from './studentCsv.js';

const CLASSES = [{ id: 'k1', name: '1IT' }, { id: 'k2', name: '2EE' }];

test('cells split on commas, semicolons or tabs, and quotes keep commas', () => {
  assert.deepEqual(splitCsvLine('a@x.bt, 1IT'), ['a@x.bt', '1IT']);
  assert.deepEqual(splitCsvLine('a@x.bt;1IT'), ['a@x.bt', '1IT']);
  assert.deepEqual(splitCsvLine('a@x.bt\t1IT'), ['a@x.bt', '1IT']);
  assert.deepEqual(splitCsvLine('"Dorji, Karma",a@x.bt,"say ""hi"""'), ['Dorji, Karma', 'a@x.bt', 'say "hi"']);
});

test('a plain list of addresses, with or without a class after each', () => {
  const { rows, problems } = parseStudentCsv('a@x.bt\nB@X.bt, 1it\n\n c@x.bt ,2EE\r\n', CLASSES);
  assert.deepEqual(rows.map((r) => [r.line, r.email, r.classId, r.className]), [[1, 'a@x.bt', null, ''], [2, 'b@x.bt', 'k1', '1IT'], [4, 'c@x.bt', 'k2', '2EE']]);
  assert.deepEqual(problems, []);
});

test('a header row picks the columns, wherever they are (Excel exports)', () => {
  const text = '\uFEFFName,Class,Email address\n"Dorji, Karma",1IT,karma@x.bt\nPema,,pema@x.bt\n';
  const { rows, problems } = parseStudentCsv(text, CLASSES);
  assert.deepEqual(rows.map((r) => [r.email, r.classId]), [['karma@x.bt', 'k1'], ['pema@x.bt', null]]);
  assert.deepEqual(problems, []);
});

test('bad lines are listed with their line number and why; repeats count once', () => {
  const { rows, problems } = parseStudentCsv('a@x.bt\nnot an address\na@x.bt\nb@x.bt,9ZZ\n', CLASSES);
  assert.deepEqual(rows.map((r) => r.email), ['a@x.bt']);
  assert.deepEqual(problems.map((p) => [p.line, p.reason]), [[2, 'No valid email address'], [3, 'Already in the list'], [4, 'No class called "9ZZ"']]);
});

test(`at most ${CSV_MAX} at a time; the rest are listed as problems`, () => {
  const text = Array.from({ length: CSV_MAX + 3 }, (_, i) => `s${i}@x.bt`).join('\n');
  const { rows, problems } = parseStudentCsv(text, []);
  assert.equal(rows.length, CSV_MAX);
  assert.deepEqual(problems.map((p) => p.line), [101, 102, 103]);
});

test('empty input gives nothing', () => {
  assert.deepEqual(parseStudentCsv('', CLASSES), { rows: [], problems: [] });
  assert.deepEqual(parseStudentCsv(null), { rows: [], problems: [] });
});
