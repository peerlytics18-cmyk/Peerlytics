// PEER-45: people change their own name, at most once in 30 days, whatever their role. Clients
// can't write users/{uid}.name or nameChangedAt (firestore.rules), so the limit holds here.
// Settings can also send yourself a test notification, which goes the same way as a real one.
// An admin who corrects someone's name (billing/store.js editAccount) does not use it up.
import express from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { inbox, notice } from '../notifications/notice.js';
import { exportAccount } from './export.js';
import { nextNameChange } from '../../../src/utils/nameChange.js';
import { cleanName, MAX_NAME } from '../../../src/utils/ownership.js';

const nameBody = z.object({ name: z.string().max(400) }).strict();
const emptyBody = z.object({}).strict();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export function createAccountRouter({ getClients = getAdmin, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);

  router.patch(
    '/account/name',
    requireAuth,
    requireRole('student', 'lecturer', 'collegeAdmin', 'superAdmin'),
    limitPerUser({ max: 10, windowMs: 60_000 }),
    wrap(async (req, res) => {
      const body = nameBody.safeParse(req.body);
      if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
      const name = cleanName(body.data.name);
      if (!name) return sendError(res, 400, 'INVALID_BODY', [{ path: 'name', message: `Use 1 to ${MAX_NAME} characters.` }]);

      const { auth, db } = getClients();
      const { uid, role, collegeId } = req.user;
      const ref = db.collection('users').doc(uid);
      const seat = role === 'lecturer' && collegeId ? db.collection('colleges').doc(collegeId).collection('seats').doc(uid) : null;
      const at = now();
      const out = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { code: 'USER_NOT_FOUND', status: 404 };
        const seatSnap = seat ? await tx.get(seat) : null;
        if (snap.get('name') === name) return { code: 'NAME_UNCHANGED', status: 409 };
        if (nextNameChange(snap.get('nameChangedAt'), at)) return { code: 'NAME_TOO_SOON', status: 409 };
        tx.set(ref, { name, nameChangedAt: Timestamp.fromMillis(at) }, { merge: true });
        if (seatSnap?.exists) tx.set(seat, { name }, { merge: true });
        return null;
      });
      if (out) return sendError(res, out.status, out.code);
      // The app reads the name from the profile; this copy is only for Firebase's own emails.
      await auth.updateUser(uid, { displayName: name }).catch((err) => console.warn('[account] display name:', err?.code || err?.message));
      return res.json({ name, nextChangeAt: nextNameChange(at, at) });
    })
  );

  // Only ever to your own inbox, with fixed words; the push relay (notifications/push.js) copies it.
  router.post(
    '/account/test-notification',
    requireAuth,
    requireRole('student', 'lecturer', 'collegeAdmin', 'superAdmin'),
    limitPerUser({ max: 3, windowMs: 60_000 }),
    wrap(async (req, res) => {
      await inbox(getClients().db, req.user.uid).doc().set(notice({ type: 'info', message: 'This is a test notification. Notifications reach you here.' }));
      return res.status(201).json({ sent: true });
    })
  );

  // PEER-60: everything held about you, as JSON (account/export.js). Your own data only.
  router.get(
    '/account/export',
    requireAuth,
    requireRole('student', 'lecturer', 'collegeAdmin', 'superAdmin'),
    limitPerUser({ max: 3, windowMs: 60_000 }),
    wrap(async (req, res) => {
      const data = await exportAccount(getClients().db, req.user.uid, { now });
      res.set('Cache-Control', 'no-store');
      return res.json(data);
    })
  );

  // PEER-60: sign out on every device. The server refuses the old sign-ins straight away
  // (verifyIdToken checks revocation); Firestore in another open tab stops within an hour.
  router.post(
    '/account/sign-out-everywhere',
    requireAuth,
    requireRole('student', 'lecturer', 'collegeAdmin', 'superAdmin'),
    limitPerUser({ max: 3, windowMs: 60_000 }),
    wrap(async (req, res) => {
      const body = emptyBody.safeParse(req.body ?? {});
      if (!body.success) return sendError(res, 400, 'INVALID_BODY', zodDetails(body.error));
      await getClients().auth.revokeRefreshTokens(req.user.uid);
      return res.json({ signedOut: true });
    })
  );

  return router;
}
