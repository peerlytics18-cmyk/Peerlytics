// Turns API state into what a course screen shows. Error keys are entries in ./strings.js.

// The server explains these in plain words ("You are already in a class..."), so show its message.
const SERVER_MESSAGES = new Set([
  'CLASS_NOT_FOUND', 'CLASS_NAME_TAKEN', 'CLASS_NOT_EMPTY', 'CLASS_OWNER_STAYS', 'TEACHES_MODULES', 'JOIN_CODE_INVALID',
  'JOINING_CLOSED', 'ALREADY_IN_CLASS', 'TOO_MANY_TRIES', 'MEMBER_NOT_FOUND', 'ASSIGNMENT_NOT_FOUND', 'DEADLINE_IN_PAST',
  'DEADLINE_PASSED', 'GROUP_NOT_FOUND', 'GROUP_FULL', 'GROUPS_CLOSED', 'ALREADY_IN_GROUP', 'TOO_MANY_GROUPS', 'INDIVIDUAL_ASSIGNMENT', 'PLAN_NEEDED', 'DATABASE_UNAVAILABLE',
  // PEER-37
  'COURSE_NOT_FOUND', 'COURSE_NOT_EMPTY', 'WORK_HANDED_IN', 'STUDENTS_STARTED', 'GROUP_NOT_EMPTY', 'LAST_GROUP', 'ANNOUNCEMENT_NOT_FOUND', 'TOO_MANY_TO_UPDATE',
  'ASSIGNMENTS_NOT_COMPLETE', 'CLASS_ARCHIVED', 'CLASS_NOT_ARCHIVED', 'COURSE_ARCHIVED', 'COURSE_NOT_ARCHIVED',
]);

/** The text to show for a failed call: the server's own message, or one from ./strings.js. */
export function errorText(t, err) {
  if (err?.code === 'CLASS_NOT_EMPTY') return t('classDeleteBlocked');
  return SERVER_MESSAGES.has(err?.code) && err.message ? err.message : t(errorKey(err));
}

/** Message key for an ApiError (src/api/client.js; codes from docs/auth-contract.md). */
export function errorKey(err) {
  if (!err) return null;
  const { status, code } = err;
  if (status === 0) return 'errorOffline';
  if (status === 401) return 'errorSignedOut';
  if (code === 'NO_ROLE') return 'errorNoRole';
  if (status === 403) return 'errorForbidden';
  if (status === 404) return 'errorNotFound';
  if (status === 501) return 'errorUnavailable';
  if (status === 429) return 'errorRateLimited';
  if (status === 400 || code === 'INVALID_BODY') return 'errorInvalid';
  return 'errorGeneric';
}

/** 'unavailable' | 'loading' | 'error' | 'empty' | 'ready' for a list backed by the API. */
export function listViewState({ ready, loading, error, items }) {
  if (!ready) return 'unavailable';
  if (loading) return 'loading';
  if (error) return 'error';
  return Array.isArray(items) && items.length > 0 ? 'ready' : 'empty';
}
