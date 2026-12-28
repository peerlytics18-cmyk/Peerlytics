// POST /api/workspaces: a student or lecturer makes a workspace of their own.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { createWorkspace, WorkspaceError } from './store.js';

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
  return router;
}
