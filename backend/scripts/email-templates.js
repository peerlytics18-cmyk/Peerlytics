// PEER-66: writes the Firebase Auth email templates (password reset, verify email) and a preview
// of every Peerlytics email to docs/email/, from backend/src/email/templates.js.
// Usage: APP_URL=https://your-site node scripts/email-templates.js   (from backend/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as t from '../src/email/templates.js';
import { siteOf } from '../src/email/layout.js';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'email');
const site = siteOf();
fs.mkdirSync(out, { recursive: true });
const now = Date.parse('2026-12-20T03:00:00Z');
const files = {
  'firebase-password-reset.html': t.firebasePasswordReset({ site }),
  'firebase-verify-email.html': t.firebaseVerifyEmail({ site }),
  // Previews with made-up values, to look at in a browser; the app fills in the real ones.
  'preview-test-email.html': t.testEmail({ to: 'admin@example.com', service: 'brevo', sender: { name: 'Peerlytics', email: 'noreply@example.com' }, sentAt: new Date(now), site }),
  'preview-invitation.html': t.invitation({ email: 'lecturer@example.com', collegeName: 'Example College', inviterName: 'The college admin', role: 'lecturer', site }),
  'preview-registration-approved.html': t.registrationApproved({ name: 'Example College', site }),
  'preview-registration-rejected.html': t.registrationRejected({ name: 'Example College', reason: 'Please use your college email domain.', site }),
  'preview-deadline-reminder.html': t.deadlineReminder({ name: 'Student', workspaceName: 'Group 3', groupId: 'example', deadlineMs: now + 5 * 3600_000, nowMs: now, site }),
  'preview-plan-ending.html': t.planEnding({ name: 'Admin', collegeName: 'Example College', planName: 'Standard', stage: 'week', endsMs: now + 5 * 86400_000, site }),
  'preview-pool-warning.html': t.poolWarning({ name: 'Admin', collegeName: 'Example College', planName: 'Standard', stage: 'near', pool: { total: 360000, used: 300000, reserved: 0, left: 60000 }, site }),
  'preview-weekly-digest.html': t.weeklyDigest({ name: 'Lecturer', digest: { handedIn: 2, waitingGrade: 5, waitingRelease: 1, upcoming: [{ title: 'Lab report', course: 'ENG101', at: now + 2 * 86400_000, groups: 4 }] }, when: () => 'Tue 22 Dec, 17:00', site }),
};
for (const [name, mail] of Object.entries(files)) fs.writeFileSync(path.join(out, name), mail.html);
console.log(`Wrote ${Object.keys(files).length} files to docs/email (site: ${site || 'none'})`);
