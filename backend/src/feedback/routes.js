// PEER-54: feedback from people trying Peerlytics, read by the super admins.
//   POST  /api/feedback                 { kind, message, page }  anyone signed in, 5 an hour
//   PATCH /api/billing/feedback/:id     { status }                super admin: new / done
// Nobody else reads feedback (firestore.rules), and it goes with the account or the pilot that
// sent it (billing/store.js removeAccount, billing/pilots.js removePilot).
import express from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';

export const FEEDBACK_LIMIT = { max: 5, windowMs: 60 * 60_000 };
export const FEEDBACK_KINDS = ['problem', 'idea', 'other'];

export const feedbackBody = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  message: z.string().trim().min(5).max(2000),
  // Where they were in the app, as the address path (no host, no query: it can hold ids only).
  page: z.string().max(200).regex(/^\/[A-Za-z0-9/_-]*$/).optional(),
}).strict();
export const feedbackStatusBody = z.object({ status: z.enum(['new', 'done']) }).strict();
const idParam = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

/** Delete every feedback document matching a query (account or pilot removal). */
export async function deleteFeedback(db, field, value) {
  const { docs } = await db.collection('feedback').where(field, '==', value).get();
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return docs.length;
}

export function createFeedbackRouter({ getClients = getAdmin, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const limit = limitPerUser({ ...FEEDBACK_LIMIT, now });
  const anyRole = requireRole('student', 'lecturer', 'collegeAdmin', 'superAdmin');

  router.post('/feedback', requireAuth, anyRole, limit, async (req, res, next) => {
    const body = feedbackBody.safeParse(req.body);
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const profile = await db.collection('users').doc(req.user.uid).get();
      const collegeId = req.user.collegeId || (profile.exists && profile.get('collegeId')) || null;
      const college = collegeId ? await db.collection('colleges').doc(collegeId).get() : null;
      const ref = db.collection('feedback').doc();
      await ref.set({
        kind: body.data.kind,
        message: body.data.message,
        page: body.data.page || null,
        uid: req.user.uid,
        name: (profile.exists && profile.get('name')) || null,
        email: req.user.email || null,
        role: req.user.role || null,
        collegeId,
        collegeName: (college?.exists && college.get('name')) || null,
        pilot: Boolean(college?.exists && college.get('pilot') === true),
        status: 'new',
        createdAt: FieldValue.serverTimestamp(),
      });
      return res.status(201).json({ id: ref.id });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/billing/feedback/:id', requireAuth, requireRole('superAdmin'), async (req, res, next) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return sendError(res, 404, 'NOT_FOUND');
    const body = feedbackStatusBody.safeParse(req.body);
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const ref = db.collection('feedback').doc(id.data);
      if (!(await ref.get()).exists) return sendError(res, 404, 'NOT_FOUND');
      await ref.update({ status: body.data.status, handledBy: req.user.uid, handledAt: FieldValue.serverTimestamp() });
      return res.json({ id: id.data, status: body.data.status });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
