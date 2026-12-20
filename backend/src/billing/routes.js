// Billing routes for super admins (/api/billing/*) and college routes for college admins
// (/api/college/*). Every route needs a Firebase ID token and the role, checked here and not only
// in the UI; Firestore rules keep clients from writing any of this data themselves.
// A college admin only ever reaches their own college: its id comes from their token's claim.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createMailer } from './mailer.js';
import { testEmail } from '../email/templates.js';
import { siteOf } from '../email/layout.js';
import {
  accountEditBody,
  activityQuery,
  adjustWordsBody,
  aiPricingBody,
  monthParam,
  providerBilledBody,
  archiveBody,
  clearLegacyBody,
  collegeEditBody,
  deleteAccountBody,
  deleteOwnAccountBody,
  handOverBody,
  removeLecturerBody,
  appointBody,
  collegeBody,
  emailBody,
  idParam,
  invoicePaymentBody,
  pilotBody,
  planBody,
  reasonBody,
  registrationBody,
  removePilotBody,
  renewBody,
  seatsBody,
  settingsBody,
  studentInviteBody,
  studentBatchBody,
  subscriptionBody,
  suspendBody,
  topUpBody,
  usageQuery,
} from './schemas.js';
import { createBillingStore, StoreError } from './store.js';

const wrap = (fn) => (req, res, next) =>
  fn(req, res, next).catch((err) => {
    if (err instanceof StoreError) return sendError(res, err.status, err.code);
    return next(err);
  });

function parse(schema, value, res) {
  const out = schema.safeParse(value);
  if (!out.success) {
    sendError(res, 400, 'INVALID_BODY', zodDetails(out.error));
    return null;
  }
  return out.data;
}

/**
 * @param {{ getClients?: typeof getAdmin,
 *           makeStore?: (clients: { auth: any, db: any }) => ReturnType<typeof createBillingStore> }} deps
 */
