// Roles, claim shape and the one place that writes them. See docs/auth-contract.md.
import { z } from 'zod';

export const ROLES = ['superAdmin', 'collegeAdmin', 'lecturer', 'student'];

// Nobody picks a role, so the sign-up routes accept no fields at all (accountSetup.js).
export const emptyBody = z.object({}).strict();

export const adminSetRoleBody = z
  .object({
    role: z.enum(ROLES),
    collegeId: z.string().trim().min(1).max(128).nullable().optional(),
    // Why the role changed, for the audit log. The admin screens always send one.
    reason: z.string().trim().max(500).optional(),
    // PEER-41: who takes over the classes and modules of a lecturer who stops being one there.
    successorId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .strict()
  .refine((b) => b.role !== 'superAdmin' || b.collegeId == null, {
    message: 'A superAdmin has no college.',
    path: ['collegeId'],
  })
  .refine((b) => b.role !== 'collegeAdmin' || b.collegeId != null, {
    message: 'A collegeAdmin needs a college.',
    path: ['collegeId'],
  })
  // PEER-35: a lecturer without a college can't be given a seat or be seen by any college admin.
  .refine((b) => b.role !== 'lecturer' || b.collegeId != null, {
    message: 'A lecturer needs a college.',
    path: ['collegeId'],
  });

export const uidParam = z.string().min(1).max(128);

/** Read { role, collegeId } from decoded token claims or customClaims; unknown roles become null. */
export function claimsToRole(claims) {
  const role = ROLES.includes(claims?.role) ? claims.role : null;
  const collegeId = typeof claims?.collegeId === 'string' ? claims.collegeId : null;
  return { role, collegeId };
}

/** Map a pre-claims users/{uid}.role value to a role, or null if it isn't valid. */
export function mapLegacyRole(value) {
  if (value === 'admin') return 'superAdmin';
  return ROLES.includes(value) ? value : null;
}

/**
 * Set the custom claim and the users/{uid} role and collegeId mirror. The claim is the source
 * of truth; the mirror keeps firestore.rules working for accounts without claims and lets the
 * college admin routes find a college's lecturers.
 */
export async function applyRole({ auth, db, uid, role, collegeId = null, revoke = false }) {
  await auth.setCustomUserClaims(uid, { role, collegeId });
  await db.collection('users').doc(uid).set({ role, collegeId }, { merge: true });
  // Revoking makes verifyIdToken(token, true) reject the old token, so the old role stops
  // working straight away instead of when the token expires.
  if (revoke) await auth.revokeRefreshTokens(uid);
}
