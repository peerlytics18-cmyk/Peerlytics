// The hourly billing job (PEER-72, PEER-73). For each institution's semester subscription it
//
//   - marks an active one past its end date as expired (AI checks had already stopped at the end:
//     billing/meter.js reads the dates; this keeps the stored status true);
//   - tells its admins a week before it ends (`week`), a day before (`day`) and once after (`ended`);
//   - warns them when 80% of the word pool is used (`near`) and when all of it is (`full`);
//   - gives back the words of reservations a crash left behind.
//
// Each notice is written once per admin: its id names the subscription, the end date or the pool's
// size, and the stage, so a renewal or a top-up starts again, and a restart or a second server never
// sends one twice. With a mailer the admin also gets an email the first time.
import { FieldValue } from 'firebase-admin/firestore';
import { DAY_MS, ENDING_SOON_DAYS, LIMIT_WARNING, monthKey, poolOf, toMillis } from '../../../../src/utils/billing.js';
import { capState, formatUsd, hasPrices } from '../../../../src/utils/aiCost.js';
import { inbox, notice, superAdminIds } from '../../notifications/notice.js';
import { createMailer } from '../../billing/mailer.js';
import { collegeAdminIds } from '../../billing/collegeAdmins.js';
import { releaseStale } from '../../billing/meter.js';
import { planEnding, poolWarning, spendWarning } from '../../email/templates.js';
import { siteOf } from '../../email/layout.js';

const ALREADY_EXISTS = 6;
const ENDED_FOR_DAYS = 7; // an "ended" notice is sent only this long after the end, never for old plans

/** The stage a subscription's dates are at now, or null when nothing is due. */
export function planStage(endsMs, nowMs) {
  if (!Number.isFinite(endsMs)) return null;
  const left = endsMs - nowMs;
  if (left <= 0) return -left < ENDED_FOR_DAYS * DAY_MS ? 'ended' : null;
  if (left <= DAY_MS) return 'day';
  return left <= ENDING_SOON_DAYS * DAY_MS ? 'week' : null;
}

/** The pool warning due now: 'full', 'near' or null. */
export function poolStage(sub) {
  const { total, used } = poolOf(sub);
  if (!total) return null;
  if (used >= total) return 'full';
  return used >= total * LIMIT_WARNING ? 'near' : null;
}

