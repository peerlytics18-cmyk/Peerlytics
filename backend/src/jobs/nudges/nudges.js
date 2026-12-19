// PEER-60: three days before a deadline, students who haven't written anything yet get a reminder
// in their inbox (and by push, which copies the inbox), and each lecturer of the group is told
// how many haven't started. "Started" is any writing time or edit counted in
// analytics/{group}/members/{uid}; nothing anyone typed is read.
import { groupsDueSoon } from '../deadlines/queries.js';
import { inbox, notice } from '../../notifications/notice.js';

export const NUDGE_WINDOW_MS = 3 * 24 * 3600_000;
const ALREADY_EXISTS = 6;

const millis = (at) => (typeof at?.toMillis === 'function' ? at.toMillis() : at instanceof Date ? at.getTime() : Date.parse(at) || null);
const started = (m) => (Number(m?.edits) || 0) > 0 || (Number(m?.timeSpent) || 0) > 0;
const days = (ms) => Math.max(1, Math.round(ms / (24 * 3600_000)));

/** create() so a second server or a restart never sends one twice; false if it was already there. */
async function once(ref, data) {
  try {
    await ref.create(data);
    return true;
  } catch (err) {
    if (err?.code === ALREADY_EXISTS || /already exists/i.test(String(err?.message))) return false;
    throw err;
  }
}

/**
 * One pass over open, not handed-in groups due within three days. The notification ids name the
 * group and the deadline, so a changed deadline (an extension) gets one new reminder.
 * Returns { students, lecturers }: how many notifications were written.
 */
export async function runNudgeSweep({ db, nowMs = Date.now(), log = () => {} }) {
  let students = 0;
  let lecturers = 0;
  for (const doc of await groupsDueSoon(db, nowMs, NUDGE_WINDOW_MS)) {
    const g = doc.data();
    if ((g.submittedToLecturers || []).length > 0) continue;
    const due = millis(g.deadlineAt);
    if (!due) continue;
    const lecturerIds = g.lecturerIds || [];
    const studentIds = (g.memberIds || []).filter((uid) => !lecturerIds.includes(uid));
    if (!studentIds.length) continue;
    const metrics = await Promise.all(studentIds.map((uid) => db.collection('analytics').doc(doc.id).collection('members').doc(uid).get()));
    const idle = studentIds.filter((_, i) => !started(metrics[i].exists ? metrics[i].data() : null));
    if (!idle.length) continue;
    const title = g.assignmentTitle || g.name || 'your work';
    const left = days(due - nowMs);
    const link = { view: 'workspace', groupId: doc.id };
    for (const uid of idle) {
      const wrote = await once(inbox(db, uid).doc(`nudge_${doc.id}_${due}`), notice({
        type: 'info',
        message: `"${title}" is due in ${left} ${left === 1 ? 'day' : 'days'} and you haven't started writing yet.`,
        link,
      }));
      if (wrote) students += 1;
    }
    const names = idle.map((uid) => g.memberNames?.[uid]).filter(Boolean);
    const who = g.individual ? (names[0] || 'A student') : `${idle.length} ${idle.length === 1 ? 'student' : 'students'} in ${g.name || 'a group'}`;
    for (const uid of lecturerIds) {
      const wrote = await once(inbox(db, uid).doc(`notstarted_${doc.id}_${due}`), notice({
        type: 'info',
        message: `${who} ${idle.length === 1 ? "hasn't" : "haven't"} started "${title}" yet (due in ${left} ${left === 1 ? 'day' : 'days'}).`,
        link: g.courseId ? { view: 'course', courseId: g.courseId } : null,
      }));
      if (wrote) lecturers += 1;
    }
  }
  if (students || lecturers) log(`[nudges] reminded ${students} students and told ${lecturers} lecturers`);
  return { students, lecturers };
}

/** Every hour while the server runs; dormant without Admin credentials, like the deadline job. */
export function startNudgeJob({ db, now = Date.now, intervalMs = 3600_000, log = (line) => console.log(line) } = {}) {
  if (!db) return null;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runNudgeSweep({ db, nowMs: now(), log });
    } catch (err) {
      log(`[nudges] sweep failed: ${err.message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setTimeout(tick, 30_000).unref?.();
  log('✓ Not-started reminders ON (hourly, three days before a deadline).');
  return { tick, stop: () => clearInterval(timer) };
}
