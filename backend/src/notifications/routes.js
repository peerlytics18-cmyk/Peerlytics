// POST /api/groups/:groupId/find-person { email, role }: PEER-53, the account to add to a workspace.
// Profiles are no longer readable by every signed-in user (firestore.rules), so a member asks the
// server, which answers only with the uid and name, and only to someone in that workspace.
// POST /api/groups/:groupId/invite-notice { uid }: tell someone they were added to a workspace
// (PEER-38). Members still add people in the browser (firestore.rules), but only the server writes
// notifications, so it checks both people are in the workspace before it writes one.
import express from 'express';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { inbox, notice } from './notice.js';

export const INVITE_LIMIT = { max: 20, windowMs: 60_000 };
const groupIdParam = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const findPersonBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(['student', 'lecturer']),
}).strict();
export const inviteNoticeBody = z.object({ uid: z.string().min(1).max(128).refine((v) => !v.includes('/')) }).strict();
export const feedbackNoticeBody = z.object({ fileId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).strict();

const inGroup = (g, uid) => (g.memberIds || []).includes(uid) || (g.lecturerIds || []).includes(uid);

export function createNotificationRouter({ getClients = getAdmin, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const limit = limitPerUser({ ...INVITE_LIMIT, now });

  router.post('/groups/:groupId/find-person', requireAuth, requireRole('student', 'lecturer'), limit, async (req, res, next) => {
    const groupId = groupIdParam.safeParse(req.params.groupId);
    const body = findPersonBody.safeParse(req.body);
    if (!groupId.success) return sendError(res, 404, 'NOT_FOUND');
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const group = await db.collection('groups').doc(groupId.data).get();
      if (!group.exists || !inGroup(group.data(), req.user.uid)) return sendError(res, 404, 'NOT_FOUND');
      const found = await db.collection('users').where('email', '==', body.data.email).limit(1).get();
      const person = found.docs[0];
      if (!person) return sendError(res, 404, 'NO_ACCOUNT');
      const role = person.get('role') || 'student';
      if (body.data.role === 'lecturer' && role !== 'lecturer') return sendError(res, 409, 'NOT_A_LECTURER');
      if (body.data.role === 'student' && role !== 'student') return sendError(res, 409, 'NOT_STUDENT_ACCOUNT');
      return res.json({ uid: person.id, name: person.get('name') || body.data.email });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/groups/:groupId/invite-notice', requireAuth, requireRole('student', 'lecturer'), limit, async (req, res, next) => {
    const groupId = groupIdParam.safeParse(req.params.groupId);
    const body = inviteNoticeBody.safeParse(req.body);
    if (!groupId.success) return sendError(res, 404, 'NOT_FOUND');
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const [group, me] = await Promise.all([
        db.collection('groups').doc(groupId.data).get(),
        db.collection('users').doc(req.user.uid).get(),
      ]);
      // The same answer whether the workspace is missing or not theirs, so ids can't be probed.
      if (!group.exists || !inGroup(group.data(), req.user.uid)) return sendError(res, 404, 'NOT_FOUND');
      const target = body.data.uid;
      if (target === req.user.uid || !inGroup(group.data(), target)) return sendError(res, 409, 'NOT_A_MEMBER');
      const name = group.get('name') || 'a workspace';
      const actor = { uid: req.user.uid, name: (me.exists && me.get('name')) || req.user.email };
      // One per person and workspace: asking again does not stack up.
      await inbox(db, target).doc(`invite_${groupId.data}`).set(notice({
        type: 'invite',
        message: `added you to "${name}".`,
        actor,
        link: { view: 'workspace', groupId: groupId.data },
      }));
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // PEER-57: a lecturer who commented on handed-in work tells the group. The lecturer writes the
  // comment in the browser (firestore.rules); the server checks that one of theirs is on that file
  // before it writes one notification per student, one per file, so more comments don't stack up.
  router.post('/groups/:groupId/feedback-notice', requireAuth, requireRole('lecturer'), limit, async (req, res, next) => {
    const groupId = groupIdParam.safeParse(req.params.groupId);
    const body = feedbackNoticeBody.safeParse(req.body);
    if (!groupId.success) return sendError(res, 404, 'NOT_FOUND');
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    const db = getClients()?.db;
    if (!db) return sendError(res, 503, 'DATABASE_UNAVAILABLE');
    try {
      const groupRef = db.collection('groups').doc(groupId.data);
      const [group, me, mine] = await Promise.all([
        groupRef.get(),
        db.collection('users').doc(req.user.uid).get(),
        groupRef.collection('feedback').where('lecturerId', '==', req.user.uid).where('fileId', '==', body.data.fileId).limit(1).get(),
      ]);
      const g = group.exists ? group.data() : {};
      const unlocked = (g.lecturerIds || []).includes(req.user.uid) && (g.submittedToLecturers || []).includes(req.user.uid);
      if (!unlocked) return sendError(res, 404, 'NOT_FOUND');
      if (mine.empty) return sendError(res, 409, 'NO_FEEDBACK');
      const actor = { uid: req.user.uid, name: (me.exists && me.get('name')) || req.user.email };
      const batch = db.batch();
      for (const uid of g.memberIds || []) {
        batch.set(inbox(db, uid).doc(`feedback_${groupId.data}_${body.data.fileId}`), notice({
          type: 'comment',
          message: `commented on your handed-in work in "${g.name || 'a workspace'}".`,
          actor,
          link: { view: 'workspace', groupId: groupId.data, fileId: body.data.fileId },
        }));
      }
      await batch.commit();
      return res.json({ ok: true, told: (g.memberIds || []).length });
    } catch (err) {
      return next(err);
    }
  });
  return router;
}
