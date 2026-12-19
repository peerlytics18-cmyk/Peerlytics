// Email for invitations, reminders, the weekly lecturer email and the test email.
//
// PEER-63: two ways to send.
//  - BREVO_API_KEY set: Brevo's HTTPS API (api.brevo.com). Use this on hosts that block email
//    ports, such as Render's free plan. The sender (SMTP_FROM, else BREVO_SENDER or SMTP_USER)
//    must be a sender verified in Brevo.
//  - Otherwise SMTP with SMTP_USER/SMTP_PASS (Gmail by default).
// Returns null when neither is set: the invite or reminder is still recorded, just not emailed.
//
// PEER-66: EMAIL_FROM_NAME, when set, is the name people see (else the name in SMTP_FROM, else
// "Peerlytics"). The address is always the one in SMTP_FROM: Brevo gets it as `sender` in every
// request. Brevo itself shows a brevosend.com address instead when the sender's domain isn't
// authenticated in Brevo, as with gmail.com and other free addresses (docs/email.md).
// `mailer.sender` and `mailer.kind` say what is used, never the key or password.
import nodemailer from 'nodemailer';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** "Peerlytics <a@b.c>" or "a@b.c" -> { name, email }. */
export function parseSender(value) {
  const text = String(value || '').trim();
  const m = /^(.*)<([^<>\s]+@[^<>\s]+)>$/.exec(text);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, '') || 'Peerlytics', email: m[2] };
  return /^[^\s@]+@[^\s@]+$/.test(text) ? { name: 'Peerlytics', email: text } : null;
}

/** The sender from SMTP_FROM (or the older names), with EMAIL_FROM_NAME as its name when set. */
export function senderOf(env, ...fallbacks) {
  const found = [env.SMTP_FROM, ...fallbacks].map(parseSender).find(Boolean);
  if (!found) return null;
  const name = String(env.EMAIL_FROM_NAME || '').trim().replace(/[<>"\r\n]/g, '').slice(0, 70);
  return name ? { ...found, name } : found;
}

function brevoMailer(env, fetchImpl) {
  const sender = senderOf(env, env.BREVO_SENDER, env.SMTP_USER);
  if (!sender) return null;
  return {
    kind: 'brevo',
    sender,
    async send(to, subject, text, html) {
      const res = await fetchImpl(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, ...(html ? { htmlContent: html } : {}) }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        // Brevo answers { code, message }; never echo the key.
        let detail = '';
        try { detail = (await res.json())?.message || ''; } catch { /* not JSON */ }
        throw new Error(`Brevo refused it (${res.status}${detail ? `: ${detail}` : ''})`);
      }
    },
  };
}

function smtpMailer(env) {
  const user = env.SMTP_USER;
  const pass = (env.SMTP_PASS || '').replace(/\s+/g, '');
  if (!user || !pass) return null;
  const port = Number(env.SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  const sender = senderOf(env, user) || { name: 'Peerlytics', email: user };
  const from = { name: sender.name, address: sender.email };
  return {
    kind: 'smtp',
    sender,
    async send(to, subject, text, html) {
      await transporter.sendMail({ from, to, subject, text, ...(html ? { html } : {}) });
    },
  };
}

export function createMailer(env = process.env, { fetchImpl = globalThis.fetch } = {}) {
  if (env.BREVO_API_KEY) return brevoMailer(env, fetchImpl);
  return smtpMailer(env);
}
