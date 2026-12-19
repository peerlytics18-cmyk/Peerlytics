// PEER-59: POST /api/groups/:groupId/release-grades, POST /api/assignments/:id/release-grades and
// GET /api/assignments/:id/overview. Lecturers only; store.js checks they teach it or that the
// work was handed in to them.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { emptyBody } from '../auth/roles.js';
import { GradesError, createGradesStore } from './store.js';

const groupIdParam = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const assignmentIdParam = z.string().uuid();

export function createGradesRouter({ getClients = getAdmin, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const lecturer = [requireAuth, requireRole('lecturer')];

  const run = (fn) => async (req, res, next) => {
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const profile = await db.collection('users').doc(req.user.uid).get();
      const actor = { uid: req.user.uid, name: (profile.exists && profile.get('name')) || req.user.email };
      return res.json(await fn(createGradesStore(db, { now }), actor, req));
    } catch (err) {
      if (err instanceof GradesError) return sendError(res, err.status, err.code);
      return next(err);
    }
  };
  const param = (schema, value) => {
    const out = schema.safeParse(value);
    if (!out.success) throw new GradesError(404, 'NOT_FOUND');
    return out.data;
  };
  const noBody = (req, res, next) => {
    const out = emptyBody.safeParse(req.body ?? {});
    return out.success ? next() : sendError(res, 400, 'INVALID_BODY', zodDetails(out.error));
  };

  router.post('/groups/:groupId/release-grades', ...lecturer, noBody, run((s, actor, req) => s.releaseGroup(actor, param(groupIdParam, req.params.groupId))));
  router.post('/assignments/:id/release-grades', ...lecturer, noBody, run((s, actor, req) => s.releaseAssignment(actor, param(assignmentIdParam, req.params.id))));
  router.get('/assignments/:id/overview', ...lecturer, run((s, actor, req) => s.overview(actor, param(assignmentIdParam, req.params.id))));
  return router;
}
