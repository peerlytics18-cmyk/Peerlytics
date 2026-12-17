// Comments between students (PEER-50): store.js decides, this file checks the requests.
//   POST   /api/groups/:groupId/files/:fileId/comments       { quote, sectionId?, text, mentions? } or { parentId, text, mentions? }
//   PATCH  /api/groups/:groupId/files/:fileId/comments/:id   { text } or { resolved }
//   DELETE /api/groups/:groupId/files/:fileId/comments/:id
import express from 'express';
import { z } from 'zod';
import { MAX_COMMENT, MAX_MENTIONS } from '../../../src/utils/comments.js';
import { SECTION_ID } from '../../../src/utils/sections.js';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { CommentError, createCommentStore } from './store.js';

const id = z.string().regex(SECTION_ID);
const text = z.string().trim().min(1, 'Write something first.').max(MAX_COMMENT);
const quote = z
  .object({ exact: z.string().min(1).max(1000), prefix: z.string().max(64), suffix: z.string().max(64) })
  .strict();

export const createCommentBody = z
  .object({
    parentId: id.optional(),
    sectionId: id.nullable().optional(),
    quote: quote.optional(),
    text,
    mentions: z.array(z.string().min(1).max(128)).max(MAX_MENTIONS).optional(),
  })
  .strict()
  .refine((b) => Boolean(b.parentId) !== Boolean(b.quote), 'A comment is on some words, or answers another comment.')
  .refine((b) => !(b.parentId && b.sectionId), 'A reply is where its comment is.');

export const updateCommentBody = z
  .object({ text: text.optional(), resolved: z.boolean().optional() })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Say what to change.');

const params = z.object({ groupId: id, fileId: id, commentId: id.optional() });

export function createCommentRouter({ getClients = getAdmin, makeStore = (db) => createCommentStore(db), limit = limitPerUser({ max: 60, windowMs: 60_000 }) } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const base = '/groups/:groupId/files/:fileId/comments';

  const handle = (schema, run, status = 200) => [
    requireAuth,
    requireRole('student'),
    limit,
    async (req, res, next) => {
      const where = params.safeParse(req.params);
      if (!where.success) return sendError(res, 404, 'COMMENT_NOT_FOUND');
      let body = null;
      if (schema) {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(parsed.error));
        body = parsed.data;
      }
      try {
        return res.status(status).json(await run(makeStore(getClients().db), req.user, where.data, body));
      } catch (err) {
        if (err instanceof CommentError) return sendError(res, err.status, err.code);
        return next(err);
      }
    },
  ];

  router.post(base, ...handle(createCommentBody, (store, user, p, body) => store.create(user, p.groupId, p.fileId, body), 201));
  router.patch(`${base}/:commentId`, ...handle(updateCommentBody, (store, user, p, body) => store.update(user, p.groupId, p.fileId, p.commentId, body)));
  router.delete(`${base}/:commentId`, ...handle(null, (store, user, p) => store.remove(user, p.groupId, p.fileId, p.commentId)));
  return router;
}
