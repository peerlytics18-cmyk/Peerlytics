// PEER-72: tell an institution's admins before its plan ends, and once when it has ended, so it
// can be renewed in time. Every hour the job reads subscriptions/* (one document per institution)
// and writes at most one notification per admin per stage:
//
//   week   ends within 7 days        day   ends within a day        ended   ended in the last 7 days
//
// The notification id names the institution, the end date and the stage, so a renewal (a new
// end date) starts again, and a restart or a second server never sends one twice. With a mailer
// the admin also gets an email the first time a stage's notification is written.
import { DAY_MS, ENDING_SOON_DAYS, toMillis } from '../../../../src/utils/billing.js';
import { inbox, notice } from '../../notifications/notice.js';
import { createMailer } from '../../billing/mailer.js';
import { planEnding } from '../../email/templates.js';
import { siteOf } from '../../email/layout.js';

const ALREADY_EXISTS = 6;
const ENDED_FOR_DAYS = 7; // an "ended" notice is sent only this long after the end, never for old plans

/** The stage a plan is at now, or null when nothing is due. */
export function planStage(endsMs, nowMs) {
  if (!Number.isFinite(endsMs)) return null;
  const left = endsMs - nowMs;
  if (left <= 0) return -left < ENDED_FOR_DAYS * DAY_MS ? 'ended' : null;
  if (left <= DAY_MS) return 'day';
  return left <= ENDING_SOON_DAYS * DAY_MS ? 'week' : null;
}

/** The in-app message of a stage. */
export function planMessage({ stage, planName, endsMs, graceDays, timeZone = 'Asia/Thimphu' }) {
  const day = new Date(endsMs).toLocaleDateString('en-GB', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
  const plan = planName || 'Your plan';
  if (stage === 'ended') {
    return graceDays > 0
      ? `${plan} ended on ${day}. Lecturers keep working for ${graceDays} more ${graceDays === 1 ? 'day' : 'days'}; renew before then.`
      : `${plan} ended on ${day}. Renew it so lecturers can make assignments and use AI checks again.`;
  }
  return stage === 'day' ? `${plan} ends tomorrow (${day}). Renew it to keep lecturers working.` : `${plan} ends on ${day}. Renew it before then to keep lecturers working.`;
}

async function once(ref, data) {
  try {
    await ref.create(data);
    return true;
  } catch (err) {
    if (err?.code === ALREADY_EXISTS || /already exists/i.test(String(err?.message))) return false;
    throw err;
  }
}

/** The admins of one institution: the college's adminUids and anyone with that role there. */
async function adminsOf(db, collegeId) {
  const [college, users] = await Promise.all([
    db.collection('colleges').doc(collegeId).get(),
    db.collection('users').where('collegeId', '==', collegeId).get(),
  ]);
  const ids = new Set(college.exists ? college.data().adminUids || [] : []);
  for (const d of users.docs) if (d.data().role === 'collegeAdmin') ids.add(d.id);
  return [...ids];
}

/**
 * One pass. Returns { notices, emails }: how many were written and sent.
 * @param {{ db: object, mailer?: { send: Function } | null, nowMs?: number, timeZone?: string, site?: string, log?: Function }} input
 */
export async function runPlanReminders({ db, mailer = null, nowMs = Date.now(), timeZone = 'Asia/Thimphu', site = siteOf(), log = () => {} }) {
  let notices = 0;
  let emails = 0;
  const [subs, settings] = await Promise.all([
    db.collection('subscriptions').get(),
    db.collection('paymentSettings').doc('current').get(),
  ]);
  const graceDays = (settings.exists && Number(settings.data().graceDays)) || 0;
  for (const doc of subs.docs) {
    const sub = doc.data();
    if (sub.status === 'revoked') continue;
    const endsMs = toMillis(sub.endsAt);
    const stage = planStage(endsMs, nowMs);
    if (!stage) continue;
    const message = planMessage({ stage, planName: sub.planName, endsMs, graceDays, timeZone });
    for (const uid of await adminsOf(db, doc.id)) {
      const wrote = await once(inbox(db, uid).doc(`plan_${doc.id}_${endsMs}_${stage}`), notice({
        type: 'payment',
        message,
        link: { view: 'admin', screen: 'ca-plan' },
      }));
      if (!wrote) continue;
      notices += 1;
      if (!mailer) continue;
      const profile = await db.collection('users').doc(uid).get();
      const p = profile.exists ? profile.data() : {};
      if (!p.email || p.suspended === true) continue;
      try {
        const mail = planEnding({ name: p.name, collegeName: sub.collegeName, planName: sub.planName, stage, endsMs, graceDays, timeZone, site });
        await mailer.send(p.email, mail.subject, mail.text, mail.html);
        emails += 1;
      } catch (err) {
        log(`[plan-reminders] email to an admin of ${doc.id} failed: ${err.message}`);
      }
    }
  }
  if (notices) log(`[plan-reminders] wrote ${notices} notices, sent ${emails} emails`);
  return { notices, emails };
}

/** Every hour while the server runs; dormant without Admin credentials. Email is optional. */
export function startPlanReminders({ db, mailer = createMailer(), timeZone = process.env.DEADLINE_TIMEZONE || 'Asia/Thimphu', now = Date.now, intervalMs = 3600_000, log = (line) => console.log(line) } = {}) {
  if (!db) return null;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runPlanReminders({ db, mailer, nowMs: now(), timeZone, log });
    } catch (err) {
      log(`[plan-reminders] failed: ${err.message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setTimeout(tick, 45_000).unref?.();
  log(`✓ Plan-ending reminders ON (hourly${mailer ? ', with email' : ', in the app only'}).`);
  return { tick, stop: () => clearInterval(timer) };
}
