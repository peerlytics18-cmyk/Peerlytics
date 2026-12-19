// Email for invitations, reminders, the weekly lecturer email and the test email.
//
// PEER-63: two ways to send.
//  - BREVO_API_KEY set: Brevo's HTTPS API (api.brevo.com). Use this on hosts that block email
//    ports, such as Render's free plan. The sender (SMTP_FROM, else BREVO_SENDER or SMTP_USER)
//    must be a sender verified in Brevo.
//  - Otherwise SMTP with SMTP_USER/SMTP_PASS (Gmail by default).
// Returns null when neither is set: the invite or reminder is still recorded, just not emailed.
import nodemailer from 'nodemailer';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** "Peerlytics <a@b.c>" or "a@b.c" -> { name, email }. */
export function parseSender(value) {
  const text = String(value || '').trim();
  const m = /^(.*)<([^<>\s]+@[^<>\s]+)>$/.exec(text);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, '') || 'Peerlytics', email: m[2] };
  return /^[^\s@]+@[^\s@]+$/.test(text) ? { name: 'Peerlytics', email: text } : null;
}

function brevoMailer(env, fetchImpl) {
  const sender = parseSender(env.SMTP_FROM) || parseSender(env.BREVO_SENDER) || parseSender(env.SMTP_USER);
  if (!sender) return null;
  return {
    kind: 'brevo',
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
  const from = env.SMTP_FROM || user;
  return {
    kind: 'smtp',
    async send(to, subject, text, html) {
      await transporter.sendMail({ from, to, subject, text, ...(html ? { html } : {}) });
    },
  };
}

export function createMailer(env = process.env, { fetchImpl = globalThis.fetch } = {}) {
  if (env.BREVO_API_KEY) return brevoMailer(env, fetchImpl);
  return smtpMailer(env);
}
