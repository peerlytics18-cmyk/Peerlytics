// Role helpers for the browser (docs/auth-contract.md section 3). No Firebase imports, so they
// run under `node --test`.
import { THEMES } from './theme.js';
import { cleanOnboarding } from '../onboarding/onboarding.js';

/** The app's languages (peerlytics-app.jsx translations). */
export const LANGUAGES = ['en', 'dz'];

export const ROLES = ['superAdmin', 'collegeAdmin', 'lecturer', 'student'];

/**
 * The user's role: the custom claim is the source of truth. Until migrate-roles.js has run,
 * older accounts only have users/{uid}.role, so fall back to that (admin -> superAdmin).
 * null means "not set up yet": AccountSetup.jsx asks the server for one.
 */
export function resolveRole(claims, profile) {
  if (ROLES.includes(claims?.role)) return claims.role;
  const legacy = profile?.role === 'admin' ? 'superAdmin' : profile?.role;
  return ROLES.includes(legacy) ? legacy : null;
}

export function resolveCollegeId(claims) {
  return typeof claims?.collegeId === 'string' ? claims.collegeId : null;
}

/** Build the user object the app uses from the Firebase user, token claims and profile doc. */
export function buildSessionUser({ fbUser, claims, profile }) {
  return {
    uid: fbUser.uid,
    email: profile?.email || fbUser.email || '',
    name: profile?.name || fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
    role: resolveRole(claims, profile),
    collegeId: resolveCollegeId(claims),
    groupId: profile?.groupId ?? null,
    classSection: profile?.classSection || '',
    nameChangedAt: profile?.nameChangedAt?.toMillis?.() ?? null, // PEER-45: once in 30 days
    // Profile settings (PEER-35); null when never chosen, so this device's choice stays.
    theme: THEMES.includes(profile?.theme) ? profile.theme : null,
    language: LANGUAGES.includes(profile?.language) ? profile.language : null,
    // PEER-57: the roles whose first-time tour this person has seen.
    // PEER-61: the Monday email to lecturers is on unless turned off.
    weeklyDigest: profile?.weeklyDigest !== false,
    // PEER-64: when the account was made (Firebase Auth), so only new accounts get the demo, and
    // how far they are through it.
    createdAtMs: Date.parse(fbUser.metadata?.creationTime) || null,
    onboarding: cleanOnboarding(profile?.onboarding),
    toursSeen: Object.fromEntries(['student', 'lecturer', 'collegeAdmin', 'superAdmin'].map((r) => [r, profile?.toursSeen?.[r] === true])),
    // Email/password accounts verify their address before using the app (signupLogic.js).
    emailVerified: Boolean(fbUser.emailVerified),
    hasPassword: (fbUser.providerData || []).some((p) => p?.providerId === 'password'),
  };
}

export function roleFlags(role) {
  return {
    isStudent: role === 'student',
    isLecturer: role === 'lecturer',
    isCollegeAdmin: role === 'collegeAdmin',
    isSuperAdmin: role === 'superAdmin',
    // The existing admin dashboard (read-only grading oversight) is for super admins.
    isAdmin: role === 'superAdmin',
    needsRole: role === null,
  };
}

/** True when the backend says the user's tokens were revoked (an admin changed their role). */
export function isTokenRevoked(status, body) {
  return status === 401 && body?.code === 'TOKEN_REVOKED';
}
