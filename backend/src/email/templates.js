// PEER-66: what each Peerlytics email says, on the shared layout (layout.js). Each returns
// { subject, html, text } for mailer.send(to, subject, text, html). Names, titles and reasons
// come from people, so they are only ever passed as plain text; the layout escapes them.
import { FIREBASE_LINK, renderEmail, siteLink } from './layout.js';

const ROLE = { collegeAdmin: 'the admin of', student: 'a student at', lecturer: 'a lecturer at' };

/** The super admin's "Send a test email". */
export function testEmail({ to, service, sender, sentAt = new Date(), timeZone = 'Asia/Thimphu', site = '' }) {
  return renderEmail({
    subject: 'Peerlytics – Test Email',
    preheader: 'Your email service is working.',
    heading: 'Your Email Service Is Working!',
    greeting: 'Hello Administrator,',
    status: { text: 'Email delivery confirmed', detail: 'This message reached your inbox.' },
    paragraphs: [
      'This is a test email from Peerlytics.',
      `Your email notification system has successfully connected to the ${service === 'smtp' ? 'SMTP' : 'Brevo'} email service. Your application can now send transactional notifications: invitations, deadline reminders and the weekly email to lecturers.`,
    ],
    details: [
      ['Sent to', to],
      ['Sent from', sender ? `${sender.name} <${sender.email}>` : ''],
      ['Email service', service === 'smtp' ? 'SMTP' : 'Brevo (HTTPS API)'],
      ['Sent at', sentAt.toLocaleString('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' })],
    ],
    after: ['Seeing this email means delivery works. If it landed in spam, mark it as "Not spam" so the next ones arrive in the inbox.'],
    reason: 'You received this because you pressed "Send a test email" in Peerlytics.',
    site,
  });
}

/** An invitation to join an institution as a lecturer, student or its admin. */
export function invitation({ email, collegeName, inviterName, role = 'lecturer', site = '' }) {
  const as = ROLE[role] || ROLE.lecturer;
  return renderEmail({
    subject: `You're invited to Peerlytics by ${collegeName}`,
    preheader: `${inviterName || 'Your college'} invited you to Peerlytics.`,
    heading: 'You’re invited to Peerlytics',
    greeting: 'Hello,',
    paragraphs: [
      `${inviterName || 'Your college admin'} invited you to join ${collegeName} on Peerlytics, where students write group assignments together and lecturers see each student’s real contribution.`,
      `Sign up with this exact address (${email}), or sign in if you already have an account, and you will be ${as} ${collegeName}.`,
    ],
    details: [
      ['Institution', collegeName],
      ['Your role', { collegeAdmin: 'Institution admin', student: 'Student', lecturer: 'Lecturer' }[role] || 'Lecturer'],
      ['Use this email', email],
    ],
    button: { label: 'Accept Invitation', url: siteLink(site, '/signup') },
    after: [
      `Already have an account? Sign in with ${email} and the invitation is applied.`,
      `The invitation stays open until ${collegeName} withdraws it.`,
    ],
    reason: `You received this because ${collegeName} invited ${email} to Peerlytics. If you weren’t expecting it, you can ignore this email.`,
    site,
  });
}

/** A super admin approved an institution's registration. */
export function registrationApproved({ name, site = '' }) {
  return renderEmail({
    subject: `${name} is registered on Peerlytics`,
    preheader: `Your registration of ${name} was approved.`,
    heading: 'Your institution is registered',
    greeting: 'Hello,',
    status: { text: 'Registration approved', detail: name },
    paragraphs: ['Your registration was approved, and you are now the institution’s admin on Peerlytics.'],
    list: {
      title: 'Next steps',
      items: [
        { title: 'Sign in again with this address', meta: 'Your admin screens appear after a fresh sign-in.' },
        { title: 'Choose a plan', meta: 'Plans set how many lecturers and students can use Peerlytics.' },
        { title: 'Invite your lecturers or teachers', meta: 'Each gets an email like this one.' },
      ],
    },
    button: { label: 'Sign in to Peerlytics', url: siteLink(site, '/login') },
    reason: 'You received this because you registered an institution on Peerlytics.',
    site,
  });
}

/** A super admin turned an institution's registration down. */
export function registrationRejected({ name, reason, site = '' }) {
  return renderEmail({
    subject: `Your Peerlytics registration of ${name}`,
    preheader: `Your registration of ${name} needs a change.`,
    heading: 'Your registration was not approved',
    greeting: 'Hello,',
    paragraphs: [`Your registration of ${name} was not approved this time. The reason given:`],
    highlight: { label: 'Reason', value: reason },
    after: ['You can correct the registration and send it again from the same page.'],
    button: { label: 'Open your registration', url: siteLink(site, '/register-institution') },
    reason: 'You received this because you registered an institution on Peerlytics.',
    site,
  });
}

