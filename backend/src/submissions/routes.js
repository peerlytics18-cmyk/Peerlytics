// POST /api/groups/:id/submission: a student hands in their group's work.
// POST /api/groups/:id/ai-check: a student uses one document's paid check. It never hands in.
// POST /api/groups/:id/recheck: the lecturer has it checked once more.
// The text is never taken from the request: the server reads the live documents, or what is
// saved in the workspace for files that never used live editing (write.js).
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { createSubmissionStore, SubmissionError } from './store.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
export const submissionBody = z
  .object({
    type: z.enum(['file', 'folder']),
    id,
    // Sent by pages loaded before PEER-34; ignored, the sections are read on the server.
    tabs: z.unknown().optional(),
  })
  .strict();
export const checkOnlyBody = z.object({ fileId: id }).strict();
export const recheckBody = z.object({ reportId: id }).strict();

export function createSubmissionRouter({ getClients = getAdmin, createStore = createSubmissionStore, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const limit = limitPerUser({ max: 10, windowMs: 60_000, now });

  const handle = (schema, run) => async (req, res, next) => {
    const groupId = id.safeParse(req.params.groupId);
    const body = schema.safeParse(req.body);
    if (!groupId.success) return sendError(res, 404, 'GROUP_NOT_FOUND');
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    try {
      const { db } = getClients();
      const { uid, email } = req.user;
      const profile = await db.collection('users').doc(uid).get();
      const user = {
        uid,
        name: (profile.exists && profile.get('name')) || email?.split('@')[0] || 'User',
        classSection: (profile.exists && profile.get('classSection')) || '',
      };
      return res.json(await run(createStore(db, { now }), user, groupId.data, body.data));
    } catch (err) {
      return err instanceof SubmissionError ? sendError(res, err.status, err.code) : next(err);
    }
  };

  router.post('/groups/:groupId/submission', requireAuth, requireRole('student'), limit,
    handle(submissionBody, (store, user, groupId, body) => store.submit(user, groupId, body)));
  router.post('/groups/:groupId/ai-check', requireAuth, requireRole('student'), limit,
    handle(checkOnlyBody, (store, user, groupId, body) => store.checkOnly(user, groupId, body)));
  router.post('/groups/:groupId/recheck', requireAuth, requireRole('lecturer'), limit,
    handle(recheckBody, (store, user, groupId, body) => store.recheck(user, groupId, body.reportId)));
  return router;
}
