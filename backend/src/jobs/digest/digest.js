// PEER-61: a short email to each lecturer on Monday morning: what was handed in last week, how
// many students still wait for a grade or a release, and the deadlines in the coming week.
// Counts and titles only. Lecturers turn it off in Settings → Notifications (users.weeklyDigest).
// Without SMTP_USER/SMTP_PASS or Admin credentials it stays off, like the other emails.
import cron from 'node-cron';
import { Timestamp } from 'firebase-admin/firestore';
import { createMailer } from '../../billing/mailer.js';

const WEEK = 7 * 24 * 3600_000;
const ALREADY_EXISTS = 6;
const millis = (at) => (typeof at?.toMillis === 'function' ? at.toMillis() : at instanceof Date ? at.getTime() : at ? Date.parse(at) || null : null);

/** Monday's date (UTC) of the week `nowMs` falls in: the id of one digest. */
export function weekOf(nowMs) {
  const d = new Date(nowMs);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

/** What one lecturer's digest says, from the groups they teach. */
export async function digestFor(db, uid, nowMs) {
  const snap = await db.collection('groups').where('lecturerIds', 'array-contains', uid).get();
  let handedIn = 0;
  let waitingGrade = 0;
  let waitingRelease = 0;
  const upcoming = new Map(); // assignment title -> { title, course, at, groups }
  for (const doc of snap.docs) {
    const g = doc.data();
    const mine = (g.submittedToLecturers || []).includes(uid);
    const at = millis(g.submission?.at);
    if (mine && at && at > nowMs - WEEK && at <= nowMs) handedIn += 1;
    if (mine && g.gradesReleased === false) {
      const students = (g.memberIds || []).filter((m) => !(g.lecturerIds || []).includes(m));
      const grades = await doc.ref.collection('grades').get();
      const graded = new Set(grades.docs.filter((d) => typeof d.get('grade') === 'number').map((d) => d.id));
      const left = students.filter((m) => !graded.has(m)).length;
      waitingGrade += left;
      if (!left && students.length) waitingRelease += 1;
    }
    const due = millis(g.deadlineAt);
    if (!mine && !(g.submittedToLecturers || []).length && g.locked !== true && due && due > nowMs && due <= nowMs + WEEK && (g.memberIds || []).length) {
      const key = `${g.assignmentId || doc.id}`;
      const row = upcoming.get(key) || { title: g.assignmentTitle || g.name || 'Workspace', course: g.courseCode || '', at: due, groups: 0 };
      row.groups += 1;
      row.at = Math.min(row.at, due);
      upcoming.set(key, row);
    }
  }
  return { handedIn, waitingGrade, waitingRelease, upcoming: [...upcoming.values()].sort((a, b) => a.at - b.at) };
}

export const isEmptyDigest = (d) => !d.handedIn && !d.waitingGrade && !d.waitingRelease && !d.upcoming.length;

/** The email's words. `when` formats a deadline. */
export function digestText(name, d, { when, site }) {
  const lines = [`Hello ${name || 'there'},`, '', 'Your week in Peerlytics:', ''];
  lines.push(`- Handed in last week: ${d.handedIn} ${d.handedIn === 1 ? 'group' : 'groups'}`);
  lines.push(`- Students waiting for a grade: ${d.waitingGrade}`);
  if (d.waitingRelease) lines.push(`- Graded but not released yet: ${d.waitingRelease} ${d.waitingRelease === 1 ? 'group' : 'groups'}`);
  if (d.upcoming.length) {
    lines.push('', 'Deadlines this week:');
    for (const u of d.upcoming) lines.push(`- ${u.course ? `${u.course}: ` : ''}${u.title}, ${when(u.at)} (${u.groups} ${u.groups === 1 ? 'group' : 'groups'})`);
  }
  lines.push('', site ? `Open Peerlytics: ${site}` : 'Open Peerlytics to grade and release.', '', 'You can turn this email off in Settings → Notifications.');
  return lines.join('\n');
}

/**
 * Every lecturer who hasn't turned it off and has something to read gets one email per week;
 * digestsSent/{uid}_{monday} is made first, so a restart or a second server never sends two.
 */
export async function runWeeklyDigest({ db, mailer, nowMs = Date.now(), timeZone = 'Asia/Thimphu', site = process.env.CORS_ORIGIN?.split(',')[0] || '', log = () => {} }) {
  const when = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const week = weekOf(nowMs);
  const lecturers = await db.collection('users').where('role', '==', 'lecturer').get();
  let sent = 0;
  for (const u of lecturers.docs) {
    const p = u.data();
    if (p.weeklyDigest === false || p.suspended === true || !p.email) continue;
    const digest = await digestFor(db, u.id, nowMs);
    if (isEmptyDigest(digest)) continue;
    const mark = db.collection('digestsSent').doc(`${u.id}_${week}`);
    try {
      await mark.create({ uid: u.id, week, at: Timestamp.fromMillis(nowMs) });
    } catch (err) {
      if (err?.code === ALREADY_EXISTS || /already exists/i.test(String(err?.message))) continue;
      throw err;
    }
    try {
      await mailer.send(p.email, 'Your week in Peerlytics', digestText(p.name, digest, { when, site }));
      sent += 1;
    } catch (err) {
      await mark.delete();
      log(`[digest] send failed: ${err?.code || 'error'}`);
    }
  }
  if (sent) log(`[digest] sent ${sent} weekly emails`);
  return sent;
}

/** True from Monday 08:00 to midnight in `timeZone`: when the week's email may go out. */
export function isDigestTime(nowMs, timeZone = 'Asia/Thimphu') {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs)).map((p) => [p.type, p.value])
  );
  return parts.weekday === 'Mon' && Number(parts.hour) >= 8;
}

/**
 * Mondays from 08:00, every hour until midnight, in the deadline time zone, and once when the
 * server starts on a Monday after 08:00. Render's free plan sleeps, so the API may be down at
 * 08:00; a later hour or the wake-up sends what is missing. digestsSent keeps it to one a week.
 * Off without SMTP or Admin credentials.
 */
export function startWeeklyDigest({ db, mailer = createMailer(), timeZone = process.env.DEADLINE_TIMEZONE || 'Asia/Thimphu', now = Date.now, log = (line) => console.log(line) } = {}) {
  if (!db || !mailer) {
    log('ℹ Weekly lecturer email is OFF — needs FIREBASE_SERVICE_ACCOUNT and SMTP_USER/SMTP_PASS.');
    return null;
  }
  const run = () => runWeeklyDigest({ db, mailer, nowMs: now(), timeZone, log }).catch((err) => log(`[digest] failed: ${err.message}`));
  const task = cron.schedule(process.env.DIGEST_CRON || '0 8-23 * * 1', run, { timezone: timeZone });
  if (isDigestTime(now(), timeZone)) setTimeout(run, 60_000).unref?.();
  log(`✓ Weekly lecturer email ON (Mondays from 08:00, retried hourly, ${timeZone}).`);
  return task;
}