/** A student who hasn't handed in and isn't online, before a deadline. */
export function deadlineReminder({ name, workspaceName, groupId, deadlineMs, nowMs = Date.now(), timeZone = 'Asia/Thimphu', site = '' }) {
  const hoursLeft = Math.max(0, Math.round((deadlineMs - nowMs) / 3600_000));
  const when = new Date(deadlineMs).toLocaleString('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const left = hoursLeft === 1 ? 'about 1 hour' : `about ${hoursLeft} hours`;
  return renderEmail({
    subject: `Reminder: "${workspaceName}" is due in ~${hoursLeft}h`,
    preheader: `${workspaceName} is due ${when}.`,
    heading: 'Your deadline is coming up',
    greeting: `Hi ${name || 'there'},`,
    paragraphs: [`You haven’t handed in ${workspaceName} yet.`],
    highlight: { label: 'Deadline', value: when, detail: `${left} left · ${timeZone.replace(/_/g, ' ')} time` },
    details: [['Workspace', workspaceName], ['Status', 'Not handed in yet']],
    button: { label: 'Open your workspace', url: siteLink(site, groupId ? `/dashboard?ws=${encodeURIComponent(groupId)}` : '/dashboard') },
    after: ['Hand in from the document before the deadline so your work is part of your lecturer’s review. At the deadline, the group’s work is handed in as it is.'],
    reason: 'You received this because you are in this workspace and were not online near the deadline.',
    site,
  });
}

/** The Monday email to a lecturer (jobs/digest). `when` formats a deadline. */
export function weeklyDigest({ name, digest: d, when, site = '' }) {
  const groups = (n) => `${n} ${n === 1 ? 'group' : 'groups'}`;
  return renderEmail({
    subject: 'Your week in Peerlytics',
    preheader: `${groups(d.handedIn)} handed in, ${d.waitingGrade} waiting for a grade.`,
    heading: 'Your week in Peerlytics',
    greeting: `Hello ${name || 'there'},`,
    paragraphs: ['Here is what is waiting for you this week.'],
    details: [
      ['Handed in last week', groups(d.handedIn)],
      ['Students waiting for a grade', String(d.waitingGrade)],
      ['Graded, not released yet', d.waitingRelease ? groups(d.waitingRelease) : ''],
    ],
    list: d.upcoming.length
      ? { title: 'Deadlines this week', items: d.upcoming.map((u) => ({ title: `${u.course ? `${u.course}: ` : ''}${u.title}`, meta: `${when(u.at)} · ${groups(u.groups)}` })) }
      : null,
    button: { label: 'Open Peerlytics', url: siteLink(site, '/dashboard') },
    reason: 'You get this every Monday as a lecturer. Turn it off in Settings → Notifications.',
    site,
  });
}

/**
 * PEER-72/73: an institution's subscription ends within a week, within a day, or has ended
 * (jobs/planReminders). Sent to its admins once per stage. endsMs is exclusive: the last day is
 * the day before.
 */
export function planEnding({ name, collegeName, planName, stage, endsMs, site = '' }) {
  // A semester's dates are whole UTC days, and the end is exclusive.
  const day = new Date(endsMs - 1).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const plan = planName || 'Your subscription';
  const place = collegeName || 'your institution';
  const ended = stage === 'ended';
  const heading = ended ? 'Your subscription has ended' : stage === 'day' ? 'Your subscription ends tomorrow' : 'Your subscription ends soon';
  return renderEmail({
    subject: ended ? `${plan} for ${place} has ended` : `${plan} for ${place} ends ${stage === 'day' ? 'tomorrow' : `on ${day}`}`,
    preheader: ended ? 'AI checks have stopped until it is renewed.' : `Renew before ${day} to keep AI checks running.`,
    heading,
    greeting: `Hello ${name || 'there'},`,
    status: { text: ended ? 'Subscription ended' : 'Subscription ending', detail: place },
    paragraphs: [
      ended ? `${plan} for ${place} ended on ${day}.` : `${plan} for ${place} runs until ${day}.`,
      'After the last day, hand-ins get no AI check and lecturers cannot make new assignments. Students can still write and hand in, and nothing is deleted.',
    ],
    highlight: { label: ended ? 'Last day' : 'Last day', value: day },
    after: ['To renew, contact Peerlytics. You get an invoice for the next semester, and the subscription starts once it is paid.'],
    button: { label: 'Open your plan', url: siteLink(site, '/dashboard') },
    reason: 'You received this because you are an admin of this institution on Peerlytics.',
    site,
  });
}

/** PEER-73: 80% (`near`) or all (`full`) of a subscription's AI-check words are used. */
export function poolWarning({ name, collegeName, planName, stage, pool, site = '' }) {
  const n = (v) => Number(v || 0).toLocaleString('en-IN');
  const place = collegeName || 'your institution';
  const full = stage === 'full';
  const percent = pool.total ? Math.floor((pool.used / pool.total) * 100) : 100;
  return renderEmail({
    subject: full ? `${place} has used all its AI-check words` : `${place} has used ${percent}% of its AI-check words`,
    preheader: full ? 'Hand-ins go through without the AI check until words are added.' : `${n(pool.left)} words are left.`,
    heading: full ? 'All AI-check words are used' : 'Most AI-check words are used',
    greeting: `Hello ${name || 'there'},`,
    status: { text: full ? 'Words used up' : `${percent}% used`, detail: planName || place },
    paragraphs: [
      full
        ? `${place} has used all ${n(pool.total)} AI-check words of ${planName || 'its subscription'}. Work is still handed in, but without the AI check, until more words are added.`
        : `${place} has used ${n(pool.used)} of its ${n(pool.total)} AI-check words.`,
    ],
    details: [['Words used', n(pool.used)], ['Words left', n(pool.left)], ['Words in the subscription', n(pool.total)]],
    after: ['Peerlytics can add words (a top-up) or more students to your subscription. Each comes with its own invoice, and the words count once it is paid.'],
    button: { label: 'Open your plan', url: siteLink(site, '/dashboard') },
    reason: 'You received this because you are an admin of this institution on Peerlytics.',
    site,
  });
}

/** Monthly AI spending warning for a super admin. */
export function spendWarning({ name, month, level, spent, limit, site = '' }) {
  const money = (n) => `US$${Number(n).toFixed(2)}`;
  const reached = level === 'reached';
  const heading = reached ? 'AI spending limit reached' : 'AI spending is near the limit';
  return renderEmail({
    subject: heading,
    preheader: `${money(spent)} spent against a ${money(limit)} monthly limit.`,
    heading,
    greeting: `Hello ${name || 'there'},`,
    status: { text: reached ? 'Limit reached' : '80% or more used', detail: month },
    paragraphs: [reached
      ? 'Work is still handed in without the paid AI check until the limit is raised or the month changes.'
      : 'Review the monthly spending limit in AI costs.'],
    details: [['Month', month], ['Spent', money(spent)], ['Monthly limit', money(limit)]],
    button: { label: 'Open Peerlytics', url: siteLink(site, '/dashboard') },
    reason: 'You received this because you are a Peerlytics super admin.',
    site,
  });
}

// PEER-67: the password-reset and verify-your-email messages. Firebase makes the one-time link
// (Admin SDK, auth/emailLinks.js) and we send it on this layout. Firebase's own template editor
// is locked for this project, so these replace its emails; if our mailer fails the browser falls
// back to Firebase's plain email. The firebase* versions keep %LINK% and %EMAIL% for its editor.

/** The password-reset message. */
export function passwordReset({ email, link, site = '' }) {
  return renderEmail({
    subject: 'Reset your Peerlytics password',
    preheader: 'A link to choose a new password.',
    heading: 'Reset your password',
    greeting: 'Hello,',
    paragraphs: [`Someone asked to reset the password of the Peerlytics account for ${email}. If it was you, choose a new password with the button below.`],
    button: { label: 'Reset Password', url: link },
    listAfterButton: true,
    list: {
      title: 'Keep your account safe',
      items: [
        { title: 'The link works once and only for a short time', meta: 'If it has expired, ask for a new one on the sign-in page.' },
        { title: 'Didn’t ask for this?', meta: 'Ignore this email. Your password stays the same, and nobody can change it without this link.' },
        { title: 'Never share this link', meta: 'Peerlytics will never ask you for your password or this link.' },
      ],
    },
    reason: 'You received this because a password reset was asked for on Peerlytics.',
    site,
  });
}

/** The verify-your-email message, sent after sign-up. */
export function verifyEmail({ email, link, site = '' }) {
  return renderEmail({
    subject: 'Confirm your email for Peerlytics',
    preheader: 'One click to finish setting up your account.',
    heading: 'Confirm your email address',
    greeting: 'Hello,',
    paragraphs: [`Welcome to Peerlytics. Confirm that ${email} is your address to finish setting up your account.`],
    button: { label: 'Confirm Email', url: link },
    after: ['Once confirmed, sign in. If your college invited you, you get your role straight away; with a class or assignment code you can join it from Modules.'],
    reason: 'You received this because this address was used to sign up on Peerlytics. If it wasn’t you, ignore this email.',
    site,
  });
}

/** The same two messages for Firebase's template editor, which replaces %LINK% and %EMAIL%. */
export const firebasePasswordReset = ({ site = '' } = {}) => passwordReset({ email: '%EMAIL%', link: FIREBASE_LINK, site });
export const firebaseVerifyEmail = ({ site = '' } = {}) => verifyEmail({ email: '%EMAIL%', link: FIREBASE_LINK, site });
