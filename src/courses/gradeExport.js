// PEER-57: one CSV file of a module's grades for the college's own system. The rows come from
// GET /api/courses/:id (backend/src/courses/workspaces.js readGrades), which gives lecturers the
// group, the hand-in, the suggested grade and any override. Only what is saved is exported: the
// grade's parts (time, edits, writing, tasks) are worked out on screen and are not stored.

export const GRADE_CSV_COLUMNS = [
  { key: 'student', label: 'Student' },
  { key: 'assignment', label: 'Assignment' },
  { key: 'group', label: 'Group' },
  { key: 'handedIn', label: 'Handed in' },
  { key: 'grade', label: 'Final grade (out of 10)' },
  { key: 'suggested', label: 'Suggested grade' },
  { key: 'changed', label: 'Changed by lecturer' },
  { key: 'reason', label: 'Reason for the change' },
  { key: 'gradedBy', label: 'Graded by' },
  { key: 'gradedOn', label: 'Graded on' },
];

const mark = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(1) : '');

/** Rows for toCsv, sorted by assignment, then student. */
export function gradeCsvRows(grades = []) {
  return [...grades]
    .sort((a, b) => String(a.assignmentTitle).localeCompare(String(b.assignmentTitle)) || String(a.studentName).localeCompare(String(b.studentName)))
    .map((g) => ({
      student: g.studentName || '',
      assignment: g.assignmentTitle || '',
      group: g.groupName || '',
      handedIn: g.submitted ? 'Yes' : 'No',
      grade: typeof g.grade === 'number' ? mark(g.grade) : 'Not graded',
      suggested: mark(g.suggestedGrade),
      changed: typeof g.grade === 'number' ? (g.overridden ? 'Yes' : 'No') : '',
      reason: g.overrideReason || '',
      gradedBy: g.gradedBy || '',
      gradedOn: g.gradedAt ? String(g.gradedAt).slice(0, 10) : '',
    }));
}

/** "grades-eng101" from a module code, safe as a file name. */
export const gradeFileName = (code) => `grades-${String(code || 'module').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'module'}`;
