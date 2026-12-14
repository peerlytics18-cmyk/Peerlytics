// PEER-43: group tasks. Each task is given to one member; only that member marks it done, and
// firestore.rules stamp the time from the server's clock. After the deadline nothing changes, so
// what is done when the lecturer grades is what was done by the deadline.

export const MAX_TASK_TITLE = 200;

export const cleanTaskTitle = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** An error message, or null when the title can be saved. */
export function taskTitleError(text) {
  const t = cleanTaskTitle(text);
  if (!t) return 'Write what needs doing.';
  if (t.length > MAX_TASK_TITLE) return `Keep it under ${MAX_TASK_TITLE} characters.`;
  return null;
}

/** { assigned, done } for one person: the input to the Tasks part of the grade. */
export function taskCounts(tasks = [], uid) {
  const mine = tasks.filter((t) => t?.assigneeId && t.assigneeId === uid);
  return { assigned: mine.length, done: mine.filter((t) => t.done === true).length };
}

const millis = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const n = Date.parse(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * What happened, newest first, for the lecturer: [{ at, kind: 'added' | 'done', title, who, for }].
 * Only what the documents record (when a task was added and when it was marked done).
 */
export function taskEvents(tasks = []) {
  const out = [];
  for (const t of tasks) {
    if (!t) continue;
    const at = millis(t.createdAt);
    if (at) out.push({ at, kind: 'added', title: t.title, who: t.createdByName || 'A member', for: t.assigneeName || '' });
    const doneAt = millis(t.doneAt);
    if (t.done && doneAt) out.push({ at: doneAt, kind: 'done', title: t.title, who: t.assigneeName || 'The member', for: '' });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Open tasks first (oldest first), then done ones (newest first). */
export function sortTasks(tasks = []) {
  return [...tasks].sort((a, b) => {
    if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
    return a.done ? millis(b.doneAt) - millis(a.doneAt) : millis(a.createdAt) - millis(b.createdAt);
  });
}
