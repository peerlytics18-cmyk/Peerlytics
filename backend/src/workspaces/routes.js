// POST /api/workspaces: a student or lecturer makes a workspace of their own.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { clearPersonalWorkspaceDeadline, createWorkspace, WorkspaceError } from './store.js';

export const workspaceBody = z
  .object({
    name: z.string().trim().min(1, 'Give the workspace a name.').max(120),
    deadline: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

export function createWorkspaceRouter({ getClients = getAdmin, create = createWorkspace } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  router.post('/workspaces', requireAuth, requireRole('student', 'lecturer'), async (req, res, next) => {
    const body = workspaceBody.safeParse(req.body);
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    try {
      const { db } = getClients();
      return res.status(201).json(await create({ db, user: req.user, name: body.data.name, deadline: body.data.deadline ?? null }));
    } catch (err) {
      if (err instanceof WorkspaceError) return sendError(res, err.status, err.code);
      return next(err);
    }
  });
  router.post('/workspaces/:id/clear-personal-deadline', requireAuth, requireRole('student', 'lecturer'), async (req, res, next) => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id)) return sendError(res, 404, 'WORKSPACE_NOT_FOUND');
    try {
      const { db } = getClients();
      return res.json(await clearPersonalWorkspaceDeadline({ db, user: req.user, workspaceId: req.params.id }));
    } catch (err) {
      if (err instanceof WorkspaceError) return sendError(res, err.status, err.code);
      return next(err);
    }
  });
  return router;
}
