// PEER-59: the pure parts of releasing grades, rubric part notes and grading without names.

/** The rubric parts a lecturer can leave a note on, in the order the grade is explained. */
export const RUBRIC_PARTS = Object.freeze([
  { key: 'writing', label: 'Writing' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'time', label: 'Time' },
  { key: 'edits', label: 'Edits' },
]);

export const PART_NOTE_MAX = 500;

/** Only known parts, trimmed, cut to PART_NOTE_MAX, empty ones dropped. */
export function cleanPartNotes(notes) {
  const out = {};
  if (!notes || typeof notes !== 'object') return out;
  for (const { key } of RUBRIC_PARTS) {
    const text = typeof notes[key] === 'string' ? notes[key].trim().slice(0, PART_NOTE_MAX) : '';
    if (text) out[key] = text;
  }
  return out;
}

/** The notes worth showing, in rubric order: [{ key, label, text }]. */
export function partNoteList(notes) {
  const clean = cleanPartNotes(notes);
  return RUBRIC_PARTS.filter(({ key }) => clean[key]).map(({ key, label }) => ({ key, label, text: clean[key] }));
}

/**
 * Where a group's grades stand for its students. The server sets gradesReleased = false at
 * hand-in; groups handed in before PEER-59 have no field, so their grades stay visible.
 */
export function gradesReleasedFor(group) {
  return group?.gradesReleased !== false;
}

/** "Student A", "Student B", … "Student AA" for the 27th: a stable label by roster position. */
export function anonymousLabel(index) {
  let n = Math.max(0, Math.floor(index));
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Student ${letters}`;
}

/** While grading without names, a name shows only once that student's grade is saved. */
export function gradingName(member, index, { hideNames, graded }) {
  if (!hideNames || graded) return member?.name || 'Student';
  return anonymousLabel(index);
}

export const HIDE_NAMES_KEY = 'peerlytics-grade-without-names';