const day = (ms, timeZone) => new Date(ms).toLocaleDateString('en-GB', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
const words = (n) => Number(n || 0).toLocaleString('en-IN');

/**
 * The in-app message of a date stage. A semester's dates are whole days in UTC and the end is
 * exclusive, so the last day is the UTC day before it.
 */
export function planMessage({ stage, planName, endsMs }) {
  const last = day(endsMs - 1, 'UTC');
  const plan = planName || 'Your subscription';
  if (stage === 'ended') return `${plan} ended on ${last}. AI checks have stopped; students can still write and hand in. Ask Peerlytics to renew it.`;
  return stage === 'day' ? `${plan} ends tomorrow (${last}). Ask Peerlytics to renew it to keep AI checks running.` : `${plan} ends on ${last}. Ask Peerlytics to renew it before then to keep AI checks running.`;
}

/** The in-app message of a pool warning. */
export function poolMessage({ stage, sub }) {
  const { total, used, left } = poolOf(sub);
  return stage === 'full'
    ? `All ${words(total)} AI-check words are used. Hand-ins still go through, without the AI check, until Peerlytics adds words.`
    : `${Math.floor((used / total) * 100)}% of the AI-check words are used (${words(left)} of ${words(total)} left). Ask Peerlytics for a top-up if you will need more.`;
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

/** Notify each super admin once for each month, cap and spending stage. */
async function spendNotices({ db, mailer, nowMs, site, log, out }) {
  const month = monthKey(nowMs);
  const [pricing, spend] = await Promise.all([
    db.collection('aiPricing').doc('current').get(),
    db.collection('aiSpend').doc(month).get(),
  ]);
  const p = pricing.exists ? pricing.data() : null;
  if (!hasPrices(p) || p.monthlyCapUsd == null) return;
  const spent = spend.exists ? spend.data().usd || 0 : 0;
  const { level } = capState(spent, p.monthlyCapUsd);
  if (level !== 'near' && level !== 'reached') return;
  const limit = Number(p.monthlyCapUsd);
  const message = level === 'reached'
    ? `AI spending has reached the monthly limit of ${formatUsd(limit)}. Work is still handed in without the AI check.`
    : `AI spending is at 80% or more of the monthly limit of ${formatUsd(limit)}. Spent so far: ${formatUsd(spent)}.`;
  for (const uid of await superAdminIds(db)) {
    const wrote = await once(inbox(db, uid).doc(`spend_${month}_${limit}_${level}`), notice({ type: 'payment', message }));
    if (!wrote) continue;
    out.notices += 1;
    if (!mailer) continue;
    const profile = (await db.collection('users').doc(uid).get()).data() || {};
    if (!profile.email || profile.suspended === true) continue;
    try {
      const mail = spendWarning({ name: profile.name, month, level, spent, limit, site });
      await mailer.send(profile.email, mail.subject, mail.text, mail.html);
      out.emails += 1;
    } catch (err) {
      log(`[billing-job] spending email failed: ${err.message}`);
    }
  }
}

/**
 * One pass. Returns { expired, notices, emails, released }.
 * @param {{ db: object, mailer?: { send: Function } | null, nowMs?: number, site?: string, log?: Function }} input
 */
export async function runPlanReminders({ db, mailer = null, nowMs = Date.now(), site = siteOf(), log = () => {} }) {
  const out = { expired: 0, notices: 0, emails: 0, released: 0 };
  const subs = (await db.collection('subscriptions').where('status', 'in', ['active', 'expired']).get()).docs.filter((d) => d.data().kind === 'semester');

  for (const doc of subs) {
    const sub = doc.data();
    const endsMs = toMillis(sub.endsAt);
    const startsMs = toMillis(sub.startsAt);
    if (sub.status === 'active' && endsMs <= nowMs) {
      await doc.ref.update({ status: 'expired', expiredAt: FieldValue.serverTimestamp() });
      out.expired += 1;
    }
    const due = [];
    const stage = startsMs <= nowMs ? planStage(endsMs, nowMs) : null;
    if (stage) due.push({ id: `plan_${doc.id}_${endsMs}_${stage}`, message: planMessage({ stage, planName: sub.plan?.name, endsMs }), mail: { kind: 'plan', stage } });
    const pool = sub.status === 'active' && startsMs <= nowMs && endsMs > nowMs ? poolStage(sub) : null;
    if (pool) {
      due.push({ id: `pool_${doc.id}_${Number(sub.wordsTotal) || 0}_${pool}`, message: poolMessage({ stage: pool, sub }), mail: { kind: 'pool', stage: pool } });
      if (!sub.warned?.[pool]) await doc.ref.update({ [`warned.${pool}`]: true });
    }
    if (!due.length) continue;

    for (const uid of await collegeAdminIds(db, sub.collegeId)) {
      let profile;
      for (const item of due) {
        const wrote = await once(inbox(db, uid).doc(item.id), notice({ type: 'payment', message: item.message, link: { view: 'admin', screen: 'ca-plan' } }));
        if (!wrote) continue;
        out.notices += 1;
        if (!mailer) continue;
        profile ??= (await db.collection('users').doc(uid).get()).data() || {};
        if (!profile.email || profile.suspended === true) continue;
        try {
          const mail = item.mail.kind === 'plan'
            ? planEnding({ name: profile.name, collegeName: sub.collegeName, planName: sub.plan?.name, stage: item.mail.stage, endsMs, site })
            : poolWarning({ name: profile.name, collegeName: sub.collegeName, planName: sub.plan?.name, stage: item.mail.stage, pool: poolOf(sub), site });
          await mailer.send(profile.email, mail.subject, mail.text, mail.html);
          out.emails += 1;
        } catch (err) {
          log(`[billing-job] email to an admin of ${sub.collegeId} failed: ${err.message}`);
        }
      }
    }
  }

  await spendNotices({ db, mailer, nowMs, site, log, out });
  out.released = await releaseStale({ db, now: nowMs });
  if (out.expired || out.notices || out.released) log(`[billing-job] expired ${out.expired}, wrote ${out.notices} notices, sent ${out.emails} emails, released ${out.released} reservations`);
  return out;
}

/** Every hour while the server runs; dormant without Admin credentials. Email is optional. */
export function startPlanReminders({ db, mailer = createMailer(), now = Date.now, intervalMs = 3600_000, log = (line) => console.log(line) } = {}) {
  if (!db) return null;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runPlanReminders({ db, mailer, nowMs: now(), log });
    } catch (err) {
      log(`[billing-job] failed: ${err.message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setTimeout(tick, 45_000).unref?.();
  log(`✓ Billing job ON (hourly: expiry, plan and word reminders${mailer ? ' with email' : ', in the app only'}).`);
  return { tick, stop: () => clearInterval(timer) };
}
