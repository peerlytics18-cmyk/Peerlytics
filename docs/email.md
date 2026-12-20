# Email

How Peerlytics sends email, what each email looks like, and how to set it up on Render.

## What sends what

| Email | Sent by | When | Code |
|---|---|---|---|
| Test email | our API | a super admin presses **Send a test email** | `testEmail`, `POST /api/billing/test-email` |
| Invitation (lecturer, student, institution admin) | our API | a college admin, pilot or super admin invites someone, or sends it again | `invitation`, `billing/store.js` `sendInviteEmail` |
| Registration approved / not approved | our API | a super admin reviews an institution's registration | `registrationApproved`, `registrationRejected`, `billing/registrations.js` |
| Deadline reminder | our API (every 15 min) | a student is offline and hasn't handed in within `REMINDER_WINDOW_HOURS` of a deadline | `deadlineReminder`, `services/reminderService.js` |
| Weekly email to lecturers | our API (Mondays) | see `jobs/digest` | `weeklyDigest` |
| Subscription ending or ended, to college admins (PEER-72) | our API (hourly check) | a week before, a day before, and once after the end | `planEnding` |
| Word pool at 80% or used up, to college admins (PEER-73) | our API (hourly check) | once at 80% and once at 100% of a subscription's words | `poolWarning`, `jobs/planReminders` |
| Password reset | our API, with Firebase's link (PEER-67) | someone uses "Forgot password" | `passwordReset`, `POST /api/auth/password-reset` |
| Confirm your email | our API, with Firebase's link (PEER-67) | after sign-up, or "Resend email" | `verifyEmail`, `POST /api/auth/send-verification` |

Everything our API sends is built in `backend/src/email/templates.js` on one layout, `backend/src/email/layout.js`:

- **Look.** White card on a very light green, a thin bar in the logo's two greens, the logo (`public/email-logo.png`, a small copy of `public/logo.png`), headings in the dark brand green `#0A5544`, buttons in `#0F6E56` with white text (6:1 contrast), and the same footer everywhere.
- **Works in mail apps.** Tables and inline styles, so Gmail, Outlook and phone mail apps show it the same way. A single media query tightens the spacing below 620px.
- **Safe.** Every name, title and reason is escaped, links must be http(s), and a plain-text part goes with every email.
- **Buttons and the logo** use `APP_URL`, or else the first `CORS_ORIGIN`. Without either, the email has no buttons and spells out "PeerLYTICS" instead of the picture.

To look at them, run this from `backend/`:

```bash
APP_URL=https://your-site node scripts/email-templates.js
```

It writes `docs/email/preview-*.html` (made-up values) and the two Firebase templates. Open the previews in a browser.

## Sender, and the brevosend.com address

The API sends through Brevo's HTTPS API when `BREVO_API_KEY` is set, otherwise SMTP (`backend/src/billing/mailer.js`).

Every Brevo request carries `sender: { name, email }`:

- **email:** the address in `SMTP_FROM`
- **name:** `EMAIL_FROM_NAME` if set, else the name in `SMTP_FROM`, else "Peerlytics"

The test email's answer, and the super admin's Email card, show which address was used.

If the email arrives from an address ending in **brevosend.com**, Brevo replaced the sender, not the app. Brevo can only sign mail (DKIM, DMARC) for domains you have authenticated with it. For gmail.com, yahoo.com, outlook.com and other free addresses it can't, so it sends from one of its own addresses to keep the mail out of spam. Changing `SMTP_FROM` to another free address won't change that.

To send as your own address:

1. In Brevo, open **Senders, Domains & Dedicated IPs → Domains** and add a domain you own, for example your college's or the project's.
2. Add the DNS records Brevo shows (DKIM, DMARC, Brevo code) where the domain's DNS is managed, then press **Authenticate**.
3. Under **Senders**, add an address at that domain, for example `noreply@yourdomain`.
4. On Render, set `SMTP_FROM=Peerlytics <noreply@yourdomain>` and `EMAIL_FROM_NAME=Peerlytics`, then save.
5. Press **Send a test email** again.

## Password reset and confirm-email messages (PEER-67)

Firebase's template editor is locked for this project ("Email template updates are currently unavailable"), so the API sends these two itself. `backend/src/auth/emailLinks.js`:

- asks Firebase Admin for the one-time link (`generatePasswordResetLink`, `generateEmailVerificationLink`). The link, its expiry and the `/reset-password` page are the same as before;
- sends it in the Peerlytics design through the mailer (Brevo or SMTP);
- answers `{ handled }`. With no mailer, or when sending fails, `handled` is false and the browser asks Firebase to send its own plain email (`src/firebase/authService.js`), so reset and sign-up never depend on email setup.

`POST /api/auth/password-reset` is the only route besides `/health` without a sign-in, because someone who forgot their password can't sign in. So it:

- gives an unknown address the same answer as a known one;
- sends at most 3 emails an hour to one address (more get the same answer and no email) and takes 10 requests per IP in 15 minutes (then `429`);
- only puts a return address in the link when it is on our site (`APP_URL` or `CORS_ORIGIN`).

`POST /api/auth/send-verification` needs a sign-in, sends only to the signed-in address, 5 per 15 minutes per account, and nothing once the address is confirmed.

### Firebase's own templates (only if Firebase unlocks them)

The fallback emails come from Firebase. If its editor is ever unlocked you can give them the same look:

1. Firebase console → **Authentication → Templates**.
2. **Password reset** → edit (pencil):
   - Sender name: `Peerlytics`.
   - Subject: `Reset your Peerlytics password`.
   - Message: paste the whole of `docs/email/firebase-password-reset.html`.
3. **Email address verification**: the same, with `docs/email/firebase-verify-email.html` and the subject `Confirm your email for Peerlytics`.
4. Save, then use "Forgot password" on the sign-in page to see it.

Firebase replaces `%LINK%` and `%EMAIL%` itself, so the links keep working as before. Firebase locks the message on some templates to stop spam. If you can't edit it, only the sender name and subject change. Firebase sends these from its own address (`noreply@<project>.firebaseapp.com`) unless you set up a custom domain under **Templates → Customize domain**.

## Testing on Render

1. Make sure the API service's Environment has:
   - `BREVO_API_KEY`
   - `SMTP_FROM` (a sender verified in Brevo)
   - optionally `EMAIL_FROM_NAME=Peerlytics`
   - `APP_URL` or `CORS_ORIGIN` set to the website, for the buttons and the logo
2. Sign in as a super admin and press **Send a test email** on the home screen. The card says where it went and from which address.
3. Open the email: the logo, green bar, the "Email delivery confirmed" box and the details table should show. In Gmail, if the logo is hidden, press "Display images".
4. Invite yourself as a lecturer from a college admin account (or a pilot) to see the invitation and its **Accept Invitation** button.
5. Reminders and the weekly email go out on their own schedule. The previews in `docs/email/` show them.
