// Sections of a document (PEER-32): store.js decides, this file checks the requests.
//   POST   /api/groups/:groupId/files/:fileId/sections/init   start the list (old tabs or one section)
//   POST   /api/groups/:groupId/files/:fileId/sections        { title, parentId? }
//   PATCH  /api/groups/:groupId/files/:fileId/sections/:id    { title?, status?, move?, ownerId?, editorIds? }
//   DELETE /api/groups/:groupId/files/:fileId/sections/:id
import express from 'express';
import { z } from 'zod';
import { MAX_SECTION_EDITORS, MAX_SECTION_TITLE, SECTION_ID, SECTION_STATUSES } from '../../../src/utils/sections.js';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { createSectionStore, SectionError } from './store.js';

const id = z.string().regex(SECTION_ID);
const uid = z.string().min(1).max(128);
const title = z
  .string()
  .transform((t) => t.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Give the section a title.').max(MAX_SECTION_TITLE));

export const createSectionBody = z.object({ title, parentId: id.nullable().optional() }).strict();

export const updateSectionBody = z
  .object({
    title: title.optional(),
    status: z.enum(SECTION_STATUSES).optional(),
    move: z.object({ parentId: id.nullable(), index: z.number().int().min(0).max(1000) }).strict().optional(),
    ownerId: uid.nullable().optional(),
    editorIds: z.array(uid).max(MAX_SECTION_EDITORS).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Say what to change.');

const params = z.object({ groupId: id, fileId: id, sectionId: id.optional() });

export function createSectionRouter({ getClients = getAdmin, makeStore = (db) => createSectionStore(db) } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const base = '/groups/:groupId/files/:fileId/sections';

  /** Parse the path (and body), call the store, and turn its refusals into answers. */
  const handle = (roles, schema, run, status = 200) => [
    requireAuth,
    requireRole(...roles),
    async (req, res, next) => {
      const where = params.safeParse(req.params);
      if (!where.success) return sendError(res, 404, 'SECTION_NOT_FOUND');
      let body = null;
      if (schema) {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(parsed.error));
        body = parsed.data;
      }
      try {
        const store = makeStore(getClients().db);
        return res.status(status).json(await run(store, req.user, where.data, body));
      } catch (err) {
        if (err instanceof SectionError) return sendError(res, err.status, err.code);
        return next(err);
      }
    },
  ];

  router.post(`${base}/init`, ...handle(['student', 'lecturer'], null, (store, user, p) => store.init(user, p.groupId, p.fileId)));
  router.post(
    base,
    ...handle(['student'], createSectionBody, (store, user, p, body) =>
      store.create(user, p.groupId, p.fileId, { title: body.title, parentId: body.parentId ?? null }), 201)
  );
  router.patch(
    `${base}/:sectionId`,
    ...handle(['student'], updateSectionBody, (store, user, p, body) => store.update(user, p.groupId, p.fileId, p.sectionId, body))
  );
  router.delete(`${base}/:sectionId`, ...handle(['student'], null, (store, user, p) => store.remove(user, p.groupId, p.fileId, p.sectionId)));
  return router;
}
