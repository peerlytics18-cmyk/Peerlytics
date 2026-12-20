// PEER-67: the password-reset and verify-your-email messages, sent by us in the Peerlytics design.
// Firebase still makes the one-time link (Admin SDK generatePasswordResetLink /
// generateEmailVerificationLink), so the link, its expiry and the /reset-password page are exactly
// as before; only the email around it is ours (email/templates.js), sent through the mailer.
//
// Each route answers { handled }. handled:false means "we did not send it": no mailer, or the
// mailer failed. The browser then asks Firebase to send its own plain email, so neither can stop
// working because of email setup.
//
// POST /api/auth/password-reset is the only route besides /health without a sign-in: someone who
// forgot their password can't sign in. It never says whether an account exists (an unknown
// address gets the same handled:true), and it is limited per address and per IP.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from './errors.js';
import { createRequireAuth } from './middleware.js';
import { getAdmin } from './firebaseAdmin.js';
import { createMailer } from '../billing/mailer.js';
import { siteOf } from '../email/layout.js';
import { passwordReset, verifyEmail } from '../email/templates.js';

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export const resetBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  continueUrl: z.string().url().max(500).optional(),
}).strict();

export const verifyBody = z.object({ continueUrl: z.string().url().max(500).optional() }).strict();

// Firebase refuses a continue address outside its authorized domains; then send without one.
const CONTINUE_ERRORS = new Set(['auth/unauthorized-continue-uri', 'auth/invalid-continue-uri']);

/** The sites a link may return to: APP_URL and every CORS_ORIGIN. */
export function allowedOrigins(env = process.env) {
  return [env.APP_URL, ...String(env.CORS_ORIGIN || '').split(',')]
    .map((value) => {
      try { return new URL(String(value || '').trim()).origin; } catch { return null; }
    })
    .filter((origin) => origin && /^https?:/.test(origin));
}

/** continueUrl only when it is on our own site, so nobody can make our email point elsewhere. */
export function ownContinueUrl(url, env = process.env) {
  if (!url) return undefined;
  try {
    return allowedOrigins(env).includes(new URL(url).origin) ? url : undefined;
  } catch {
    return undefined;
  }
}

/** At most `max` uses of each key in each window, in memory. */
export function counter({ max, windowMs, now = Date.now }) {
  const seen = new Map();
  return (key) => {
    const at = now();
    for (const [k, t] of seen) if (at - t.start >= windowMs) seen.delete(k);
    const t = seen.get(key) ?? { start: at, count: 0 };
    seen.set(key, t);
    t.count += 1;
    return t.count <= max ? 0 : Math.ceil((t.start + windowMs - at) / 1000);
  };
}

async function makeLink(make, email, continueUrl) {
  try {
    return await make(email, continueUrl ? { url: continueUrl } : undefined);
  } catch (err) {
    if (continueUrl && CONTINUE_ERRORS.has(err?.code)) return make(email);
    throw err;
  }
}

/**
 * @param {{ getClients?: typeof getAdmin, mailer?: ReturnType<typeof createMailer>,
 *           env?: NodeJS.ProcessEnv, now?: () => number, log?: Pick<Console, 'warn'> }} deps
 */
export function createEmailLinkRouter({ getClients = getAdmin, mailer = createMailer(), env = process.env, now = Date.now, log = console } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const site = siteOf(env);
  const perIp = counter({ max: 10, windowMs: 15 * 60_000, now });
  const perAddress = counter({ max: 3, windowMs: 60 * 60_000, now });
  const perUser = counter({ max: 5, windowMs: 15 * 60_000, now });

  const send = async (to, mail) => {
    try {
      await mailer.send(to, mail.subject, mail.text, mail.html);
      return true;
    } catch (err) {
      log.warn?.('[auth-email] sending failed, the browser uses Firebase instead:', err?.message || err);
      return false;
    }
  };

  router.post('/auth/password-reset', wrap(async (req, res) => {
    const wait = perIp(req.ip || 'unknown');
    if (wait) {
      res.set('Retry-After', String(wait));
      return sendError(res, 429, 'TOO_MANY_TRIES');
    }
    const body = resetBody.safeParse(req.body ?? {});
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const auth = getClients()?.auth;
    if (!mailer || !auth) return res.json({ handled: false });
    const { email } = body.data;
    // Asked too often for this address: say it went, send nothing (and no Firebase fallback).
    if (perAddress(email)) return res.json({ handled: true });
    let link;
    try {
      link = await makeLink((...a) => auth.generatePasswordResetLink(...a), email, ownContinueUrl(body.data.continueUrl, env));
    } catch (err) {
      // Same answer for an unknown address as for a known one.
      if (err?.code === 'auth/user-not-found' || err?.code === 'auth/email-not-found') return res.json({ handled: true });
      log.warn?.('[auth-email] reset link failed:', err?.code || err?.message || err);
      return res.json({ handled: false });
    }
    return res.json({ handled: await send(email, passwordReset({ email, link, site })) });
  }));

  router.post('/auth/send-verification', requireAuth, wrap(async (req, res) => {
    const body = verifyBody.safeParse(req.body ?? {});
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const { email, emailVerified, uid } = req.user;
    if (!email) return sendError(res, 400, 'NO_EMAIL');
    if (emailVerified) return res.json({ handled: true, alreadyVerified: true });
    const wait = perUser(uid);
    if (wait) {
      res.set('Retry-After', String(wait));
      return sendError(res, 429, 'TOO_MANY_TRIES');
    }
    const auth = getClients()?.auth;
    if (!mailer || !auth) return res.json({ handled: false });
    let link;
    try {
      link = await makeLink((...a) => auth.generateEmailVerificationLink(...a), email, ownContinueUrl(body.data.continueUrl, env));
    } catch (err) {
      log.warn?.('[auth-email] verification link failed:', err?.code || err?.message || err);
      return res.json({ handled: false });
    }
    return res.json({ handled: await send(email, verifyEmail({ email, link, site })) });
  }));

  return router;
}