export function createBillingRouter({ getClients = getAdmin, makeStore } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const mailer = createMailer();
  const build = makeStore ?? ((clients) => createBillingStore({ ...clients, mailer }));
  let cached = null;
  const store = () => {
    const clients = getClients();
    if (!clients) return null;
    if (!cached || cached.clients !== clients) cached = { clients, store: build(clients) };
    return cached.store;
  };

  // The signed-in admin with their display name for the audit log.
  const withActor = wrap(async (req, res, next) => {
    const s = store();
    if (!s) return sendError(res, 503, 'AUTH_UNAVAILABLE');
    req.store = s;
    const { db } = getClients();
    const profile = await db.collection('users').doc(req.user.uid).get();
    req.actor = { ...req.user, name: profile.exists ? profile.get('name') || req.user.email : req.user.email };
    return next();
  });

  const superAdmin = [requireAuth, requireRole('superAdmin'), withActor];
  const collegeAdmin = [
    requireAuth,
    requireRole('collegeAdmin'),
    (req, res, next) => (req.user.collegeId ? next() : sendError(res, 403, 'NO_COLLEGE')),
    withActor,
  ];

  const id = (req, res, name = 'id') => {
    const out = idParam.safeParse(req.params[name]);
    if (!out.success) {
      sendError(res, 404, 'NOT_FOUND');
      return null;
    }
    return out.data;
  };

  // ── super admin ────────────────────────────────────────────────────────────────────────
  // PEER-73: plans, semester subscriptions and the invoices that pay for them.
  const withId = (schema, run, status = 200) => wrap(async (req, res) => {
    const key = id(req, res);
    const body = key && parse(schema, req.body ?? {}, res);
    if (!body) return undefined;
    return res.status(status).json(await run(req.store, key, body, req.actor));
  });
  const withBody = (schema, run, status = 200) => wrap(async (req, res) => {
    const body = parse(schema, req.body ?? {}, res);
    if (!body) return undefined;
    return res.status(status).json(await run(req.store, body, req.actor));
  });
  const invoiceNo = (req, res) => {
    const value = String(req.params.no || '');
    if (/^PL-\d{4}-\d{4,6}$/.test(value)) return value;
    sendError(res, 404, 'NOT_FOUND');
    return null;
  };

  router.post('/billing/plans', superAdmin, withBody(planBody, (st, body, actor) => st.createPlan(body, actor), 201));
  router.put('/billing/plans/:id', superAdmin, withId(planBody, (st, planId, body, actor) => st.updatePlan(planId, body, actor)));
  router.post('/billing/plans/:id/archive', superAdmin, withId(archiveBody, (st, planId, body, actor) => st.archivePlan(planId, body.archived, actor)));
  router.delete('/billing/plans/:id', superAdmin, withId(z.object({}).passthrough(), (st, planId, _b, actor) => st.deletePlan(planId, actor)));

  router.post('/billing/subscriptions', superAdmin, withBody(subscriptionBody, (st, body, actor) => st.createSubscription(body, actor), 201));
  router.post('/billing/subscriptions/:id/renew', superAdmin, withId(renewBody, (st, subId, body, actor) => st.renewSubscription(subId, body, actor), 201));
  router.post('/billing/subscriptions/:id/top-up', superAdmin, withId(topUpBody, (st, subId, body, actor) => st.topUp(subId, body, actor), 201));
  router.post('/billing/subscriptions/:id/seats', superAdmin, withId(seatsBody, (st, subId, body, actor) => st.addSeats(subId, body, actor), 201));
  router.post('/billing/subscriptions/:id/suspend', superAdmin, withId(reasonBody, (st, subId, body, actor) => st.suspendSubscription(subId, body.reason, actor)));
  router.post('/billing/subscriptions/:id/resume', superAdmin, withId(reasonBody, (st, subId, body, actor) => st.resumeSubscription(subId, body.reason, actor)));
  router.post('/billing/subscriptions/:id/cancel', superAdmin, withId(reasonBody, (st, subId, body, actor) => st.cancelSubscription(subId, body.reason, actor)));

  // PEER-74: AI costs, reconciliation and word adjustments.
  router.post('/billing/subscriptions/:id/adjust', superAdmin, withId(adjustWordsBody, (st, subId, body, actor) => st.adjustWords(subId, body, actor)));
  router.put('/billing/ai-pricing', superAdmin, withBody(aiPricingBody, (st, body, actor) => st.saveAiPricing(body, actor)));
  router.put('/billing/ai-spend/:month/billed', superAdmin, wrap(async (req, res) => {
    const month = monthParam.safeParse(req.params.month);
    if (!month.success) return sendError(res, 404, 'NOT_FOUND');
    const body = parse(providerBilledBody, req.body ?? {}, res);
    return body ? res.json(await req.store.setProviderBilled(month.data, body, req.actor)) : undefined;
  }));
  // A lecturer's own AI-check words this semester (their institution comes from the token).
  router.get('/lecturer/ai-words', requireAuth, requireRole('lecturer'), withActor, wrap(async (req, res) => {
    if (!req.user.collegeId) return res.json({ subscription: null, words: 0, checks: 0, byCourse: [] });
    return res.json(await req.store.lecturerWords({ uid: req.user.uid, collegeId: req.user.collegeId }));
  }));

  router.post('/billing/invoices/:no/pay', superAdmin, wrap(async (req, res) => {
    const no = invoiceNo(req, res);
    const body = no && parse(invoicePaymentBody, req.body, res);
    return body ? res.json(await req.store.payInvoice(no, body, req.actor)) : undefined;
  }));
  router.post('/billing/invoices/:no/void', superAdmin, wrap(async (req, res) => {
    const no = invoiceNo(req, res);
    const body = no && parse(reasonBody, req.body, res);
    return body ? res.json(await req.store.voidInvoice(no, body.reason, req.actor)) : undefined;
  }));

  router.put('/billing/settings', superAdmin, wrap(async (req, res) => {
    const body = parse(settingsBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.saveSettings(body, req.actor));
  }));

  router.post('/billing/colleges', superAdmin, wrap(async (req, res) => {
    const body = parse(collegeBody, req.body, res);
    if (!body) return undefined;
    return res.status(201).json(await req.store.createCollege(body, req.actor));
  }));

  router.patch('/billing/colleges/:id', superAdmin, wrap(async (req, res) => {
    const collegeId = id(req, res);
    if (!collegeId) return undefined;
    const body = parse(collegeEditBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.updateCollege(collegeId, body, req.actor));
  }));

  router.post('/billing/colleges/:id/remove', superAdmin, wrap(async (req, res) => {
    const collegeId = id(req, res);
    if (!collegeId) return undefined;
    const body = parse(reasonBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.removeCollege(collegeId, body, req.actor));
  }));

  router.post('/billing/college-requests/:id/approve', superAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    return res.json(await req.store.approveRequest(uid, req.actor));
  }));

  router.post('/billing/college-requests/:id/reject', superAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    const body = uid && parse(reasonBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.rejectRequest(uid, body.reason, req.actor));
  }));

  router.post('/billing/colleges/:id/admins', superAdmin, wrap(async (req, res) => {
    const collegeId = id(req, res);
    const body = collegeId && parse(appointBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.appointCollegeAdmin(collegeId, body, req.actor));
  }));

  // Pilot testing (PEER-52): a free institution for testers, and everything under it gone at the end.
  router.get('/billing/pilots', superAdmin, wrap(async (req, res) => {
    res.json(await req.store.pilots());
  }));

  router.post('/billing/pilots', superAdmin, wrap(async (req, res) => {
    const body = parse(pilotBody, req.body, res);
    if (!body) return undefined;
    return res.status(201).json(await req.store.createPilot(body, req.actor));
  }));

  router.post('/billing/pilots/:id/remove', superAdmin, wrap(async (req, res) => {
    const collegeId = id(req, res);
    const body = collegeId && parse(removePilotBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.removePilot(collegeId, body, req.actor));
  }));

  // PEER-73: delete the billing records of the model before word pools (all were tests).
  router.post('/billing/legacy/clear', superAdmin, withBody(clearLegacyBody, (st, body, actor) => st.clearLegacy(body, actor)));

  router.post('/billing/users/:id/suspension', superAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    const body = uid && parse(suspendBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.setSuspended(uid, body, req.actor));
  }));

  // ── a free account asking to register its institution ───────────────────────────────────
  const limitRequests = limitPerUser({ max: 5, windowMs: 10 * 60_000 });
  router.post('/college-requests', requireAuth, requireRole('student'), limitRequests, withActor, wrap(async (req, res) => {
    const body = parse(registrationBody, req.body, res);
    if (!body) return undefined;
    return res.status(201).json(await req.store.requestCollege(req.user, body));
  }));

  // ── college admin (own college only) ───────────────────────────────────────────────────
  router.get('/college/overview', collegeAdmin, wrap(async (req, res) => {
    res.json(await req.store.overview(req.user.collegeId));
  }));

  router.get('/college/lecturers', collegeAdmin, wrap(async (req, res) => {
    res.json(await req.store.lecturers(req.user.collegeId));
  }));

  // ── accounts (PEER-35): edit a name, or delete an account for good, with a reason ──
  const editAccount = wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    const body = parse(accountEditBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.editAccount(uid, body, req.actor));
  });
  const deleteAccount = wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    const body = parse(deleteAccountBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.deleteAccount(uid, body, req.actor));
  });
  // PEER-42: a student or lecturer deletes their own account, after typing their password again.
  const RECENT_SIGN_IN_S = 5 * 60;
  router.post('/account/delete', requireAuth, requireRole('student', 'lecturer'), withActor, wrap(async (req, res) => {
    const body = parse(deleteOwnAccountBody, req.body, res);
    if (!body) return undefined;
    if (!req.user.authTime || Date.now() / 1000 - req.user.authTime > RECENT_SIGN_IN_S) return sendError(res, 401, 'RECENT_SIGN_IN_REQUIRED');
    return res.json(await req.store.deleteOwnAccount(req.user));
  }));

  router.post('/billing/users/:id/reset-two-step', superAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    const body = uid && parse(reasonBody, req.body, res);
    return body ? res.json(await req.store.resetTwoStep(uid, body, req.actor)) : undefined;
  }));
  router.patch('/billing/users/:id', superAdmin, editAccount);
  router.post('/billing/users/:id/delete', superAdmin, deleteAccount);
  router.patch('/college/lecturers/:id', collegeAdmin, editAccount);
  router.post('/college/lecturers/:id/delete', collegeAdmin, deleteAccount);

  router.post('/college/invites', collegeAdmin, wrap(async (req, res) => {
    const body = parse(emailBody, req.body, res);
    if (!body) return undefined;
    return res.status(201).json(await req.store.invite(req.user.collegeId, body.email, req.actor));
  }));

  // PEER-52: a pilot's admin adds students too. The store refuses for any other institution.
  router.get('/college/students', collegeAdmin, wrap(async (req, res) => {
    res.json(await req.store.students(req.user.collegeId));
  }));

  router.post('/college/student-invites', collegeAdmin, wrap(async (req, res) => {
    const body = parse(studentInviteBody, req.body, res);
    if (!body) return undefined;
    return res.status(201).json(await req.store.inviteStudent(req.user.collegeId, body, req.actor));
  }));

  // PEER-54: many at once, from a CSV file. Each one is added or refused on its own.
  router.post('/college/student-invites/batch', collegeAdmin, wrap(async (req, res) => {
    const body = parse(studentBatchBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.inviteStudents(req.user.collegeId, body.students, req.actor));
  }));

  // PEER-54: check the email settings by sending one to the super admin who asks.
  router.post('/billing/test-email', superAdmin, wrap(async (req, res) => {
    if (!mailer) return res.json({ sent: false, reason: 'NOT_CONFIGURED' });
    if (!req.user.email) return res.json({ sent: false, reason: 'NO_ADDRESS' });
    try {
      // PEER-66: the branded test email; the answer also says which sender was used.
      const mail = testEmail({ to: req.user.email, service: mailer.kind, sender: mailer.sender, site: siteOf(), timeZone: process.env.DEADLINE_TIMEZONE || 'Asia/Thimphu' });
      await mailer.send(req.user.email, mail.subject, mail.text, mail.html);
      return res.json({ sent: true, to: req.user.email, ...(mailer.sender ? { from: mailer.sender.email } : {}) });
    } catch (err) {
      // The SMTP server's own answer, without the password (nodemailer never puts it in a message).
      return res.json({ sent: false, reason: 'SEND_FAILED', detail: String(err?.message || err).slice(0, 300) });
    }
  }));

  router.delete('/college/students/:id', collegeAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    return res.json(await req.store.removeStudent(req.user.collegeId, uid, req.actor));
  }));

  router.post('/college/invites/:email/resend', collegeAdmin, wrap(async (req, res) => {
    const body = parse(emailBody, { email: req.params.email }, res);
    if (!body) return undefined;
    return res.json(await req.store.resendInvite(req.user.collegeId, body.email, req.actor));
  }));

  router.get('/college/classes', collegeAdmin, wrap(async (req, res) => {
    res.json(await req.store.classes(req.user.collegeId));
  }));

  router.get('/college/activity', collegeAdmin, wrap(async (req, res) => {
    const query = parse(activityQuery, req.query, res);
    if (!query) return undefined;
    return res.json(await req.store.activity(req.user.collegeId, query));
  }));

  router.delete('/college/invites/:email', collegeAdmin, wrap(async (req, res) => {
    const body = parse(emailBody, { email: req.params.email }, res);
    if (!body) return undefined;
    return res.json(await req.store.withdrawInvite(req.user.collegeId, body.email, req.actor));
  }));

  router.delete('/college/lecturers/:id', collegeAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    const body = parse(removeLecturerBody, req.body || {}, res);
    if (!body) return undefined;
    return res.json(await req.store.removeLecturer(req.user.collegeId, uid, req.actor, body));
  }));

  // PEER-41: classes and modules of someone who is no longer a lecturer here go to another one.
  router.post('/college/former-lecturers/:id/hand-over', collegeAdmin, wrap(async (req, res) => {
    const uid = id(req, res);
    if (!uid) return undefined;
    const body = parse(handOverBody, req.body, res);
    if (!body) return undefined;
    return res.json(await req.store.handOverFormer(req.user.collegeId, uid, body, req.actor));
  }));

  router.get('/college/courses', collegeAdmin, wrap(async (req, res) => {
    res.json(await req.store.courses(req.user.collegeId));
  }));

  router.get('/college/usage', collegeAdmin, wrap(async (req, res) => {
    const query = parse(usageQuery, req.query, res);
    if (!query) return undefined;
    const { from = query.month, to = query.month } = query;
    return res.json(await req.store.usage(req.user.collegeId, { from, to }));
  }));

  return router;
}
