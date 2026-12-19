// PEER-57: a student's own numbers across every workspace they are in: writing time, edits,
// pastes, tasks, whether the work was handed in and the grade. These are the same records the
// lecturer sees after hand-in (analytics/{g}/members/{uid}, groups/{g}/tasks, pasteEvents,
// grades). Only counts are read and shown, never what was typed or pasted.

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * One row per workspace. `data` is what was read for it:
 * { metrics: { edits, timeSpent (minutes) } | null, tasks: { assigned, done }, pastes, grade }.
 */
export function progressRow(group, data = {}) {
  const tasks = data.tasks || { assigned: 0, done: 0 };
  return {
    id: group.id,
    module: group.courseCode || '',
    title: group.assignmentTitle || group.name || 'Workspace',
    workspace: group.name || '',
    minutes: Math.round(num(data.metrics?.timeSpent)),
    edits: Math.round(num(data.metrics?.edits)),
    pastes: Math.round(num(data.pastes)),
    tasksAssigned: num(tasks.assigned),
    tasksDone: Math.min(num(tasks.done), num(tasks.assigned)),
    handedIn: Array.isArray(group.submittedToLecturers) && group.submittedToLecturers.length > 0,
    grade: group.gradesReleased !== false && typeof data.grade === 'number' && Number.isFinite(data.grade) ? data.grade : null,
    // PEER-59: handed in, but the lecturer hasn't released the grades yet.
    gradeHidden: group.gradesReleased === false,
    deadline: group.deadline || null,
  };
}

/** Rows grouped by module (modules in name order, "no module" last), newest deadline first inside. */
export function byModule(rows) {
  const out = new Map();
  for (const r of rows) {
    const key = r.module || '';
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(r);
  }
  const when = (r) => (r.deadline ? Date.parse(r.deadline) || 0 : 0);
  return [...out.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([module, list]) => ({ module, rows: [...list].sort((a, b) => when(b) - when(a) || a.title.localeCompare(b.title)) }));
}

/** Totals over every workspace. */
export function progressTotals(rows) {
  const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
  return {
    workspaces: rows.length,
    modules: new Set(rows.map((r) => r.module).filter(Boolean)).size,
    minutes: sum('minutes'),
    edits: sum('edits'),
    pastes: sum('pastes'),
    tasksAssigned: sum('tasksAssigned'),
    tasksDone: sum('tasksDone'),
    handedIn: rows.filter((r) => r.handedIn).length,
  };
}

/** "45 min", "2 h 5 min". */
export function formatMinutes(minutes) {
  const m = Math.max(0, Math.round(minutes || 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
