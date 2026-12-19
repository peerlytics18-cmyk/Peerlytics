import test from 'node:test';
import assert from 'node:assert/strict';
import { GRADE_CSV_COLUMNS, gradeCsvRows, gradeFileName } from './gradeExport.js';
import { toCsv } from '../utils/billing.js';

const rows = [
  { studentName: 'Pema', assignmentTitle: 'Report', groupName: 'Group 1', submitted: true, grade: 7, suggestedGrade: 6.25, overridden: true, overrideReason: 'Good sources', gradedBy: 'Dr Tashi', gradedAt: '2026-12-01T10:00:00.000Z' },
  { studentName: 'Dorji', assignmentTitle: 'Report', groupName: 'Group 1', submitted: true, grade: 5, suggestedGrade: 5, overridden: false, gradedBy: 'Dr Tashi', gradedAt: '2026-12-02T10:00:00.000Z' },
  { studentName: 'Karma', assignmentTitle: 'Essay', groupName: '', submitted: false, grade: null, suggestedGrade: null },
];

test('PEER-57: grade rows are sorted and say plainly what is missing', () => {
  const out = gradeCsvRows(rows);
  assert.deepEqual(out.map((r) => r.student), ['Karma', 'Dorji', 'Pema']);
  assert.deepEqual(out[0], { student: 'Karma', assignment: 'Essay', group: '', handedIn: 'No', grade: 'Not graded', suggested: '', changed: '', reason: '', gradedBy: '', gradedOn: '' });
  assert.deepEqual(out[2], { student: 'Pema', assignment: 'Report', group: 'Group 1', handedIn: 'Yes', grade: '7.0', suggested: '6.3', changed: 'Yes', reason: 'Good sources', gradedBy: 'Dr Tashi', gradedOn: '2026-12-01' });
  assert.equal(out[1].changed, 'No');
});

test('PEER-57: the CSV has a header and guards against spreadsheet formulas', () => {
  const csv = toCsv(gradeCsvRows([{ ...rows[0], overrideReason: '=HYPERLINK("x")' }]), GRADE_CSV_COLUMNS);
  const [head, line] = csv.trim().split('\r\n');
  assert.equal(head, 'Student,Assignment,Group,Handed in,Final grade (out of 10),Suggested grade,Changed by lecturer,Reason for the change,Graded by,Graded on');
  assert.doesNotMatch(line, /,=HYPERLINK/);
  assert.equal(gradeFileName('ENG 101 / A'), 'grades-eng-101-a');
  assert.equal(gradeFileName(''), 'grades-module');
});
