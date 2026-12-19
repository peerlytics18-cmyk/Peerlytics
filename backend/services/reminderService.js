// Deadline reminder emails for OFFLINE members.
//
// Why this is server-side: the browser can only fire reminders while a tab is open, so it
// can never reach a student who is offline. This module runs on a schedule inside the Express
// backend (node-cron), reads workspaces + members + presence + submissions via the Firebase
// Admin SDK (a service account, which bypasses Firestore security rules — the client SDK
// cannot read across users), and emails anyone who is offline, hasn't submitted, and whose
// deadline is within the reminder window.
//
// SAFETY / DORMANCY: the whole feature is OPTIONAL. If the service-account key or the SMTP
// credentials are missing it logs ONE warning and stays dormant — the rest of the app is
// completely unaffected. Configure it by adding to backend/.env:
//   FIREBASE_SERVICE_ACCOUNT=./serviceAccountKey.json   (downloaded from Firebase console)
//   SMTP_USER=you@gmail.com
//   SMTP_PASS=<16-char Gmail app password>               (NOT your normal password)
//   SMTP_HOST=smtp.gmail.com  SMTP_PORT=465              (optional; these are the defaults)
//   REMINDER_WINDOW_HOURS=24                             (optional; how early to start nudging)
//   REMINDER_OFFLINE_SECONDS=300                         (optional; "offline" = no presence in N s)

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import cron from 'node-cron';
import { createMailer } from '../src/billing/mailer.js';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { groupsDueSoon } from '../src/jobs/deadlines/queries.js';
import { maskEmail, maskEmailsIn } from './maskEmail.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const WINDOW_HOURS = Number(process.env.REMINDER_WINDOW_HOURS || 24);
const OFFLINE_SECONDS = Number(process.env.REMINDER_OFFLINE_SECONDS || 300);
const CRON_EXPR = process.env.REMINDER_CRON || '*/15 * * * *'; // every 15 min

let db = null;
let transporter = null;

function loadServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  // Accept either a path to a JSON file or the JSON itself pasted into the env var.
  const trimmed = raw.trim();
  try {
    if (trimmed.startsWith('{')) return JSON.parse(trimmed);
    const file = path.isAbsolute(trimmed) ? trimmed : path.resolve(__dirname, '..', trimmed);
    if (!fs.existsSync(file)) {
      console.warn(`⚠ Reminder emails: FIREBASE_SERVICE_ACCOUNT points to "${file}" which does not exist.`);
      return null;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn('⚠ Reminder emails: could not parse FIREBASE_SERVICE_ACCOUNT —', err.message);
    return null;
  }
}

// PEER-63: the same mailer as invitations and the weekly email: Brevo's HTTPS API when
// BREVO_API_KEY is set (for hosts that block email ports), otherwise SMTP.
const buildTransporter = () => createMailer();

/**
 * Send a single test reminder email to confirm SMTP is configured correctly.
 * Used by `npm run test:mail`. Throws (with the SMTP error) if it can't send.
 */
export async function sendTestEmail(to) {
  transporter = buildTransporter();
  if (!transporter) {
    throw new Error('Email not configured — set BREVO_API_KEY, or SMTP_USER and SMTP_PASS, in .env first.');
  }
  const recipient = to || process.env.SMTP_USER;
  await sendReminderEmail({
    to: recipient,
    name: 'there',
    workspaceName: 'Test Workspace',
    deadlineMs: Date.now() + 3 * 3600_000, // pretend deadline 3h out
  });
  return recipient;
}

/** Initialise the reminder cron. No-op (with a clear log) if not configured. */
export function startDeadlineReminders() {
  const serviceAccount = loadServiceAccount();
  transporter = buildTransporter();

  if (!serviceAccount || !transporter) {
    const missing = [
      !serviceAccount && 'FIREBASE_SERVICE_ACCOUNT (Admin SDK key)',
      !transporter && 'BREVO_API_KEY or SMTP_USER/SMTP_PASS (sender email)',
    ].filter(Boolean);
    console.log(`ℹ Deadline reminder emails are OFF — missing: ${missing.join(', ')}. (Optional feature; app is unaffected.)`);
    return;
  }

  if (!getApps().length) {
    initializeApp({ credential: cert(serviceAccount) });
  }
  db = getFirestore();

  cron.schedule(CRON_EXPR, () => {
    runReminderSweep({ db }).catch((err) => console.error('[reminders] sweep failed:', err.message));
  });
  console.log(`✓ Deadline reminder emails ON (every "${CRON_EXPR}", window ${WINDOW_HOURS}h, offline > ${OFFLINE_SECONDS}s).`);
  // Run one sweep shortly after boot so it's not silent until the first cron tick.
  setTimeout(() => runReminderSweep({ db }).catch(() => {}), 10_000);
}

