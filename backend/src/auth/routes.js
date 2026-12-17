// /api/auth/me, /setup, /accept-invite and /api/admin/users/:uid/role (docs/auth-contract.md section 5).
import { randomUUID } from 'node:crypto';
import express from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { sendError, zodDetails } from './errors.js';
import { createRequireAuth, requireRole } from './middleware.js';
import { adminSetRoleBody, applyRole, claimsToRole, emptyBody, uidParam } from './roles.js';
import { getAdmin } from './firebaseAdmin.js';
import { SetupError, acceptInvite, findInvite, setupAccount } from './accountSetup.js';
import { collegeIdsOf } from '../billing/auditColleges.js';
import { findSuccessor, handOverWrites, needsSuccessor, teachingCounts, teachingOf } from '../billing/handOver.js';

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

/** `getClients()` returns { auth, db } from firebase-admin, or null when not configured. */
export function createAuthRouter({ getClients = getAdmin } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);

  router.get('/auth/me', requireAuth, wrap(async (req, res) => {
    const { uid, email, role, collegeId } = req.user;
    // Admins can't be invited as lecturers, so don't look.
    const invitable = role === null || role === 'student' || role === 'lecturer';
    const invite = invitable ? await findInvite(getClients().db, req.user) : null;
    res.json({ uid, email, role, collegeId, invite: invite && { collegeName: invite.collegeName, role: invite.role } });
  }));

  // Both take an empty body: what an account becomes is decided here, never by the caller.
  const become = (action) => wrap(async (req, res) => {
    const body = emptyBody.safeParse(req.body ?? {});
    if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
    try {
      const out = await action({ ...getClients(), user: req.user });
      return res.json({ role: out.role, collegeId: out.collegeId, collegeName: out.collegeName ?? null });
    } catch (err) {
      if (err instanceof SetupError) return sendError(res, err.status, err.code);
      throw err;
    }
  });
  router.post('/auth/setup', requireAuth, become(setupAccount));
  router.post('/auth/accept-invite', requireAuth, become(acceptInvite));


  router.post(
    '/admin/users/:uid/role',
    requireAuth,
    requireRole('superAdmin'),
    wrap(async (req, res) => {
      const target = uidParam.safeParse(req.params.uid);
      const parsed = adminSetRoleBody.safeParse(req.body);
      if (!target.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(target.error));
      if (!parsed.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(parsed.error));
      const uid = target.data;
      const { role, reason = '' } = parsed.data;
      const collegeId = parsed.data.collegeId ?? null;

      if (uid === req.user.uid) return sendError(res, 403, 'CANNOT_CHANGE_OWN_ROLE');
      // superAdmins are made and unmade with backend/src/auth/set-role.js, never from the app.
      if (role === 'superAdmin') return sendError(res, 403, 'SUPERADMIN_LOCKED');

      const { auth, db } = getClients();
      let record;
      try {
        record = await auth.getUser(uid);
      } catch (err) {
        if (err?.code === 'auth/user-not-found') return sendError(res, 404, 'USER_NOT_FOUND');
        throw err;
      }

      const { role: previous, collegeId: previousCollege } = claimsToRole(record.customClaims);
      if (previous === 'superAdmin') return sendError(res, 403, 'SUPERADMIN_LOCKED');
      if (collegeId && !(await db.collection('colleges').doc(collegeId).get()).exists) return sendError(res, 404, 'COLLEGE_NOT_FOUND');
      const leaves = previous === 'lecturer' && previousCollege && (role !== 'lecturer' || collegeId !== previousCollege);
      // PEER-41: a lecturer who stops teaching at that college hands over their classes and
      // modules first, as when they are deleted or removed (billing/handOver.js).
      let handedOver = null;
      if (leaves) {
        const [teaching, successor] = await Promise.all([
          teachingOf(db, uid, { collegeId: previousCollege }),
          findSuccessor(db, uid, parsed.data.successorId, previousCollege),
        ]);
        if (successor === false) return sendError(res, 400, 'SUCCESSOR_INVALID');
        if (!successor && needsSuccessor(uid, teaching)) return sendError(res, 409, 'HAND_OVER_REQUIRED');
        const writes = handOverWrites(uid, successor, teaching);
        for (let i = 0; i < writes.length; i += 450) {
          const batch = db.batch();
          writes.slice(i, i + 450).forEach((write) => write(batch));
          await batch.commit();
        }
        if (successor) handedOver = { handedTo: successor.uid, handedToName: successor.name, ...teachingCounts(teaching) };
      }
      await applyRole({ auth, db, uid, role, collegeId, revoke: true });
      // A lecturer who is no longer one at that college gives their seat back, so the college
      // admin's seat count is right and the place can go to someone else.
      if (leaves) {
        await db.collection('colleges').doc(previousCollege).collection('seats').doc(uid).delete();
      }
      // Write-once audit entry (firestore.rules: clients can read it as superAdmin, never write).
      const actor = await db.collection('users').doc(req.user.uid).get();
      await db
        .collection('auditLog')
        .doc(randomUUID())
        .set({
          at: FieldValue.serverTimestamp(),
          actorUid: req.user.uid,
          actorName: (actor.exists && actor.get('name')) || req.user.email || req.user.uid,
          action: 'Role changed',
          target: record.email || uid,
          reason,
          details: { uid, from: previous ?? null, to: role, collegeId, ...(previousCollege && previousCollege !== collegeId ? { fromCollegeId: previousCollege } : {}), ...(handedOver || {}) },
          collegeIds: collegeIdsOf(collegeId, previousCollege), // PEER-36: both institutions see it
        });
      return res.json({ uid, role, collegeId });
    })
  );

  return router;
}
