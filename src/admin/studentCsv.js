// PEER-54: a pilot's admin adds students from a CSV file (Excel's "Save as CSV" or a typed list).
// Each line is an email address, optionally followed by a class name. A first line with "email"
// in it is a header and says which column is which. Commas, semicolons and tabs all work.
// Pure, so it runs under node --test; the server checks every row again.

export const CSV_MAX = 100;
const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

/** One line's cells; "quoted, values" keep their commas. */
export function splitCsvLine(line) {
  const sep = line.includes('\t') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ',';
  const cells = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { cells.push(cur.trim()); cur = ''; } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * text: the file. classes: [{ id, name }]. Returns { rows: [{ line, email, classId, className }],
 * problems: [{ line, text, reason }] }. Repeated addresses are listed once (problem on the repeat).
 */
export function parseStudentCsv(text, classes = []) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const byName = new Map(classes.map((c) => [String(c.name).trim().toLowerCase(), c]));
  let emailCol = null;
  let classCol = null;
  const rows = [];
  const problems = [];
  const seen = new Set();
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim()) return;
    const cells = splitCsvLine(raw);
    const lower = cells.map((c) => c.toLowerCase());
    if (emailCol === null && rows.length === 0 && problems.length === 0 && lower.some((c) => /e-?mail/.test(c))) {
      emailCol = lower.findIndex((c) => /e-?mail/.test(c));
      const k = lower.findIndex((c) => /class|section/.test(c));
      classCol = k >= 0 ? k : null;
      return;
    }
    const col = emailCol ?? cells.findIndex((c) => c.includes('@'));
    const email = (cells[col] ?? '').toLowerCase();
    if (!EMAIL.test(email)) {
      problems.push({ line, text: raw.trim().slice(0, 80), reason: 'No valid email address' });
      return;
    }
    if (seen.has(email)) {
      problems.push({ line, text: email, reason: 'Already in the list' });
      return;
    }
    const className = (classCol !== null ? cells[classCol] : emailCol === null ? cells.find((c, j) => j !== col && c) : '') || '';
    let classId = null;
    if (className) {
      const found = byName.get(className.trim().toLowerCase());
      if (!found) {
        problems.push({ line, text: `${email}, ${className}`, reason: `No class called "${className}"` });
        return;
      }
      classId = found.id;
    }
    seen.add(email);
    rows.push({ line, email, classId, className: classId ? byName.get(className.trim().toLowerCase()).name : '' });
  });
  if (rows.length > CSV_MAX) {
    rows.slice(CSV_MAX).forEach((r) => problems.push({ line: r.line, text: r.email, reason: `Only ${CSV_MAX} at a time` }));
    rows.length = CSV_MAX;
  }
  problems.sort((a, b) => a.line - b.line);
  return { rows, problems };
}

/** Why the server refused one row, in words. */
export const BATCH_REASONS = {
  ALREADY_INVITED: 'Already invited',
  INVITED_ELSEWHERE: 'Invited by another institution',
  ALREADY_STUDENT: 'Already a student here',
  NOT_A_STUDENT: 'That address belongs to a lecturer',
  IS_ADMIN: 'That address belongs to an admin',
  CLASS_NOT_FOUND: 'The class no longer exists',
  DUPLICATE: 'Already in the list',
};