function deadlineToMs(deadline) {
  if (!deadline) return null;
  if (deadline instanceof Timestamp) return deadline.toMillis();
  if (typeof deadline?.toMillis === 'function') return deadline.toMillis();
  const t = new Date(deadline).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * One pass: email each offline student who hasn't submitted in a group due within the window.
 * remindersSent/{group_student_deadline} is created before sending, so a restart or a second
 * backend never emails the same person twice for one deadline.
 */
export async function runReminderSweep({ db, now = Date.now(), windowMs = WINDOW_HOURS * 3600_000, send = sendReminderEmail }) {
  for (const groupDoc of await groupsDueSoon(db, now, windowMs)) {
    const g = groupDoc.data();
    const groupId = groupDoc.id;
    const deadlineMs = deadlineToMs(g.deadlineAt);

    const memberIds = Array.isArray(g.memberIds) ? g.memberIds : [];
    const studentIds = memberIds.filter((id) => !(g.lecturerIds || []).includes(id));
    if (!studentIds.length) continue;

    // Who is currently online (presence updated within OFFLINE_SECONDS)?
    const presenceSnap = await db.collection('groups').doc(groupId).collection('presence').get();
    const onlineIds = new Set();
    presenceSnap.docs.forEach((p) => {
      const seen = deadlineToMs(p.data().lastSeen);
      if (seen && now - seen < OFFLINE_SECONDS * 1000) onlineIds.add(p.id);
    });

    // Who has already submitted in this workspace? (submittedToLecturers means a submission
    // happened; we also check per-user submissions so we only nudge those still pending.)
    const submittedIds = new Set();
    try {
      const subs = await db.collection('submissions').where('workspaceId', '==', groupId).get();
      subs.docs.forEach((s) => {
        const d = s.data();
        if (d.submittedBy) submittedIds.add(d.submittedBy);
        if (d.userId) submittedIds.add(d.userId);
      });
    } catch { /* submissions query optional */ }

    for (const uid of studentIds) {
      if (onlineIds.has(uid)) continue; // online → the in-app reminder covers them
      if (submittedIds.has(uid)) continue; // already submitted → nothing to nudge
      const sent = db.collection('remindersSent').doc(`${groupId}_${uid}_${deadlineMs}`);
      if ((await sent.get()).exists) continue; // already emailed for this deadline

      const userSnap = await db.collection('users').doc(uid).get();
      const user = userSnap.exists ? userSnap.data() : null;
      const email = user?.email;
      if (!email) continue;

      try {
        await sent.create({ groupId, uid, deadlineAt: new Date(deadlineMs), createdAt: new Date(now) });
      } catch (err) {
        if (err.code === 6) continue; // ALREADY_EXISTS: another backend is sending it
        throw err;
      }
      try {
        await send({ to: email, name: user.name || user.displayName || 'there', workspaceName: g.name || 'your workspace', deadlineMs });
        // Emails are masked so student addresses never land in server logs.
        console.log(`[reminders] emailed ${maskEmail(email)} for "${g.name}" (deadline ${new Date(deadlineMs).toISOString()})`);
      } catch (err) {
        await sent.delete(); // try again on the next run
        console.error(`[reminders] send to ${maskEmail(email)} failed:`, maskEmailsIn(err.message));
      }
    }
  }
}

async function sendReminderEmail({ to, name, workspaceName, deadlineMs }) {
  const when = new Date(deadlineMs);
  const hoursLeft = Math.max(0, Math.round((deadlineMs - Date.now()) / 3600_000));
  const dateStr = when.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto">
      <h2 style="color:#0f766e;margin-bottom:4px">Peerlytics — Submission reminder</h2>
      <p>Hi ${escape(name)},</p>
      <p>Your submission for <strong>${escape(workspaceName)}</strong> is due in
         about <strong>${hoursLeft} hour(s)</strong> — by <strong>${escape(dateStr)}</strong>.</p>
      <p>You haven't submitted yet. Open your workspace and submit before the deadline so your
         work is included in the lecturer's review.</p>
      <p style="color:#64748b;font-size:12px;margin-top:24px">
        You received this because you're a member of this workspace and were offline near the deadline.
      </p>
    </div>`;

  await transporter.send(
    to,
    `Reminder: "${workspaceName}" is due in ~${hoursLeft}h`,
    `Hi ${name}, your submission for "${workspaceName}" is due by ${dateStr} (~${hoursLeft}h). You haven't submitted yet — please submit before the deadline.`,
    html,
  );
}

function escape(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
